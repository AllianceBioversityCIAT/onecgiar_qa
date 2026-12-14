// @akili-spec assessment/step-1-assessment
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  min,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { AdminConfigClock } from '../admin-config/admin-config.clock.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  assessmentAuditEvents,
  type AssessmentAuditAction,
} from '../database/drizzle/schema/assessment-audit-events.js';
import { assessmentRelocks } from '../database/drizzle/schema/assessment-relocks.js';
import {
  assessmentReleases,
  type AssessmentRelease,
} from '../database/drizzle/schema/assessment-releases.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import { timelineReopens } from '../database/drizzle/schema/timeline-reopens.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { timelines } from '../database/drizzle/schema/timelines.js';

// Ports of the release outbox (design 5, 7.6; FR-18, NFR-3). `ReleaseStore` runs
// on the pool (the claim opens its own transaction, the admin list is a read);
// `ReleaseWriteStore` is bound to the ack transaction by the assessment unit of
// work, so the locks it takes live as long as that transaction.

export const RELEASE_STORE = Symbol('RELEASE_STORE');

/** A release row the claim leased to this dispatcher, with the timeline its membership belongs to (the lock order needs it). */
export interface DueRelease {
  id: number;
  assessmentId: number;
  timelineId: number;
  timelineResultId: number;
  resultId: number;
  phaseYear: number;
  outcome: AssessmentRelease['outcome'];
  /** Counts this claim. */
  attempts: number;
  /** When this claim's lease ends: the send must finish before it. */
  leaseUntil: Date;
}

/** One row of the admin list (design 6). */
export interface ReleaseListItem {
  id: number;
  timeline: { id: number; name: string };
  resultCode: number;
  outcome: AssessmentRelease['outcome'];
  status: AssessmentRelease['status'];
  attempts: number;
  reason: string | null;
  createdAt: Date;
}

export type ReleaseListStatus = 'pending' | 'refused';

/**
 * How a claim reads the lease. A lease is two things: the claim of a send in
 * flight (at most `leaseMs` from the claim's clock) and, after a failure, the
 * backoff (`deferUntil`). The sweep honours both. The admin retry
 * (`ignoreBackoff`) also takes a row whose lease is further away than a send
 * in flight could ever put it; `skipIds` keeps one call from taking again a row
 * it already claimed.
 */
export interface ClaimOptions {
  ignoreBackoff?: boolean;
  skipIds?: readonly number[];
}

/** A pending row that has used many attempts: ids and counts only. */
export interface StuckRelease {
  id: number;
  attempts: number;
}

/** The most rows one stuck read answers. */
export const STUCK_LIST_LIMIT = 500;

/**
 * How far past `claim clock + leaseMs` a send in flight's lease may still sit:
 * `datetime` rounding (under a second) and the clock skew between API
 * instances (assumed well under this). The retry takes only a lease beyond that
 * line, so it never takes a send in flight; a backoff that ends within it is
 * left to the sweep.
 */
export const IN_FLIGHT_TOLERANCE_MS = 30 * 1000;

/** The most rows the admin list answers. */
export const RELEASE_LIST_LIMIT = 500;

export interface ReleaseStore {
  /**
   * The claim (design 7.6 step 1), ONE transaction, ONE send batch: the rows
   * are of ONE phase year, with no result id twice, at most `limit` read. The
   * due years are read oldest row first; for each, the due ids are read `FOR
   * UPDATE SKIP LOCKED` (so a second dispatcher never takes a row the first
   * one holds), and the first year with a row it can lock is the batch: a year
   * whose rows are all held by another dispatcher is passed over, not the end
   * of the sweep. Then ONE conditional `UPDATE ... SET lease_until, attempts =
   * attempts + 1 WHERE id IN (...) AND status = 'pending' AND (lease_until IS
   * NULL OR lease_until < now)`, then the leased rows are read back. A row is
   * due when it is `pending` and its lease is null or past.
   *
   * `clock` is read INSIDE the transaction, after the connection was obtained,
   * so a wait for the pool does not eat the lease: `leaseUntil = clock() +
   * leaseMs`, and each returned row carries it.
   */
  claimDue(
    clock: AdminConfigClock,
    leaseMs: number,
    limit: number,
    options?: ClaimOptions,
  ): Promise<DueRelease[]>;
  /**
   * The backoff: ONE conditional statement, `UPDATE ... SET lease_until = ?
   * WHERE id IN (...) AND status = 'pending'`. The claim skips a leased row, so
   * the lease doubles as "next attempt at"; no column of its own.
   *
   * Fenced by the claim: `attempts` is what the claim returned for these rows
   * and rises on every claim, so `AND attempts = ?` matches only while the rows
   * are still the caller's claim. A dispatcher whose lease ran out and whose
   * rows another dispatcher re-claimed relabels nothing. Known limit: `attempts`
   * stops at 255 (`least(…, 255)` in the claim), so past that a late defer can
   * match again; that takes ~5 days of 30-min backoffs, long after
   * `release_stuck` started warning (accepted, back lead 2026-11-20).
   */
  deferUntil(
    ids: readonly number[],
    until: Date,
    attempts: number,
  ): Promise<void>;
  /** One statement: the `pending` rows with at least `minAttempts` attempts, oldest first, at most `STUCK_LIST_LIMIT`. */
  listStuck(minAttempts: number): Promise<StuckRelease[]>;
  /** One statement: the `pending` or `refused` rows, oldest first, at most `RELEASE_LIST_LIMIT`. */
  list(status: ReleaseListStatus): Promise<ReleaseListItem[]>;
}

