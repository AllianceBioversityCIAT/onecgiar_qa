// @akili-spec assessment/step-1-assessment
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { type ConfigType } from '@nestjs/config';
import {
  DEFAULT_RELEASE_BATCH_PAUSE_MS,
  releaseConfig,
} from '../config/release.config.js';
import { CATALOG_TIMEOUT_MS } from '../users/catalogs/catalog-http.js';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import {
  FeedError,
  RESULTS_FEED,
  type FeedRelease,
  type ResultsFeed,
} from '../ingestion/results-feed.port.js';
import {
  ASSESSMENT_UNIT_OF_WORK,
  type AssessmentUnitOfWork,
} from './assessment.unit-of-work.js';
import {
  RELEASE_STORE,
  type DueRelease,
  type ReleaseListItem,
  type ReleaseListStatus,
  type ReleaseStore,
  type ReleaseWriteStore,
} from './release.store.js';

export const RELEASE_DISPATCHER = Symbol('RELEASE_DISPATCHER');
/** The wait between two attempts of a send and the gap between two sends (FR-8); tests replace it so no timer runs. */
export const RELEASE_PAUSE = Symbol('RELEASE_PAUSE');
export interface ReleasePauseOptions {
  /** `false`: wait exactly `ms`. By default the wait is spread 20 % up or down (the back-off of a refused call). */
  jitter?: boolean;
  /** Ends the wait at once and drops its timer. A replacement must settle when it aborts, or `stop()` cannot end the wait. */
  signal?: AbortSignal;
}
export type ReleasePause = (
  ms: number,
  options?: ReleasePauseOptions,
) => Promise<void>;

export interface ReleaseDispatchResult {
  attempted: number;
  sent: number;
  refused: number;
  stillPending: number;
}

/**
 * `maxRounds`: how many claim rounds (one send batch each) a call may run; the admin retry bounds it so the request cannot hang (each round waits behind the sends in flight and the gap between sends).
 * `ignoreBackoff`: also send the rows that wait out a backoff (the admin retry); a send in flight is never taken.
 */
export interface ReleaseDispatchOptions {
  maxRounds?: number;
  ignoreBackoff?: boolean;
}

/** What `AssessmentService` calls after an end commits (DD-5): never awaited by the request (NFR-6). */
export interface ReleaseDispatcher {
  dispatch(options?: ReleaseDispatchOptions): Promise<ReleaseDispatchResult>;
}

/** Items per release call and rows per claim (P-4: Reporting takes 1 to 50). */
export const RELEASE_BATCH = 50;
/** A claimed row is not due again for this long (design 7.6). */
export const RELEASE_LEASE_MS = 60 * 1000;
/** The first backoff, doubled for each further attempt, up to the cap (P2-3910 bug). */
const BACKOFF_BASE_MS = 60 * 1000;
const BACKOFF_CAP_MS = 30 * 60 * 1000;
/** A pending row with this many attempts is logged as `release_stuck` on every sweep. */
export const RELEASE_STUCK_ATTEMPTS = 10;

/**
 * How long a row waits after its `attempts`-th claim failed: 1, 2, 4, 8, 16
 * min, then every 30 min. `attempts` counts the claim that just failed.
 */
export const releaseBackoffMs = (attempts: number): number =>
  Math.min(BACKOFF_BASE_MS * 2 ** (Math.max(attempts, 1) - 1), BACKOFF_CAP_MS);

/** Three attempts per call, with this wait after the first and after the second (the runner's DD-8). */
const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [1000, 4000] as const;
const JITTER = 0.2;
/** The timeout of one feed call: the one `catalog-http.ts` gives every Reporting client (NFR-4), imported so the two cannot drift. */
const FEED_TIMEOUT_MS = CATALOG_TIMEOUT_MS;
/**
 * The longest ONE send can take: every attempt times out, and both waits are
 * spread 20 % up. A claim covers exactly one send batch, so this must stay
 * below the lease, or a second dispatcher could take rows still in flight.
 */
