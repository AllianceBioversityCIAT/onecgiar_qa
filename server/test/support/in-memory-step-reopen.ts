// @akili-spec changes/reopen-step-one
import type { RomeMinute } from '../../src/admin-config/rome-date.js';
import type { StoredTimelineStep } from '../../src/admin-config/timelines/timeline-rules.js';
import type { CycleStatus } from '../../src/database/drizzle/schema/cycles.js';
import type { TimelineAuditChanges } from '../../src/database/drizzle/schema/timeline-audit-events.js';
import type {
  ReopenCounts,
  ReopenSettledCounts,
} from '../../src/database/drizzle/schema/timeline-reopens.js';
import type {
  LatestReopen,
  NewRelock,
  NewReopen,
  ReopenAuditRow,
  ReopenMembershipRow,
  ReopenRelease,
  RecordedReopen,
  ReopenTimelineHead,
  StepReopenRepositories,
  StepReopenStore,
  StepReopenUnitOfWork,
  StepReopenWriteStore,
  UnendTarget,
} from '../../src/assessment/step-reopen.store.js';
import type { Reservation } from '../../src/common/idempotency/idempotency.store.js';
import type { InMemoryAssessmentWorld } from './in-memory-assessment.js';

// The step-1 reopen over the in-memory assessment world, with the semantics of
// the Drizzle adapters: the candidate read is the SQL one, the un-end is
// conditional on the active key, every write goes through the transaction's undo
// log, so a throw in the middle puts back everything the transaction wrote.
// Each port call is one counted statement and one `writeLog` entry.

const STEP_ONE = 1;

export interface FakeRelock extends NewRelock {
  status: 'pending' | 'taken' | 'not_taken' | 'superseded';
  /** The reason code of a `not_taken` answer (T-6 writes it; a test plants it). */
  reason?: string | null;
}

export interface FakeReopen extends NewReopen {
  id: number;
  /** `settled_counts`, written by the re-lock service (T-6); a test plants it. */
  settledCounts?: ReopenSettledCounts | null;
}

export interface FakeTimelineAudit {
  timelineId: number;
  actorId: number;
  changes: TimelineAuditChanges;
  requestId: string | null;
  at: Date;
}

/** `timeline_step_jobs` rows. */
export interface FakeStepJob {
  timelineId: number;
  stepPosition: number;
  job: 'close' | 'reminder';
  /** `done_at`; the latest-reopen read compares it with the reopen's creation. */
  doneAt?: Date;
}

/** What the reopen adds to the assessment world: tables the world does not hold. */
export class InMemoryReopenState {
  /** `timelines.version`, by timeline id; absent = 1. */
  versions = new Map<number, number>();
  /** Timelines that have a load whatever their memberships. */
  loads = new Set<number>();
  /** Timelines with a round-2 load that did not fail. */
  roundTwoLoads = new Set<number>();
  jobs: FakeStepJob[] = [];
  reopens: FakeReopen[] = [];
  relocks: FakeRelock[] = [];
  timelineAudits: FakeTimelineAudit[] = [];
  nextReopenId = 1;
  /** `unendMembership` calls made, across transactions (a rolled-back call still counts). */
  unendCalls = 0;
  /** A call number after which `unendMembership` throws: a database that fails in the middle. */
  failAfterUnends: number | null = null;
  /**
   * Runs once, when a transaction takes `lockTimeline`: a write of another
   * request that commits before the lock is granted (a program response that
   * lands between the preview and the reopen's lock, T-12, P-26).
   */
  onLockTimeline: (() => void) | null = null;
  /** The version a timeline edit that commits between the read and the lock leaves (set to test a stale version). */
  versionOf(timelineId: number): number {
    return this.versions.get(timelineId) ?? 1;
  }
}

/** Puts a row back as it was: the keys the transaction added are removed too. */
function restore<T extends object>(target: T, before: T): void {
  for (const key of Object.keys(target)) {
    if (!(key in before)) delete (target as Record<string, unknown>)[key];
  }
  Object.assign(target, before);
}

function cycleOf(world: InMemoryAssessmentWorld, timelineId: number): number {
  return world.timelines.find((t) => t.id === timelineId)?.cycleId ?? 1;
}

/** The reads of the reopen over the world: the preview's store, and the base of the write store. */
export class InMemoryStepReopenStore implements StepReopenStore {
  constructor(
    protected readonly world: InMemoryAssessmentWorld,
    protected readonly state: InMemoryReopenState,
  ) {}