/** The assessment row as the ack reads it under its lock: who ended it is the actor of the release audit row. */
export interface LockedReleaseAssessment {
  id: number;
  finishedBy: number | null;
  /** The step-1 close ended it (`finished_by` is NULL): the release audit row has no actor either (DD-2, P-2). */
  endedBySystem: boolean;
}

export interface ReleaseSettle {
  id: number;
  status: 'sent' | 'refused';
  /** `not_in_qa` for a repeated release that counts as sent; the refusal reason; null for a plain `released`. */
  reason: string | null;
  at: Date;
}

/** What a 0-row settle reads once to tell a late ack from another dispatcher's (reopen-step-one design 7). */
export interface ReleaseRowState {
  status: AssessmentRelease['status'];
  reopenId: number | null;
}

/** The re-lock a late ack queues: `pending` for a `not_qaed` release, `not_taken` with a reason for a `qaed` one (DD-11). */
export interface LateRelock {
  reopenId: number;
  timelineResultId: number;
  resultId: number;
  phaseYear: number;
  status: 'pending' | 'not_taken';
  reason: string | null;
  at: Date;
}

/**
 * The audit actions that end an assessment, every one but `reopen` (a reopen
 * moves a result back; it ends nothing). The late ack reads the latest of them
 * to recover who ended the assessment after the reopen cleared `finished_by`.
 */
export const END_AUDIT_ACTIONS: readonly AssessmentAuditAction[] = [
  'end_quality_assessed',
  'end_returned',
  'end_escalated',
  'close_quality_assessed',
  'close_returned',
  'release_as_is',
];

/** The statements of one ack, bound to ONE transaction (design 5: timeline `FOR SHARE`, then the assessment `FOR UPDATE`, then the rows under it). */
export interface ReleaseWriteStore {
  /** One statement: the assessment row `FOR UPDATE`. */
  lockAssessment(
    assessmentId: number,
  ): Promise<LockedReleaseAssessment | undefined>;
  /**
   * One conditional statement: `UPDATE assessment_releases SET status, reason,
   * sent_at WHERE id = ? AND status = 'pending'`. `false` when it matched
   * nothing (another dispatcher settled it): the database decides.
   */
  settle(settle: ReleaseSettle): Promise<boolean>;
  /**
   * One statement under the assessment lock: the actor of the assessment's
   * latest end audit row (`END_AUDIT_ACTIONS`). `actorId` NULL is a system end;
   * `undefined` when no end row exists.
   */
  lastEndActor(
    assessmentId: number,
  ): Promise<{ actorId: number | null } | undefined>;
  /** One statement: the row's status and reopen, read once when `settle` matched nothing. */
  readState(id: number): Promise<ReleaseRowState | undefined>;
  /**
   * One conditional statement for the late ack of a row a reopen cancelled:
   * `status = 'sent'`, `sent_at` and `superseded_at` set, `WHERE id = ? AND
   * status = 'cancelled'`. `false` when it matched nothing.
   */
  settleCancelled(settle: {
    id: number;
    reason: string | null;
    at: Date;
  }): Promise<boolean>;
  /**
   * One INSERT into `assessment_relocks` that tolerates the row already being
   * there (the reopen queued it for a release it cancelled in flight, option A'):
   * no second row. A `not_taken` request also turns a still-`pending` row into
   * `not_taken` with the reason (a `qaed` ack); an answered row is left alone.
   */
  queueRelock(relock: LateRelock): Promise<void>;
  /** One UPDATE: `settled_counts` and `settled_at` of the reopen back to NULL, because a re-lock row was added after they were written (N-1). */
  clearSettled(reopenId: number): Promise<void>;
}

