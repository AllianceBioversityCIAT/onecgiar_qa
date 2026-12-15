// @akili-spec changes/reopen-step-one
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { DrizzleTimelineLoads } from '../admin-config/timelines/timeline-loads.js';
import type { StoredTimelineStep } from '../admin-config/timelines/timeline-rules.js';
import {
  DrizzleIdempotencyStore,
  IDEMPOTENCY_CLOCK,
  type IdempotencyClock,
  type IdempotencyStore,
} from '../common/idempotency/idempotency.store.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { assessmentAuditEvents } from '../database/drizzle/schema/assessment-audit-events.js';
import { assessmentComments } from '../database/drizzle/schema/assessment-comments.js';
import { spCommentResponses } from '../database/drizzle/schema/sp-comment-responses.js';
import { assessmentRelocks } from '../database/drizzle/schema/assessment-relocks.js';
import { assessmentReleases } from '../database/drizzle/schema/assessment-releases.js';
import type { CycleStatus } from '../database/drizzle/schema/cycles.js';
import { cycles } from '../database/drizzle/schema/cycles.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import type { ResultAssessmentStatus } from '../database/drizzle/schema/result-assessments.js';
import { timelineAuditEvents } from '../database/drizzle/schema/timeline-audit-events.js';
import type { TimelineAuditChanges } from '../database/drizzle/schema/timeline-audit-events.js';
import { timelineLoads } from '../database/drizzle/schema/timeline-loads.js';
import { timelineReopens } from '../database/drizzle/schema/timeline-reopens.js';
import type {
  ReopenCounts,
  ReopenSettledCounts,
} from '../database/drizzle/schema/timeline-reopens.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import type { TimelineResultEndReason } from '../database/drizzle/schema/timeline-results.js';
import { timelineStepJobs } from '../database/drizzle/schema/timeline-step-jobs.js';
import { timelineSteps } from '../database/drizzle/schema/timeline-steps.js';
import { timelines } from '../database/drizzle/schema/timelines.js';
import { DEADLOCK_ATTEMPTS, isDeadlock } from './assessment.unit-of-work.js';

export const STEP_REOPEN_STORE = Symbol('STEP_REOPEN_STORE');
export const STEP_REOPEN_UNIT_OF_WORK = Symbol('STEP_REOPEN_UNIT_OF_WORK');

/** The step a reopen reopens: the `assessors` step at position 1 (design 7). */
export const REOPEN_STEP_POSITION = 1;

/** Rows per statement of the batched writes (design 7, `StepReopenService.reopen` step 6). */
export const REOPEN_BATCH_SIZE = 200;

/** The timeline row a reopen reads and locks. */
export interface ReopenTimelineHead {
  id: number;
  cycleId: number;
  version: number;
}

/**
 * One round-1 membership that may be a close end, as the selection read it
 * (design 7 *Selection*): the facts `classifyCandidate` judges and the rows the
 * writes need. Only memberships with a not-finished mark, a system end or an
 * Admin end are read; the Rome-minute comparison runs in code (P-16).
 */
export interface ReopenMembershipRow {
  membershipId: number;
  cycleId: number;
  resultCode: number;
  resultId: number;
  phaseYear: number;
  /** `ended_at` is set: the release was acknowledged and ended the membership. */
  ended: boolean;
  endReason: TimelineResultEndReason | null;
  /** `round_one_unfinished_at`. */
  roundOneUnfinishedAt: Date | null;
  /** `moved_to_step_two_at`: moved early to step 2, so the reopen excludes it (P-24). */
  movedToStepTwoAt: Date | null;
  /** The step-1 assessment; `null` when nobody ever opened the result. */
  assessment: {
    id: number;
    status: ResultAssessmentStatus;
    finishedAt: Date | null;
    endedBySystem: boolean;
    finishedAsAdmin: boolean;
  } | null;
  /** The LIVE release of the assessment (not `cancelled`, not superseded); `null` when none. */
  release: ReopenRelease | null;
}

/** What the reopen decides a release by (FR-4, design 7). */
export interface ReopenRelease {
  status: 'pending' | 'sent' | 'refused';
  outcome: 'qaed' | 'not_qaed';
  /** Claims so far: a `pending` release with some may have reached Reporting (design 7, option A'). */
  attempts: number;
}