  findTimelineHead(
    timelineId: number,
  ): Promise<ReopenTimelineHead | undefined> {
    this.world.statements += 1;
    const timeline = this.world.timelines.find((t) => t.id === timelineId);
    return Promise.resolve(
      timeline === undefined
        ? undefined
        : {
            id: timeline.id,
            cycleId: timeline.cycleId ?? 1,
            version: this.state.versionOf(timeline.id),
          },
    );
  }

  findSteps(timelineId: number): Promise<StoredTimelineStep[]> {
    this.world.statements += 1;
    const timeline = this.world.timelines.find((t) => t.id === timelineId);
    return Promise.resolve(
      [...(timeline?.steps ?? [])].sort((x, y) => x.position - y.position),
    );
  }

  hasLoad(timelineId: number): Promise<boolean> {
    this.world.statements += 1;
    return Promise.resolve(
      this.state.loads.has(timelineId) ||
        this.world.memberships.some((m) => m.timelineId === timelineId),
    );
  }

  hasRoundTwo(timelineId: number): Promise<boolean> {
    this.world.statements += 2;
    return Promise.resolve(
      this.state.roundTwoLoads.has(timelineId) ||
        this.world.memberships.some(
          (m) =>
            m.timelineId === timelineId &&
            ((m.round ?? 1) > 1 || m.endReason === 'not_finished'),
        ),
    );
  }

  /**
   * The SQL of `buildProgramResponses`: an `sp_comment_responses` row whose
   * comment's assessment belongs to a membership of THIS timeline, whatever the
   * step, the round, or whether the comment was deleted (P-25).
   */
  hasProgramResponses(timelineId: number): Promise<boolean> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.spResponses.some((response) => {
        const comment = this.world.comments.find(
          (c) => c.id === response.commentId,
        );
        const assessment = this.world.assessments.find(
          (a) => a.id === comment?.assessmentId,
        );
        const membership = this.world.memberships.find(
          (m) => m.id === assessment?.membershipId,
        );
        return membership?.timelineId === timelineId;
      }),
    );
  }

  /** The SQL of `buildCandidates`: round 1, with a mark, or a system / Admin end; the LIVE release only. */
  findCandidates(timelineId: number): Promise<ReopenMembershipRow[]> {
    this.world.statements += 1;
    const cycleId = cycleOf(this.world, timelineId);
    const rows: ReopenMembershipRow[] = [];
    for (const m of [...this.world.memberships].sort((x, y) => x.id - y.id)) {
      if (m.timelineId !== timelineId || (m.round ?? 1) !== 1) continue;
      const assessment = this.world.assessments.find(
        (a) => a.membershipId === m.id && a.stepPosition === STEP_ONE,
      );
      const marked = (m.roundOneUnfinishedAt ?? null) !== null;
      const ended =
        assessment !== undefined &&
        (assessment.status === 'quality_assessed' ||
          assessment.status === 'returned') &&
        (assessment.endedBySystem === true ||
          assessment.finishedAsAdmin === true);
      if (!marked && !ended) continue;
      const release =
        assessment === undefined
          ? undefined
          : this.world.releases.find(
              (r) =>
                r.assessmentId === assessment.id &&
                r.status !== 'cancelled' &&
                (r.supersededAt ?? null) === null,
            );
      rows.push({
        membershipId: m.id,
        cycleId,
        resultCode: m.resultCode,
        resultId: m.resultId ?? m.resultCode,
        phaseYear: m.phaseYear ?? 2026,
        ended: m.ended === true,
        endReason: m.endReason ?? null,
        roundOneUnfinishedAt: m.roundOneUnfinishedAt ?? null,
        movedToStepTwoAt: m.movedToStepTwoAt ?? null,
        assessment:
          assessment === undefined
            ? null
            : {
                id: assessment.id,
                status: assessment.status,
                finishedAt: assessment.finishedAt ?? null,
                endedBySystem: assessment.endedBySystem === true,
                finishedAsAdmin: assessment.finishedAsAdmin === true,
              },
        release:
          release === undefined || release.status === 'cancelled'
            ? null
            : {
                status: release.status,
                outcome: release.outcome,
                attempts: this.world.metaOf(release).attempts,
              },
      });
    }
    return Promise.resolve(rows);
  }

  findActiveElsewhere(
    cycleId: number,
    timelineId: number,
    resultCodes: readonly number[],
  ): Promise<Set<number>> {
    this.world.statements += 1;
    return Promise.resolve(
      new Set(
        this.world.memberships
          .filter(
            (m) =>
              cycleOf(this.world, m.timelineId) === cycleId &&
              m.timelineId !== timelineId &&
              m.ended !== true &&
              resultCodes.includes(m.resultCode),
          )
          .map((m) => m.resultCode),
      ),
    );
  }

  findReopen(reopenId: number): Promise<RecordedReopen | undefined> {
    this.world.statements += 1;
    const row = this.state.reopens.find((r) => r.id === reopenId);
    return Promise.resolve(
      row === undefined
        ? undefined
        : { id: row.id, timelineId: row.timelineId, counts: { ...row.counts } },
    );
  }

  findLatestReopen(timelineId: number): Promise<LatestReopen | undefined> {
    this.world.statements += 3;
    const row = [...this.state.reopens]
      .filter((r) => r.timelineId === timelineId)
      .sort((x, y) => y.id - x.id)[0];
    if (row === undefined) return Promise.resolve(undefined);
    const closedSince = this.state.jobs.some(
      (j) =>
        j.timelineId === timelineId &&
        j.stepPosition === STEP_ONE &&
        j.job === 'close' &&
        (j.doneAt ?? new Date(0)).getTime() > row.at.getTime(),
    );
    const relocks = this.state.relocks.filter((r) => r.reopenId === row.id);
    const codeOf = (membershipId: number) =>
      this.world.memberships.find((m) => m.id === membershipId)?.resultCode ??
      membershipId;
    return Promise.resolve({
      id: row.id,
      createdAt: row.at,
      counts: { ...row.counts },
      settledCounts: row.settledCounts ?? null,
      closedSince,
      pendingRelocks: relocks.filter((r) => r.status === 'pending').length,
      notRelocked: relocks
        .filter((r) => r.status === 'not_taken')
        .map((r) => ({
          resultCode: codeOf(r.timelineResultId),
          reason: r.reason ?? null,
        })),
    });
  }
}