// ---- Drizzle adapters --------------------------------------------------------

const r = assessmentReleases;
const t = timelineResults;

/** The columns of a due row; the timeline comes from the membership the release belongs to. */
const dueColumns = {
  id: r.id,
  assessmentId: r.assessmentId,
  timelineId: t.timelineId,
  timelineResultId: r.timelineResultId,
  resultId: r.resultId,
  phaseYear: r.phaseYear,
  outcome: r.outcome,
  attempts: r.attempts,
};

/** A claim looks at this many due years at most: phase years are a handful, and a claim that finds nothing in them leaves the rest to the next sweep. */
export const DUE_YEARS_MAX = 10;

/**
 * Due: `pending`, with no lease or one that has passed. With `beyond`, also a
 * lease later than that instant: only a backoff reaches so far, never a send in
 * flight (the admin retry, which ignores the backoff).
 */
const dueCondition = (now: Date, beyond?: Date) =>
  and(
    eq(r.status, 'pending'),
    or(
      isNull(r.leaseUntil),
      lt(r.leaseUntil, now),
      beyond === undefined ? undefined : gt(r.leaseUntil, beyond),
    ),
  );

// @akili-spec changes/reopen-step-one
/** A release waits while its result has a `pending` re-lock, so Reporting sees the intake before a later release (DD-14, S-1). Only the reads carry it: the lease UPDATE targets ids those reads locked. */
const noPendingRelock = sql`not exists (select 1 from ${assessmentRelocks} where ${assessmentRelocks.timelineResultId} = ${r.timelineResultId} and ${assessmentRelocks.status} = 'pending')`;

const notSkipped = (skipIds: readonly number[] | undefined) =>
  skipIds === undefined || skipIds.length === 0
    ? undefined
    : notInArray(r.id, [...skipIds]);

type ReleaseDb = Pick<DrizzleDB, 'select' | 'update' | 'transaction'>;

/** Drizzle adapter of `ReleaseStore`, on the pool. The `build*` methods are public so a spec can read each statement's SQL. */
@Injectable()
export class DrizzleReleaseStore implements ReleaseStore {
  constructor(@Inject(DRIZZLE) private readonly db: ReleaseDb) {}

  /** The phase years that have a due row, the one with the oldest due row first (no lock: a year all of whose rows are held is still listed). At most `DUE_YEARS_MAX`. */
  buildDueYears(now: Date, beyond?: Date, skipIds?: readonly number[]) {
    return this.db
      .select({ phaseYear: r.phaseYear })
      .from(r)
      .where(
        and(dueCondition(now, beyond), noPendingRelock, notSkipped(skipIds)),
      )
      .groupBy(r.phaseYear)
      .orderBy(asc(min(r.id)))
      .limit(DUE_YEARS_MAX);
  }

  /** The due ids of one phase year, locked: a row another dispatcher holds is skipped, never waited for. */
  buildDueSelect(
    now: Date,
    limit: number,
    phaseYear: number,
    beyond?: Date,
    skipIds?: readonly number[],
  ) {
    return this.db
      .select({ id: r.id, resultId: r.resultId })
      .from(r)
      .where(
        and(
          dueCondition(now, beyond),
          noPendingRelock,
          eq(r.phaseYear, phaseYear),
          notSkipped(skipIds),
        ),
      )
      .orderBy(asc(r.id))
      .limit(limit)
      .for('update', { skipLocked: true });
  }

  /** The claim: ONE conditional UPDATE. The lease condition is what keeps a leased row from being taken twice. */
  buildClaimUpdate(
    ids: readonly number[],
    now: Date,
    leaseUntil: Date,
    beyond?: Date,
  ) {
    return this.db
      .update(r)
      .set({
        leaseUntil,
        // `attempts` is a tinyint: the count stops at 255 instead of failing the claim.
        attempts: sql`least(${r.attempts} + 1, 255)`,
      })
      .where(and(inArray(r.id, [...ids]), dueCondition(now, beyond)));
  }

  /** The backoff: ONE conditional UPDATE. */
  buildDefer(ids: readonly number[], until: Date, attempts: number) {
    return this.db
      .update(r)
      .set({ leaseUntil: until })
      .where(
        and(
          inArray(r.id, [...ids]),
          eq(r.status, 'pending'),
          eq(r.attempts, attempts),
        ),
      );
  }

  buildStuck(minAttempts: number) {
    return this.db
      .select({ id: r.id, attempts: r.attempts })
      .from(r)
      .where(and(eq(r.status, 'pending'), gte(r.attempts, minAttempts)))
      .orderBy(asc(r.id))
      .limit(STUCK_LIST_LIMIT);
  }