/** The reads of a reopen: the preview runs them on the pool, the reopen on its transaction. */
export interface StepReopenReads {
  /** The timeline row, with no lock; `undefined` when it does not exist. */
  findTimelineHead(timelineId: number): Promise<ReopenTimelineHead | undefined>;
  /** The steps of the timeline by position. */
  findSteps(timelineId: number): Promise<StoredTimelineStep[]>;
  /** Whether the timeline has a load (the hold of `viewTimeline`). */
  hasLoad(timelineId: number): Promise<boolean>;
  /**
   * Whether round 2 started for the timeline (P-20): a round-2 load that did
   * not fail, a membership entered in round 2, or a round-1 membership the
   * round-2 carry ended `not_finished`.
   */
  hasRoundTwo(timelineId: number): Promise<boolean>;
  /**
   * Whether a science program has responded on the timeline (P-25): EXISTS an
   * `sp_comment_responses` row whose comment's assessment belongs to a
   * membership of the timeline, in any step or round, a deleted comment included.
   */
  hasProgramResponses(timelineId: number): Promise<boolean>;
  /** The round-1 memberships that may be close ends, in id order. */
  findCandidates(timelineId: number): Promise<ReopenMembershipRow[]>;
  /**
   * Of `resultCodes`, those with an ACTIVE membership in the cycle outside this
   * timeline: what the guarded un-end would find (the preview's count only).
   */
  findActiveElsewhere(
    cycleId: number,
    timelineId: number,
    resultCodes: readonly number[],
  ): Promise<Set<number>>;
}

/** A reopen as recorded: what the replay of a keyed request answers from. */
export interface RecordedReopen {
  id: number;
  timelineId: number;
  counts: ReopenCounts;
}

/** The latest reopen of a timeline with the facts of its summary (FR-8, design 6). */
export interface LatestReopen {
  id: number;
  createdAt: Date;
  counts: ReopenCounts;
  settledCounts: ReopenSettledCounts | null;
  /** A step-1 `close` marker was written after the reopen: the summary stops (FR-8). */
  closedSince: boolean;
  pendingRelocks: number;
  /** Ids and reason codes only (NFR-5). */
  notRelocked: Array<{ resultCode: number; reason: string | null }>;
}

/** The pool-bound reads of the reopen preview and of the summary. */
export interface StepReopenStore extends StepReopenReads {
  /** One reopen by id; `undefined` when there is none. */
  findReopen(reopenId: number): Promise<RecordedReopen | undefined>;
  /** The latest reopen of the timeline; `undefined` when it was never reopened. */
  findLatestReopen(timelineId: number): Promise<LatestReopen | undefined>;
}

/** What the reopen records of itself (`timeline_reopens`). */
export interface NewReopen {
  timelineId: number;
  actorId: number;
  oldClosesAt: RomeMinute;
  newClosesAt: RomeMinute;
  oldStep2OpensAt: RomeMinute;
  newStep2OpensAt: RomeMinute;
  counts: ReopenCounts;
  requestId: string | null;
  at: Date;
}

/** One assessment audit row of a result moved back (FR-8): NULL field keys. */
export interface ReopenAuditRow {
  assessmentId: number;
  actorId: number;
  requestId: string | null;
  at: Date;
}

/** One re-lock row queued for a `sent` `not_qaed` release (FR-5). */
export interface NewRelock {
  reopenId: number;
  timelineResultId: number;
  resultId: number;
  phaseYear: number;
  at: Date;
}

/** The membership the guarded un-end targets. */
export interface UnendTarget {
  membershipId: number;
  cycleId: number;
  resultCode: number;
}

/**
 * The writes of one reopen transaction (design 5 *Rows written*, 7). Every
 * method is bound to the transaction, and the batch methods take at most
 * `REOPEN_BATCH_SIZE` ids.
 */
