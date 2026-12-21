// @akili-spec assessment/step-1-assessment
import type { StepAudience } from '../../src/admin-config/timelines/default-steps.js';
import type { TimelineLoads } from '../../src/admin-config/timelines/timeline-loads.js';
import type { ResultAssessmentStatus } from '../../src/database/drizzle/schema/result-assessments.js';
import type { CommentState } from '../../src/database/drizzle/schema/assessment-comments.js';
import type { CommentDecisionKind } from '../../src/database/drizzle/schema/comment-decisions.js';
import type {
  TimelineResultEndReason,
  TimelineResultReportingState,
  TimelineResultStatus,
} from '../../src/database/drizzle/schema/timeline-results.js';
import type { CycleStatus } from '../../src/database/drizzle/schema/cycles.js';
import type { TimelineKind } from '../../src/database/drizzle/schema/timelines.js';
import { statusOf } from '../../src/assessment/qa-status.js';
import { programSideState } from '../../src/assessment/sp-view/sp-state.js';
import {
  currentStepPosition,
  type CurrentStepPositions,
} from '../../src/assessment/role-steps.js';
import {
  inScope,
  listedFor,
  type MembershipFacts,
} from '../../src/assessment/scope.js';
import type {
  WorklistAssessor,
  WorklistPageCriteria,
  WorklistRecord,
  WorklistScope,
  WorklistStatusCount,
  WorklistKpTypeCount,
  WorklistStep,
  WorklistStore,
  WorklistTimeline,
} from '../../src/assessment/worklist.store.js';
import type { RomeMinute } from '../../src/admin-config/rome-date.js';
import {
  FieldConfigNoVersionError,
  TimelineNotFoundError,
} from '../../src/admin-config/admin-config.errors.js';
import type { ConfigItem } from '../../src/admin-config/field-config/field-config-diff.js';
import type {
  EffectiveFieldConfig,
  FieldConfigEffective,
} from '../../src/admin-config/field-config/field-config.module.js';
import type {
  AssessmentEndWrite,
  AssessmentStore,
  AssessmentWriteStore,
  AuditEventWrite,
  ReviewerRecord,
  ReviewerWrite,
  CommentContext,
  CommentEventWrite,
  CommentRecord,
  DecisionRecord,
  LiveCommentState,
  DecisionTarget,
  DecisionWrite,
  LockedAssessment,
  MembershipCriteria,
  MembershipRecord,
  NewAssessmentRow,
  NewCommentRow,
  LockedQuickComment,
  NewQuickCommentRow,
  NewReleaseRow,
  QuickCommentRecord,
  QuickCommentUpdate,
  RoundOneThreadRow,
  EscalationThreadRow,
  ReportingChangeRecord,
  SavedQuickComment,
  ValidationRecord,
  ValidationWrite,
} from '../../src/assessment/assessment.store.js';
import type {
  AssessmentRepositories,
  AssessmentUnitOfWork,
} from '../../src/assessment/assessment.unit-of-work.js';
import type { ReleaseDispatcher } from '../../src/assessment/release.service.js';
import { InMemoryRelockWriteStore } from './in-memory-relock.js';
import {
  END_AUDIT_ACTIONS,
  IN_FLIGHT_TOLERANCE_MS,
} from '../../src/assessment/release.store.js';
import type {
  ClaimOptions,
  DueRelease,
  LateRelock,
  LockedReleaseAssessment,
  ReleaseListItem,
  ReleaseListStatus,
  ReleaseRowState,
  ReleaseSettle,
  ReleaseStore,
  ReleaseWriteStore,
  StuckRelease,
} from '../../src/assessment/release.store.js';
import type {
  EndAsReleasedQaedOutcome,
  EndAsReturnedOutcome,
} from '../../src/ingestion/loads.store.js';
import type {
  IdempotencyStore,
  Reservation,
} from '../../src/common/idempotency/idempotency.store.js';
import type {
  ClarificationAnswerRecord,
  SpResponseRecord,
} from '../../src/assessment/sp-view/sp-view.store.js';

// The worklist port over plain rows, with the semantics of the Drizzle adapter:
// the scope is the T-3 predicate (`listedFor`), the status is `statusOf`, the
// order is (sort value, result code ascending) with a keyset. Every port call is
// one statement and is counted, so a spec can pin NFR-1 (a call per row in a
// loop shows as a count that grows with the data).

export interface FakeTimeline {
  id: number;
  cycleId?: number;
  /** Status of the timeline's cycle; the worklist reads the active cycle only. Default `active`. */
  cycleStatus?: CycleStatus;
  /** Year of the timeline's cycle, the catalog year of the view. Default 2026. */
  cycleYear?: number;
  /** PRMS phase id of the timeline's cycle. Default none (`null`). */
  reportingPhaseId?: number | null;
  /** IPSR phase id of the timeline's cycle. Default none (`null`). */
  reportingIpsrPhaseId?: number | null;
  name: string;
  kind: TimelineKind;
  steps: WorklistStep[];
  /** P2-3911: `timelines.all_programs` (default true) and the `timeline_programs` rows when false. */
  allPrograms?: boolean;
  programIds?: number[];
}

/** `step_two_moves` row (changes/move-ahead-early-step-two). */
export interface FakeStepTwoMove {
  id: number;
  timelineId: number;
  cells: Array<{ programId: number; resultTypeKey: string }>;
  counts: { returned: number; qualityAssessed: number };
  movedBy: number;
  movedAt: Date;
  requestId: string | null;
}

export interface FakeTimelineUser {
  timelineId: number;
  userId: number;
  roleCode: string;
  removed?: boolean;
}

export interface FakeMembership {
  id: number;
  timelineId: number;
  resultCode: number;
  title: string | null;
  programId: number;
  resultTypeKey: string;
  round?: number;
  status?: TimelineResultStatus;
  ended?: boolean;
  endReason?: TimelineResultEndReason | null;
  // @akili-spec escalation/round-2-live-result-list (LRL-R-6): timeline_results.reporting_state; absent = NULL.
  reportingState?: TimelineResultReportingState | null;
  /** `timeline_results.round_one_unfinished_at` (FR-9): set = the result reads `not_finished`; absent = NULL. */
  roundOneUnfinishedAt?: Date | null;
  /** `timeline_results.moved_early_at` (changes/move-ahead-early, DD-6): set = moved early; absent = NULL. */
  movedEarlyAt?: Date | null;
  /** `timeline_results.kp_type`, `kp_type_key`, `kp_is_melia`, `kp_group` (changes/worklist-kp-type-melia); absent = NULL. */
  kpType?: string | null;
  kpTypeKey?: string | null;
  kpIsMelia?: boolean | null;
  kpGroup?: string | null;
  /** `timeline_results.is_replicated` (changes/result-origin-new-updated): true = updated, false = new; null or absent = unknown. */
  isReplicated?: boolean | null;
  /** `timeline_results.moved_to_step_two_at` (changes/move-ahead-early-step-two): set = ended by an early move to step 2; absent = NULL. */
  movedToStepTwoAt?: Date | null;
  /** `timeline_results.step_two_move_id`: the move that ended it; absent = NULL. */
  stepTwoMoveId?: number | null;
  /** `timeline_results.round_one_unreviewed_keys` (FR-12), kept by the step-1 close; absent = NULL. */
  roundOneUnreviewedKeys?: string[] | null;
  changedFields?: string[] | null;
  /** `timeline_results.previous_membership_id`: the round-1 row a round-2 one follows, or (new) the cycle's latest of the code. */
  previousMembershipId?: number | null;
  /** `timeline_results.snapshot_sk`; default `SNAP#<code>` (a test of the real key passes the runner's own). */
  snapshotSk?: string;
  /** The phase's result id (default: the result code) and year (default: the cycle's year, 2026). */
  resultId?: number;
  phaseYear?: number;
  /** `timeline_results.lead_center_id`, `lead_center_label`, `lead_center_read_at` (sp-view-filters-export); absent = NULL. */
  leadCenterId?: string | null;
  leadCenterLabel?: string | null;
  leadCenterReadAt?: Date | null;
}

export interface FakeAssessment {
  id: number;
  membershipId: number;
  stepPosition: number;
  status: ResultAssessmentStatus;
  finishedBy?: number | null;
  finishedAt?: Date | null;
  /** admin/acts-as-reviewer: a QA Admin acting as the role ended it. */
  finishedAsAdmin?: boolean;
  /** `result_assessments.ended_by_system`: the step-1 close ended it, `finishedBy` is NULL. Absent = false. */
  endedBySystem?: boolean;
  /** The version NUMBER the assessment pinned (`result_assessments.field_config_version`). Default 1. */
  fieldConfigVersion?: number;
  /** The id of that version row, which the membership statement joins in. Default: the number; `null` = no such row. */
  fieldConfigVersionId?: number | null;
  /** Set by the write side when it creates the row. */
  roleCode?: string;
  createdBy?: number;
}

/** One `assessment_audit_events` row, as the write side appended it. */
export type FakeAuditEvent = AuditEventWrite;

export interface FakeComment {
  assessmentId: number;
  authorId: number;
  state: CommentState;
  id?: number;
  fieldKey?: string;
  body?: string;
  createdAt?: Date;
  valueCopy?: { value: unknown; labels?: unknown };
  valueTruncated?: boolean;
  stepPosition?: number;
  round?: number;
  withdrawnAt?: Date | null;
  /** Round 2 (FR-10): a Lead deleted the comment. A deleted comment keeps its state. */
  deletedAt?: Date | null;
  /** Round 2 (FR-10): the Lead who deleted it; set with `deletedAt`, never alone (the CHECK). */
  deletedBy?: number | null;
  /** Set by the write side when an end makes the comment visible to the program. */
  visibleToProgramAt?: Date | null;
  /** admin/acts-as-reviewer: a QA Admin acting as a reviewer role wrote it. */
  actedAsAdmin?: boolean;
}

/** One `comment_decisions` row (round-2 FR-8): one per comment and role. */
export interface FakeCommentDecision {
  commentId: number;
  assessmentId?: number;
  roleCode: string;
  decision: CommentDecisionKind;
  body: string | null;
  decidedAt?: Date;
  /** Set by the write side: the author of the latest decision and the last write time (`updated_at`, set explicitly). */
  decidedBy?: number;
  updatedAt?: Date;
  /** admin/acts-as-reviewer: a QA Admin acting as the role decided it. */
  actedAsAdmin?: boolean;
}

/** One `assessment_releases` row, as the write side queued it. */
export interface FakeRelease extends NewReleaseRow {
  status: 'pending' | 'sent' | 'refused' | 'cancelled';
  /** reopen-step-one (migration 0022): the reopen that cancelled or superseded the row. */
  reopenId?: number | null;
  /** reopen-step-one: set when a reopen superseded a sent row; it is then no longer live. */
  supersededAt?: Date | null;
}

/** One `assessment_relocks` row (reopen-step-one FR-5): the columns the release ack writes. */
export interface FakeRelock {
  reopenId: number;
  timelineResultId: number;
  resultId: number;
  phaseYear: number;
  status: 'pending' | 'taken' | 'not_taken' | 'superseded';
  reason: string | null;
  createdAt: Date;
  answeredAt: Date | null;
}

/** The outbox columns of a re-lock row that `FakeRelock` does not carry (T-6), kept beside it so a spec that compares a queued row whole is unchanged. */
export interface FakeRelockMeta {
  id: number;
  attempts: number;
  leaseUntil: Date | null;
  changesCheckedAt: Date | null;
}

/** One `timeline_reopens` row, reduced to what the late ack and the re-lock service rewrite (N-1). */
export interface FakeReopen {
  id: number;
  /** The reopen's timeline (default 1); the re-lock settle takes its lock. */
  timelineId?: number;
  settledAt: Date | null;
  settledCounts: Record<string, number> | null;
}

/**
 * The outbox columns that `NewReleaseRow` does not carry, kept beside the row
 * (by assessment id) so a spec that compares a queued row whole is unchanged.
 */