  buildLeasedRows(ids: readonly number[]) {
    return this.db
      .select(dueColumns)
      .from(r)
      .innerJoin(t, eq(t.id, r.timelineResultId))
      .where(inArray(r.id, [...ids]))
      .orderBy(asc(r.id));
  }

  async deferUntil(
    ids: readonly number[],
    until: Date,
    attempts: number,
  ): Promise<void> {
    if (ids.length === 0) return;
    await this.buildDefer(ids, until, attempts);
  }

  async listStuck(minAttempts: number): Promise<StuckRelease[]> {
    return await this.buildStuck(minAttempts);
  }

  async claimDue(
    clock: AdminConfigClock,
    leaseMs: number,
    limit: number,
    options: ClaimOptions = {},
  ): Promise<DueRelease[]> {
    return await this.db.transaction(
      async (tx) =>
        await new DrizzleReleaseStore(tx).claimInTransaction(
          clock,
          leaseMs,
          limit,
          options,
        ),
      { isolationLevel: 'read committed' },
    );
  }

  /** The body of the claim, on the store built ON the transaction. */
  async claimInTransaction(
    clock: AdminConfigClock,
    leaseMs: number,
    limit: number,
    options: ClaimOptions = {},
  ): Promise<DueRelease[]> {
    // Read here, after the pool handed the connection over: the lease is measured from the transaction's own start.
    const now = clock();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    // The farthest a send in flight can have put a lease: anything beyond is a backoff.
    const beyond = options.ignoreBackoff
      ? new Date(now.getTime() + leaseMs + IN_FLIGHT_TOLERANCE_MS)
      : undefined;
    const { skipIds } = options;
    // ONE claim is ONE send batch: one phase year, no result id twice,
    // so the lease always outlasts the single send it covers (NFR-3).
    for (const { phaseYear } of await this.buildDueYears(
      now,
      beyond,
      skipIds,
    )) {
      const locked = await this.buildDueSelect(
        now,
        limit,
        phaseYear,
        beyond,
        skipIds,
      );
      const seen = new Set<number>();
      const ids = locked
        .filter((row) => !seen.has(row.resultId) && seen.add(row.resultId))
        .map((row) => row.id);
      // Every row of this year is held by another dispatcher: try the next year.
      if (ids.length === 0) continue;
      // The rows are locked by the read above, so the UPDATE matches every one of them: anything else is a defect, and rolling back beats sending rows that are not leased.
      const [header] = await this.buildClaimUpdate(
        ids,
        now,
        leaseUntil,
        beyond,
      );
      if (header.affectedRows !== ids.length) {
        throw new Error('release_claim_mismatch');
      }
      return (await this.buildLeasedRows(ids)).map((row) => ({
        ...row,
        leaseUntil,
      }));
    }
    return [];
  }

  buildList(status: ReleaseListStatus) {
    return this.db
      .select({
        id: r.id,
        timelineId: timelines.id,
        timelineName: timelines.name,
        resultCode: t.resultCode,
        outcome: r.outcome,
        status: r.status,
        attempts: r.attempts,
        reason: r.reason,
        createdAt: r.createdAt,
      })
      .from(r)
      .innerJoin(t, eq(t.id, r.timelineResultId))
      .innerJoin(timelines, eq(timelines.id, t.timelineId))
      .where(eq(r.status, status))
      .orderBy(asc(r.id))
      .limit(RELEASE_LIST_LIMIT);
  }

  async list(status: ReleaseListStatus): Promise<ReleaseListItem[]> {
    const rows = await this.buildList(status);
    return rows.map(({ timelineId, timelineName, ...row }) => ({
      ...row,
      timeline: { id: timelineId, name: timelineName },
    }));
  }
}

type ReleaseWriteDb = Pick<DrizzleDB, 'select' | 'update' | 'insert'>;

/** Drizzle adapter of `ReleaseWriteStore`, built ON a transaction by the unit of work. */
export class DrizzleReleaseWriteStore implements ReleaseWriteStore {
  constructor(private readonly db: ReleaseWriteDb) {}

  buildAssessmentLock(assessmentId: number) {
    return this.db
      .select({
        id: resultAssessments.id,
        finishedBy: resultAssessments.finishedBy,
      })
      .from(resultAssessments)
      .where(eq(resultAssessments.id, assessmentId))
      .limit(1)
      .for('update');
  }