export const WORST_CASE_SEND_MS =
  MAX_ATTEMPTS * FEED_TIMEOUT_MS +
  BACKOFF_MS.reduce((sum, ms) => sum + ms, 0) * (1 + JITTER);
if (WORST_CASE_SEND_MS >= RELEASE_LEASE_MS) {
  throw new Error('release lease is shorter than the worst-case send');
}
/** A guard on one automatic `dispatch()`: 50 rounds of one batch. A leased row is not due again, so the loop ends long before it. */
const MAX_ROUNDS = 50;
/** The `reason` column holds 32 characters. */
const REASON_MAX = 32;

export const defaultReleasePause: ReleasePause = (
  baseMs,
  { jitter = true, signal } = {},
) => {
  const spread = jitter ? 1 + (Math.random() * 2 - 1) * JITTER : 1;
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(finish, Math.round(baseMs * spread));
    signal?.addEventListener('abort', finish, { once: true });
    // Whichever comes first: the timer or the abort. The loser is dropped, so no timer outlives a stop and no listener stays on the signal.
    function finish(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    }
  });
};

/**
 * A Reporting call with the runner's retry (also the re-lock outbox's): 5xx,
 * timeout and network, 3 attempts, 1 s then 4 s. Anything else is thrown at once.
 */
export async function callWithRetry<T>(
  pause: ReleasePause,
  call: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const retryable =
        error instanceof FeedError && error.kind === 'unavailable';
      if (!retryable || attempt >= MAX_ATTEMPTS) throw error;
      await pause(BACKOFF_MS[attempt - 1]!);
    }
  }
}

/** `datetime` keeps whole seconds. */
export const wholeSecond = (at: Date): Date =>
  new Date(Math.floor(at.getTime() / 1000) * 1000);

/** What Reporting decided for one row. */
type Decision =
  | { status: 'sent'; reason: string | null }
  | { status: 'refused'; reason: string };

/**
 * The release outbox (FR-18, NFR-3, NFR-6; design 7.6, DD-5). An end queues one
 * `pending` row in its own transaction; `dispatch()` claims the due rows with a
 * lease, sends them to Reporting after that commit, and acknowledges them, so a
 * failure never undoes an end and two dispatchers never send the same row.
 */
@Injectable()
export class ReleaseService implements ReleaseDispatcher {
  private readonly logger = new Logger(ReleaseService.name);
  private readonly pause: ReleasePause;
  private readonly batchPauseMs: number;
  // The send gate (FR-8, design 7.8, judgment C-1/C-2): one claim → send → ack at a time in this process. Rounds of different `dispatch` calls interleave; no call joins another and each keeps its own options.
  private gateHeld = false;
  private readonly gateQueue: Array<(entered: boolean) => void> = [];
  /** When the previous send ended, by the injected clock: the gap counts from here, so a call after an idle spell pays nothing. */
  private lastSendEndedAt: number | undefined;
  /** Aborted by `stop()`: a gap wait in progress ends at once and drops its timer. */
  private readonly stopController = new AbortController();

  constructor(
    @Inject(RELEASE_STORE) private readonly store: ReleaseStore,
    @Inject(RESULTS_FEED) private readonly feed: ResultsFeed,
    @Inject(ASSESSMENT_UNIT_OF_WORK)
    private readonly unitOfWork: AssessmentUnitOfWork,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Optional() @Inject(RELEASE_PAUSE) pause?: ReleasePause,
    @Optional()
    @Inject(releaseConfig.KEY)
    config?: ConfigType<typeof releaseConfig>,
  ) {
    this.pause = pause ?? defaultReleasePause;
    this.batchPauseMs = config?.batchPauseMs ?? DEFAULT_RELEASE_BATCH_PAUSE_MS;
  }

