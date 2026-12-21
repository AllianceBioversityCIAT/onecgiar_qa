// @akili-spec changes/reopen-step-one
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  min,
  or,
  sql,
} from 'drizzle-orm';
import type { AdminConfigClock } from '../admin-config/admin-config.clock.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { assessmentRelocks } from '../database/drizzle/schema/assessment-relocks.js';
import { assessmentReleases } from '../database/drizzle/schema/assessment-releases.js';
import {
  timelineReopens,
  type ReopenSettledCounts,
} from '../database/drizzle/schema/timeline-reopens.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { DUE_YEARS_MAX, IN_FLIGHT_TOLERANCE_MS } from './release.store.js';

// Ports of the re-lock outbox (reopen-step-one design 7 *RelockService*; FR-5,
// FR-6, NFR-3), the shape of `release.store.ts`. `RelockStore` runs on the pool
// (the claim opens its own transaction); `RelockWriteStore` is bound to the
// transaction of the assessment unit of work, so its locks live as long as it.

export const RELOCK_STORE = Symbol('RELOCK_STORE');

/**
 * What a claim is for. `intake`: the `pending` rows, one intake call. `check`:
 * the `taken` rows whose field-change check (FR-6) is not done, one details
 * call and no intake (a result Reporting answered is never asked again).
 */
export type RelockClaim = 'intake' | 'check';

/** A re-lock row the claim leased to this dispatcher, with the membership facts its call and its lock order need. */
export interface DueRelock {
  id: number;
  reopenId: number;
  timelineId: number;
  timelineResultId: number;
  resultId: number;
  resultCode: number;
  /** `timeline_results.snapshot_sk`, with the `SNAP#` prefix as the load wrote it. */
  snapshotSk: string;
  phaseYear: number;
  /** Counts this claim. */
  attempts: number;
  /** When this claim's lease ends: the send must finish before it. */
  leaseUntil: Date;
}

/** A reopen with no `pending` re-lock left and no settled counts yet. */
export interface UnsettledReopen {
  reopenId: number;
  timelineId: number;
}

/** The most reopens one settle pass reads. */
export const UNSETTLED_LIMIT = 100;

export interface RelockStore {
  /**
   * The claim, ONE transaction, ONE call: rows of ONE phase year, no result id
   * twice, at most `limit`, read `FOR UPDATE SKIP LOCKED`, then ONE conditional
   * UPDATE that leases them (`lease_until`, `attempts + 1`). Due: the right
   * status for `kind`, and a lease that is null or past. `clock` is read inside
   * the transaction, so a wait for the pool is not taken from the lease.
   * `leaseMs` is also the lease of a release send (`RELEASE_LEASE_MS`): an
   * `intake` claim skips a result whose reopen cancelled a release that send
   * may still be carrying to Reporting (FR-4 *Release in flight*).
   */
  claimDue(
    clock: AdminConfigClock,
    leaseMs: number,
    limit: number,
    kind: RelockClaim,
  ): Promise<DueRelock[]>;
  /** The back-off of rows whose call failed: `lease_until = until` where the row is still the claim's (`attempts` fences it). */
  deferUntil(
    ids: readonly number[],
    until: Date,
    attempts: number,
  ): Promise<void>;
  /**
   * Of the `pending` rows `ids`, the ones a re-lock no longer makes sense for
   * (S-1, DD-14): the membership ended again, or the result has a later `sent`
   * release. They become `superseded` with no intake; the ids come back.
   */
  supersedeStale(ids: readonly number[], at: Date): Promise<number[]>;
  /** The reopens with no settled counts and no `pending` re-lock, oldest first, at most `UNSETTLED_LIMIT`. */
  findUnsettled(): Promise<UnsettledReopen[]>;
  /** FR-6: whether the membership has a re-lock Reporting answered `taken` (ONE statement); the round-1 view reads it. */
  hasTakenRelock(timelineResultId: number): Promise<boolean>;
}

/** One answered re-lock (conditional on `pending`). */
export interface RelockSettle {
  id: number;
  status: 'taken' | 'not_taken';
  /** Reporting's reason, already cut to 32 characters; null for `taken`. */
  reason: string | null;
  /** `true`: nothing to look for (FR-6), `changes_checked_at` is set now. */
  changesChecked: boolean;
  at: Date;
}