  /** Who ended the row, read under the lock the statement above took (a plain read: no second lock). */
  buildEndedBySystem(assessmentId: number) {
    return this.db
      .select({ endedBySystem: resultAssessments.endedBySystem })
      .from(resultAssessments)
      .where(eq(resultAssessments.id, assessmentId))
      .limit(1);
  }

  async lockAssessment(
    assessmentId: number,
  ): Promise<LockedReleaseAssessment | undefined> {
    const [row] = await this.buildAssessmentLock(assessmentId);
    if (row === undefined) return undefined;
    const [ended] = await this.buildEndedBySystem(assessmentId);
    return { ...row, endedBySystem: ended?.endedBySystem ?? false };
  }

  /** The settle: ONE conditional UPDATE, so the database decides which dispatcher acknowledges the row. */
  buildSettle(settle: ReleaseSettle) {
    return this.db
      .update(r)
      .set({
        status: settle.status,
        reason: settle.reason,
        sentAt: settle.status === 'sent' ? settle.at : null,
      })
      .where(and(eq(r.id, settle.id), eq(r.status, 'pending')));
  }

  async settle(settle: ReleaseSettle): Promise<boolean> {
    const [header] = await this.buildSettle(settle);
    return header.affectedRows > 0;
  }

  // @akili-spec changes/reopen-step-one
  buildState(id: number) {
    return this.db
      .select({ status: r.status, reopenId: r.reopenId })
      .from(r)
      .where(eq(r.id, id))
      .limit(1);
  }

  buildSettleCancelled(id: number, reason: string | null, at: Date) {
    return this.db
      .update(r)
      .set({ status: 'sent', reason, sentAt: at, supersededAt: at })
      .where(and(eq(r.id, id), eq(r.status, 'cancelled')));
  }

  /** One INSERT; a duplicate (the reopen queued this re-lock for a release it cancelled while it was in flight, option A') changes nothing. */
  buildRelockInsert(relock: LateRelock) {
    return this.db
      .insert(assessmentRelocks)
      .values({
        reopenId: relock.reopenId,
        timelineResultId: relock.timelineResultId,
        resultId: relock.resultId,
        phaseYear: relock.phaseYear,
        status: relock.status,
        reason: relock.reason,
        createdAt: relock.at,
        answeredAt: relock.status === 'pending' ? null : relock.at,
      })
      .onDuplicateKeyUpdate({ set: { id: sql`${sql.identifier('id')}` } });
  }

  /** A `qaed` ack on a re-lock queued earlier and still `pending`: it is not locked again (DD-11). An answered one stays as it is. */
  buildRelockQaed(relock: LateRelock) {
    return this.db
      .update(assessmentRelocks)
      .set({
        status: 'not_taken',
        reason: relock.reason,
        answeredAt: relock.at,
      })
      .where(
        and(
          eq(assessmentRelocks.reopenId, relock.reopenId),
          eq(assessmentRelocks.timelineResultId, relock.timelineResultId),
          eq(assessmentRelocks.status, 'pending'),
        ),
      );
  }

  buildLastEndActor(assessmentId: number) {
    return this.db
      .select({ actorId: assessmentAuditEvents.actorId })
      .from(assessmentAuditEvents)
      .where(
        and(
          eq(assessmentAuditEvents.assessmentId, assessmentId),
          inArray(assessmentAuditEvents.action, [...END_AUDIT_ACTIONS]),
        ),
      )
      .orderBy(
        desc(assessmentAuditEvents.createdAt),
        desc(assessmentAuditEvents.id),
      )
      .limit(1);
  }

  buildClearSettled(reopenId: number) {
    return this.db
      .update(timelineReopens)
      .set({ settledCounts: null, settledAt: null })
      .where(eq(timelineReopens.id, reopenId));
  }

  async lastEndActor(
    assessmentId: number,
  ): Promise<{ actorId: number | null } | undefined> {
    const [row] = await this.buildLastEndActor(assessmentId);
    return row;
  }

  async readState(id: number): Promise<ReleaseRowState | undefined> {
    const [row] = await this.buildState(id);
    return row;
  }

  async settleCancelled(settle: {
    id: number;
    reason: string | null;
    at: Date;
  }): Promise<boolean> {
    const [header] = await this.buildSettleCancelled(
      settle.id,
      settle.reason,
      settle.at,
    );
    return header.affectedRows > 0;
  }

  async queueRelock(relock: LateRelock): Promise<void> {
    await this.buildRelockInsert(relock);
    if (relock.status === 'not_taken') await this.buildRelockQaed(relock);
  }

  async clearSettled(reopenId: number): Promise<void> {
    await this.buildClearSettled(reopenId);
  }
}