export interface FakeReleaseMeta {
  id: number;
  attempts: number;
  leaseUntil: Date | null;
  reason: string | null;
  sentAt: Date | null;
}

/** One `quick_comments` row. */
export interface FakeQuickComment {
  id: number;
  roleCode: string;
  body: string;
  bodyHash: string;
  createdBy: number;
  createdAt: Date;
}

/** One `comment_events` row, as the write side appended it. */
export type FakeCommentEvent = CommentEventWrite;

export interface FakeValidation {
  assessmentId: number;
  fieldKey: string;
  validated: boolean;
}

/** One `assessment_reviewers` row (design 5, 7.10): who wrote on a round-1 assessment and who signed off. */
export interface FakeReviewer {
  assessmentId: number;
  userId: number;
  asAdmin: boolean;
  firstAt: Date;
  lastAt: Date;
  /** The last write that is not a sign-off (FR-4, amended 2026-12-09); NULL for a user who only signed off. */
  lastChangeAt: Date | null;
  signedAt: Date | null;
}

export interface FakeUser {
  id: number;
  nickname: string | null;
}

/** Three steps like the defaults: assessors (1), programs (2), lead assessors (3). */
export function defaultFakeSteps(): WorklistStep[] {
  const step = (
    position: number,
    audience: WorklistStep['audience'],
    opensAt: string,
    closesAt: string,
  ): WorklistStep => ({
    position,
    name: `Step ${position}`,
    audience,
    opensAt: opensAt as RomeMinute,
    closesAt: closesAt as RomeMinute,
  });
  return [
    step(1, 'assessors', '2026-03-01T00:00', '2026-03-31T23:59'),
    step(2, 'programs', '2026-04-01T00:00', '2026-04-30T23:59'),
    step(3, 'lead_assessors', '2026-05-01T00:00', '2026-05-31T23:59'),
  ];
}

export class InMemoryAssessmentWorld {
  /**
   * The assessment a membership reads (DD-3): the row at its current step, by
   * the same rule the SQL (`currentStepSql`) twins.
   */
  currentAssessment(
    membership: FakeMembership,
    steps: CurrentStepPositions,
  ): FakeAssessment | undefined {
    const mine = this.assessments.filter(
      (a) => a.membershipId === membership.id,
    );
    const position = currentStepPosition(
      steps,
      membership.round ?? 1,
      mine.map((a) => a.stepPosition),
    );
    return position === null
      ? undefined
      : mine.find((a) => a.stepPosition === position);
  }

  /**
   * P2-3916: the membership's assessment at its timeline's `lead_assessors`
   * step, whatever the current step (the SQL twin is the `lead_assessment`
   * join of the membership read, `leadStepSql`).
   */
  leadAssessment(membership: FakeMembership): FakeAssessment | undefined {
    const position = this.timelines
      .find((t) => t.id === membership.timelineId)
      ?.steps.find((step) => step.audience === 'lead_assessors')?.position;
    if (position === undefined) return undefined;
    return this.assessments.find(
      (a) => a.membershipId === membership.id && a.stepPosition === position,
    );
  }

  /** P2-3917: the membership's assessment at its timeline's `tpb` step (`tpbStepSql`). */
  tpbAssessment(membership: FakeMembership): FakeAssessment | undefined {
    const position = this.timelines
      .find((t) => t.id === membership.timelineId)
      ?.steps.find((step) => step.audience === 'tpb')?.position;
    if (position === undefined) return undefined;
    return this.assessments.find(
      (a) => a.membershipId === membership.id && a.stepPosition === position,
    );
  }

  /** changes/lead-not-implemented-highlight (P-11): the membership's assessment at its timeline's `ppu` step (`ppuStepSql`). */
  ppuAssessment(membership: FakeMembership): FakeAssessment | undefined {
    const position = this.timelines
      .find((t) => t.id === membership.timelineId)
      ?.steps.find((step) => step.audience === 'ppu')?.position;
    if (position === undefined) return undefined;
    return this.assessments.find(
      (a) => a.membershipId === membership.id && a.stepPosition === position,
    );
  }

  /** P2-3917 (DD-P4): the TPB's step-4 assessment ended `escalated` (`tpbEscalatedSql`). */
  tpbEscalated(membership: FakeMembership): boolean {
    return this.tpbAssessment(membership)?.status === 'escalated';
  }

  /** changes/lead-not-implemented-highlight (LNI-R-3): no step-4 row and a step-5 row (`ppuStraightSql`). */
  ppuStraight(membership: FakeMembership): boolean {
    return (
      this.tpbAssessment(membership) === undefined &&
      this.ppuAssessment(membership) !== undefined
    );
  }

  /** P2-3916 (DD-T2): the Lead's step-3 assessment ended `escalated` (`leadEscalatedSql`). */
  leadEscalated(membership: FakeMembership): boolean {
    return this.leadAssessment(membership)?.status === 'escalated';
  }

  /** P2-3916 (DD-T3): the audience of the step an assessment row belongs to (`currentStepAudienceSql`). */
  stepAudienceOf(
    membership: FakeMembership,
    assessment: FakeAssessment | undefined,
  ): StepAudience | null {
    if (assessment === undefined) return null;
    return (
      this.timelines
        .find((t) => t.id === membership.timelineId)
        ?.steps.find((step) => step.position === assessment.stepPosition)
        ?.audience ?? null
    );
  }

  /** The reviewers of an assessment with their nicknames, ordered like the SQL (first action, then user id). */
  reviewersOf(assessmentId: number): ReviewerRecord[] {
    return this.reviewers
      .filter((r) => r.assessmentId === assessmentId)
      .sort(
        (x, y) =>
          x.firstAt.getTime() - y.firstAt.getTime() || x.userId - y.userId,
      )
      .map((r) => ({
        userId: r.userId,
        nickname: this.users.find((u) => u.id === r.userId)?.nickname ?? null,
        asAdmin: r.asAdmin,
        firstAt: r.firstAt,
        lastChangeAt: r.lastChangeAt,
        signedAt: r.signedAt,
      }));
  }

  /** Design 7.6: the assessment holds a sign-off (`signedOffSql`). */
  signedOff(assessmentId: number | undefined): boolean {
    return (
      assessmentId !== undefined &&
      this.reviewers.some(
        (r) => r.assessmentId === assessmentId && r.signedAt !== null,
      )
    );
  }

  /** Statements the services issued since the last `resetStatements()`. */
  statements = 0;
  /** P2-3917 AC6: `reporting_field_changes` rows. */
  reportingChanges: Array<{
    timelineResultId: number;
    fieldKey: string;
    detectedAt: Date;
  }> = [];
  timelines: FakeTimeline[] = [];
  /** `step_two_moves` rows, append-only. */
  stepTwoMoves: FakeStepTwoMove[] = [];
  nextStepTwoMoveId = 1;
  timelineUsers: FakeTimelineUser[] = [];
  memberships: FakeMembership[] = [];
  assessments: FakeAssessment[] = [];
  comments: FakeComment[] = [];
  /** `comment_decisions` rows (round-2 FR-8). */
  commentDecisions: FakeCommentDecision[] = [];
  validations: FakeValidation[] = [];
  /** The append-only audit rows (FR-21). */
  audits: FakeAuditEvent[] = [];
  /** `assessment_reviewers` rows, one per (assessment, user) (round-1 writes only). */
  reviewers: FakeReviewer[] = [];
  /** The append-only `comment_events` rows (ADR-006). */
  commentEvents: FakeCommentEvent[] = [];
  /**
   * How many end UPDATEs matched a row, whatever became of their transaction
   * (it is never undone): with the `status = 'pending'` guard it is the number
   * of ends the database let through, one per assessment (FR-17).
   */
  endUpdatesMatched = 0;
  /** The release rows the ends queued (FR-18). */
  releases: FakeRelease[] = [];
  /** The outbox columns of each release, by assessment id (T-12). */
  releaseMeta = new Map<number, FakeReleaseMeta>();
  nextReleaseId = 500;
  /** The re-lock rows (reopen-step-one) and the reopens they belong to. */
  relocks: FakeRelock[] = [];
  relockMeta = new Map<FakeRelock, FakeRelockMeta>();
  nextRelockId = 800;
  reopens: FakeReopen[] = [];
  /** Release ids (outbox ids) another dispatcher holds `FOR UPDATE`: `SKIP LOCKED` leaves them out of a claim. */
  lockedReleaseIds = new Set<number>();
  /** The saved quick comments of every role. */
  quickComments: FakeQuickComment[] = [];
  nextQuickCommentId = 9000;
  /** The id the write side gives the next comment it inserts. */
  nextCommentId = 7000;
  /**
   * A deferred interleaving: while set, `lockAssessment` waits until this many
   * transactions reached it, then lets them all read the row together. The fake
   * has no row lock, so every one of them reads `pending`: only the conditional
   * end UPDATE (`endAssessment`) can then decide who ends it, which is the
   * guard a finish race stands on (FR-17).
   */
  holdLockUntil: number | null = null;
  private lockArrivals: Array<() => void> = [];
  /**
   * The version `effectiveFor` answers, one per call, then 1 (a first write
   * that races another sees the configuration as it was at ITS read).
   */
  effectiveVersions: number[] = [];
  /**
   * The `markExecuted` calls of committed and in-flight transactions, as
   * `{ key, targetId }`. When `idempotency` is set the call is also made on it
   * (the e2e store the interceptor reserved the key in).
   */
  marks: Array<{ key: string; targetId: number }> = [];
  /** The idempotency store `markExecuted` goes to, when an app wires one. */
  idempotency: Pick<IdempotencyStore, 'markExecuted'> | null = null;
  /** The id the write side gives the next assessment row it creates. */
  nextAssessmentId = 1000;
  /** Transactions the unit of work ran (committed or rolled back). */
  transactions = 0;
  /**
   * Called inside `lockAssessment`, right before the row is read: a deferred
   * interleaving. A test uses it to let another writer commit between the
   * service's reads and the row lock, the way a second request would. It may
   * be async: the lock waits for it, so a whole second request (a finish) can
   * run to its commit while this transaction is in flight, as it does behind a
   * row lock.
   */
  beforeLockAssessment: (() => void | Promise<void>) | null = null;
  /** Called inside `lockTimelineShared`, before the timeline is read: a timeline edit that commits first. */
  beforeLockTimeline: (() => void) | null = null;
  /** The write-port calls of the transactions, in the order they ran: the lock order of design 5. */
  writeLog: string[] = [];
  users: FakeUser[] = [];
  /** P2-3911: `sp_comment_responses` rows (append-only). */
  spResponses: SpResponseRecord[] = [];
  /** P2-3911: `comment_clarification_answers` rows. */
  clarificationAnswers: Array<
    ClarificationAnswerRecord & { authorId: number }
  > = [];
  nextSpResponseId = 3000;
  nextClarificationAnswerId = 4000;
  /** The effective items of `FakeFieldConfigEffective`, by result type. A type with none reads every field Hidden. */
  fieldConfigItems: Record<string, EffectiveFieldConfig['items']> = {};
  /** The items of a PINNED version, by version id then result type: what `versionItems` reads. Nothing falls back to `fieldConfigItems`. */
  versionItems: Record<number, Record<string, ConfigItem[]>> = {};
  /**
   * The cycle's LATEST version items by result type: what `latestVersionItems`
   * reads (F-005). A type with none answers `null`, which production answers
   * only for a cycle with no version: the kept items are then used as they are.
   */
  latestVersionItems: Record<string, ConfigItem[]> = {};
  /** Set to make `effectiveFor` throw `FieldConfigNoVersionError`. */
  noFieldConfigVersion = false;
  /** Set to make `effectiveFor` throw `TimelineNotFoundError` (the timeline vanished between two reads). */
  effectiveTimelineGone = false;

  /** The outbox columns of a release row, created on first use. */
  metaOf(release: FakeRelease): FakeReleaseMeta {
    let meta = this.releaseMeta.get(release.assessmentId);
    if (meta === undefined) {
      meta = {
        id: this.nextReleaseId++,
        attempts: 0,
        leaseUntil: null,
        reason: null,
        sentAt: null,
      };
      this.releaseMeta.set(release.assessmentId, meta);
    }
    return meta;
  }