/** The statements of one re-lock transaction, bound to it. */
export interface RelockWriteStore {
  /** One conditional UPDATE `WHERE id = ? AND status = 'pending'`, which also frees the lease; `false` when it matched nothing. */
  settle(settle: RelockSettle): Promise<boolean>;
  /** One UPDATE: `changes_checked_at` of the `taken` rows that still have none. */
  markChangesChecked(ids: readonly number[], at: Date): Promise<void>;
  /** The reopen row `FOR UPDATE`, after the timeline `FOR SHARE`: the order the late ack takes (forward pointer 2). `false` when it is gone. */
  lockReopen(reopenId: number): Promise<boolean>;
  /**
   * Under that lock: when the reopen has no `pending` re-lock, one conditional
   * UPDATE writes `settled_counts` and `settled_at` (only while `settled_at` is
   * NULL) and the counts come back; otherwise `undefined`.
   */
  settleReopen(
    reopenId: number,
    at: Date,
  ): Promise<ReopenSettledCounts | undefined>;
  /** One statement, ON the transaction: whether the membership has a re-lock Reporting answered `taken` (round-1 Finish reads it under the lock). */
  hasTakenRelock(timelineResultId: number): Promise<boolean>;
}

// ---- Drizzle adapters --------------------------------------------------------

const r = assessmentRelocks;
const t = timelineResults;

/** Due: the status of the claim, and no lease or one that has passed. */
const dueCondition = (now: Date, kind: RelockClaim) =>
  and(
    kind === 'intake'
      ? eq(r.status, 'pending')
      : and(eq(r.status, 'taken'), isNull(r.changesCheckedAt)),
    or(isNull(r.leaseUntil), lt(r.leaseUntil, now)),
  );

/** An `intake` waits while a release of its reopen and result, cancelled in flight, may still reach Reporting: a `cancelled` row with a lease in (now, horizon]. A send ends before its lease does, so the intake goes after that release. A lease beyond the horizon is a back-off: its send has ended. */
const noReleaseInFlight = (now: Date, horizon: Date) =>
  sql`not exists (select 1 from ${assessmentReleases} where ${and(
    eq(assessmentReleases.timelineResultId, r.timelineResultId),
    eq(assessmentReleases.reopenId, r.reopenId),
    eq(assessmentReleases.status, 'cancelled'),
    gt(assessmentReleases.leaseUntil, now),
    lte(assessmentReleases.leaseUntil, horizon),
  )})`;

/** What the due reads check; the lease UPDATE targets the ids they locked, so only the reads carry the release condition. */
const readCondition = (now: Date, kind: RelockClaim, horizon: Date) =>
  and(
    dueCondition(now, kind),
    kind === 'intake' ? noReleaseInFlight(now, horizon) : undefined,
  );

type RelockDb = Pick<DrizzleDB, 'select' | 'update' | 'transaction'>;

/** Drizzle adapter of `RelockStore`, on the pool. The `build*` methods are public so a spec can read each statement's SQL. */
@Injectable()
export class DrizzleRelockStore implements RelockStore {
  constructor(@Inject(DRIZZLE) private readonly db: RelockDb) {}

  buildDueYears(now: Date, kind: RelockClaim, horizon: Date) {
    return this.db
      .select({ phaseYear: r.phaseYear })
      .from(r)
      .where(readCondition(now, kind, horizon))
      .groupBy(r.phaseYear)
      .orderBy(asc(min(r.id)))
      .limit(DUE_YEARS_MAX);
  }

  buildDueSelect(
    now: Date,
    kind: RelockClaim,
    phaseYear: number,
    limit: number,
    horizon: Date,
  ) {
    return this.db
      .select({ id: r.id, resultId: r.resultId })
      .from(r)
      .where(and(readCondition(now, kind, horizon), eq(r.phaseYear, phaseYear)))
      .orderBy(asc(r.id))
      .limit(limit)
      .for('update', { skipLocked: true });
  }

  buildClaimUpdate(
    ids: readonly number[],
    now: Date,
    kind: RelockClaim,
    leaseUntil: Date,
  ) {
    return this.db
      .update(r)
      .set({
        leaseUntil,
        // `attempts` is a tinyint: the count stops at 255 instead of failing the claim.
        attempts: sql`least(${r.attempts} + 1, 255)`,
      })
      .where(and(inArray(r.id, [...ids]), dueCondition(now, kind)));
  }