/** `result_assessments`, `assessment_comments`, `assessment_releases`, `timeline_results` and the reopen tables, written inside one transaction. */
export class InMemoryStepReopenWriteStore
  extends InMemoryStepReopenStore
  implements StepReopenWriteStore
{
  constructor(
    world: InMemoryAssessmentWorld,
    state: InMemoryReopenState,
    private readonly undo: Array<() => void>,
  ) {
    super(world, state);
  }

  private log(method: string): void {
    this.world.statements += 1;
    this.world.writeLog.push(`reopen:${method}`);
  }

  lockCycleShared(cycleId: number): Promise<CycleStatus | undefined> {
    this.log('lockCycleShared');
    const timeline = this.world.timelines.find(
      (t) => (t.cycleId ?? 1) === cycleId,
    );
    return Promise.resolve(
      timeline === undefined ? undefined : (timeline.cycleStatus ?? 'active'),
    );
  }

  lockTimeline(timelineId: number): Promise<ReopenTimelineHead | undefined> {
    this.log('lockTimeline');
    const landed = this.state.onLockTimeline;
    this.state.onLockTimeline = null;
    landed?.();
    const timeline = this.world.timelines.find((t) => t.id === timelineId);
    return Promise.resolve(
      timeline === undefined
        ? undefined
        : {
            id: timeline.id,
            cycleId: timeline.cycleId ?? 1,
            version: this.state.versionOf(timeline.id),
          },
    );
  }

  lockAssessments(assessmentIds: readonly number[]): Promise<void> {
    this.log('lockAssessments');
    this.world.writeLog.push(`reopen:lockAssessments:${assessmentIds.length}`);
    return Promise.resolve();
  }

  /** The LIVE releases of the assessments as they are now (a claim of another instance may have changed them since the candidate read). */
  lockReleases(
    assessmentIds: readonly number[],
  ): Promise<Map<number, ReopenRelease>> {
    this.log('lockReleases');
    const locked = new Map<number, ReopenRelease>();
    for (const release of this.world.releases) {
      if (
        assessmentIds.includes(release.assessmentId) &&
        release.status !== 'cancelled' &&
        (release.supersededAt ?? null) === null
      ) {
        locked.set(release.assessmentId, {
          status: release.status,
          outcome: release.outcome,
          attempts: this.world.metaOf(release).attempts,
        });
      }
    }
    return Promise.resolve(locked);
  }

  updateDates(change: {
    timelineId: number;
    expectedVersion: number;
    closesAt: RomeMinute;
    step2Position: number | null;
    step2OpensAt: RomeMinute | null;
    at: Date;
    actorId: number;
  }): Promise<boolean> {
    this.log('updateDates');
    const timeline = this.world.timelines.find(
      (t) => t.id === change.timelineId,
    );
    if (
      timeline === undefined ||
      this.state.versionOf(change.timelineId) !== change.expectedVersion
    ) {
      return Promise.resolve(false);
    }
    const before = {
      steps: timeline.steps,
      version: this.state.versions.get(change.timelineId),
    };
    timeline.steps = timeline.steps.map((step) => {
      if (step.position === STEP_ONE)
        return { ...step, closesAt: change.closesAt };
      if (
        step.position === change.step2Position &&
        change.step2OpensAt !== null
      ) {
        return { ...step, opensAt: change.step2OpensAt };
      }
      return step;
    });
    this.state.versions.set(change.timelineId, change.expectedVersion + 1);
    this.undo.push(() => {
      timeline.steps = before.steps;
      if (before.version === undefined) {
        this.state.versions.delete(change.timelineId);
      } else this.state.versions.set(change.timelineId, before.version);
    });
    return Promise.resolve(true);
  }

  insertReopen(reopen: NewReopen): Promise<number> {
    this.log('insertReopen');
    const row: FakeReopen = {
      ...reopen,
      counts: { ...reopen.counts },
      id: this.state.nextReopenId++,
    };
    this.state.reopens.push(row);
    this.undo.push(() => {
      this.state.reopens = this.state.reopens.filter((r) => r !== row);
    });
    return Promise.resolve(row.id);
  }

  setReopenCounts(reopenId: number, counts: ReopenCounts): Promise<void> {
    this.log('setReopenCounts');
    const row = this.state.reopens.find((r) => r.id === reopenId);
    if (row !== undefined) {
      const before = row.counts;
      row.counts = { ...counts };
      this.undo.push(() => {
        row.counts = before;
      });
    }
    return Promise.resolve();
  }

  /** The guarded UPDATE: `end_reason = 'returned'` and no other active membership of the cycle with the same result code. */
  unendMembership(target: UnendTarget): Promise<'moved' | 'active_elsewhere'> {
    this.log('unendMembership');
    this.state.unendCalls += 1;
    if (
      this.state.failAfterUnends !== null &&
      this.state.unendCalls > this.state.failAfterUnends
    ) {
      return Promise.reject(new Error('the database failed in the middle'));
    }
    const row = this.world.memberships.find(
      (m) => m.id === target.membershipId,
    );
    if (row === undefined || row.endReason !== 'returned') {
      return Promise.resolve('active_elsewhere');
    }
    const taken = this.world.memberships.some(
      (m) =>
        m.id !== row.id &&
        m.ended !== true &&
        m.resultCode === target.resultCode &&
        cycleOf(this.world, m.timelineId) === target.cycleId,
    );
    if (taken) return Promise.resolve('active_elsewhere');
    const before = {
      ended: row.ended,
      endReason: row.endReason,
      reportingState: row.reportingState,
      unfinishedAt: row.roundOneUnfinishedAt,
      keys: row.roundOneUnreviewedKeys,
    };
    row.ended = false;
    row.endReason = null;
    row.reportingState = null;
    row.roundOneUnfinishedAt = null;
    row.roundOneUnreviewedKeys = null;
    this.undo.push(() => {
      row.ended = before.ended;
      row.endReason = before.endReason;
      row.reportingState = before.reportingState;
      row.roundOneUnfinishedAt = before.unfinishedAt;
      row.roundOneUnreviewedKeys = before.keys;
    });
    return Promise.resolve('moved');
  }

  clearUnfinished(membershipIds: readonly number[]): Promise<void> {
    this.log('clearUnfinished');
    for (const row of this.world.memberships) {
      if (!membershipIds.includes(row.id) || row.ended === true) continue;
      const before = {
        at: row.roundOneUnfinishedAt,
        keys: row.roundOneUnreviewedKeys,
      };
      row.roundOneUnfinishedAt = null;
      row.roundOneUnreviewedKeys = null;
      this.undo.push(() => {
        row.roundOneUnfinishedAt = before.at;
        row.roundOneUnreviewedKeys = before.keys;
      });
    }
    return Promise.resolve();
  }

  resetAssessments(assessmentIds: readonly number[]): Promise<void> {
    this.log('resetAssessments');
    for (const row of this.world.assessments) {
      if (!assessmentIds.includes(row.id)) continue;
      const before = { ...row };
      row.status = 'pending';
      row.finishedAt = null;
      row.finishedBy = null;
      row.endedBySystem = false;
      row.finishedAsAdmin = false;
      this.undo.push(() => restore(row, before));
    }
    return Promise.resolve();
  }

  hideComments(assessmentIds: readonly number[]): Promise<void> {
    this.log('hideComments');
    for (const comment of this.world.comments) {
      if (
        !assessmentIds.includes(comment.assessmentId) ||
        (comment.visibleToProgramAt ?? null) === null
      ) {
        continue;
      }
      const before = comment.visibleToProgramAt;
      comment.visibleToProgramAt = null;
      this.undo.push(() => {
        comment.visibleToProgramAt = before;
      });
    }
    return Promise.resolve();
  }

  cancelReleases(
    assessmentIds: readonly number[],
    reopenId: number,
  ): Promise<void> {
    this.log('cancelReleases');
    for (const release of this.world.releases) {
      if (
        !assessmentIds.includes(release.assessmentId) ||
        (release.status !== 'pending' && release.status !== 'refused') ||
        (release.supersededAt ?? null) !== null
      ) {
        continue;
      }
      const before = { ...release };
      release.status = 'cancelled';
      release.reopenId = reopenId;
      this.undo.push(() => restore(release, before));
    }
    return Promise.resolve();
  }

  supersedeReleases(
    assessmentIds: readonly number[],
    reopenId: number,
    at: Date,
  ): Promise<void> {
    this.log('supersedeReleases');
    for (const release of this.world.releases) {
      if (
        !assessmentIds.includes(release.assessmentId) ||
        release.status !== 'sent' ||
        release.outcome !== 'not_qaed' ||
        (release.supersededAt ?? null) !== null
      ) {
        continue;
      }
      const before = { ...release };
      release.supersededAt = at;
      release.reopenId = reopenId;
      this.undo.push(() => restore(release, before));
    }
    return Promise.resolve();
  }

  insertRelocks(rows: readonly NewRelock[]): Promise<void> {
    this.log('insertRelocks');
    for (const row of rows) {
      // The unique key (reopen_id, timeline_result_id).
      if (
        this.state.relocks.some(
          (r) =>
            r.reopenId === row.reopenId &&
            r.timelineResultId === row.timelineResultId,
        )
      ) {
        return Promise.reject(
          Object.assign(new Error('Duplicate entry'), {
            code: 'ER_DUP_ENTRY',
            errno: 1062,
          }),
        );
      }
      const created: FakeRelock = { ...row, status: 'pending' };
      this.state.relocks.push(created);
      this.undo.push(() => {
        this.state.relocks = this.state.relocks.filter((r) => r !== created);
      });
    }
    return Promise.resolve();
  }

  insertAudits(rows: readonly ReopenAuditRow[]): Promise<void> {
    this.log('insertAudits');
    for (const row of rows) {
      const created = {
        assessmentId: row.assessmentId,
        actorId: row.actorId,
        action: 'reopen' as const,
        fieldKeys: null,
        commentId: null,
        requestId: row.requestId,
        at: row.at,
      };
      this.world.audits.push(created);
      this.undo.push(() => {
        this.world.audits = this.world.audits.filter((a) => a !== created);
      });
    }
    return Promise.resolve();
  }

  insertTimelineAudit(event: FakeTimelineAudit): Promise<void> {
    this.log('insertTimelineAudit');
    const created = { ...event };
    this.state.timelineAudits.push(created);
    this.undo.push(() => {
      this.state.timelineAudits = this.state.timelineAudits.filter(
        (a) => a !== created,
      );
    });
    return Promise.resolve();
  }

  deleteCloseMarker(timelineId: number): Promise<void> {
    this.log('deleteCloseMarker');
    const removed = this.state.jobs.filter(
      (j) =>
        j.timelineId === timelineId &&
        j.stepPosition === STEP_ONE &&
        j.job === 'close',
    );
    this.state.jobs = this.state.jobs.filter((j) => !removed.includes(j));
    this.undo.push(() => {
      this.state.jobs.push(...removed);
    });
    return Promise.resolve();
  }
}

/**
 * One transaction over the world: what `work` wrote is kept when it resolves
 * and put back, by the transaction's own undo log, when it throws.
 */
export class InMemoryStepReopenUnitOfWork implements StepReopenUnitOfWork {
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly state: InMemoryReopenState,
  ) {}

  async run<T>(
    work: (repositories: StepReopenRepositories) => Promise<T>,
  ): Promise<T> {
    this.world.transactions += 1;
    const undo: Array<() => void> = [];
    try {
      return await work({
        reopen: new InMemoryStepReopenWriteStore(this.world, this.state, undo),
        idempotency: {
          markExecuted: (reservation: Reservation, targetId: number) => {
            this.world.statements += 1;
            this.world.writeLog.push('markExecuted');
            const entry = { key: reservation.key, targetId };
            this.world.marks.push(entry);
            undo.push(() => {
              this.world.marks = this.world.marks.filter((m) => m !== entry);
            });
            return Promise.resolve();
          },
        },
      });
    } catch (error) {
      for (const revert of undo.reverse()) revert();
      throw error;
    }
  }
}
