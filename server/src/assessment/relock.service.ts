// @akili-spec changes/reopen-step-one
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { changedFields, snapshotKeyOf } from '../ingestion/load-rules.js';
import {
  FeedError,
  RESULTS_FEED,
  type FeedDetails,
  type FeedIntake,
  type ResultsFeed,
} from '../ingestion/results-feed.port.js';
import {
  SNAPSHOT_STORE,
  type SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import {
  ASSESSMENT_UNIT_OF_WORK,
  type AssessmentUnitOfWork,
} from './assessment.unit-of-work.js';
import {
  RELEASE_BATCH,
  RELEASE_LEASE_MS,
  RELEASE_PAUSE,
  ReleaseService,
  WORST_CASE_SEND_MS,
  callWithRetry,
  defaultReleasePause,
  releaseBackoffMs,
  wholeSecond,
  type ReleasePause,
} from './release.service.js';
import {
  RELOCK_STORE,
  type DueRelock,
  type RelockClaim,
  type RelockSettle,
  type RelockStore,
} from './relock.store.js';

/** Results per intake or details call: the same 50 as releases (NFR-3). */
export const RELOCK_BATCH = RELEASE_BATCH;
/** A guard on one `dispatch()`; the sweeper asks for 10 (design 7, *Throughput*). */
const MAX_ROUNDS = 50;
/** The `reason` column holds 32 characters, as releases. */
const REASON_MAX = 32;

export interface RelockDispatchOptions {
  /** How many claim rounds (one Reporting call each) this call may run. */
  maxRounds?: number;
}

export interface RelockDispatchResult {
  /** Rows claimed, intake and check rounds together. */
  attempted: number;
  taken: number;
  notTaken: number;
  superseded: number;
  /** `taken` rows whose field-change check ended (FR-6). */
  checked: number;
  /** Rows an intake call left `pending`: no answer, a failed send or a failed ack. */
  stillPending: number;
}

/** What Reporting decided for one row. */
type Decision = Pick<RelockSettle, 'status' | 'reason' | 'changesChecked'>;

/**
 * The re-lock outbox (reopen-step-one FR-5, FR-6, DD-5, DD-14; design 7
 * *RelockService*). A reopen queues one `pending` row per result it moved back
 * whose release Reporting had taken; `dispatch()` claims them with a lease, asks
 * Reporting to lock them again (intake) after that commit, and acknowledges the
 * answers. It runs in the same send gate as the release outbox, so the pause
 * between two calls to Reporting is one for both (NFR-3).
 *
 * Two kinds of round, never in one call: `intake` for the `pending` rows (a
 * result Reporting answered is never asked again), and `check` for the `taken`
 * rows whose field-change check is still open (details only, then a diff
 * against the stored snapshot). A failure of either leaves the row for the next
 * sweep behind the same back-off as releases. It never throws.
 */
@Injectable()
export class RelockService {
  private readonly logger = new Logger(RelockService.name);
  private readonly pause: ReleasePause;

  constructor(
    @Inject(RELOCK_STORE) private readonly store: RelockStore,
    @Inject(RESULTS_FEED) private readonly feed: ResultsFeed,
    @Inject(SNAPSHOT_STORE) private readonly snapshots: SnapshotStore,
    @Inject(ASSESSMENT_UNIT_OF_WORK)
    private readonly unitOfWork: AssessmentUnitOfWork,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(ReleaseService) private readonly gate: ReleaseService,
    @Optional() @Inject(RELEASE_PAUSE) pause?: ReleasePause,
  ) {
    this.pause = pause ?? defaultReleasePause;
  }

  /**
   * Intake rounds while a claim comes back full, then check rounds, at most
   * `maxRounds` rounds in all; then the reopens that have no `pending` re-lock
   * left get their settled counts.
   */
  async dispatch(
    options: RelockDispatchOptions = {},
  ): Promise<RelockDispatchResult> {
    const maxRounds = Math.min(options.maxRounds ?? MAX_ROUNDS, MAX_ROUNDS);
    const total: RelockDispatchResult = {
      attempted: 0,
      taken: 0,
      notTaken: 0,
      superseded: 0,
      checked: 0,
      stillPending: 0,
    };
    let kind: RelockClaim = 'intake';
    for (let round = 0; round < maxRounds; round++) {
      const claimed = await this.runRound(kind, total);
      // Stopped: no claim, no call.
      if (claimed === undefined) break;
      if (claimed >= RELOCK_BATCH) continue;
      if (kind === 'check') break;
      kind = 'check';
    }
    await this.settleFinished();
    return total;
  }

  /** One round through the release service's gate and gap: the claim, then the call. Rows claimed, `undefined` when stopped. */
  private async runRound(
    kind: RelockClaim,
    total: RelockDispatchResult,
  ): Promise<number | undefined> {
    const gated = await this.gate.withSendGate(async (sendEnded) => {
      let due: DueRelock[];
      try {
        due = await this.store.claimDue(
          this.clock,
          RELEASE_LEASE_MS,
          RELOCK_BATCH,
          kind,
        );
      } catch (error) {
        this.fail('claim_failed', error);
        return 0;
      }
      if (due.length === 0) return 0;
      total.attempted += due.length;
      // The lease must outlast a worst-case call; past that point another dispatcher could take the rows in flight.
      if (
        this.clock().getTime() >
        due[0]!.leaseUntil.getTime() - WORST_CASE_SEND_MS
      ) {
        this.log({ outcome: 'lease_short', rows: due.length });
        return due.length;
      }
      if (kind === 'intake') await this.intakeRound(due, total, sendEnded);
      else await this.checkRound(due, total, sendEnded);
      return due.length;
    });
    return gated?.value;
  }

  /** One intake call for the rows still worth it, and the ack of its answers in ONE transaction. */
  private async intakeRound(
    due: readonly DueRelock[],
    total: RelockDispatchResult,
    sendEnded: () => void,
  ): Promise<void> {
    const phaseYear = due[0]!.phaseYear;
    // Right before the send (S-1, DD-14): a membership that ended again, or a later sent release, makes the re-lock useless.
    let live: DueRelock[];
    try {
      const gone = new Set(
        await this.store.supersedeStale(
          due.map((row) => row.id),
          wholeSecond(this.clock()),
        ),
      );
      total.superseded += gone.size;
      live = due.filter((row) => !gone.has(row.id));
    } catch (error) {
      this.fail('supersede_failed', error);
      await this.defer(due);
      total.stillPending += due.length;
      return;
    }
    if (live.length === 0) return;

    let answer: FeedIntake;
    try {
      answer = await callWithRetry(this.pause, () =>
        this.feed.intake({
          phaseYear,
          resultIds: live.map((row) => row.resultId),
        }),
      );
    } catch (error) {
      // A failed send ended too: Reporting was just called, so the gap counts from here.
      sendEnded();
      this.log({
        outcome: 'send_failed',
        phaseYear,
        kind: error instanceof FeedError ? error.kind : 'error',
        rows: live.length,
      });
      await this.defer(live);
      total.stillPending += live.length;
      return;
    }
    sendEnded();

    const decisions = decide(live, answer);
    const answered = live.filter((row) => decisions.has(row.id));
    this.line('relock_send', {
      phaseYear,
      sent: live.length,
      taken: answered.filter((row) => decisions.get(row.id)!.status === 'taken')
        .length,
      notTaken: answered.filter(
        (row) => decisions.get(row.id)!.status === 'not_taken',
      ).length,
    });
    const unanswered = live.filter((row) => !decisions.has(row.id));
    for (const row of unanswered) {
      this.log({ outcome: 'unanswered', relockId: row.id });
    }
    await this.defer(unanswered);
    total.stillPending += unanswered.length;
    if (answered.length === 0) return;

    const at = wholeSecond(this.clock());
    try {
      const counts = await this.unitOfWork.run(async ({ relocks }) => {
        let taken = 0;
        let notTaken = 0;
        for (const row of [...answered].sort((a, b) => a.id - b.id)) {
          const decision = decisions.get(row.id)!;
          // Conditional on `pending`: another dispatcher's answer stays.
          if (!(await relocks.settle({ id: row.id, ...decision, at })))
            continue;
          if (decision.status === 'taken') taken += 1;
          else notTaken += 1;
        }
        return { taken, notTaken };
      });
      total.taken += counts.taken;
      total.notTaken += counts.notTaken;
    } catch (error) {
      // Rolled back whole: the rows stay `pending`. A second intake of a result Reporting holds In QA answers `taken` with `changed = false` (P-22), which is why a row claimed more than once is always checked.
      this.fail('ack_failed', error);
      await this.defer(answered);
      total.stillPending += answered.length;
    }
  }

  /**
   * FR-6: one details call for the `taken` rows whose check is open, a diff of
   * each result's current values against its stored snapshot (only the keys the
   * snapshot has, both sides), the changed keys recorded through the existing
   * idempotent writer, then `changes_checked_at`, in ONE transaction. No
   * intake. Whatever fails leaves `changes_checked_at` NULL and the row backs
   * off, so the next sweep tries again.
   */
  private async checkRound(
    due: readonly DueRelock[],
    total: RelockDispatchResult,
    sendEnded: () => void,
  ): Promise<void> {
    const before = new Map<number, Record<string, unknown>>();
    const failed: DueRelock[] = [];
    for (const row of due) {
      try {
        const snapshot = await this.snapshots.get(
          row.resultCode,
          snapshotKeyOf(row.snapshotSk),
        );
        if (snapshot === null) {
          this.log({ outcome: 'snapshot_missing', relockId: row.id });
          failed.push(row);
        } else before.set(row.id, snapshot.values);
      } catch (error) {
        this.fail('snapshot_failed', error);
        failed.push(row);
      }
    }
    const ready = due.filter((row) => before.has(row.id));
    if (ready.length === 0) {
      await this.defer(failed);
      return;
    }

    let details: FeedDetails;
    try {
      details = await callWithRetry(this.pause, () =>
        this.feed.details({
          phaseYear: ready[0]!.phaseYear,
          resultIds: ready.map((row) => row.resultId),
        }),
      );
    } catch (error) {
      sendEnded();
      this.log({
        outcome: 'details_failed',
        kind: error instanceof FeedError ? error.kind : 'error',
        rows: ready.length,
      });
      await this.defer(due);
      return;
    }
    sendEnded();

    const served = new Map(details.results.map((r) => [r.resultId, r]));
    const checked: DueRelock[] = [];
    const changes: Array<{ row: DueRelock; keys: string[] }> = [];
    for (const row of ready) {
      const current = served.get(row.resultId);
      if (current === undefined) {
        // Reporting answered but did not serve the result: nothing to compare, so the check stays open.
        this.log({ outcome: 'details_unreadable', relockId: row.id });
        failed.push(row);
        continue;
      }
      const snapshot = before.get(row.id)!;
      const keys = Object.keys(snapshot).filter((key) => key in current.values);
      const pick = (values: Record<string, unknown>) =>
        Object.fromEntries(keys.map((key) => [key, values[key]]));
      checked.push(row);
      const changed = changedFields(pick(snapshot), pick(current.values));
      if (changed.length > 0) changes.push({ row, keys: changed });
    }
    await this.defer(failed);
    if (checked.length === 0) return;

    const at = wholeSecond(this.clock());
    try {
      await this.unitOfWork.run(async ({ assessments, relocks }) => {
        for (const { row, keys } of changes) {
          await assessments.recordReportingChanges(
            row.timelineResultId,
            keys,
            at,
          );
        }
        await relocks.markChangesChecked(
          checked.map((row) => row.id),
          at,
        );
      });
      total.checked += checked.length;
    } catch (error) {
      this.fail('check_write_failed', error);
      await this.defer(checked);
    }
  }

  /**
   * Every reopen with no `pending` re-lock and no settled counts gets them
   * (FR-8), including one a late `qaed` ack cleared (forward pointer 1). One
   * transaction per reopen, in the lock order of the late ack: the timeline
   * `FOR SHARE`, then the reopen row.
   */
  private async settleFinished(): Promise<void> {
    let reopens;
    try {
      reopens = await this.store.findUnsettled();
    } catch (error) {
      this.fail('settle_read_failed', error);
      return;
    }
    for (const { reopenId, timelineId } of reopens) {
      try {
        const at = wholeSecond(this.clock());
        const counts = await this.unitOfWork.run(
          async ({ assessments, relocks }) => {
            await assessments.lockTimelineShared(timelineId);
            if (!(await relocks.lockReopen(reopenId))) return undefined;
            return await relocks.settleReopen(reopenId, at);
          },
        );
        if (counts !== undefined)
          this.line('step_reopen_settled', { reopenId, ...counts });
      } catch (error) {
        this.fail('settle_failed', error);
      }
    }
  }

  /**
   * The back-off of rows whose call failed or got no answer: each waits
   * `releaseBackoffMs(attempts)` from now, one conditional UPDATE per distinct
   * attempt count (fenced by it). Never throws: if it fails the claim's own
   * lease still holds the rows for a minute.
   */
  private async defer(rows: readonly DueRelock[]): Promise<void> {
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

  /** The `assessment_relock` line: ids, counts and fixed words only (NFR-5). */
  private log(fields: Record<string, string | number>): void {
    this.logger.warn(JSON.stringify({ event: 'assessment_relock', ...fields }));
  }

  /** A named line (`relock_send`, `step_reopen_settled`): ids and counts only. */
  private line(event: string, fields: Record<string, number>): void {
    this.logger.log(JSON.stringify({ event, ...fields }));
  }

  private fail(outcome: string, error: unknown): void {
    this.log({
      outcome,
      kind: error instanceof FeedError ? error.kind : 'error',
    });
  }
}

/**
 * What Reporting's answer means for each row (design 7 *RelockService*): `taken`
 * and `not_taken` are final (the reason cut to 32, like releases). A row Reporting
 * did not mention has no decision and stays `pending`. `taken` with `changed =
 * false` needs no field check, unless the row was claimed before: its first
 * answer may have been lost with a failed ack, and a second intake of a result
 * already In QA always says `changed = false` (P-22).
 */
function decide(
  rows: readonly DueRelock[],
  answer: FeedIntake,
): Map<number, Decision> {
  const taken = new Map(answer.taken.map((item) => [item.resultId, item]));
  const notTaken = new Map(
    answer.notTaken.map((item) => [item.resultId, item.reason]),
  );
  const decisions = new Map<number, Decision>();
  for (const row of rows) {
    const item = taken.get(row.resultId);
    const reason = notTaken.get(row.resultId);
    if (item !== undefined) {
      decisions.set(row.id, {
        status: 'taken',
        reason: null,
        changesChecked: !item.changed && row.attempts <= 1,
      });
    } else if (reason !== undefined) {
      decisions.set(row.id, {
        status: 'not_taken',
        reason: reason.slice(0, REASON_MAX),
        changesChecked: false,
      });
    }
  }
  return decisions;
}