  /** The outbox columns of a re-lock row, created on first use. */
  relockMetaOf(relock: FakeRelock): FakeRelockMeta {
    let meta = this.relockMeta.get(relock);
    if (meta === undefined) {
      meta = {
        id: this.nextRelockId++,
        attempts: 0,
        leaseUntil: null,
        changesCheckedAt: null,
      };
      this.relockMeta.set(relock, meta);
    }
    return meta;
  }

  resetStatements(): void {
    this.statements = 0;
  }

  /** Called by `lockAssessment`: waits for `holdLockUntil` arrivals when it is set. */
  async arriveAtLock(): Promise<void> {
    if (this.holdLockUntil === null) return;
    await new Promise<void>((resolve) => {
      this.lockArrivals.push(resolve);
      if (this.lockArrivals.length >= (this.holdLockUntil ?? 0)) {
        const waiting = this.lockArrivals;
        this.lockArrivals = [];
        // Released once: a later lock in the same test (a retry, a follow-up request) must not wait for arrivals that never come.
        this.holdLockUntil = null;
        for (const release of waiting) release();
      }
    });
  }
}

function compare(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const left = String(a).toLowerCase();
  const right = String(b).toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

export class InMemoryWorklistStore implements WorklistStore {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  findTimelines(
    userId: number,
    timelineId?: number,
  ): Promise<WorklistTimeline[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.timelines
        .filter((t) => (t.cycleStatus ?? 'active') === 'active')
        .filter((t) => timelineId === undefined || t.id === timelineId)
        .map((t) => ({
          id: t.id,
          cycleId: t.cycleId ?? 1,
          name: t.name,
          kind: t.kind,
          steps: [...t.steps].sort((a, b) => a.position - b.position),
          // changes/move-ahead-early: the EXISTS over `moved_early_at IS NOT NULL` of the adapter.
          movedEarly: this.world.memberships.some(
            (m) => m.timelineId === t.id && (m.movedEarlyAt ?? null) !== null,
          ),
          // changes/round-two-sync-guard (DD-3): the EXISTS over round-2 memberships of the timeline, any state.
          roundTwoHasResults: this.world.memberships.some(
            (m) => m.timelineId === t.id && (m.round ?? 1) === 2,
          ),
          roleCodes: this.world.timelineUsers
            .filter(
              (row) =>
                row.timelineId === t.id &&
                row.userId === userId &&
                row.removed !== true,
            )
            .map((row) => row.roleCode),
        })),
    );
  }

  findPage(criteria: WorklistPageCriteria): Promise<WorklistRecord[]> {
    this.world.statements += 1;
    const { sort, filters } = criteria;
    const q = filters.q?.toLowerCase() ?? null;
    const records = this.listed(criteria)
      .filter((r) => {
        if (filters.statuses.length > 0) {
          if (r.status === null || !filters.statuses.includes(r.status)) {
            return false;
          }
        }
        if (
          filters.programIds.length > 0 &&
          !filters.programIds.includes(r.programId)
        ) {
          return false;
        }
        if (
          filters.resultTypeKeys.length > 0 &&
          !filters.resultTypeKeys.includes(r.resultTypeKey)
        ) {
          return false;
        }
        if (
          filters.kpTypeKeys.length > 0 &&
          (r.kpTypeKey === null ||
            r.kpTypeKey === undefined ||
            !filters.kpTypeKeys.includes(r.kpTypeKey))
        ) {
          return false;
        }
        if (filters.meliaOnly && r.kpIsMelia !== true) return false;
        // @akili-spec changes/worklist-assessor-filter (WAF-R-1): the row's own `assessedBy`, same rule as the SQL predicate.
        if (
          filters.assessorIds.length > 0 &&
          !r.assessedBy.some((u) => filters.assessorIds.includes(u.userId))
        ) {
          return false;
        }
        // changes/result-origin-new-updated (DD-3): same semantics as the SQL; an unknown row matches no origin.
        if (filters.origins.length > 0) {
          const wanted = (origin: 'new' | 'updated') =>
            filters.origins.includes(origin);
          const keep =
            r.isReplicated === true
              ? wanted('updated')
              : r.isReplicated === false
                ? wanted('new')
                : false;
          if (!keep) return false;
        }
        // changes/lead-round-two-worklist-counts (LWC-R-3): the TS twin of `leadPendingWhere`; `none` is a ROUND-2 row with nothing pending.
        if (filters.leadPending.length > 0) {
          const keep = filters.leadPending.some((kind) =>
            kind === 'disagreed'
              ? (r.leadDisagreed ?? 0) > 0
              : kind === 'accepted_unchanged'
                ? (r.leadAcceptedUnchanged ?? 0) > 0
                : r.round === 2 &&
                  (r.leadDisagreed ?? 0) + (r.leadAcceptedUnchanged ?? 0) === 0,
          );
          if (!keep) return false;
        }
        if (q !== null) {
          const byCode = String(r.resultCode).startsWith(q);
          const byTitle = (r.title ?? '').toLowerCase().includes(q);
          if (!byCode && !byTitle) return false;
        }
        return true;
      })
      .map((r) => ({
        ...r,
        sortValue: this.sortValue(r, criteria),
      }));
    const sign = sort.dir === 'asc' ? 1 : -1;
    records.sort(
      (a, b) =>
        sign * compare(a.sortValue, b.sortValue) ||
        a.resultCode - b.resultCode ||
        a.membershipId - b.membershipId,
    );
    const after = criteria.after;
    const kept =
      after === null
        ? records
        : records.filter((r) => {
            const c = sign * compare(r.sortValue, after.value);
            return (
              c > 0 ||
              (c === 0 &&
                (r.resultCode > after.resultCode ||
                  (r.resultCode === after.resultCode &&
                    r.membershipId > after.membershipId)))
            );
          });
    return Promise.resolve(kept.slice(0, criteria.take));
  }

  countByStatus(scope: WorklistScope): Promise<WorklistStatusCount[]> {
    this.world.statements += 1;
    // Grouped like the SQL: by status and by the status of the assessment the count read.
    const groups = new Map<string, WorklistStatusCount>();
    for (const r of this.listed(scope)) {
      const key = `${r.status}|${r.assessmentStatus}`;
      let held = groups.get(key);
      if (held === undefined) {
        held = {
          status: r.status,
          assessmentStatus: r.assessmentStatus,
          count: 0,
          leadValidated: 0,
          leadEscalated: 0,
          leadNotYet: 0,
          leadDisagreedPending: 0,
          leadAcceptedUnchangedPending: 0,
          leadDecided: 0,
        };
        groups.set(key, held);
      }
      held.count += 1;
      // changes/lead-round-two-counts (DD-1): the bucket from the Lead row, never the current step.
      const bucket = this.leadBucket(r);
      if (bucket === 'validated') held.leadValidated! += 1;
      else if (bucket === 'escalated') held.leadEscalated! += 1;
      else if (bucket === 'not_yet') held.leadNotYet! += 1;
      // changes/lead-round-two-worklist-counts (DD-1): the Lead's comment counts, summed per group; the service adds the total.
      const membership = this.world.memberships.find(
        (m) => m.id === r.membershipId,
      );
      if (membership !== undefined) {
        const lead = this.leadCounts(membership, scope);
        held.leadDisagreedPending! += lead.disagreed;
        held.leadAcceptedUnchangedPending! += lead.acceptedUnchanged;
        held.leadDecided! += lead.decided;
      }
    }
    return Promise.resolve([...groups.values()]);
  }

  kpTypes(scope: WorklistScope): Promise<WorklistKpTypeCount[]> {
    this.world.statements += 1;
    // Grouped like the SQL: by key and stored label, case-exact (the `utf8mb4_bin` columns).
    const groups = new Map<string, WorklistKpTypeCount>();
    for (const r of this.listed(scope)) {
      if (r.kpTypeKey === null || r.kpTypeKey === undefined) continue;
      if (r.kpType === null || r.kpType === undefined) continue;
      const id = JSON.stringify([r.kpTypeKey, r.kpType]);
      const held = groups.get(id);
      if (held === undefined) {
        groups.set(id, { typeKey: r.kpTypeKey, type: r.kpType, count: 1 });
      } else {
        held.count += 1;
      }
    }
    return Promise.resolve([...groups.values()]);
  }

  /** @akili-spec changes/worklist-assessor-filter (WAF-R-2): the users of `assessedBy` over the scope, once each. */
  findAssessors(scope: WorklistScope): Promise<WorklistAssessor[]> {
    // The Drizzle adapter runs two reads (round 1 reviewers, round 2 finishers).
    this.world.statements += 2;
    const byId = new Map<number, WorklistAssessor>();
    for (const r of this.listed(scope)) {
      for (const u of r.assessedBy) {
        byId.set(u.userId, { id: u.userId, nickname: u.nickname });
      }
    }
    return Promise.resolve([...byId.values()]);
  }

  /**
   * changes/lead-round-two-counts (DD-1), the TS twin of `leadBucketSumSql`:
   * round 2 only; the membership's own row at the `lead_assessors` step wins
   * (`quality_assessed` validated, `escalated` escalated); otherwise not yet
   * only while the membership is open and pending.
   */
  private leadBucket(record: {
    membershipId: number;
    round: number;
    ended: boolean;
    membershipStatus: TimelineResultStatus;
  }): 'validated' | 'escalated' | 'not_yet' | null {
    if (record.round !== 2) return null;
    const membership = this.world.memberships.find(
      (m) => m.id === record.membershipId,
    );
    if (membership === undefined) return null;
    const lead = this.world.leadAssessment(membership)?.status;
    if (lead === 'quality_assessed') return 'validated';
    if (lead === 'escalated') return 'escalated';
    return !record.ended && record.membershipStatus === 'pending'
      ? 'not_yet'
      : null;
  }

  /**
   * changes/lead-round-two-worklist-counts (design 2, 2.1): the counting rule of
   * `lead-pending.sql.ts` over the world's rows, FAKE ONLY. It proves the service
   * mapping and the case table; that it equals the SQL is pinned by the store
   * specs and walked on qatest, never shown here.
   */
  private leadCounts(
    m: FakeMembership,
    scope: Pick<WorklistScope, 'leadStepState'>,
  ): {
    disagreed: number;
    acceptedUnchanged: number;
    acceptedChanged: number;
    decided: number;
  } {
    const out = {
      disagreed: 0,
      acceptedUnchanged: 0,
      acceptedChanged: 0,
      decided: 0,
    };
    if ((m.round ?? 1) !== 2) return out;
    const w = this.world;
    // The thread: live comments of the previous membership's assessments, no step or timeline filter (DD-2, P-12).
    const prevIds = w.assessments
      .filter(
        (a) =>
          m.previousMembershipId !== undefined &&
          m.previousMembershipId !== null &&
          a.membershipId === m.previousMembershipId,
      )
      .map((a) => a.id);
    const thread = w.comments.filter(
      (c) =>
        prevIds.includes(c.assessmentId) &&
        (c.withdrawnAt ?? null) === null &&
        (c.deletedAt ?? null) === null,
    );
    const leadRow = w.leadAssessment(m);
    // Field facts: the Lead row's pinned version, else the cycle's latest (P-4).
    let items: ConfigItem[];
    if (leadRow === undefined) {
      items = w.latestVersionItems[m.resultTypeKey] ?? [];
    } else {
      const versionId =
        leadRow.fieldConfigVersionId === undefined
          ? (leadRow.fieldConfigVersion ?? 1)
          : leadRow.fieldConfigVersionId;
      items =
        versionId === null
          ? []
          : (w.versionItems[versionId]?.[m.resultTypeKey] ?? []);
    }
    const scopeAll =
      w.memberships.find((x) => x.id === m.previousMembershipId)?.endReason ===
      'not_finished';
    // Decisions possible (DD-6, DD-11): the Lead step open by date, or upcoming and moved early; the membership pending; the Lead row absent or pending.
    const stepOpen =
      scope.leadStepState === 'in_progress' ||
      (scope.leadStepState === 'upcoming' && (m.movedEarlyAt ?? null) !== null);
    const possible =
      stepOpen &&
      (m.status ?? 'pending') === 'pending' &&
      (leadRow === undefined || leadRow.status === 'pending');
    const finished = leadRow !== undefined && leadRow.status !== 'pending';
    for (const c of thread) {
      const item = items.find(
        (i) => i.fieldKey === c.fieldKey && i.visibility === 'assessed',
      );
      if (item === undefined) continue;
      const latest = w.spResponses
        .filter((r) => r.commentId === c.id)
        .sort((a, b) => b.id - a.id)[0];
      const state = programSideState(
        c.state,
        latest?.kind ?? null,
        latest !== undefined &&
          w.clarificationAnswers.some((a) => a.responseId === latest.id),
      );
      const decided = w.commentDecisions.some(
        (d) => d.commentId === c.id && d.roleCode === 'LEAD_ASSESSOR',
      );
      const approved =
        leadRow !== undefined &&
        w.validations.some(
          (v) =>
            v.assessmentId === leadRow.id &&
            v.fieldKey === c.fieldKey &&
            v.validated,
        );
      const changed = (m.changedFields ?? []).includes(c.fieldKey ?? '');
      const accepted = ['accepted', 'accepted_with_comment'].includes(state);
      if (
        ['disagreed', 'open', 'clarification_requested'].includes(state) &&
        (item.isCore || scopeAll)
      ) {
        if (possible && !decided) out.disagreed += 1;
        if (decided || finished) out.decided += 1;
      }
      if (item.isCore && accepted && !changed) {
        if (possible && !decided && !approved) out.acceptedUnchanged += 1;
        if (decided || approved || finished) out.decided += 1;
      }
      if (item.isCore && accepted && changed && possible && !decided) {
        out.acceptedChanged += 1;
      }
    }
    return out;
  }

  /** Memberships the scope lists (T-3 predicate), joined and with the auto-validated hiding. */
  private listed(scope: WorklistScope): Array<
    Omit<WorklistRecord, 'sortValue'> & {
      assessmentStatus: ResultAssessmentStatus | null;
    }
  > {
    // The clock reads 2026-01-01: `open` = in progress, `early` (changes/move-ahead-early-step-two) = upcoming, else closed.
    const step2 = scope.clarificationWindowOpen
      ? { opensAt: '2000-01-01T00:00', closesAt: '2999-01-01T00:00' }
      : scope.clarificationWindowEarly === true
        ? { opensAt: '2999-01-01T00:00', closesAt: '2999-02-01T00:00' }
        : { opensAt: '2000-01-01T00:00', closesAt: '2000-01-02T00:00' };
    const timing = {
      steps: [
        {
          position: 2,
          audience: 'programs' as const,
          opensAt: step2.opensAt as RomeMinute,
          closesAt: step2.closesAt as RomeMinute,
        },
      ],
      now: '2026-01-01T00:00' as RomeMinute,
      hasLoad: true,
    };
    const out: Array<
      Omit<WorklistRecord, 'sortValue'> & {
        assessmentStatus: ResultAssessmentStatus | null;
      }
    > = [];
    for (const m of this.world.memberships) {
      if (m.timelineId !== scope.timelineId) continue;
      const assessment = this.world.currentAssessment(m, scope);
      const anyAssessmentIds = this.world.assessments
        .filter((a) => a.membershipId === m.id)
        .map((a) => a.id);
      const facts: MembershipFacts = {
        resultType: m.resultTypeKey,
        programId: m.programId,
        round: m.round ?? 1,
        status: m.status ?? 'pending',
        ended: m.ended ?? false,
        endReason: m.endReason ?? null,
        leadEscalated: this.world.leadEscalated(m),
        tpbEscalated: this.world.tpbEscalated(m),
        ppuStraight: this.world.ppuStraight(m),
        movedEarly: (m.movedEarlyAt ?? null) !== null,
        movedToStepTwo: (m.movedToStepTwoAt ?? null) !== null,
      };
      const authoredClarification = this.world.comments.some(
        (c) =>
          anyAssessmentIds.includes(c.assessmentId) &&
          c.authorId === scope.userId &&
          c.state === 'clarification_requested',
      );
      if (!listedFor(scope.access, facts, { timing, authoredClarification })) {
        continue;
      }
      const status = statusOf({
        membershipStatus: facts.status,
        endReason: facts.endReason,
        assessmentStatus: assessment?.status ?? null,
        currentStep: this.world.stepAudienceOf(m, assessment),
        ppuStepClosed: scope.ppuStepClosed === true,
        // P-12, as the SQL: the timeline flag OR the row's own stamp (left out stays left out).
        programsStepStarted:
          scope.programsStepStarted === undefined
            ? undefined
            : scope.programsStepStarted ||
              (m.movedToStepTwoAt ?? null) !== null,
        // The two inputs of design 7.6, as the SQL reads them.
        roundOneUnfinished: (m.roundOneUnfinishedAt ?? null) !== null,
        signedOff: this.world.signedOff(assessment?.id),
        hasClarificationThread:
          assessment !== undefined &&
          this.world.comments.some(
            (c) =>
              c.assessmentId === assessment.id &&
              c.state === 'clarification_requested',
          ),
      });
      if (scope.hideAutoValidated && status === 'auto_validated') continue;
      const finisher =
        assessment?.finishedBy === undefined || assessment.finishedBy === null
          ? undefined
          : this.world.users.find((u) => u.id === assessment.finishedBy);
      const lead = this.leadCounts(m, scope);
      out.push({
        membershipId: m.id,
        resultCode: m.resultCode,
        title: m.title,
        updated: facts.round === 2 && (m.changedFields?.length ?? 0) > 0,
        programId: m.programId,
        resultTypeKey: m.resultTypeKey,
        round: facts.round,
        membershipStatus: facts.status,
        ended: facts.ended,
        endReason: facts.endReason,
        leadEscalated: facts.leadEscalated === true,
        tpbEscalated: facts.tpbEscalated === true,
        ppuStraight: facts.ppuStraight === true,
        movedEarly: facts.movedEarly === true,
        kpType: m.kpType ?? null,
        kpTypeKey: m.kpTypeKey ?? null,
        kpIsMelia: m.kpIsMelia ?? null,
        kpGroup: m.kpGroup ?? null,
        isReplicated: m.isReplicated ?? null,
        comments:
          assessment === undefined
            ? 0
            : this.world.comments.filter(
                (c) =>
                  c.assessmentId === assessment.id &&
                  c.state !== 'withdrawn' &&
                  (c.deletedAt ?? null) === null,
              ).length,
        answeredBySp:
          assessment === undefined
            ? 0
            : this.world.comments.filter(
                (c) =>
                  c.assessmentId === assessment.id &&
                  (c.deletedAt ?? null) === null &&
                  ['accepted', 'accepted_with_comment', 'disagreed'].includes(
                    c.state,
                  ),
              ).length,
        // changes/lead-round-two-worklist-counts (DD-1): the Lead's pending kinds of a round-2 row, 0 elsewhere.
        leadDisagreed: lead.disagreed,
        leadAcceptedUnchanged: lead.acceptedUnchanged,
        leadAcceptedChanged: lead.acceptedChanged,
        // Round 1 lists its reviewers (first action first); round 2 its finisher, as before.
        assessedBy:
          facts.round <= 1
            ? assessment === undefined
              ? []
              : this.world.reviewersOf(assessment.id).map((r) => ({
                  userId: r.userId,
                  nickname: r.nickname,
                  asAdmin: r.asAdmin,
                }))
            : finisher === undefined
              ? []
              : [
                  {
                    userId: finisher.id,
                    nickname: finisher.nickname,
                    asAdmin: assessment?.finishedAsAdmin ?? false,
                  },
                ],
        assessmentStatus: assessment?.status ?? null,
        status,
      });
    }
    return out;
  }

  private sortValue(
    r: Omit<WorklistRecord, 'sortValue'>,
    criteria: WorklistPageCriteria,
  ): string | number {
    switch (criteria.sort.key) {
      case 'code':
        return r.resultCode;
      case 'title':
        return r.title ?? '';
      case 'program':
        return criteria.sort.programOrder.indexOf(r.programId) + 1;
      case 'resultType':
        return criteria.sort.resultTypeOrder.indexOf(r.resultTypeKey) + 1;
      case 'comments':
        return r.comments;
      case 'answered':
        return r.answeredBySp;
      case 'assessedBy':
        // The FIRST reviewer's nickname (round 1) or the finisher's (round 2): the head of the list.
        return r.assessedBy[0]?.nickname ?? '';
      case 'status':
        return r.status ?? '';
      case 'leadPending':
        return (r.leadDisagreed ?? 0) + (r.leadAcceptedUnchanged ?? 0);
    }
  }
}