  buildLeasedRows(ids: readonly number[]) {
    return this.db
      .select({
        id: r.id,
        reopenId: r.reopenId,
        timelineId: t.timelineId,
        timelineResultId: r.timelineResultId,
        resultId: r.resultId,
        resultCode: t.resultCode,
        snapshotSk: t.snapshotSk,
        phaseYear: r.phaseYear,
        attempts: r.attempts,
      })
      .from(r)
      .innerJoin(t, eq(t.id, r.timelineResultId))
      .where(inArray(r.id, [...ids]))
      .orderBy(asc(r.id));
  }

  async claimDue(
    clock: AdminConfigClock,
    leaseMs: number,
    limit: number,
    kind: RelockClaim,
  ): Promise<DueRelock[]> {
    return await this.db.transaction(
      async (tx) =>
        await new DrizzleRelockStore(tx).claimInTransaction(
          clock,
          leaseMs,
          limit,
          kind,
        ),
      { isolationLevel: 'read committed' },
    );
  }

  /** The body of the claim, on the store built ON the transaction. */
  async claimInTransaction(
    clock: AdminConfigClock,
    leaseMs: number,
    limit: number,
    kind: RelockClaim,
  ): Promise<DueRelock[]> {
    // Read here, after the pool handed the connection over: the lease is measured from the transaction's own start.
    const now = clock();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    // The farthest a release send in flight can have put its lease (the release store's line).
    const horizon = new Date(now.getTime() + leaseMs + IN_FLIGHT_TOLERANCE_MS);
    for (const { phaseYear } of await this.buildDueYears(now, kind, horizon)) {
      const locked = await this.buildDueSelect(
        now,
        kind,
        phaseYear,
        limit,
        horizon,
      );
      const seen = new Set<number>();
      const ids = locked
        .filter((row) => !seen.has(row.resultId) && seen.add(row.resultId))
        .map((row) => row.id);
      // Every row of this year is held by another dispatcher: try the next year.
      if (ids.length === 0) continue;
      const [header] = await this.buildClaimUpdate(ids, now, kind, leaseUntil);
      // The rows are locked by the read above: a short update is a defect, and rolling back beats sending rows that are not leased.
      if (header.affectedRows !== ids.length) {
        throw new Error('relock_claim_mismatch');
      }
      return (await this.buildLeasedRows(ids)).map((row) => ({
        ...row,
        leaseUntil,
      }));
    }
    return [];
  }

  buildDefer(ids: readonly number[], until: Date, attempts: number) {
    return this.db
      .update(r)
      .set({ leaseUntil: until })
      .where(
        and(
          inArray(r.id, [...ids]),
          inArray(r.status, ['pending', 'taken']),
          eq(r.attempts, attempts),
        ),
      );
  }

  async deferUntil(
    ids: readonly number[],
    until: Date,
    attempts: number,
  ): Promise<void> {
    if (ids.length === 0) return;
    await this.buildDefer(ids, until, attempts);
  }

  /** The `pending` rows of `ids` whose membership ended again, or whose result has a later `sent` release that no reopen superseded. */
  buildStale(ids: readonly number[]) {
    const laterRelease = sql`exists (select 1 from ${assessmentReleases} where ${assessmentReleases.timelineResultId} = ${r.timelineResultId} and ${assessmentReleases.status} = 'sent' and ${assessmentReleases.supersededAt} is null)`;
    return this.db
      .select({ id: r.id })
      .from(r)
      .innerJoin(t, eq(t.id, r.timelineResultId))
      .where(
        and(
          inArray(r.id, [...ids]),
          eq(r.status, 'pending'),
          or(sql`${t.endedAt} is not null`, laterRelease),
        ),
      )
      .orderBy(asc(r.id));
  }

  buildSupersede(ids: readonly number[], at: Date) {
    return this.db
      .update(r)
      .set({ status: 'superseded', answeredAt: at, leaseUntil: null })
      .where(and(inArray(r.id, [...ids]), eq(r.status, 'pending')));
  }

  async supersedeStale(ids: readonly number[], at: Date): Promise<number[]> {
    if (ids.length === 0) return [];
    const stale = (await this.buildStale(ids)).map((row) => row.id);
    if (stale.length === 0) return [];
    await this.buildSupersede(stale, at);
    return stale;
  }