export interface StepReopenWriteStore extends StepReopenReads {
  /** The cycle row `FOR SHARE`; `undefined` when it is gone. */
  lockCycleShared(cycleId: number): Promise<CycleStatus | undefined>;
  /** The timeline row `FOR UPDATE`; `undefined` when it is gone. */
  lockTimeline(timelineId: number): Promise<ReopenTimelineHead | undefined>;
  /** The step-1 assessment rows `FOR UPDATE`, in id order (the one order every transaction takes them). */
  lockAssessments(assessmentIds: readonly number[]): Promise<void>;
  /** The LIVE releases of those assessments `FOR UPDATE`, by assessment id: a release claim takes neither the timeline nor the assessment lock, so the reopen decides from this read, not the candidate one (design 7, option A'). */
  lockReleases(
    assessmentIds: readonly number[],
  ): Promise<Map<number, ReopenRelease>>;
  /**
   * The new dates: the conditional timeline update that raises the version
   * (`false` when the version moved), step 1's close and, when given, step 2's
   * opening.
   */
  updateDates(change: {
    timelineId: number;
    expectedVersion: number;
    closesAt: RomeMinute;
    step2Position: number | null;
    step2OpensAt: RomeMinute | null;
    at: Date;
    actorId: number;
  }): Promise<boolean>;
  /** Inserts the `timeline_reopens` row; the releases and re-locks reference it. */
  insertReopen(reopen: NewReopen): Promise<number>;
  /** Sets the final `counts` of the reopen row. */
  setReopenCounts(reopenId: number, counts: ReopenCounts): Promise<void>;
  /**
   * The guarded un-end (DD-12): one conditional UPDATE that clears the end, the
   * Reporting state and the not-finished mark, only while the membership is
   * ended `returned` and no other membership of the cycle holds its active key.
   * `moved` when it matched, `active_elsewhere` on 0 rows or on the duplicate
   * key a concurrent load raised. It never fails on a collision.
   */
  unendMembership(target: UnendTarget): Promise<'moved' | 'active_elsewhere'>;
  /** Clears the not-finished mark and the unreviewed keys of memberships that are not ended. */
  clearUnfinished(membershipIds: readonly number[]): Promise<void>;
  /** Step-1 assessments back to `pending` with every column of the CHECK reset (P-5). */
  resetAssessments(assessmentIds: readonly number[]): Promise<void>;
  /** Hides the comments of those assessments again: `visible_to_program_at = NULL` (DD-10). */
  hideComments(assessmentIds: readonly number[]): Promise<void>;
  /** `pending` and `refused` live releases of those assessments become `cancelled` with the reopen id (FR-4). */
  cancelReleases(
    assessmentIds: readonly number[],
    reopenId: number,
  ): Promise<void>;
  /** `sent` `not_qaed` live releases get `superseded_at` and the reopen id (FR-7). */
  supersedeReleases(
    assessmentIds: readonly number[],
    reopenId: number,
    at: Date,
  ): Promise<void>;
  /** Queues the re-lock rows. */
  insertRelocks(rows: readonly NewRelock[]): Promise<void>;
  /** One assessment audit row per result moved back. */
  insertAudits(rows: readonly ReopenAuditRow[]): Promise<void>;
  /** The timeline audit row of the reopen. */
  insertTimelineAudit(event: {
    timelineId: number;
    actorId: number;
    changes: TimelineAuditChanges;
    requestId: string | null;
    at: Date;
  }): Promise<void>;
  /** Deletes the step-1 `close` marker (FR-7); the `reminder` marker stays (Q-6). */
  deleteCloseMarker(timelineId: number): Promise<void>;
}

/** The stores of one reopen transaction. */
export interface StepReopenRepositories {
  reopen: StepReopenWriteStore;
  /** The exactly-once fence of a keyed request, bound to THIS transaction (P-19). */
  idempotency: Pick<IdempotencyStore, 'markExecuted'>;
}

/** Runs `work` in one database transaction: it commits when `work` resolves, rolls back when it throws. */
export interface StepReopenUnitOfWork {
  run<T>(
    work: (repositories: StepReopenRepositories) => Promise<T>,
  ): Promise<T>;
}

const t = timelineResults;
const a = resultAssessments;
const r = assessmentReleases;

type StepReopenWriteDb = Pick<
  DrizzleDB,
  'select' | 'insert' | 'update' | 'delete'
>;

/** A Rome minute as the `Date` the `datetime` columns of `timeline_reopens` read and write (the process zone, P-16). */
const toDate = (minute: RomeMinute): Date => new Date(`${minute}:00`);

/** Drizzle adapter of the reopen reads. The `build*` methods are public so a spec can read each statement's SQL. */
@Injectable()
export class DrizzleStepReopenStore implements StepReopenStore {
  constructor(
    @Inject(DRIZZLE) protected readonly db: StepReopenWriteDb,
    @Inject(ADMIN_CONFIG_CLOCK) protected readonly clock: AdminConfigClock,
  ) {}