/**
 * "Has a load" = the timeline holds a membership; one statement per call, like the adapter.
 * Unlike the production `DrizzleTimelineLoads`, it does not also count a running load
 * with a live lease. That only moves a step's state and `writable`, never the scope.
 */
export class InMemoryTimelineLoads implements TimelineLoads {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  withLoad(timelineIds: readonly number[]): Promise<ReadonlySet<number>> {
    if (timelineIds.length === 0) return Promise.resolve(new Set<number>());
    this.world.statements += 1;
    return Promise.resolve(
      new Set(
        this.world.memberships
          .map((m) => m.timelineId)
          .filter((id) => timelineIds.includes(id)),
      ),
    );
  }
}

/**
 * The assessment read port over the same world, with the semantics of the
 * Drizzle adapter: the scope is the T-3 predicate `inScope` (the SQL twin is
 * `scopeCondition`), the membership is the latest round inside it (a
 * reviewer's asked round first, F-036), and each
 * call is one counted statement.
 */
export class InMemoryAssessmentStore implements AssessmentStore {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  findMembership(
    criteria: MembershipCriteria,
  ): Promise<MembershipRecord | null> {
    this.world.statements += 1;
    const timeline = this.world.timelines.find(
      (t) => t.id === criteria.timelineId,
    );
    const found = this.world.memberships
      .filter(
        (m) =>
          m.timelineId === criteria.timelineId &&
          m.resultCode === criteria.resultCode,
      )
      .filter((m) => {
        const facts: MembershipFacts = {
          resultType: m.resultTypeKey,
          programId: m.programId,
          round: m.round ?? 1,
          status: m.status ?? 'pending',
          ended: m.ended ?? false,
          endReason: m.endReason ?? null,
          leadEscalated: this.world.leadEscalated(m),
          tpbEscalated: this.world.tpbEscalated(m),
          ppuStraight: this.world.ppuStraight(m),
        };
        return (
          inScope(criteria.access, facts) &&
          (!criteria.access.admin ||
            criteria.round === null ||
            facts.round === criteria.round)
        );
      })
      // F-036: a reviewer's asked round comes first inside its scope (never a filter), then the latest.
      .sort((x, y) => {
        const asked = (m: { round?: number }) =>
          !criteria.access.admin &&
          criteria.round !== null &&
          (m.round ?? 1) === criteria.round
            ? 1
            : 0;
        return asked(y) - asked(x) || (y.round ?? 1) - (x.round ?? 1);
      })[0];
    if (found === undefined) return Promise.resolve(null);
    const assessment = this.world.currentAssessment(found, criteria);
    const finisher =
      assessment?.finishedBy === undefined || assessment.finishedBy === null
        ? undefined
        : this.world.users.find((u) => u.id === assessment.finishedBy);
    const lead = this.world.leadAssessment(found);
    const previous =
      found.previousMembershipId === undefined ||
      found.previousMembershipId === null
        ? undefined
        : this.world.memberships.find(
            (x) => x.id === found.previousMembershipId,
          );
    const tpbRow = this.world.tpbAssessment(found);
    const ppuRow = this.world.ppuAssessment(found);
    const tpbFinisher =
      tpbRow?.finishedBy === undefined || tpbRow.finishedBy === null
        ? undefined
        : this.world.users.find((u) => u.id === tpbRow.finishedBy);
    const leadFinisher =
      lead?.finishedBy === undefined || lead.finishedBy === null
        ? undefined
        : this.world.users.find((u) => u.id === lead.finishedBy);
    return Promise.resolve({
      membershipId: found.id,
      resultCode: found.resultCode,
      resultId: found.resultId ?? found.resultCode,
      phaseYear: found.phaseYear ?? timeline?.cycleYear ?? 2026,
      title: found.title,
      programId: found.programId,
      resultTypeKey: found.resultTypeKey,
      round: found.round ?? 1,
      status: found.status ?? 'pending',
      ended: found.ended ?? false,
      endReason: found.endReason ?? null,
      reportingState: found.reportingState ?? null,
      roundOneUnfinished: (found.roundOneUnfinishedAt ?? null) !== null,
      movedEarly: (found.movedEarlyAt ?? null) !== null,
      movedToStepTwo: (found.movedToStepTwoAt ?? null) !== null,
      // As the Drizzle store: the instant and the move id only on a stamped membership.
      ...((found.movedToStepTwoAt ?? null) !== null &&
      (found.stepTwoMoveId ?? null) !== null
        ? {
            movedToStepTwoAt: found.movedToStepTwoAt,
            stepTwoMoveId: found.stepTwoMoveId,
          }
        : {}),
      signedOff: this.world.signedOff(assessment?.id),
      snapshotSk: found.snapshotSk ?? `SNAP#${found.resultCode}`,
      cycleYear: timeline?.cycleYear ?? 2026,
      reportingPhaseId: timeline?.reportingPhaseId ?? null,
      reportingIpsrPhaseId: timeline?.reportingIpsrPhaseId ?? null,
      previousMembershipId: found.previousMembershipId ?? null,
      // F-064: the previous row's key, with the same default as `snapshotSk` above.
      previousSnapshotSk:
        previous === undefined
          ? null
          : (previous.snapshotSk ?? `SNAP#${previous.resultCode}`),
      changedFields: found.changedFields ?? null,
      previousAssessmentId:
        this.world.assessments.find(
          (x) =>
            found.previousMembershipId !== undefined &&
            x.membershipId === found.previousMembershipId,
        )?.id ?? null,
      // changes/round-one-shared-assessment (FR-11, FR-12): the previous membership's own row, as the statement joins it.
      // escalation/round-2-live-result-list (LRL-R-4): its timeline and round tell an earlier round of this one apart.
      previousTimelineId: previous?.timelineId ?? null,
      previousRound: previous === undefined ? null : (previous.round ?? 1),
      previousEndReason: previous?.endReason ?? null,
      previousUnreviewedKeys: previous?.roundOneUnreviewedKeys ?? null,
      leadAssessment:
        lead === undefined
          ? null
          : {
              id: lead.id,
              status: lead.status,
              stepPosition: lead.stepPosition,
              fieldConfigVersion: lead.fieldConfigVersion ?? 1,
              fieldConfigVersionId:
                lead.fieldConfigVersionId === undefined
                  ? (lead.fieldConfigVersion ?? 1)
                  : lead.fieldConfigVersionId,
              finishedAt: lead.finishedAt ?? null,
              finishedById: leadFinisher?.id ?? null,
              finishedByNickname: leadFinisher?.nickname ?? null,
              finishedAsAdmin: lead.finishedAsAdmin ?? false,
            },
      tpbAssessment:
        tpbRow === undefined
          ? null
          : {
              id: tpbRow.id,
              status: tpbRow.status,
              stepPosition: tpbRow.stepPosition,
              fieldConfigVersion: tpbRow.fieldConfigVersion ?? 1,
              fieldConfigVersionId:
                tpbRow.fieldConfigVersionId === undefined
                  ? (tpbRow.fieldConfigVersion ?? 1)
                  : tpbRow.fieldConfigVersionId,
              finishedAt: tpbRow.finishedAt ?? null,
              finishedById: tpbFinisher?.id ?? null,
              finishedByNickname: tpbFinisher?.nickname ?? null,
              finishedAsAdmin: tpbRow.finishedAsAdmin ?? false,
            },
      ppuAssessment:
        ppuRow === undefined
          ? null
          : {
              id: ppuRow.id,
              status: ppuRow.status,
              stepPosition: ppuRow.stepPosition,
              fieldConfigVersion: ppuRow.fieldConfigVersion ?? 1,
            },
      assessment:
        assessment === undefined
          ? null
          : {
              id: assessment.id,
              status: assessment.status,
              stepPosition: assessment.stepPosition,
              fieldConfigVersion: assessment.fieldConfigVersion ?? 1,
              fieldConfigVersionId:
                assessment.fieldConfigVersionId === undefined
                  ? (assessment.fieldConfigVersion ?? 1)
                  : assessment.fieldConfigVersionId,
              finishedAt: assessment.finishedAt ?? null,
              finishedById: finisher?.id ?? null,
              finishedByNickname: finisher?.nickname ?? null,
              finishedAsAdmin: assessment.finishedAsAdmin ?? false,
            },
    });
  }

