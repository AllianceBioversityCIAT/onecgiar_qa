// @akili-spec changes/reopen-step-one
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CycleClosedError,
  CycleNotFoundError,
  TimelineNotFoundError,
  TimelineValidationError,
  TimelineVersionStaleError,
} from '../admin-config/admin-config.errors.js';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type { StoredTimelineStep } from '../admin-config/timelines/timeline-rules.js';
import type { TimelineAuditChanges } from '../database/drizzle/schema/timeline-audit-events.js';
import type {
  ReopenCounts,
  ReopenSettledCounts,
} from '../database/drizzle/schema/timeline-reopens.js';
import {
  checkReopenDates,
  classifyCandidate,
  reopenEligibility,
  type ReopenCandidate,
  type ReopenRefusal,
} from './step-reopen-rules.js';
import {
  REOPEN_BATCH_SIZE,
  STEP_REOPEN_STORE,
  STEP_REOPEN_UNIT_OF_WORK,
  type RecordedReopen,
  type ReopenMembershipRow,
  type ReopenRelease,
  type StepReopenReads,
  type StepReopenStore,
  type StepReopenUnitOfWork,
} from './step-reopen.store.js';

/** A datetime column keeps whole seconds. */
const wholeSecond = (at: Date): Date =>
  new Date(Math.floor(at.getTime() / 1000) * 1000);

/**
 * The reopen is refused for a business reason (FR-1): step 1 is not closed,
 * step 2 has closed (or a later step started), a science program has
 * responded, or round 2 has started. The HTTP mapping is the
 * controller's (T-8); the service only names the code.
 */
export class ReopenRefusedError extends Error {
  constructor(readonly code: ReopenRefusal) {
    super(code);
    this.name = 'ReopenRefusedError';
  }
}

/** What the Admin sends to reopen (design 6): the version read, the new close and, optionally, step 2's new opening. */
export interface ReopenRequest {
  version: number;
  closesAt: string;
  step2OpensAt?: string;
}

export interface ReopenOutcome {
  reopenId: number;
  counts: ReopenCounts;
  /** The timeline version after the save. */
  version: number;
}

/** The preview (design 6): the same counts as the reopen would save, with no write. */
export interface ReopenPreview {
  eligible: boolean;
  reason?: ReopenRefusal;
  counts: ReopenCounts;
  timelineVersion: number;
}

/** The summary of the latest reopen (design 6, FR-8): ids, counts and reason codes only (NFR-5). */
export interface ReopenSummary {
  reopenId: number;
  createdAt: string;
  counts: ReopenCounts;
  settledCounts: ReopenSettledCounts | null;
  pendingRelocks: number;
  notRelocked: Array<{ resultCode: number; reason: string | null }>;
}

const ZERO_COUNTS: ReopenCounts = {
  back: 0,
  notFinished: 0,
  cancelled: 0,
  relockQueued: 0,
  keptQaed: 0,
  activeElsewhere: 0,
};

/** What the selection decided for a timeline: who goes back, and how many stay Quality Assessed. */
interface ReopenPlan {
  back: ReopenMembershipRow[];
  keptQaed: number;
}

/** Store row to the flat candidate of the pure rules (T-3 forward pointer). */
function toCandidate(row: ReopenMembershipRow): ReopenCandidate {
  return {
    roundOneUnfinishedAt: row.roundOneUnfinishedAt,
    movedToStepTwoAt: row.movedToStepTwoAt,
    status: row.assessment?.status ?? null,
    finishedAt: row.assessment?.finishedAt ?? null,
    endedBySystem: row.assessment?.endedBySystem ?? false,
    finishedAsAdmin: row.assessment?.finishedAsAdmin ?? false,
    qaedReleaseSent:
      row.release?.outcome === 'qaed' && row.release.status === 'sent',
  };
}

/**
 * The selection of design 7: the rows the rules call `back`, in id order. A
 * selected membership that is ended for a reason other than `returned` (a
 * `released_qaed` end the rules did not keep, a round-2 end) is left alone: the
 * guarded un-end only undoes a `returned` end.
 */
function plan(
  rows: readonly ReopenMembershipRow[],
  oldClosesAt: RomeMinute,
): ReopenPlan {
  const back: ReopenMembershipRow[] = [];
  let keptQaed = 0;
  for (const row of rows) {
    const where = classifyCandidate(toCandidate(row), oldClosesAt);
    if (where === 'keptQaed') keptQaed += 1;
    else if (where === 'back' && (!row.ended || row.endReason === 'returned')) {
      back.push(row);
    }
  }
  return { back, keptQaed };
}