  /**
   * The stop signal (design 7.8): the sweeper calls it first on shutdown. A
   * round queued at the gate, or waiting out the gap, resolves as stopped with
   * no claim and no send; only a send already in flight finishes (its lease
   * protects it), so shutdown waits for at most one send. The gap wait's timer
   * is dropped with it, so it cannot delay the process exit. Idempotent.
   */
  stop(): void {
    this.stopController.abort();
    for (const enter of this.gateQueue.splice(0)) enter(false);
  }

  /** `true` once `stop()` ran. */
  private get stopped(): boolean {
    return this.stopController.signal.aborted;
  }

  /** The admin list (design 6): the `pending` or `refused` rows, oldest first. */
  list(status: ReleaseListStatus): Promise<ReleaseListItem[]> {
    return this.store.list(status);
  }

  /**
   * Sends every due row and acknowledges it. A round claims at most 50 rows and
   * sends it as one call (one phase year); rounds repeat while a claim comes
   * back full (a claim of fewer than 50 rows ends the drain, so no gap follows
   * the last batch). Every round goes through the send gate, so a batch of this
   * process, from any call, starts at least `RELEASE_BATCH_PAUSE_MS` after the
   * previous batch's send ended (the wait is exact; the retry of a refused call
   * inside one send keeps its own back-off). A row that failed keeps its lease,
   * so it is not taken again in this call. It never throws: a failure leaves
   * the rows `pending` and is logged.
   */
  async dispatch(
    options: ReleaseDispatchOptions = {},
  ): Promise<ReleaseDispatchResult> {
    const maxRounds = Math.min(options.maxRounds ?? MAX_ROUNDS, MAX_ROUNDS);
    const total: ReleaseDispatchResult = {
      attempted: 0,
      sent: 0,
      refused: 0,
      stillPending: 0,
    };
    // A retry that ignores the backoff must not take again a row it already sent in this call.
    const claimed: number[] = [];
    for (let round = 0; round < maxRounds; round++) {
      if (!(await this.runRound(options, total, claimed))) break;
    }
    total.stillPending = total.attempted - total.sent - total.refused;
    return total;
  }

  /** Waits for the gate. `false`: the service was stopped, so the round must not start. */
  private enterGate(): Promise<boolean> {
    if (this.stopped) return Promise.resolve(false);
    if (!this.gateHeld) {
      this.gateHeld = true;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => this.gateQueue.push(resolve));
  }

  /** Hands the gate to the next queued round, in arrival order, or frees it. */
  private leaveGate(): void {
    const next = this.gateQueue.shift();
    if (next === undefined) this.gateHeld = false;
    else next(true);
  }

  /**
   * The wait before a claim (design 7.8): until the gap has passed since the
   * previous send ended. It sits before the claim, so a claimed row never
   * waits in a pause. The wait is exact, never jittered: the back-off of a
   * refused call is spread, but the gap between two sends must not be shorter
   * than `RELEASE_BATCH_PAUSE_MS`. `false`: stopped while waiting.
   */
  private async waitGap(): Promise<boolean> {
    if (
      this.lastSendEndedAt !== undefined &&
      this.batchPauseMs > 0 &&
      !this.stopped
    ) {
      // Clamped at 0: a clock set back costs at most one gap.
      const elapsed = Math.max(
        this.clock().getTime() - this.lastSendEndedAt,
        0,
      );
      const wait = this.batchPauseMs - elapsed;
      if (wait > 0) {
        this.log({ outcome: 'paced', pause_ms: wait });
        await this.pause(wait, {
          jitter: false,
          signal: this.stopController.signal,
        });
      }
    }
    return !this.stopped;
  }