  findReviewers(assessmentId: number): Promise<ReviewerRecord[]> {
    this.world.statements += 1;
    return Promise.resolve(this.world.reviewersOf(assessmentId));
  }

  findValidations(assessmentId: number): Promise<ValidationRecord[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.validations
        .filter((v) => v.assessmentId === assessmentId)
        .map(({ fieldKey, validated }) => ({ fieldKey, validated })),
    );
  }

  findComments(assessmentId: number): Promise<CommentRecord[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.comments
        .map((c, index) => ({ c, index }))
        .filter(
          ({ c }) =>
            c.assessmentId === assessmentId && (c.deletedAt ?? null) === null,
        )
        .map(({ c, index }) => commentRecordOf(this.world, c, index)),
    );
  }

  findDecisions(assessmentId: number): Promise<DecisionRecord[]> {
    this.world.statements += 1;
    const rows: DecisionRecord[] = [];
    for (const d of this.world.commentDecisions) {
      if (d.assessmentId !== assessmentId) continue;
      const index = this.world.comments.findIndex(
        (c, i) => (c.id ?? i + 1) === d.commentId,
      );
      const comment = this.world.comments[index];
      if (comment === undefined) continue;
      rows.push({
        commentId: d.commentId,
        fieldKey: comment.fieldKey ?? 'general.title',
        decision: d.decision,
        body: d.body,
        decidedAt: d.decidedAt ?? new Date(0),
        commentState: comment.state,
        commentDeleted: (comment.deletedAt ?? null) !== null,
      });
    }
    return Promise.resolve(rows.sort((x, y) => x.commentId - y.commentId));
  }

  /** One counted statement, like the adapter's single SELECT (round-2 NFR-1). */
  findRoundOneThread(
    assessmentId: number,
    roleCode: string,
  ): Promise<RoundOneThreadRow[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.threadRows([assessmentId], roleCode, null).map(
        ({
          round: _r,
          leadDecision: _d,
          leadDecisionBody: _b,
          leadDecidedAt: _a,
          tpbDecision: _td,
          tpbDecisionBody: _tb,
          tpbDecidedAt: _ta,
          ...row
        }) => row,
      ),
    );
  }

  /** P2-3917 AC6: one counted statement (`buildReportingChangesQuery`). */
  findReportingChanges(
    timelineResultId: number,
  ): Promise<ReportingChangeRecord[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.reportingChanges
        .filter((r) => r.timelineResultId === timelineResultId)
        .sort((x, y) => x.fieldKey.localeCompare(y.fieldKey))
        .map(({ fieldKey, detectedAt }) => ({ fieldKey, detectedAt })),
    );
  }

  /** P2-3916 (DD-T5): the TPB's thread, one counted statement (`buildEscalationThreadQuery`). */
  findEscalationThread(
    assessmentIds: readonly number[],
    roleCode: string,
    contextRoleCode: string,
  ): Promise<EscalationThreadRow[]> {
    if (assessmentIds.length === 0) return Promise.resolve([]);
    this.world.statements += 1;
    return Promise.resolve(
      this.threadRows(assessmentIds, roleCode, contextRoleCode),
    );
  }

  private threadRows(
    assessmentIds: readonly number[],
    roleCode: string,
    contextRoleCode: string | null,
  ): EscalationThreadRow[] {
    const rows: EscalationThreadRow[] = [];
    this.world.comments.forEach((c, index) => {
      if (!assessmentIds.includes(c.assessmentId)) return;
      if (c.state === 'withdrawn' || (c.deletedAt ?? null) !== null) return;
      const record = commentRecordOf(this.world, c, index);
      const own = this.world.spResponses
        .filter((r) => r.commentId === record.id)
        .sort((x, y) => x.id - y.id);
      const latest = own.at(-1);
      const shown = own.filter(
        (r) => r.kind === 'request_clarification' || r.id === latest?.id,
      );
      const decision = this.world.commentDecisions.find(
        (d) => d.commentId === record.id && d.roleCode === roleCode,
      );
      const context =
        contextRoleCode === null
          ? undefined
          : this.world.commentDecisions.find(
              (d) =>
                d.commentId === record.id && d.roleCode === contextRoleCode,
            );
      const tpb =
        contextRoleCode === null
          ? undefined
          : this.world.commentDecisions.find(
              (d) => d.commentId === record.id && d.roleCode === 'TPB',
            );
      const base = {
        commentId: record.id,
        fieldKey: record.fieldKey,
        authorId: record.authorId,
        authorNickname: record.authorNickname,
        authorAsAdmin: record.authorAsAdmin,
        body: record.body,
        state: record.state,
        valueCopy: record.valueCopy,
        valueTruncated: record.valueTruncated,
        createdAt: record.createdAt,
        decision: decision?.decision ?? null,
        decisionBody: decision?.body ?? null,
        decidedAt:
          decision === undefined
            ? null
            : (decision.decidedAt ?? record.createdAt),
        round: record.round,
        leadDecision: context?.decision ?? null,
        leadDecisionBody: context?.body ?? null,
        leadDecidedAt:
          context === undefined
            ? null
            : (context.decidedAt ?? record.createdAt),
        tpbDecision: tpb?.decision ?? null,
        tpbDecisionBody: tpb?.body ?? null,
        tpbDecidedAt:
          tpb === undefined ? null : (tpb.decidedAt ?? record.createdAt),
      };
      const lines = shown.length === 0 ? [undefined] : shown;
      for (const response of lines) {
        const answer =
          response === undefined
            ? undefined
            : this.world.clarificationAnswers.find(
                (x) => x.responseId === response.id,
              );
        rows.push({
          ...base,
          responseId: response?.id ?? null,
          responseKind: response?.kind ?? null,
          responseBody: response?.body ?? null,
          responderName: response?.responderName ?? null,
          respondedAt: response?.createdAt ?? null,
          answerBody: answer?.body ?? null,
          answeredAt: answer?.createdAt ?? null,
        });
      }
    });
    rows.sort(
      (x, y) =>
        x.fieldKey.localeCompare(y.fieldKey) ||
        x.createdAt.getTime() - y.createdAt.getTime() ||
        x.commentId - y.commentId ||
        (x.responseId ?? 0) - (y.responseId ?? 0),
    );
    return rows;
  }

  listQuickComments(roleCode: string): Promise<QuickCommentRecord[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.quickComments
        .filter((q) => q.roleCode === roleCode)
        .sort(
          (x, y) =>
            y.createdAt.getTime() - x.createdAt.getTime() || y.id - x.id,
        )
        .map(({ id, body, createdAt, createdBy }) => ({
          id,
          body,
          createdAt,
          createdBy,
        })),
    );
  }

  findCommentContext(commentId: number): Promise<CommentContext | null> {
    this.world.statements += 1;
    const index = this.world.comments.findIndex(
      (c, i) => (c.id ?? i + 1) === commentId,
    );
    const comment = this.world.comments[index];
    if (comment === undefined) return Promise.resolve(null);
    const assessment = this.world.assessments.find(
      (a) => a.id === comment.assessmentId,
    );
    const membership = this.world.memberships.find(
      (m) => m.id === assessment?.membershipId,
    );
    if (assessment === undefined || membership === undefined) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      ...commentRecordOf(this.world, comment, index),
      assessmentId: assessment.id,
      timelineResultId: membership.id,
      timelineId: membership.timelineId,
      resultCode: membership.resultCode,
    });
  }
}