/** The counts of design 5 for the rows that really moved back. */
function countsOf(
  moved: readonly ReopenMembershipRow[],
  keptQaed: number,
  activeElsewhere: number,
): ReopenCounts {
  return {
    back: moved.length,
    notFinished: moved.filter((row) => row.roundOneUnfinishedAt !== null)
      .length,
    cancelled: moved.filter(
      (row) =>
        row.release?.status === 'pending' || row.release?.status === 'refused',
    ).length,
    relockQueued: moved.filter(queuesRelock).length,
    keptQaed,
    activeElsewhere,
  };
}

function isSentNotQaed(row: ReopenMembershipRow): boolean {
  return row.release?.status === 'sent' && row.release.outcome === 'not_qaed';
}

/**
 * A re-lock is queued for every release Reporting may hold released (design 7,
 * option A', 2026-12-11): a `sent` `not_qaed` one, and a `pending` one that was
 * already attempted, because its late ack can be lost and a cancelled row is
 * never due again. A `refused` release never reached Reporting: none.
 */
function queuesRelock(row: ReopenMembershipRow): boolean {
  return (
    isSentNotQaed(row) ||
    (row.release?.status === 'pending' && row.release.attempts > 0)
  );
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let from = 0; from < items.length; from += size) {
    out.push(items.slice(from, from + size));
  }
  return out;
}

/**
 * The step-1 reopen (spec changes/reopen-step-one, design 7; FR-1 to FR-4,
 * FR-7, FR-8, FR-9). `reopen` is ONE READ COMMITTED transaction with the lock
 * order of the close and of the release ack (P-4): the cycle `FOR SHARE`, the
 * timeline `FOR UPDATE`, the version check, eligibility under the lock, the new
 * dates, the selection, the step-1 assessments and their live releases
 * `FOR UPDATE` in id order, the writes of design 5 in batches of 200, the
 * records, and the close marker's deletion. Everything is judged again under the lock, so the numbers are those
 * of save time (FR-2). A failure anywhere rolls the whole transaction back
 * (FR-9). Calls to Reporting are not made here: the re-locks are queued.
 */
@Injectable()
export class StepReopenService {
  private readonly logger = new Logger(StepReopenService.name);