  /**
   * One round: the gate, the gap, the claim, the send and the ack. `true`: the
   * call may run another round (the claim came back full).
   */
  private async runRound(
    options: ReleaseDispatchOptions,
    total: ReleaseDispatchResult,
    claimed: number[],
  ): Promise<boolean> {
    if (!(await this.enterGate())) return false;
    try {
      if (!(await this.waitGap())) return false;
      let due: DueRelease[];
      try {
        // The store reads the clock inside its transaction: a wait for the pool is not taken from the lease.
        due = await this.store.claimDue(
          this.clock,
          RELEASE_LEASE_MS,
          RELEASE_BATCH,
          options.ignoreBackoff
            ? { ignoreBackoff: true, skipIds: claimed }
            : undefined,
        );
      } catch (error) {
        this.fail('claim_failed', error);
        return false;
      }
      if (due.length === 0) return false;
      claimed.push(...due.map((row) => row.id));
      total.attempted += due.length;
      const full = due.length >= RELEASE_BATCH;
      // The lease must outlast a worst-case send. Past that point another dispatcher could take the rows while they are in flight and Reporting would get a second call: leave them pending, the lease runs out and the next sweep sends them.
      if (
        this.clock().getTime() >
        due[0]!.leaseUntil.getTime() - WORST_CASE_SEND_MS
      ) {
        this.log({
          outcome: 'lease_short',
          phaseYear: due[0]!.phaseYear,
          rows: due.length,
        });
        return full;
      }
      // One claim is one batch: one phase year, no result id twice (the store's contract).
      const settled = await this.sendAndAck(due[0]!.phaseYear, due);
      total.sent += settled.sent;
      total.refused += settled.refused;
      return full;
    } finally {
      this.leaveGate();
    }
  }

  /** One batch of one phase year: the send with its retry, then the ack in one transaction. */
  private async sendAndAck(
    phaseYear: number,
    rows: DueRelease[],
  ): Promise<{ sent: number; refused: number }> {
    let answer: FeedRelease;
    try {
      answer = await this.send(phaseYear, rows);
      this.lastSendEndedAt = this.clock().getTime();
    } catch (error) {
      // A failed send ended too: Reporting was just called, so the gap counts from here.
      this.lastSendEndedAt = this.clock().getTime();
      // 401, 400 or the attempts used up: the rows stay `pending`, the lease runs out, the attempt count stays.
      this.log({
        outcome: 'send_failed',
        phaseYear,
        kind: error instanceof FeedError ? error.kind : 'error',
        rows: rows.length,
      });
      await this.defer(rows);
      return { sent: 0, refused: 0 };
    }

    const decisions = decide(rows, answer);
    for (const row of rows) {
      if (!decisions.has(row.id)) {
        this.log({
          outcome: 'unanswered',
          releaseId: row.id,
          assessmentId: row.assessmentId,
        });
      }
    }
    await this.defer(rows.filter((row) => !decisions.has(row.id)));
    const answered = rows.filter((row) => decisions.has(row.id));
    if (answered.length === 0) return { sent: 0, refused: 0 };

    try {
      return await this.acknowledge(answered, decisions);
    } catch {
      // Rolled back whole: the rows stay `pending`. The next send of an already released row answers `not_in_qa`, which counts as sent.
      this.log({ outcome: 'ack_failed', phaseYear, rows: answered.length });
      await this.defer(answered);
      return { sent: 0, refused: 0 };
    }
  }

  /**
   * The backoff of rows whose send failed, were not answered or whose ack
   * rolled back: each waits `releaseBackoffMs(attempts)` from now (one
   * conditional UPDATE per distinct attempt count, fenced by it).
   * Never throws: if it fails the claim's own lease still holds the rows for
   * a minute and the sweep takes them then.
   */
  private async defer(rows: readonly DueRelease[]): Promise<void> {
    // Grouped by the claim's attempt count: it fixes the wait, and it fences the UPDATE (a row another dispatcher re-claimed has a higher count and is left alone).
    const byAttempts = new Map<number, number[]>();
    for (const row of rows) {
      byAttempts.set(row.attempts, [
        ...(byAttempts.get(row.attempts) ?? []),
        row.id,
      ]);
    }
    const now = this.clock().getTime();
    for (const [attempts, ids] of byAttempts) {
      try {
        await this.store.deferUntil(
          ids,
          new Date(now + releaseBackoffMs(attempts)),
          attempts,
        );
      } catch (error) {
        this.fail('defer_failed', error);
      }
    }
  }