/** A stored fake comment as the read port returns it (the join with the author's nickname). */
function commentRecordOf(
  world: InMemoryAssessmentWorld,
  c: FakeComment,
  index: number,
): CommentRecord {
  const createdAt = c.createdAt ?? new Date('2026-03-10T09:00:00.000Z');
  return {
    id: c.id ?? index + 1,
    fieldKey: c.fieldKey ?? 'general.title',
    authorId: c.authorId,
    authorNickname:
      world.users.find((u) => u.id === c.authorId)?.nickname ?? null,
    authorAsAdmin: c.actedAsAdmin ?? false,
    body: c.body ?? 'A comment',
    state: c.state,
    stepPosition: c.stepPosition ?? 1,
    round: c.round ?? 1,
    valueCopy: c.valueCopy ?? { value: null },
    valueTruncated: c.valueTruncated ?? false,
    createdAt,
    withdrawnAt: c.state === 'withdrawn' ? (c.withdrawnAt ?? createdAt) : null,
  };
}

/**
 * `FieldConfigEffective` over the world, counting what production runs.
 * `effectiveFor` is FIVE statements: `listTimelineStarts` is three (the
 * timelines, their steps, their scope rows), then `listVersions` and
 * `listVersionItems`. `versionItems` is ONE (`listVersionItems`).
 * `latestVersionItems` is TWO (`listVersions`, `listVersionItems`). The e2e
 * statement budget (NFR-2) is therefore the real one.
 */
export class FakeFieldConfigEffective implements FieldConfigEffective {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  effectiveFor(
    _cycleId: number,
    timelineId: number,
    resultTypeKey: string,
  ): Promise<EffectiveFieldConfig> {
    this.world.statements += 5;
    if (this.world.effectiveTimelineGone) {
      return Promise.reject(new TimelineNotFoundError(timelineId));
    }
    if (this.world.noFieldConfigVersion) {
      return Promise.reject(new FieldConfigNoVersionError(timelineId));
    }
    return Promise.resolve({
      timelineId,
      resultTypeKey,
      version: this.world.effectiveVersions.shift() ?? 1,
      provisional: false,
      items: this.world.fieldConfigItems[resultTypeKey] ?? [],
    });
  }

  /**
   * The cycle's latest version (F-012): the same five statements, flags and
   * version queue as `effectiveFor`; its items are `latestVersionItems` when a
   * test sets them (the latest differs from what the timeline keeps), else the
   * same `fieldConfigItems`.
   */
  currentFor(
    cycleId: number,
    timelineId: number,
    resultTypeKey: string,
  ): Promise<EffectiveFieldConfig> {
    const latest = this.world.latestVersionItems[resultTypeKey];
    return this.effectiveFor(cycleId, timelineId, resultTypeKey).then(
      (effective) =>
        latest === undefined ? effective : { ...effective, items: latest },
    );
  }

  versionItems(
    versionId: number,
    resultTypeKey: string,
  ): Promise<ConfigItem[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.versionItems[versionId]?.[resultTypeKey] ?? [],
    );
  }
  latestVersionItems(
    _cycleId: number,
    resultTypeKey: string,
  ): Promise<ConfigItem[] | null> {
    this.world.statements += 2;
    return Promise.resolve(
      this.world.latestVersionItems[resultTypeKey] ?? null,
    );
  }
}

/**
 * The write port over the world, with the semantics of the Drizzle adapter:
 * `ensureAssessment` keeps an existing row (the duplicate-key no-op),
 * `lockAssessment` reads the row as it is at the moment of the lock, and each
 * call is as many counted statements as the adapter runs.
 *
 * Limitation: the fake holds no row locks, and `ensureAssessment` does not WAIT
 * on a duplicate insert. In MySQL a second first writer blocks on the first
 * one's uncommitted row until it commits or rolls back, so a writer that found
 * the duplicate never relies on a row that then vanishes. Here the first
 * inserter's row is visible at once and its undo log removes it on a rollback,
 * so a second first writer that took the duplicate no-op would lose the row
 * under it (MySQL cannot do that). Tests that need the winner's row seed it,
 * or race writers on an existing row.
 */