  async findTimelineHead(
    timelineId: number,
  ): Promise<ReopenTimelineHead | undefined> {
    const [row] = await this.db
      .select({
        id: timelines.id,
        cycleId: timelines.cycleId,
        version: timelines.version,
      })
      .from(timelines)
      .where(eq(timelines.id, timelineId))
      .limit(1);
    return row;
  }

  buildSteps(timelineId: number) {
    return this.db
      .select({
        position: timelineSteps.position,
        name: timelineSteps.name,
        audience: timelineSteps.audience,
        opensAt: timelineSteps.opensAt,
        closesAt: timelineSteps.closesAt,
      })
      .from(timelineSteps)
      .where(eq(timelineSteps.timelineId, timelineId))
      .orderBy(asc(timelineSteps.position));
  }

  async findSteps(timelineId: number): Promise<StoredTimelineStep[]> {
    return await this.buildSteps(timelineId);
  }

  async hasLoad(timelineId: number): Promise<boolean> {
    const loads = new DrizzleTimelineLoads(this.db, this.clock);
    return (await loads.withLoad([timelineId])).has(timelineId);
  }

  buildRoundTwoLoad(timelineId: number) {
    return this.db
      .select({ one: sql<number>`1` })
      .from(timelineLoads)
      .where(
        and(
          eq(timelineLoads.timelineId, timelineId),
          gt(timelineLoads.round, 1),
          ne(timelineLoads.status, 'failed'),
        ),
      )
      .limit(1);
  }

  /** A membership entered in round 2, or a round-1 one the round-2 carry ended `not_finished` (P-20). */
  buildRoundTwoMembership(timelineId: number) {
    return this.db
      .select({ one: sql<number>`1` })
      .from(t)
      .where(
        and(
          eq(t.timelineId, timelineId),
          or(gt(t.entryRound, 1), eq(t.endReason, 'not_finished')),
        ),
      )
      .limit(1);
  }

  async hasRoundTwo(timelineId: number): Promise<boolean> {
    if ((await this.buildRoundTwoLoad(timelineId)).length > 0) return true;
    return (await this.buildRoundTwoMembership(timelineId)).length > 0;
  }

  /** A response row whose comment hangs, through its assessment, from a membership of the timeline (P-25). */
  buildProgramResponses(timelineId: number) {
    return this.db
      .select({ one: sql<number>`1` })
      .from(spCommentResponses)
      .innerJoin(
        assessmentComments,
        eq(spCommentResponses.commentId, assessmentComments.id),
      )
      .innerJoin(a, eq(assessmentComments.assessmentId, a.id))
      .innerJoin(t, eq(a.timelineResultId, t.id))
      .where(eq(t.timelineId, timelineId))
      .limit(1);
  }

  async hasProgramResponses(timelineId: number): Promise<boolean> {
    return (await this.buildProgramResponses(timelineId)).length > 0;
  }