  /**
   * One `release_stuck` warning per pending row that used
   * `RELEASE_STUCK_ATTEMPTS` attempts: ids and counts only, for an alert. The
   * row stays `pending` (only Reporting can refuse it). Never throws.
   */
  async reportStuck(): Promise<number> {
    try {
      const stuck = await this.store.listStuck(RELEASE_STUCK_ATTEMPTS);
      for (const row of stuck) {
        this.log({
          outcome: 'release_stuck',
          releaseId: row.id,
          attempts: row.attempts,
        });
      }
      return stuck.length;
    } catch (error) {
      this.fail('stuck_read_failed', error);
      return 0;
    }
  }

  /** `release` with the runner's retry: 5xx, timeout and network, 3 attempts, 1 s then 4 s. Anything else is thrown at once. */
  private async send(
    phaseYear: number,
    rows: readonly DueRelease[],
  ): Promise<FeedRelease> {
    const query = {
      phaseYear,
      items: rows.map((row) => ({
        resultId: row.resultId,
        outcome: row.outcome,
      })),
    };
    return callWithRetry(this.pause, () => this.feed.release(query));
  }

  /**
   * @akili-spec changes/reopen-step-one (NFR-3)
   * One round of ANOTHER outbox (the re-locks) through this service's send
   * gate and gap: the round starts at least `batchPauseMs` after the previous
   * send of this process ended, and no other round runs meanwhile. `round`
   * calls `sendEnded()` after each Reporting call, so the next gap counts from
   * there. `undefined`: the service was stopped, the round did not start.
   */
  async withSendGate<T>(
    round: (sendEnded: () => void) => Promise<T>,
  ): Promise<{ value: T } | undefined> {
    if (!(await this.enterGate())) return undefined;
    try {
      if (!(await this.waitGap())) return undefined;
      const value = await round(() => {
        this.lastSendEndedAt = this.clock().getTime();
      });
      return { value };
    } finally {
      this.leaveGate();
    }
  }