export class InMemoryAssessmentWriteStore implements AssessmentWriteStore {
  /**
   * `undo` is the transaction's own undo log: every mutation pushes its inverse,
   * and a rollback runs it backwards. A rollback therefore undoes ONLY what its
   * transaction wrote, never another transaction's commit in between.
   */
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly undo: Array<() => void> = [],
  ) {}

  lockTimelineShared(timelineId: number): Promise<WorklistStep[] | null> {
    this.world.statements += 2;
    this.world.writeLog.push('lockTimelineShared');
    this.world.beforeLockTimeline?.();
    const timeline = this.world.timelines.find((t) => t.id === timelineId);
    return Promise.resolve(
      timeline === undefined
        ? null
        : [...timeline.steps].sort((a, b) => a.position - b.position),
    );
  }

  ensureAssessment(row: NewAssessmentRow): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('ensureAssessment');
    const exists = this.world.assessments.some(
      (a) =>
        a.membershipId === row.timelineResultId &&
        a.stepPosition === row.stepPosition,
    );
    if (!exists) {
      const created: FakeAssessment = {
        id: this.world.nextAssessmentId++,
        membershipId: row.timelineResultId,
        stepPosition: row.stepPosition,
        status: 'pending',
        fieldConfigVersion: row.fieldConfigVersion,
        roleCode: row.roleCode,
        createdBy: row.createdBy,
      };
      this.world.assessments.push(created);
      this.undo.push(() => {
        this.world.assessments = this.world.assessments.filter(
          (a) => a !== created,
        );
      });
    }
    return Promise.resolve();
  }

  async lockAssessment(
    timelineResultId: number,
    stepPosition: number,
  ): Promise<LockedAssessment | undefined> {
    this.world.statements += 1;
    this.world.writeLog.push('lockAssessment');
    await this.world.beforeLockAssessment?.();
    await this.world.arriveAtLock();
    const row = this.world.assessments.find(
      (a) =>
        a.membershipId === timelineResultId && a.stepPosition === stepPosition,
    );
    return row === undefined
      ? undefined
      : {
          id: row.id,
          status: row.status,
          fieldConfigVersion: row.fieldConfigVersion ?? 1,
          membershipEnded:
            this.world.memberships.find((m) => m.id === timelineResultId)
              ?.ended ?? false,
          membershipMovedToStepTwo:
            (this.world.memberships.find((m) => m.id === timelineResultId)
              ?.movedToStepTwoAt ?? null) !== null,
        };
  }

  findReviewers(assessmentId: number): Promise<ReviewerRecord[]> {
    // A read in the transaction: counted as a statement, not a write (the write log pins writes and their order).
    this.world.statements += 1;
    return Promise.resolve(this.world.reviewersOf(assessmentId));
  }

  findValidations(assessmentId: number): Promise<ValidationRecord[]> {
    this.world.statements += 1;
    this.world.writeLog.push('findValidations');
    return Promise.resolve(
      this.world.validations
        .filter((v) => v.assessmentId === assessmentId)
        .map(({ fieldKey, validated }) => ({ fieldKey, validated })),
    );
  }

  upsertValidations(
    assessmentId: number,
    rows: readonly ValidationWrite[],
  ): Promise<void> {
    if (rows.length === 0) return Promise.resolve();
    this.world.statements += 1;
    this.world.writeLog.push('upsertValidations');
    for (const row of rows) {
      const held = this.world.validations.find(
        (v) => v.assessmentId === assessmentId && v.fieldKey === row.fieldKey,
      );
      if (held === undefined) {
        const created = { assessmentId, ...row };
        this.world.validations.push(created);
        this.undo.push(() => {
          this.world.validations = this.world.validations.filter(
            (v) => v !== created,
          );
        });
      } else {
        const before = held.validated;
        held.validated = row.validated;
        this.undo.push(() => {
          held.validated = before;
        });
      }
    }
    return Promise.resolve();
  }

  insertAudit(event: AuditEventWrite): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('insertAudit');
    const row = { ...event };
    this.world.audits.push(row);
    this.undo.push(() => {
      this.world.audits = this.world.audits.filter((a) => a !== row);
    });
    return Promise.resolve();
  }

  upsertReviewer(write: ReviewerWrite): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('upsertReviewer');
    const held = this.world.reviewers.find(
      (r) => r.assessmentId === write.assessmentId && r.userId === write.userId,
    );
    if (held === undefined) {
      const created: FakeReviewer = {
        assessmentId: write.assessmentId,
        userId: write.userId,
        asAdmin: write.asAdmin,
        firstAt: write.at,
        lastAt: write.at,
        lastChangeAt:
          write.signoff === true || write.end === true ? null : write.at,
        signedAt: write.signoff === true ? write.at : null,
      };
      this.world.reviewers.push(created);
      this.undo.push(() => {
        this.world.reviewers = this.world.reviewers.filter(
          (r) => r !== created,
        );
      });
    } else {
      // The same ON DUPLICATE KEY UPDATE: `first_at` stays, the rest follows the write.
      const before = { ...held };
      held.lastAt = write.at;
      held.asAdmin = write.asAdmin;
      if (write.signoff === true) held.signedAt = write.at;
      else if (write.end !== true) held.lastChangeAt = write.at;
      this.undo.push(() => {
        Object.assign(held, before);
      });
    }
    return Promise.resolve();
  }

  keepUnreviewedKeys(
    membershipId: number,
    keys: readonly string[],
  ): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('keepUnreviewedKeys');
    const membership = this.world.memberships.find(
      (m) => m.id === membershipId,
    );
    if (membership !== undefined) {
      const before = membership.roundOneUnreviewedKeys;
      membership.roundOneUnreviewedKeys = [...keys];
      this.undo.push(() => {
        membership.roundOneUnreviewedKeys = before;
      });
    }
    return Promise.resolve();
  }

  insertComment(row: NewCommentRow): Promise<number> {
    this.world.statements += 1;
    this.world.writeLog.push('insertComment');
    const id = this.world.nextCommentId++;
    const created: FakeComment = {
      id,
      assessmentId: row.assessmentId,
      authorId: row.authorId,
      state: 'open',
      fieldKey: row.fieldKey,
      body: row.body,
      createdAt: row.at,
      valueCopy: row.valueCopy,
      valueTruncated: row.valueTruncated,
      stepPosition: row.stepPosition,
      round: row.round,
      actedAsAdmin: row.asAdmin === true ? true : undefined,
    };
    this.world.comments.push(created);
    this.undo.push(() => {
      this.world.comments = this.world.comments.filter((c) => c !== created);
    });
    return Promise.resolve(id);
  }

  withdrawComment(commentId: number, at: Date): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('withdrawComment');
    const held = this.world.comments.find(
      (c, i) => (c.id ?? i + 1) === commentId,
    );
    // The conditional UPDATE: it matches the row only while it is `open`.
    // ... and while it is not deleted (a delete wins over a withdraw).
    if (
      held === undefined ||
      held.state !== 'open' ||
      (held.deletedAt ?? null) !== null
    ) {
      return Promise.resolve(false);
    }
    held.state = 'withdrawn';
    held.withdrawnAt = at;
    this.undo.push(() => {
      held.state = 'open';
      held.withdrawnAt = null;
    });
    return Promise.resolve(true);
  }

  deleteComment(
    commentId: number,
    actorId: number,
    at: Date,
  ): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('deleteComment');
    const held = this.world.comments.find(
      (c, i) => (c.id ?? i + 1) === commentId,
    );
    // The conditional UPDATE: only a comment that is not deleted and that no
    // program response points at.
    if (
      held === undefined ||
      (held.deletedAt ?? null) !== null ||
      this.world.spResponses.some((r) => r.commentId === commentId)
    ) {
      return Promise.resolve(false);
    }
    held.deletedAt = at;
    held.deletedBy = actorId;
    this.undo.push(() => {
      held.deletedAt = null;
      held.deletedBy = null;
    });
    return Promise.resolve(true);
  }

  insertCommentEvent(event: CommentEventWrite): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('insertCommentEvent');
    const row = { ...event };
    this.world.commentEvents.push(row);
    this.undo.push(() => {
      this.world.commentEvents = this.world.commentEvents.filter(
        (e) => e !== row,
      );
    });
    return Promise.resolve();
  }

  endAssessment(end: AssessmentEndWrite): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('endAssessment');
    const held = this.world.assessments.find((a) => a.id === end.assessmentId);
    // The conditional UPDATE: it matches the row only while it is `pending`.
    if (held === undefined || held.status !== 'pending') {
      return Promise.resolve(false);
    }
    this.world.endUpdatesMatched += 1;
    held.status = end.status;
    held.finishedBy = end.actorId;
    held.finishedAt = end.at;
    held.finishedAsAdmin = end.asAdmin === true ? true : undefined;
    // The system end: `finished_by` NULL with `ended_by_system = 1`, as the real UPDATE writes them.
    held.endedBySystem = end.actorId === null ? true : undefined;
    this.undo.push(() => {
      held.status = 'pending';
      held.finishedBy = null;
      held.finishedAt = null;
      held.finishedAsAdmin = undefined;
      held.endedBySystem = undefined;
    });
    return Promise.resolve(true);
  }

  findCommentedFieldKeys(assessmentId: number): Promise<string[]> {
    this.world.statements += 1;
    this.world.writeLog.push('findCommentedFieldKeys');
    return Promise.resolve([
      ...new Set(
        this.world.comments
          .filter(
            (c) => c.assessmentId === assessmentId && c.state !== 'withdrawn',
          )
          .map((c) => c.fieldKey ?? 'general.title'),
      ),
    ]);
  }

  /** In the transaction: the world already holds this transaction's own writes, so the read store's answer is the stored one. */
  findComments(assessmentId: number): Promise<CommentRecord[]> {
    this.world.writeLog.push('findComments');
    return new InMemoryAssessmentStore(this.world).findComments(assessmentId);
  }

  findReportingChanges(
    timelineResultId: number,
  ): Promise<ReportingChangeRecord[]> {
    this.world.writeLog.push('findReportingChanges');
    return new InMemoryAssessmentStore(this.world).findReportingChanges(
      timelineResultId,
    );
  }

  findLiveCommentedFieldKeys(assessmentId: number): Promise<string[]> {
    this.world.statements += 1;
    this.world.writeLog.push('findLiveCommentedFieldKeys');
    return Promise.resolve([
      ...new Set(
        this.world.comments
          .filter(
            (c) =>
              c.assessmentId === assessmentId &&
              c.state !== 'withdrawn' &&
              (c.deletedAt ?? null) === null,
          )
          .map((c) => c.fieldKey ?? 'general.title'),
      ),
    ]);
  }

  findLiveCommentStates(assessmentId: number): Promise<LiveCommentState[]> {
    this.world.statements += 1;
    this.world.writeLog.push('findLiveCommentStates');
    return Promise.resolve(
      this.world.comments
        .map((c, i) => ({ c, id: c.id ?? i + 1 }))
        .filter(
          ({ c }) =>
            c.assessmentId === assessmentId &&
            c.state !== 'withdrawn' &&
            (c.deletedAt ?? null) === null,
        )
        .map(({ c, id }) => ({
          id,
          fieldKey: c.fieldKey ?? 'general.title',
          state: c.state,
        })),
    );
  }

  markCommentsVisible(assessmentId: number, at: Date): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('markCommentsVisible');
    for (const comment of this.world.comments) {
      if (
        comment.assessmentId !== assessmentId ||
        comment.state === 'withdrawn' ||
        (comment.deletedAt ?? null) !== null ||
        (comment.visibleToProgramAt ?? null) !== null
      ) {
        continue;
      }
      comment.visibleToProgramAt = at;
      this.undo.push(() => {
        comment.visibleToProgramAt = null;
      });
    }
    return Promise.resolve();
  }

  insertRelease(row: NewReleaseRow): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('insertRelease');
    // The unique key `uq_assessment_releases_assessment`: one release per end.
    if (this.world.releases.some((r) => r.assessmentId === row.assessmentId)) {
      return Promise.reject(
        Object.assign(new Error('Duplicate entry'), {
          code: 'ER_DUP_ENTRY',
          errno: 1062,
        }),
      );
    }
    const created: FakeRelease = { ...row, status: 'pending' };
    this.world.releases.push(created);
    this.undo.push(() => {
      this.world.releases = this.world.releases.filter((r) => r !== created);
    });
    return Promise.resolve();
  }

  lockDecisionTarget(commentId: number): Promise<DecisionTarget | undefined> {
    this.world.statements += 1;
    this.world.writeLog.push('lockDecisionTarget');
    const index = this.world.comments.findIndex(
      (c, i) => (c.id ?? i + 1) === commentId,
    );
    const comment = this.world.comments[index];
    if (comment === undefined) return Promise.resolve(undefined);
    return Promise.resolve({
      id: commentId,
      assessmentId: comment.assessmentId,
      authorId: comment.authorId,
      fieldKey: comment.fieldKey ?? 'general.title',
      state: comment.state,
      deleted: (comment.deletedAt ?? null) !== null,
    });
  }

  /** P2-3917 AC6: insert-ignore, the first date stays (`buildRecordReportingChanges`). */
  recordReportingChanges(
    timelineResultId: number,
    fieldKeys: readonly string[],
    at: Date,
  ): Promise<void> {
    if (fieldKeys.length === 0) return Promise.resolve();
    this.world.writeLog.push('recordReportingChanges');
    for (const fieldKey of fieldKeys) {
      if (
        !this.world.reportingChanges.some(
          (r) =>
            r.timelineResultId === timelineResultId && r.fieldKey === fieldKey,
        )
      ) {
        this.world.reportingChanges.push({
          timelineResultId,
          fieldKey,
          detectedAt: at,
        });
      }
    }
    return Promise.resolve();
  }

  findDecisions(assessmentId: number): Promise<DecisionRecord[]> {
    this.world.writeLog.push('findDecisions');
    return new InMemoryAssessmentStore(this.world).findDecisions(assessmentId);
  }

  upsertDecision(write: DecisionWrite): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('upsertDecision');
    const held = this.world.commentDecisions.find(
      (d) => d.commentId === write.commentId && d.roleCode === write.roleCode,
    );
    if (held === undefined) {
      const created: FakeCommentDecision = {
        commentId: write.commentId,
        assessmentId: write.assessmentId,
        roleCode: write.roleCode,
        decision: write.decision,
        body: write.body,
        decidedAt: write.at,
        decidedBy: write.actorId,
        updatedAt: write.at,
        actedAsAdmin: write.asAdmin === true ? true : undefined,
      };
      this.world.commentDecisions.push(created);
      this.undo.push(() => {
        this.world.commentDecisions = this.world.commentDecisions.filter(
          (d) => d !== created,
        );
      });
    } else {
      const before = { ...held };
      Object.assign(held, {
        decision: write.decision,
        body: write.body,
        decidedAt: write.at,
        decidedBy: write.actorId,
        updatedAt: write.at,
        actedAsAdmin: write.asAdmin === true ? true : undefined,
      });
      this.undo.push(() => {
        Object.assign(held, before);
      });
    }
    return Promise.resolve();
  }

  deleteDecision(commentId: number, roleCode: string): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('deleteDecision');
    const held = this.world.commentDecisions.find(
      (d) => d.commentId === commentId && d.roleCode === roleCode,
    );
    if (held === undefined) return Promise.resolve(false);
    this.world.commentDecisions = this.world.commentDecisions.filter(
      (d) => d !== held,
    );
    this.undo.push(() => {
      this.world.commentDecisions.push(held);
    });
    return Promise.resolve(true);
  }

  setCommentState(
    commentId: number,
    from: CommentState,
    to: CommentState,
  ): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('setCommentState');
    const held = this.world.comments.find(
      (c, i) => (c.id ?? i + 1) === commentId,
    );
    // The conditional UPDATE: it matches the row only while it is in `from`.
    if (held === undefined || held.state !== from) {
      return Promise.resolve(false);
    }
    held.state = to;
    this.undo.push(() => {
      held.state = from;
    });
    return Promise.resolve(true);
  }

  saveQuickComment(row: NewQuickCommentRow): Promise<SavedQuickComment> {
    this.world.statements += 1;
    this.world.writeLog.push('saveQuickComment');
    const existing = this.world.quickComments.find(
      (q) => q.roleCode === row.roleCode && q.bodyHash === row.bodyHash,
    );
    if (existing !== undefined) {
      this.world.statements += 1;
      return Promise.resolve({
        id: existing.id,
        body: existing.body,
        createdAt: existing.createdAt,
        createdBy: existing.createdBy,
        created: false,
      });
    }
    const created: FakeQuickComment = {
      id: this.world.nextQuickCommentId++,
      roleCode: row.roleCode,
      body: row.body,
      bodyHash: row.bodyHash,
      createdBy: row.createdBy,
      createdAt: row.at,
    };
    this.world.quickComments.push(created);
    this.undo.push(() => {
      this.world.quickComments = this.world.quickComments.filter(
        (q) => q !== created,
      );
    });
    return Promise.resolve({
      id: created.id,
      body: created.body,
      createdAt: created.createdAt,
      createdBy: created.createdBy,
      created: true,
    });
  }

  lockQuickComment(id: number): Promise<LockedQuickComment | undefined> {
    this.world.statements += 1;
    const row = this.world.quickComments.find((q) => q.id === id);
    return Promise.resolve(
      row === undefined
        ? undefined
        : {
            id: row.id,
            roleCode: row.roleCode,
            body: row.body,
            createdAt: row.createdAt,
            createdBy: row.createdBy,
          },
    );
  }

  updateQuickComment(
    id: number,
    body: string,
    bodyHash: string,
  ): Promise<QuickCommentUpdate> {
    this.world.statements += 1;
    this.world.writeLog.push('updateQuickComment');
    const row = this.world.quickComments.find((q) => q.id === id);
    if (row === undefined) return Promise.resolve('updated');
    if (
      this.world.quickComments.some(
        (q) =>
          q.id !== id && q.roleCode === row.roleCode && q.bodyHash === bodyHash,
      )
    ) {
      return Promise.resolve('duplicate');
    }
    const before = { body: row.body, bodyHash: row.bodyHash };
    row.body = body;
    row.bodyHash = bodyHash;
    this.undo.push(() => {
      row.body = before.body;
      row.bodyHash = before.bodyHash;
    });
    return Promise.resolve('updated');
  }

  deleteQuickComment(id: number): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('deleteQuickComment');
    const before = this.world.quickComments;
    this.world.quickComments = before.filter((q) => q.id !== id);
    this.undo.push(() => {
      this.world.quickComments = before;
    });
    return Promise.resolve();
  }
}

/**
 * The outbox on the pool (T-12). The claim is atomic, as the real one is (the
 * due ids are read `FOR UPDATE SKIP LOCKED` and leased in one transaction): a
 * row leased by one dispatcher is not due for the next until the lease passes.
 */
export class InMemoryReleaseStore implements ReleaseStore {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  /** The backoff (one conditional UPDATE): only a row still `pending` and still at the claim's `attempts`. */
  deferUntil(
    ids: readonly number[],
    until: Date,
    attempts: number,
  ): Promise<void> {
    this.world.writeLog.push('deferUntil');
    for (const release of this.world.releases) {
      const meta = this.world.metaOf(release);
      if (
        release.status === 'pending' &&
        meta.attempts === attempts &&
        ids.includes(meta.id)
      ) {
        meta.leaseUntil = until;
      }
    }
    return Promise.resolve();
  }