  /**
   * The round-1 memberships with a not-finished mark, or with a step-1
   * assessment that the system ended or an Admin ended. The live release is the
   * one `live_key` keeps: not `cancelled`, not superseded (DD-7).
   */
  buildCandidates(timelineId: number) {
    return this.db
      .select({
        membershipId: t.id,
        cycleId: t.cycleId,
        resultCode: t.resultCode,
        resultId: t.resultId,
        phaseYear: t.phaseYear,
        endedAt: t.endedAt,
        endReason: t.endReason,
        unfinishedAt: t.roundOneUnfinishedAt,
        movedToStepTwoAt: t.movedToStepTwoAt,
        assessmentId: a.id,
        assessmentStatus: a.status,
        finishedAt: a.finishedAt,
        endedBySystem: a.endedBySystem,
        finishedAsAdmin: a.finishedAsAdmin,
        releaseStatus: r.status,
        releaseOutcome: r.outcome,
        releaseAttempts: r.attempts,
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, REOPEN_STEP_POSITION),
        ),
      )
      .leftJoin(
        r,
        and(
          eq(r.assessmentId, a.id),
          isNull(r.supersededAt),
          ne(r.status, 'cancelled'),
        ),
      )
      .where(
        and(
          eq(t.timelineId, timelineId),
          eq(t.entryRound, 1),
          or(
            isNotNull(t.roundOneUnfinishedAt),
            and(
              inArray(a.status, ['quality_assessed', 'returned']),
              or(eq(a.endedBySystem, true), eq(a.finishedAsAdmin, true)),
            ),
          ),
        ),
      )
      .orderBy(asc(t.id));
  }

  async findCandidates(timelineId: number): Promise<ReopenMembershipRow[]> {
    const rows = await this.buildCandidates(timelineId);
    return rows.map((row) => ({
      membershipId: row.membershipId,
      cycleId: row.cycleId,
      resultCode: row.resultCode,
      resultId: row.resultId,
      phaseYear: row.phaseYear,
      ended: row.endedAt !== null,
      endReason: row.endReason,
      roundOneUnfinishedAt: row.unfinishedAt,
      movedToStepTwoAt: row.movedToStepTwoAt,
      assessment:
        row.assessmentId === null ||
        row.assessmentStatus === null ||
        row.endedBySystem === null ||
        row.finishedAsAdmin === null
          ? null
          : {
              id: row.assessmentId,
              status: row.assessmentStatus,
              finishedAt: row.finishedAt,
              endedBySystem: row.endedBySystem,
              finishedAsAdmin: row.finishedAsAdmin,
            },
      release:
        row.releaseStatus === null ||
        row.releaseOutcome === null ||
        row.releaseStatus === 'cancelled'
          ? null
          : {
              status: row.releaseStatus,
              outcome: row.releaseOutcome,
              attempts: row.releaseAttempts ?? 0,
            },
    }));
  }

  buildActiveElsewhere(
    cycleId: number,
    timelineId: number,
    resultCodes: readonly number[],
  ) {
    return this.db
      .select({ resultCode: t.resultCode })
      .from(t)
      .where(
        and(
          eq(t.cycleId, cycleId),
          ne(t.timelineId, timelineId),
          isNull(t.endedAt),
          inArray(t.resultCode, [...resultCodes]),
        ),
      );
  }

  async findActiveElsewhere(
    cycleId: number,
    timelineId: number,
    resultCodes: readonly number[],
  ): Promise<Set<number>> {
    const found = new Set<number>();
    for (let from = 0; from < resultCodes.length; from += REOPEN_BATCH_SIZE) {
      const batch = resultCodes.slice(from, from + REOPEN_BATCH_SIZE);
      for (const row of await this.buildActiveElsewhere(
        cycleId,
        timelineId,
        batch,
      )) {
        found.add(row.resultCode);
      }
    }
    return found;
  }

  async findReopen(reopenId: number): Promise<RecordedReopen | undefined> {
    const [row] = await this.db
      .select({
        id: timelineReopens.id,
        timelineId: timelineReopens.timelineId,
        counts: timelineReopens.counts,
      })
      .from(timelineReopens)
      .where(eq(timelineReopens.id, reopenId))
      .limit(1);
    return row;
  }

  async findLatestReopen(
    timelineId: number,
  ): Promise<LatestReopen | undefined> {
    const [reopen] = await this.db
      .select()
      .from(timelineReopens)
      .where(eq(timelineReopens.timelineId, timelineId))
      .orderBy(desc(timelineReopens.id))
      .limit(1);
    if (reopen === undefined) return undefined;
    // The close records its marker only while step 1 is closed (design 6): a marker after the reopen means step 1 closed again.
    const [marker] = await this.db
      .select({ doneAt: timelineStepJobs.doneAt })
      .from(timelineStepJobs)
      .where(
        and(
          eq(timelineStepJobs.timelineId, timelineId),
          eq(timelineStepJobs.stepPosition, REOPEN_STEP_POSITION),
          eq(timelineStepJobs.job, 'close'),
        ),
      )
      .limit(1);
    const relocks = await this.db
      .select({
        status: assessmentRelocks.status,
        reason: assessmentRelocks.reason,
        resultCode: t.resultCode,
      })
      .from(assessmentRelocks)
      .innerJoin(t, eq(t.id, assessmentRelocks.timelineResultId))
      .where(eq(assessmentRelocks.reopenId, reopen.id))
      .orderBy(asc(assessmentRelocks.id));
    return {
      id: reopen.id,
      createdAt: reopen.createdAt,
      counts: reopen.counts,
      settledCounts: reopen.settledCounts ?? null,
      closedSince:
        marker !== undefined &&
        marker.doneAt.getTime() > reopen.createdAt.getTime(),
      pendingRelocks: relocks.filter((row) => row.status === 'pending').length,
      notRelocked: relocks
        .filter((row) => row.status === 'not_taken')
        .map((row) => ({ resultCode: row.resultCode, reason: row.reason })),
    };
  }
}