  buildUnsettled() {
    return this.db
      .select({
        reopenId: timelineReopens.id,
        timelineId: timelineReopens.timelineId,
      })
      .from(timelineReopens)
      .where(
        and(
          isNull(timelineReopens.settledAt),
          sql`not exists (select 1 from ${r} where ${r.reopenId} = ${timelineReopens.id} and ${r.status} = 'pending')`,
        ),
      )
      .orderBy(asc(timelineReopens.id))
      .limit(UNSETTLED_LIMIT);
  }

  async findUnsettled(): Promise<UnsettledReopen[]> {
    return await this.buildUnsettled();
  }

  buildHasTaken(timelineResultId: number) {
    return takenRelockQuery(this.db, timelineResultId);
  }

  async hasTakenRelock(timelineResultId: number): Promise<boolean> {
    return (await this.buildHasTaken(timelineResultId)).length > 0;
  }
}

/** The FR-6 read, shared by the pool store and the transaction-bound one so both answer from the same statement. */
function takenRelockQuery(
  db: Pick<DrizzleDB, 'select'>,
  timelineResultId: number,
) {
  return db
    .select({ one: sql<number>`1` })
    .from(r)
    .where(and(eq(r.timelineResultId, timelineResultId), eq(r.status, 'taken')))
    .limit(1);
}

type RelockWriteDb = Pick<DrizzleDB, 'select' | 'update'>;

/** Drizzle adapter of `RelockWriteStore`, built ON a transaction by the unit of work. */
export class DrizzleRelockWriteStore implements RelockWriteStore {
  constructor(private readonly db: RelockWriteDb) {}

  buildHasTaken(timelineResultId: number) {
    return takenRelockQuery(this.db, timelineResultId);
  }

  async hasTakenRelock(timelineResultId: number): Promise<boolean> {
    return (await this.buildHasTaken(timelineResultId)).length > 0;
  }

  buildSettle(settle: RelockSettle) {
    return this.db
      .update(r)
      .set({
        status: settle.status,
        reason: settle.reason,
        answeredAt: settle.at,
        changesCheckedAt: settle.changesChecked ? settle.at : null,
        // A `taken` row that still needs its check is due at once; the claim of the next round takes it.
        leaseUntil: null,
      })
      .where(and(eq(r.id, settle.id), eq(r.status, 'pending')));
  }

  async settle(settle: RelockSettle): Promise<boolean> {
    const [header] = await this.buildSettle(settle);
    return header.affectedRows > 0;
  }

  buildMarkChecked(ids: readonly number[], at: Date) {
    return this.db
      .update(r)
      .set({ changesCheckedAt: at })
      .where(
        and(
          inArray(r.id, [...ids]),
          eq(r.status, 'taken'),
          isNull(r.changesCheckedAt),
        ),
      );
  }

  async markChangesChecked(ids: readonly number[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await this.buildMarkChecked(ids, at);
  }

  buildReopenLock(reopenId: number) {
    return this.db
      .select({ id: timelineReopens.id })
      .from(timelineReopens)
      .where(eq(timelineReopens.id, reopenId))
      .limit(1)
      .for('update');
  }

  async lockReopen(reopenId: number): Promise<boolean> {
    return (await this.buildReopenLock(reopenId)).length > 0;
  }

  buildStatusCounts(reopenId: number) {
    return this.db
      .select({ status: r.status, total: sql<number>`count(*)` })
      .from(r)
      .where(eq(r.reopenId, reopenId))
      .groupBy(r.status);
  }

  buildSettleReopen(reopenId: number, counts: ReopenSettledCounts, at: Date) {
    return this.db
      .update(timelineReopens)
      .set({ settledCounts: counts, settledAt: at })
      .where(
        and(
          eq(timelineReopens.id, reopenId),
          isNull(timelineReopens.settledAt),
        ),
      );
  }

  async settleReopen(
    reopenId: number,
    at: Date,
  ): Promise<ReopenSettledCounts | undefined> {
    const byStatus = new Map(
      (await this.buildStatusCounts(reopenId)).map((row) => [
        row.status,
        Number(row.total),
      ]),
    );
    if ((byStatus.get('pending') ?? 0) > 0) return undefined;
    const counts: ReopenSettledCounts = {
      relocked: byStatus.get('taken') ?? 0,
      notRelocked: byStatus.get('not_taken') ?? 0,
      relockSuperseded: byStatus.get('superseded') ?? 0,
    };
    const [header] = await this.buildSettleReopen(reopenId, counts, at);
    return header.affectedRows > 0 ? counts : undefined;
  }
}