  /**
   * The ack of a batch, ONE transaction, in the lock order of design 5: every
   * timeline row `FOR SHARE` (by id), then each assessment row `FOR UPDATE` (by
   * id), then the release row, the membership end and the audit row. The
   * membership is ended only here, after Reporting acknowledged (FR-18).
   */
  private async acknowledge(
    rows: readonly DueRelease[],
    decisions: ReadonlyMap<number, Decision>,
  ): Promise<{ sent: number; refused: number }> {
    const at = wholeSecond(this.clock());
    const logs: Array<Record<string, string | number>> = [];
    // Why a membership did not end (`already_ended`, `not_round_1`) or why no audit row was written (`no_actor`): a reason word on the log line.
    const endNotes = new Map<number, string>();
    const counts = await this.unitOfWork.run(
      async ({ assessments, releases, loads }) => {
        logs.length = 0;
        endNotes.clear();
        let sent = 0;
        let refused = 0;
        const timelineIds = [
          ...new Set(rows.map((row) => row.timelineId)),
        ].sort((a, b) => a - b);
        for (const timelineId of timelineIds) {
          await assessments.lockTimelineShared(timelineId);
        }
        for (const row of [...rows].sort(
          (a, b) => a.assessmentId - b.assessmentId,
        )) {
          const decision = decisions.get(row.id)!;
          const locked = await releases.lockAssessment(row.assessmentId);
          if (locked === undefined) continue;
          const settled = await releases.settle({
            id: row.id,
            status: decision.status,
            reason: decision.reason,
            at,
          });
          if (!settled) {
            // @akili-spec changes/reopen-step-one
            // A reopen cancelled the row during the send (DD-6): Reporting released it, so it is locked again. Any other 0-row case is another dispatcher's ack (a lease that ran out): nothing more to write.
            const late =
              decision.status === 'sent'
                ? await ackCancelled(releases, row, decision.reason, at, logs)
                : undefined;
            if (late === undefined) continue;
            sent += 1;
            // The reopen cleared `finished_by` and `ended_by_system`, so the actor is read from the assessment's latest end audit row (same rule as below).
            const actor = await lateActor(releases, row.assessmentId, locked);
            if (actor === undefined) {
              logs.push({
                outcome: 'sent',
                releaseId: row.id,
                assessmentId: row.assessmentId,
                ...(decision.reason === null
                  ? {}
                  : { reason: decision.reason }),
                note: `${late} no_actor`,
              });
              continue;
            }
            await assessments.insertAudit({
              assessmentId: row.assessmentId,
              actorId: actor.actorId,
              action: 'release_sent',
              fieldKeys: null,
              commentId: null,
              requestId: `release-${row.id}`,
              at,
            });
            logs.push({
              outcome: 'sent',
              releaseId: row.id,
              assessmentId: row.assessmentId,
              ...(decision.reason === null ? {} : { reason: decision.reason }),
              note: late,
            });
            continue;
          }
          if (decision.status === 'sent') {
            // Both are conditional updates: an ended membership keeps its first instant and reason.
            const end =
              row.outcome === 'qaed'
                ? await loads.endAsReleasedQaed(row.timelineResultId, at)
                : await loads.endAsReturned(row.timelineResultId, at);
            if (!end.ended) endNotes.set(row.id, end.reason);
            sent += 1;
          } else {
            refused += 1;
          }
          // The release is an effect of the end, so its actor is whoever ended the assessment. The step-1 close ends it as the system: no actor, and the audit row says so with a NULL (DD-2, P-2).
          if (locked.finishedBy === null && !locked.endedBySystem) {
            endNotes.set(
              row.id,
              [endNotes.get(row.id), 'no_actor'].filter(Boolean).join(' '),
            );
          } else {
            await assessments.insertAudit({
              assessmentId: row.assessmentId,
              actorId: locked.finishedBy,
              action:
                decision.status === 'sent' ? 'release_sent' : 'release_refused',
              fieldKeys: null,
              commentId: null,
              requestId: `release-${row.id}`,
              at,
            });
          }
          logs.push({
            outcome: decision.status,
            releaseId: row.id,
            assessmentId: row.assessmentId,
            ...(decision.reason === null ? {} : { reason: decision.reason }),
            ...(endNotes.has(row.id) ? { note: endNotes.get(row.id)! } : {}),
          });
        }
        return { sent, refused };
      },
    );
    // Logged after the commit: a rolled-back (or retried) transaction logs nothing.
    for (const line of logs) this.log(line);
    return counts;
  }

  /** The fixed `assessment_release` line: ids, counts and fixed words only (NFR-5). */
  private log(fields: Record<string, string | number>): void {
    const level =
      fields.outcome === 'sent' ||
      fields.outcome === 'refused' ||
      fields.outcome === 'paced'
        ? 'log'
        : 'warn';
    this.logger[level](
      JSON.stringify({ event: 'assessment_release', ...fields }),
    );
  }

  private fail(outcome: string, error: unknown): void {
    this.log({
      outcome,
      kind: error instanceof FeedError ? error.kind : 'error',
    });
  }
}