  listStuck(minAttempts: number): Promise<StuckRelease[]> {
    return Promise.resolve(
      this.world.releases
        .filter((release) => release.status === 'pending')
        .map((release) => this.world.metaOf(release))
        .filter((meta) => meta.attempts >= minAttempts)
        .map((meta) => ({ id: meta.id, attempts: meta.attempts }))
        .sort((a, b) => a.id - b.id),
    );
  }

  claimDue(
    clock: () => Date,
    leaseMs: number,
    limit: number,
    options: ClaimOptions = {},
  ): Promise<DueRelease[]> {
    this.world.writeLog.push('claimDue');
    const now = clock();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    // The same cut-off as the real claim: beyond it only a backoff can have put the lease.
    const beyond = new Date(now.getTime() + leaseMs + IN_FLIGHT_TOLERANCE_MS);
    const dueRows = this.world.releases
      .filter((release) => {
        const meta = this.world.metaOf(release);
        return (
          release.status === 'pending' &&
          // reopen-step-one (DD-14): a result with a `pending` re-lock waits, as in the real claim.
          !this.world.relocks.some(
            (relock) =>
              relock.timelineResultId === release.timelineResultId &&
              relock.status === 'pending',
          ) &&
          !(options.skipIds ?? []).includes(meta.id) &&
          (meta.leaseUntil === null ||
            meta.leaseUntil < now ||
            (options.ignoreBackoff === true && meta.leaseUntil > beyond))
        );
      })
      .sort((a, b) => this.world.metaOf(a).id - this.world.metaOf(b).id);
    // The due years, the one with the oldest due row first (the real read takes no lock).
    const years = [...new Set(dueRows.map((r) => r.phaseYear))].slice(0, 10);
    // ONE claim is ONE send batch: the first year with a row it can lock; `SKIP LOCKED` leaves the held rows out, then `LIMIT`, and only then the result-id dedupe, as the real claim does.
    let due: FakeRelease[] = [];
    for (const year of years) {
      const read = dueRows
        .filter(
          (r) =>
            r.phaseYear === year &&
            !this.world.lockedReleaseIds.has(this.world.metaOf(r).id),
        )
        .slice(0, limit);
      const seen = new Set<number>();
      due = read.filter((r) => !seen.has(r.resultId) && seen.add(r.resultId));
      if (due.length > 0) break;
    }
    return Promise.resolve(
      due.map((release) => {
        const meta = this.world.metaOf(release);
        meta.leaseUntil = leaseUntil;
        // A tinyint: the real claim stops at 255.
        meta.attempts = Math.min(meta.attempts + 1, 255);
        const membership = this.world.memberships.find(
          (m) => m.id === release.timelineResultId,
        );
        return {
          id: meta.id,
          assessmentId: release.assessmentId,
          timelineId: membership?.timelineId ?? 0,
          timelineResultId: release.timelineResultId,
          resultId: release.resultId,
          phaseYear: release.phaseYear,
          outcome: release.outcome,
          attempts: meta.attempts,
          leaseUntil,
        };
      }),
    );
  }

  list(status: ReleaseListStatus): Promise<ReleaseListItem[]> {
    return Promise.resolve(
      this.world.releases
        .filter((release) => release.status === status)
        .map((release) => {
          const meta = this.world.metaOf(release);
          const membership = this.world.memberships.find(
            (m) => m.id === release.timelineResultId,
          );
          const timeline = this.world.timelines.find(
            (t) => t.id === membership?.timelineId,
          );
          return {
            id: meta.id,
            timeline: { id: timeline?.id ?? 0, name: timeline?.name ?? '' },
            resultCode: membership?.resultCode ?? 0,
            outcome: release.outcome,
            status: release.status,
            attempts: meta.attempts,
            reason: meta.reason,
            createdAt: release.at,
          };
        })
        .sort((a, b) => a.id - b.id),
    );
  }
}

/** The release statements of one ack transaction, with the undo log of its unit of work. */
export class InMemoryReleaseWriteStore implements ReleaseWriteStore {
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly undo: Array<() => void>,
  ) {}

  lockAssessment(
    assessmentId: number,
  ): Promise<LockedReleaseAssessment | undefined> {
    this.world.writeLog.push('lockReleaseAssessment');
    const row = this.world.assessments.find((a) => a.id === assessmentId);
    return Promise.resolve(
      row === undefined
        ? undefined
        : {
            id: row.id,
            finishedBy: row.finishedBy ?? null,
            endedBySystem: row.endedBySystem ?? false,
          },
    );
  }

  settle(settle: ReleaseSettle): Promise<boolean> {
    this.world.writeLog.push('settleRelease');
    const release = this.world.releases.find(
      (r) => this.world.metaOf(r).id === settle.id,
    );
    // The conditional UPDATE: it matches the row only while it is `pending`.
    if (release === undefined || release.status !== 'pending') {
      return Promise.resolve(false);
    }
    const meta = this.world.metaOf(release);
    release.status = settle.status;
    meta.reason = settle.reason;
    meta.sentAt = settle.status === 'sent' ? settle.at : null;
    this.undo.push(() => {
      release.status = 'pending';
      meta.reason = null;
      meta.sentAt = null;
    });
    return Promise.resolve(true);
  }

  lastEndActor(
    assessmentId: number,
  ): Promise<{ actorId: number | null } | undefined> {
    this.world.writeLog.push('lastEndActor');
    const ends = this.world.audits.filter(
      (a) =>
        a.assessmentId === assessmentId && END_AUDIT_ACTIONS.includes(a.action),
    );
    const last = ends[ends.length - 1];
    return Promise.resolve(
      last === undefined ? undefined : { actorId: last.actorId },
    );
  }

  readState(id: number): Promise<ReleaseRowState | undefined> {
    this.world.writeLog.push('readReleaseState');
    const release = this.world.releases.find(
      (r) => this.world.metaOf(r).id === id,
    );
    return Promise.resolve(
      release === undefined
        ? undefined
        : { status: release.status, reopenId: release.reopenId ?? null },
    );
  }

  settleCancelled(settle: {
    id: number;
    reason: string | null;
    at: Date;
  }): Promise<boolean> {
    this.world.writeLog.push('settleCancelledRelease');
    const release = this.world.releases.find(
      (r) => this.world.metaOf(r).id === settle.id,
    );
    // The conditional UPDATE: it matches the row only while it is `cancelled`.
    if (release === undefined || release.status !== 'cancelled') {
      return Promise.resolve(false);
    }
    const meta = this.world.metaOf(release);
    release.status = 'sent';
    release.supersededAt = settle.at;
    meta.reason = settle.reason;
    meta.sentAt = settle.at;
    this.undo.push(() => {
      release.status = 'cancelled';
      delete release.supersededAt;
      meta.reason = null;
      meta.sentAt = null;
    });
    return Promise.resolve(true);
  }

  queueRelock(relock: LateRelock): Promise<void> {
    this.world.writeLog.push('queueRelock');
    // The unique key (reopen, membership): a re-lock the reopen queued earlier stays; a `qaed` ack turns a still-`pending` one into `not_taken`.
    const queued = this.world.relocks.find(
      (r) =>
        r.reopenId === relock.reopenId &&
        r.timelineResultId === relock.timelineResultId,
    );
    if (queued !== undefined) {
      if (relock.status === 'not_taken' && queued.status === 'pending') {
        const before = { ...queued };
        Object.assign(queued, {
          status: 'not_taken',
          reason: relock.reason,
          answeredAt: relock.at,
        });
        this.undo.push(() => Object.assign(queued, before));
      }
      return Promise.resolve();
    }
    const row: FakeRelock = {
      reopenId: relock.reopenId,
      timelineResultId: relock.timelineResultId,
      resultId: relock.resultId,
      phaseYear: relock.phaseYear,
      status: relock.status,
      reason: relock.reason,
      createdAt: relock.at,
      answeredAt: relock.status === 'pending' ? null : relock.at,
    };
    this.world.relocks.push(row);
    this.undo.push(() => {
      this.world.relocks = this.world.relocks.filter((r) => r !== row);
    });
    return Promise.resolve();
  }

  clearSettled(reopenId: number): Promise<void> {
    this.world.writeLog.push('clearSettled');
    const reopen = this.world.reopens.find((r) => r.id === reopenId);
    if (reopen === undefined) return Promise.resolve();
    const { settledAt, settledCounts } = reopen;
    reopen.settledAt = null;
    reopen.settledCounts = null;
    this.undo.push(() => {
      reopen.settledAt = settledAt;
      reopen.settledCounts = settledCounts;
    });
    return Promise.resolve();
  }
}

/** The membership ends of an ack, over the world's memberships, with the same conditions as the Drizzle store. */
export class InMemoryMembershipEnds {
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly undo: Array<() => void>,
  ) {}

  endAsReleasedQaed(id: number, at: Date): Promise<EndAsReleasedQaedOutcome> {
    this.world.writeLog.push('endAsReleasedQaed');
    // roundOneOnly = false: `end` never answers `not_round_1` here, as the Drizzle store.
    return Promise.resolve(
      this.end(id, at, 'released_qaed', false) as EndAsReleasedQaedOutcome,
    );
  }

  endAsReturned(id: number, at: Date): Promise<EndAsReturnedOutcome> {
    this.world.writeLog.push('endAsReturned');
    return Promise.resolve(this.end(id, at, 'returned', true));
  }

  private end(
    id: number,
    _at: Date,
    reason: TimelineResultEndReason,
    roundOneOnly: boolean,
  ): EndAsReleasedQaedOutcome | EndAsReturnedOutcome {
    const membership = this.world.memberships.find((m) => m.id === id);
    if (membership === undefined) return { ended: false, reason: 'not_found' };
    if (membership.ended === true) {
      return { ended: false, reason: 'already_ended' };
    }
    if (roundOneOnly && (membership.round ?? 1) !== 1) {
      return { ended: false, reason: 'not_round_1' };
    }
    membership.ended = true;
    membership.endReason = reason;
    this.undo.push(() => {
      membership.ended = false;
      membership.endReason = null;
    });
    return { ended: true };
  }
}

/**
 * One transaction over the world: what `work` wrote is kept when it resolves
 * and put back when it throws. The rollback is the transaction's own undo log
 * (see `InMemoryAssessmentWriteStore`), so it never reverts a write another
 * transaction committed while this one was open. The old whole-world restore
 * did exactly that to a concurrent writer.
 */
export class InMemoryAssessmentUnitOfWork implements AssessmentUnitOfWork {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  async run<T>(
    work: (repositories: AssessmentRepositories) => Promise<T>,
  ): Promise<T> {
    this.world.transactions += 1;
    const undo: Array<() => void> = [];
    try {
      return await work({
        assessments: new InMemoryAssessmentWriteStore(this.world, undo),
        releases: new InMemoryReleaseWriteStore(this.world, undo),
        relocks: new InMemoryRelockWriteStore(this.world, undo),
        loads: new InMemoryMembershipEnds(this.world, undo),
        idempotency: {
          markExecuted: async (reservation: Reservation, targetId: number) => {
            this.world.statements += 1;
            this.world.writeLog.push('markExecuted');
            const entry = { key: reservation.key, targetId };
            this.world.marks.push(entry);
            undo.push(() => {
              this.world.marks = this.world.marks.filter((m) => m !== entry);
            });
            await this.world.idempotency?.markExecuted(reservation, targetId);
          },
        },
      });
    } catch (error) {
      for (const revert of undo.reverse()) revert();
      throw error;
    }
  }
}

/** A dispatcher that does nothing: the services of the specs that are not about the release. */
export const noReleaseDispatch: ReleaseDispatcher = {
  dispatch: () =>
    Promise.resolve({ attempted: 0, sent: 0, refused: 0, stillPending: 0 }),
};