  constructor(
    @Inject(STEP_REOPEN_STORE) private readonly store: StepReopenStore,
    @Inject(STEP_REOPEN_UNIT_OF_WORK)
    private readonly unitOfWork: StepReopenUnitOfWork,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /** What a reopen of the timeline would do now, with no lock and no write (FR-2). */
  async preview(timelineId: number): Promise<ReopenPreview> {
    const head = await this.store.findTimelineHead(timelineId);
    if (head === undefined) throw new TimelineNotFoundError(timelineId);
    const now = nowInRome(this.clock());
    const steps = await this.store.findSteps(timelineId);
    const refusal = await this.refusal(this.store, timelineId, steps, now);
    if (refusal !== null) {
      return {
        eligible: false,
        reason: refusal,
        counts: { ...ZERO_COUNTS },
        timelineVersion: head.version,
      };
    }
    const oldClosesAt = firstStep(steps).closesAt;
    const selected = plan(
      await this.store.findCandidates(timelineId),
      oldClosesAt,
    );
    // The guard of the un-end, read ahead: an ended membership whose result is active elsewhere stays.
    const ended = selected.back.filter((row) => row.ended);
    const elsewhere = await this.store.findActiveElsewhere(
      head.cycleId,
      timelineId,
      ended.map((row) => row.resultCode),
    );
    const stays = ended.filter((row) => elsewhere.has(row.resultCode));
    const moved = selected.back.filter((row) => !stays.includes(row));
    return {
      eligible: true,
      counts: countsOf(moved, selected.keptQaed, stays.length),
      timelineVersion: head.version,
    };
  }

  /**
   * The summary of the latest reopen (FR-8): `null` when the timeline was
   * never reopened, or when step 1 closed again after it ("until the next
   * close"). A read: nothing is locked or written.
   */
  async latest(timelineId: number): Promise<ReopenSummary | null> {
    const head = await this.store.findTimelineHead(timelineId);
    if (head === undefined) throw new TimelineNotFoundError(timelineId);
    const latest = await this.store.findLatestReopen(timelineId);
    if (latest === undefined || latest.closedSince) return null;
    return {
      reopenId: latest.id,
      createdAt: latest.createdAt.toISOString(),
      counts: latest.counts,
      settledCounts: latest.settledCounts,
      pendingRelocks: latest.pendingRelocks,
      notRelocked: latest.notRelocked,
    };
  }

  /** A reopen as recorded, for the replay of a keyed request whose answer was not stored (P-19). */
  async recorded(reopenId: number): Promise<RecordedReopen> {
    const row = await this.store.findReopen(reopenId);
    if (row === undefined) throw new Error(`Reopen ${reopenId} has no row`);
    return row;
  }

  async reopen(
    ctx: AdminConfigContext,
    timelineId: number,
    request: ReopenRequest,
  ): Promise<ReopenOutcome> {
    const started = performance.now();
    const at = this.clock();
    const now = nowInRome(at);
    const savedAt = wholeSecond(at);

    const outcome = await this.unitOfWork.run(
      async ({ reopen: tx, idempotency }) => {
        // 1. The cycle FOR SHARE, the timeline FOR UPDATE, the version.
        const head = await tx.findTimelineHead(timelineId);
        if (head === undefined) throw new TimelineNotFoundError(timelineId);
        const cycleStatus = await tx.lockCycleShared(head.cycleId);
        if (cycleStatus === undefined)
          throw new CycleNotFoundError(head.cycleId);
        if (cycleStatus === 'closed') throw new CycleClosedError();
        const locked = await tx.lockTimeline(timelineId);
        if (locked === undefined) throw new TimelineNotFoundError(timelineId);
        if (locked.version !== request.version) {
          throw new TimelineVersionStaleError();
        }

        // 2. Eligibility, then the dates, both under the lock.
        const steps = await tx.findSteps(timelineId);
        const refusal = await this.refusal(tx, timelineId, steps, now);
        if (refusal !== null) throw new ReopenRefusedError(refusal);
        const issues = checkReopenDates({
          steps,
          closesAt: request.closesAt,
          stepTwoOpensAt: request.step2OpensAt,
          now,
        });
        if (issues.length > 0) throw new TimelineValidationError(issues);
        const stepOne = firstStep(steps);
        const stepTwo = [...steps].sort((x, y) => x.position - y.position)[1];
        const newCloses = request.closesAt as RomeMinute;
        const newStepTwoOpens =
          request.step2OpensAt === undefined
            ? (stepTwo?.opensAt ?? newCloses)
            : (request.step2OpensAt as RomeMinute);

        // 3. The new dates and the version.
        const dated = await tx.updateDates({
          timelineId,
          expectedVersion: locked.version,
          closesAt: newCloses,
          step2Position:
            stepTwo !== undefined && request.step2OpensAt !== undefined
              ? stepTwo.position
              : null,
          step2OpensAt:
            request.step2OpensAt === undefined ? null : newStepTwoOpens,
          at: savedAt,
          actorId: ctx.actorId,
        });
        if (!dated) throw new TimelineVersionStaleError();

        // 4. The selection, in id order, judged under the lock.
        const selected = plan(
          await tx.findCandidates(timelineId),
          stepOne.closesAt,
        );

        // The reopen row first: the releases and the re-locks reference it. Its counts are set at the end.
        const reopenId = await tx.insertReopen({
          timelineId,
          actorId: ctx.actorId,
          oldClosesAt: stepOne.closesAt,
          newClosesAt: newCloses,
          oldStep2OpensAt: stepTwo?.opensAt ?? stepOne.closesAt,
          newStep2OpensAt: newStepTwoOpens,
          counts: { ...ZERO_COUNTS },
          requestId: ctx.requestId,
          at: savedAt,
        });

        // 5. The step-1 assessments FOR UPDATE, sorted, before any write to them; then their live releases FOR UPDATE.
        const assessmentIds = selected.back
          .flatMap((row) =>
            row.assessment === null ? [] : [row.assessment.id],
          )
          .sort((x, y) => x - y);
        const lockedReleases = new Map<number, ReopenRelease>();
        for (const batch of chunks(assessmentIds, REOPEN_BATCH_SIZE)) {
          await tx.lockAssessments(batch);
          for (const [id, release] of await tx.lockReleases(batch)) {
            lockedReleases.set(id, release);
          }
        }
        // A claim takes neither lock, so the release read at step 4 can be stale (attempts, status): step 6 decides from the locked row (design 7, option A').
        const back = selected.back.map((row) =>
          row.assessment === null
            ? row
            : {
                ...row,
                release: lockedReleases.get(row.assessment.id) ?? null,
              },
        );

        // 6. The writes of design 5, in batches of 200 memberships.
        const moved: ReopenMembershipRow[] = [];
        let activeElsewhere = 0;
        for (const batch of chunks(back, REOPEN_BATCH_SIZE)) {
          const going: ReopenMembershipRow[] = [];
          for (const row of batch) {
            if (!row.ended) {
              going.push(row);
              continue;
            }
            // DD-12: a collision is counted, and the rest of its writes are skipped.
            const result = await tx.unendMembership({
              membershipId: row.membershipId,
              cycleId: row.cycleId,
              resultCode: row.resultCode,
            });
            if (result === 'moved') going.push(row);
            else activeElsewhere += 1;
          }
          await tx.clearUnfinished(
            going
              .filter((row) => !row.ended && row.roundOneUnfinishedAt !== null)
              .map((row) => row.membershipId),
          );
          const withAssessment = going.filter((row) => row.assessment !== null);
          await tx.resetAssessments(
            withAssessment
              .filter((row) => row.assessment?.status !== 'pending')
              .map((row) => row.assessment!.id),
          );
          await tx.hideComments(
            withAssessment.map((row) => row.assessment!.id),
          );
          await tx.cancelReleases(
            going
              .filter(
                (row) =>
                  row.assessment !== null &&
                  (row.release?.status === 'pending' ||
                    row.release?.status === 'refused'),
              )
              .map((row) => row.assessment!.id),
            reopenId,
          );
          const relock = going.filter(
            (row) => row.assessment !== null && queuesRelock(row),
          );
          await tx.supersedeReleases(
            going
              .filter((row) => row.assessment !== null && isSentNotQaed(row))
              .map((row) => row.assessment!.id),
            reopenId,
            savedAt,
          );
          await tx.insertRelocks(
            relock.map((row) => ({
              reopenId,
              timelineResultId: row.membershipId,
              resultId: row.resultId,
              phaseYear: row.phaseYear,
              at: savedAt,
            })),
          );
          await tx.insertAudits(
            withAssessment.map((row) => ({
              assessmentId: row.assessment!.id,
              actorId: ctx.actorId,
              requestId: ctx.requestId,
              at: savedAt,
            })),
          );
          moved.push(...going);
        }

        // 7. The records: the counts of save time, the timeline audit row, the key mark.
        const counts = countsOf(moved, selected.keptQaed, activeElsewhere);
        await tx.setReopenCounts(reopenId, counts);
        await tx.insertTimelineAudit({
          timelineId,
          actorId: ctx.actorId,
          changes: auditChanges(
            stepOne,
            stepTwo,
            newCloses,
            newStepTwoOpens,
            counts,
          ),
          requestId: ctx.requestId,
          at: savedAt,
        });
        if (ctx.idempotency !== undefined) {
          await idempotency.markExecuted(ctx.idempotency.reservation, reopenId);
        }

        // 8. The close runs again at the new date: the marker goes (the reminder marker stays, Q-6).
        await tx.deleteCloseMarker(timelineId);
        return { reopenId, counts, version: locked.version + 1 };
      },
    );

    // NFR-5: ids and counts only.
    this.logger.log(
      JSON.stringify({
        event: 'step_reopen',
        timeline: timelineId,
        ...outcome.counts,
        duration_ms: Math.round(performance.now() - started),
      }),
    );
    return outcome;
  }

  /** The first refusal of the eligibility rules, or `null` when step 1 can be reopened. */
  private async refusal(
    reads: StepReopenReads,
    timelineId: number,
    steps: readonly StoredTimelineStep[],
    now: RomeMinute,
  ): Promise<ReopenRefusal | null> {
    // `reopenEligibility` takes the minimum position: an empty list would read as closed to nobody.
    if (steps.length === 0) return 'REOPEN_NOT_CLOSED';
    const hasLoad = await reads.hasLoad(timelineId);
    const roundTwo = await reads.hasRoundTwo(timelineId);
    // P-25, P-26: under the reopen's timeline lock a response either committed before it (seen here) or is refused after it.
    const programsResponded = await reads.hasProgramResponses(timelineId);
    const eligibility = reopenEligibility(
      steps,
      now,
      hasLoad,
      roundTwo,
      programsResponded,
    );
    return eligibility.eligible ? null : eligibility.code;
  }
}

function firstStep(steps: readonly StoredTimelineStep[]): StoredTimelineStep {
  return [...steps].sort((x, y) => x.position - y.position)[0]!;
}

function auditChanges(
  stepOne: StoredTimelineStep,
  stepTwo: StoredTimelineStep | undefined,
  newCloses: RomeMinute,
  newStepTwoOpens: RomeMinute,
  counts: ReopenCounts,
): TimelineAuditChanges {
  const changes: TimelineAuditChanges = {
    [`steps[${stepOne.position - 1}].closesAt`]: {
      before: stepOne.closesAt,
      after: newCloses,
    },
    counts: { before: null, after: counts },
  };
  if (stepTwo !== undefined && stepTwo.opensAt !== newStepTwoOpens) {
    changes[`steps[${stepTwo.position - 1}].opensAt`] = {
      before: stepTwo.opensAt,
      after: newStepTwoOpens,
    };
  }
  return changes;
}