/**
 * The ack of a row a reopen cancelled while its send was in flight (design 7,
 * *Ack on a cancelled row*; DD-6). The row is read once under the assessment
 * lock the reopen also takes, so it cannot change between the read and the
 * writes. Reporting released the result, so the row becomes `sent` and
 * superseded and the membership stays open. `not_qaed` queues a re-lock; `qaed`
 * is Quality Assessed in Reporting (DD-11): no intake, the re-lock is written
 * as `not_taken`. The reopen's settled counts are cleared (N-1): its re-lock
 * rows changed. Returns the log note, or `undefined` when the row was not
 * `cancelled` (another dispatcher sent it).
 */
async function ackCancelled(
  releases: ReleaseWriteStore,
  row: DueRelease,
  reason: string | null,
  at: Date,
  logs: Array<Record<string, string | number>>,
): Promise<string | undefined> {
  // @akili-spec changes/reopen-step-one
  const state = await releases.readState(row.id);
  // Another dispatcher's ack is not a cancelled row: nothing to write, nothing to warn about.
  if (state?.status !== 'cancelled') return undefined;
  if (
    state.reopenId === null ||
    !(await releases.settleCancelled({ id: row.id, reason, at }))
  ) {
    // A cancelled row we cannot settle (no reopen to re-lock for, or it moved under us): one warn line with ids only, instead of a silent drop.
    logs.push({
      outcome: 'late_ack_dropped',
      releaseId: row.id,
      assessmentId: row.assessmentId,
    });
    return undefined;
  }
  // Cleared first: it takes the `timeline_reopens` row X, so the re-lock insert (a foreign key, S lock) does not upgrade a lock it already holds.
  await releases.clearSettled(state.reopenId);
  const qaed = row.outcome === 'qaed';
  await releases.queueRelock({
    reopenId: state.reopenId,
    timelineResultId: row.timelineResultId,
    resultId: row.resultId,
    phaseYear: row.phaseYear,
    status: qaed ? 'not_taken' : 'pending',
    reason: qaed ? QAED_IN_REPORTING : null,
    at,
  });
  return qaed ? QAED_IN_REPORTING : 'relock_queued';
}

/**
 * Who the release audit row of a late ack names, with the rule of the normal
 * ack: whoever ended the assessment, NULL for a system end, and `undefined`
 * (no row, a `no_actor` note) when it was ended by nobody we can name. The
 * reopen cleared `finished_by` and `ended_by_system`, so when the locked row
 * names no one the latest end audit row says who did (read under the lock).
 */
async function lateActor(
  releases: ReleaseWriteStore,
  assessmentId: number,
  locked: { finishedBy: number | null; endedBySystem: boolean },
): Promise<{ actorId: number | null } | undefined> {
  if (locked.finishedBy !== null) return { actorId: locked.finishedBy };
  if (locked.endedBySystem) return { actorId: null };
  return releases.lastEndActor(assessmentId);
}

/** Why a `qaed` release a reopen cancelled is not locked again (DD-11): shown to the Admin in the "not locked again" list. */
const QAED_IN_REPORTING = 'qaed_in_reporting';

/**
 * What Reporting's answer means for each row (design 7.6 step 3, P-4):
 * `released` and `not_in_qa` (the answer to a repeated release) are sent; any
 * other reason is a refusal, whatever its word (the list grows additively). A
 * row Reporting did not answer has no decision and stays pending.
 */
function decide(
  rows: readonly DueRelease[],
  answer: FeedRelease,
): Map<number, Decision> {
  const released = new Set(answer.released.map((item) => item.resultId));
  const notReleased = new Map(
    answer.notReleased.map((item) => [item.resultId, item.reason]),
  );
  const decisions = new Map<number, Decision>();
  for (const row of rows) {
    const reason = notReleased.get(row.resultId);
    if (released.has(row.resultId)) {
      decisions.set(row.id, { status: 'sent', reason: null });
    } else if (reason === 'not_in_qa') {
      decisions.set(row.id, { status: 'sent', reason });
    } else if (reason !== undefined) {
      decisions.set(row.id, {
        status: 'refused',
        reason: reason.slice(0, REASON_MAX),
      });
    }
  }
  return decisions;
}