/** The columns of `timeline_results` the guarded un-end names inside its derived table (unqualified: they belong to the inner scope). */
const col = (name: string) => sql.identifier(name);

/** Drizzle adapter of `StepReopenWriteStore`, built ON a transaction by `DrizzleStepReopenUnitOfWork`. */
export class DrizzleStepReopenWriteStore
  extends DrizzleStepReopenStore
  implements StepReopenWriteStore
{
  buildCycleLock(cycleId: number) {
    return this.db
      .select({ status: cycles.status })
      .from(cycles)
      .where(eq(cycles.id, cycleId))
      .limit(1)
      .for('share');
  }

  async lockCycleShared(cycleId: number): Promise<CycleStatus | undefined> {
    const [row] = await this.buildCycleLock(cycleId);
    return row?.status;
  }

  buildTimelineLock(timelineId: number) {
    return this.db
      .select({
        id: timelines.id,
        cycleId: timelines.cycleId,
        version: timelines.version,
      })
      .from(timelines)
      .where(eq(timelines.id, timelineId))
      .limit(1)
      .for('update');
  }

  async lockTimeline(
    timelineId: number,
  ): Promise<ReopenTimelineHead | undefined> {
    const [row] = await this.buildTimelineLock(timelineId);
    return row;
  }

  buildAssessmentLock(assessmentIds: readonly number[]) {
    return this.db
      .select({ id: a.id })
      .from(a)
      .where(inArray(a.id, [...assessmentIds]))
      .orderBy(asc(a.id))
      .for('update');
  }

  async lockAssessments(assessmentIds: readonly number[]): Promise<void> {
    if (assessmentIds.length === 0) return;
    await this.buildAssessmentLock(assessmentIds);
  }

  buildReleaseLock(assessmentIds: readonly number[]) {
    return this.db
      .select({
        assessmentId: r.assessmentId,
        status: r.status,
        outcome: r.outcome,
        attempts: r.attempts,
      })
      .from(r)
      .where(
        and(
          inArray(r.assessmentId, [...assessmentIds]),
          isNull(r.supersededAt),
          ne(r.status, 'cancelled'),
        ),
      )
      .orderBy(asc(r.id))
      .for('update');
  }

  async lockReleases(
    assessmentIds: readonly number[],
  ): Promise<Map<number, ReopenRelease>> {
    if (assessmentIds.length === 0) return new Map();
    const rows = await this.buildReleaseLock(assessmentIds);
    // The statement leaves out `cancelled` rows, so each status fits `ReopenRelease`.
    return new Map(
      rows.map(({ assessmentId, ...row }) => [
        assessmentId,
        row as ReopenRelease,
      ]),
    );
  }

  async updateDates(change: {
    timelineId: number;
    expectedVersion: number;
    closesAt: RomeMinute;
    step2Position: number | null;
    step2OpensAt: RomeMinute | null;
    at: Date;
    actorId: number;
  }): Promise<boolean> {
    const [header] = await this.db
      .update(timelines)
      .set({
        version: sql`${timelines.version} + 1`,
        updatedAt: change.at,
        updatedBy: change.actorId,
      })
      .where(
        and(
          eq(timelines.id, change.timelineId),
          eq(timelines.version, change.expectedVersion),
        ),
      );
    if (header.affectedRows === 0) return false;
    await this.db
      .update(timelineSteps)
      .set({ closesAt: change.closesAt })
      .where(
        and(
          eq(timelineSteps.timelineId, change.timelineId),
          eq(timelineSteps.position, REOPEN_STEP_POSITION),
        ),
      );
    if (change.step2Position !== null && change.step2OpensAt !== null) {
      await this.db
        .update(timelineSteps)
        .set({ opensAt: change.step2OpensAt })
        .where(
          and(
            eq(timelineSteps.timelineId, change.timelineId),
            eq(timelineSteps.position, change.step2Position),
          ),
        );
    }
    return true;
  }

  async insertReopen(reopen: NewReopen): Promise<number> {
    const [header] = await this.db.insert(timelineReopens).values({
      timelineId: reopen.timelineId,
      actorId: reopen.actorId,
      oldClosesAt: toDate(reopen.oldClosesAt),
      newClosesAt: toDate(reopen.newClosesAt),
      oldStep2OpensAt: toDate(reopen.oldStep2OpensAt),
      newStep2OpensAt: toDate(reopen.newStep2OpensAt),
      counts: reopen.counts,
      requestId: reopen.requestId,
      createdAt: reopen.at,
    });
    return header.insertId;
  }

  async setReopenCounts(reopenId: number, counts: ReopenCounts): Promise<void> {
    await this.db
      .update(timelineReopens)
      .set({ counts })
      .where(eq(timelineReopens.id, reopenId));
  }

  /**
   * The un-end of one membership. The NOT EXISTS reads the table the UPDATE
   * writes, which MySQL refuses directly (error 1093), so the subquery reads a
   * DERIVED table; its GROUP BY keeps the optimizer from merging it back into
   * the statement.
   */
  buildUnend(target: UnendTarget) {
    return this.db
      .update(t)
      .set({
        endedAt: null,
        endReason: null,
        reportingState: null,
        reportingCheckedAt: null,
        roundOneUnfinishedAt: null,
        roundOneUnreviewedKeys: null,
      })
      .where(
        and(
          eq(t.id, target.membershipId),
          eq(t.endReason, 'returned'),
          sql`not exists (select 1 from (select ${col('id')} from ${col('timeline_results')} where ${col('cycle_id')} = ${target.cycleId} and ${col('result_code')} = ${target.resultCode} and ${col('ended_at')} is null and ${col('id')} <> ${target.membershipId} group by ${col('id')}) as ${col('live')})`,
        ),
      );
  }

  async unendMembership(
    target: UnendTarget,
  ): Promise<'moved' | 'active_elsewhere'> {
    try {
      const [header] = await this.buildUnend(target);
      return header.affectedRows > 0 ? 'moved' : 'active_elsewhere';
    } catch (error) {
      // A concurrent load took the result in another timeline between the guard and the write: counted, never an error (DD-12).
      if (isDuplicateKey(error)) return 'active_elsewhere';
      throw error;
    }
  }

  buildClearUnfinished(membershipIds: readonly number[]) {
    return this.db
      .update(t)
      .set({ roundOneUnfinishedAt: null, roundOneUnreviewedKeys: null })
      .where(and(inArray(t.id, [...membershipIds]), isNull(t.endedAt)));
  }

  async clearUnfinished(membershipIds: readonly number[]): Promise<void> {
    if (membershipIds.length === 0) return;
    await this.buildClearUnfinished(membershipIds);
  }

  /** Every column of `chk_result_assessments_finished` is reset together (P-5); `finished_as_admin` too, so the row reads as never ended. */
  buildResetAssessments(assessmentIds: readonly number[]) {
    return this.db
      .update(a)
      .set({
        status: 'pending',
        finishedAt: null,
        finishedBy: null,
        endedBySystem: false,
        finishedAsAdmin: false,
      })
      .where(inArray(a.id, [...assessmentIds]));
  }

  async resetAssessments(assessmentIds: readonly number[]): Promise<void> {
    if (assessmentIds.length === 0) return;
    await this.buildResetAssessments(assessmentIds);
  }

  /** The comments of the given assessments only, never of the timeline at large (DD-10). */
  buildHideComments(assessmentIds: readonly number[]) {
    return this.db
      .update(assessmentComments)
      .set({ visibleToProgramAt: null })
      .where(
        and(
          inArray(assessmentComments.assessmentId, [...assessmentIds]),
          isNotNull(assessmentComments.visibleToProgramAt),
        ),
      );
  }

  async hideComments(assessmentIds: readonly number[]): Promise<void> {
    if (assessmentIds.length === 0) return;
    await this.buildHideComments(assessmentIds);
  }

  buildCancelReleases(assessmentIds: readonly number[], reopenId: number) {
    return this.db
      .update(r)
      .set({ status: 'cancelled', reopenId })
      .where(
        and(
          inArray(r.assessmentId, [...assessmentIds]),
          inArray(r.status, ['pending', 'refused']),
          isNull(r.supersededAt),
        ),
      );
  }

  async cancelReleases(
    assessmentIds: readonly number[],
    reopenId: number,
  ): Promise<void> {
    if (assessmentIds.length === 0) return;
    await this.buildCancelReleases(assessmentIds, reopenId);
  }

  buildSupersedeReleases(
    assessmentIds: readonly number[],
    reopenId: number,
    at: Date,
  ) {
    return this.db
      .update(r)
      .set({ supersededAt: at, reopenId })
      .where(
        and(
          inArray(r.assessmentId, [...assessmentIds]),
          eq(r.status, 'sent'),
          eq(r.outcome, 'not_qaed'),
          isNull(r.supersededAt),
        ),
      );
  }

  async supersedeReleases(
    assessmentIds: readonly number[],
    reopenId: number,
    at: Date,
  ): Promise<void> {
    if (assessmentIds.length === 0) return;
    await this.buildSupersedeReleases(assessmentIds, reopenId, at);
  }

  async insertRelocks(rows: readonly NewRelock[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.insert(assessmentRelocks).values(
      rows.map((row) => ({
        reopenId: row.reopenId,
        timelineResultId: row.timelineResultId,
        resultId: row.resultId,
        phaseYear: row.phaseYear,
        status: 'pending' as const,
        createdAt: row.at,
      })),
    );
  }

  async insertAudits(rows: readonly ReopenAuditRow[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.insert(assessmentAuditEvents).values(
      rows.map((row) => ({
        assessmentId: row.assessmentId,
        actorId: row.actorId,
        action: 'reopen' as const,
        fieldKeys: null,
        commentId: null,
        requestId: row.requestId,
        createdAt: row.at,
      })),
    );
  }

  async insertTimelineAudit(event: {
    timelineId: number;
    actorId: number;
    changes: TimelineAuditChanges;
    requestId: string | null;
    at: Date;
  }): Promise<void> {
    await this.db.insert(timelineAuditEvents).values({
      timelineId: event.timelineId,
      actorId: event.actorId,
      action: 'reopen_step_one',
      changes: event.changes,
      requestId: event.requestId,
      createdAt: event.at,
    });
  }

  async deleteCloseMarker(timelineId: number): Promise<void> {
    await this.db
      .delete(timelineStepJobs)
      .where(
        and(
          eq(timelineStepJobs.timelineId, timelineId),
          eq(timelineStepJobs.stepPosition, REOPEN_STEP_POSITION),
          eq(timelineStepJobs.job, 'close'),
        ),
      );
  }
}

/** MySQL 1062 (`ER_DUP_ENTRY`), also when the driver wraps it (walk `cause`). */
function isDuplicateKey(error: unknown): boolean {
  for (
    let current: unknown = error, depth = 0;
    typeof current === 'object' && current !== null && depth < 5;
    depth++
  ) {
    const { code, errno, cause } = current as {
      code?: unknown;
      errno?: unknown;
      cause?: unknown;
    };
    if (code === 'ER_DUP_ENTRY' || errno === 1062) return true;
    current = cause;
  }
  return false;
}

/**
 * One MySQL transaction for a reopen (design 7): READ COMMITTED, the stores
 * bound to it, and a deadlock victim rolled back whole and run again (at most
 * `DEADLOCK_ATTEMPTS` times), as the step-close unit of work does. Lock order:
 * the cycle `FOR SHARE`, the timeline `FOR UPDATE`, the step-1 assessments
 * `FOR UPDATE` in id order, then the membership and release rows the writes
 * touch: the order of the close and of the release ack (P-4).
 */
@Injectable()
export class DrizzleStepReopenUnitOfWork implements StepReopenUnitOfWork {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(IDEMPOTENCY_CLOCK)
    private readonly idempotencyClock: IdempotencyClock,
  ) {}

  async run<T>(
    work: (repositories: StepReopenRepositories) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.transaction(
          (tx) =>
            work({
              reopen: new DrizzleStepReopenWriteStore(tx, this.clock),
              idempotency: new DrizzleIdempotencyStore(
                tx,
                this.idempotencyClock,
              ),
            }),
          { isolationLevel: 'read committed' },
        );
      } catch (error) {
        if (attempt >= DEADLOCK_ATTEMPTS || !isDeadlock(error)) throw error;
      }
    }
  }
}
