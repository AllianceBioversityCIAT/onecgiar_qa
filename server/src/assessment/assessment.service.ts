// @akili-spec assessment/step-1-assessment
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { spAccessConfig } from '../config/sp-access.config.js';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import {
  FieldConfigCatalogMissingError,
  FieldConfigNoVersionError,
  FieldConfigTypeNotInTimelineError,
  TimelineNotFoundError,
} from '../admin-config/admin-config.errors.js';
import {
  FIELD_CATALOG_SOURCE,
  type FieldCatalogSource,
} from '../admin-config/field-config/field-catalog.ports.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import {
  FIELD_CONFIG_EFFECTIVE,
  type EffectiveFieldConfig,
  type FieldConfigEffective,
} from '../admin-config/field-config/field-config.module.js';
import { withLiveVisibility } from '../admin-config/field-config/live-visibility.js';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type { IdempotencyHandle } from '../common/idempotency/idempotency.context.js';
import {
  TIMELINE_LOADS,
  type TimelineLoads,
} from '../admin-config/timelines/timeline-loads.js';
import { snapshotKeyOf, titleOf } from '../ingestion/load-rules.js';
import {
  SNAPSHOT_STORE,
  type ResultSnapshotRecord,
  type SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import { AuthorizationService } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import { Permission, RoleCode } from '../users/permissions.js';
import {
  AssessmentBusyError,
  AssessmentCommentFieldInvalidError,
  AssessmentCommentNotDeletableError,
  AssessmentCommentNotOpenError,
  AssessmentAdminOnlyError,
  AssessmentFieldsUnreviewedError,
  AssessmentNotUnfinishedError,
  AssessmentPpuStepMissingError,
  AssessmentCoreUndecidedError,
  AssessmentDecisionInvalidError,
  AssessmentCoreCommentUndecidedError,
  AssessmentFieldEscalatedError,
  AssessmentFieldKeysInvalidError,
  AssessmentFieldNotCoreError,
  AssessmentFinishedError,
  AssessmentNoFieldConfigError,
  AssessmentNotCommentAuthorError,
  AssessmentNotFoundError,
  AssessmentReadOnlyError,
  AssessmentStepClosedError,
} from './assessment.errors.js';
import type { CommentState } from '../database/drizzle/schema/assessment-comments.js';
import { loggedWrite, type WriteLogTrace } from './assessment-log.js';
import { reportingUrlFor } from './reporting-link.js';
import {
  ASSESSMENT_UNIT_OF_WORK,
  type AssessmentUnitOfWork,
} from './assessment.unit-of-work.js';
import {
  ASSESSMENT_STORE,
  type AssessmentStore,
  type AssessmentWriteStore,
  type CommentRecord,
  type DecisionRecord,
  type LiveCommentState,
  type LockedAssessment,
  type MembershipRecord,
  type ReportingChangeRecord,
} from './assessment.store.js';
import {
  closeOutcome,
  drawnOnPage,
  unreviewedKeys,
} from './assessment-rules.js';
import type { ReviewerCaller } from './acting-role.js';
import {
  annotateForRound,
  buildAssessmentView,
  previousValuesOf,
  reportingNowOf,
  reviewerAuthor,
  type ReviewerAuthor,
  type RoundView,
  type RoundViewField,
  type RoundViewInput,
  type RoundViewSection,
  type ViewComment,
} from './assessment-view.js';
import { isTransitionAllowed } from './comment-transitions.js';
import { reviewersView, type Signoff } from './reviewers-view.js';
import type { QaStatus } from './qa-status.js';
import { statusOf } from './qa-status.js';
import {
  movedToStepTwoOf,
  type MovedToStepTwoMark,
} from './moved-to-step-two.js';
import {
  RELEASE_DISPATCHER,
  type ReleaseDispatcher,
} from './release.service.js';
import { buildValueCopy } from './comment-value-copy.js';
import { RELOCK_STORE, type RelockStore } from './relock.store.js';
import { changedFields } from '../ingestion/load-rules.js';
import {
  RESULTS_FEED,
  type FeedLabels,
  type ResultsFeed,
} from '../ingestion/results-feed.port.js';
import { DECISION_VALUES } from './dto/decide-comment.body.js';
import {
  audienceStepState,
  currentStepPosition,
  currentStepPositionsOf,
  enabledReviewerRows,
  findRoleStep,
  isWithdrawWindowOpen,
  programsStepStarted,
  roleStepState,
  stepOfRole,
  type StepTiming,
} from './role-steps.js';
import type { StepAudience } from '../admin-config/timelines/default-steps.js';
import type {
  TimelineStepState,
  TimelineViewStep,
} from '../admin-config/timelines/timeline-view.js';
import {
  effectiveGreen,
  endRoundTwoAfterWrite,
  endRoundTwoOnFinish,
  isPpuDecidable,
  isTpbDecidable,
  ppuEnds,
  ppuFieldGreen,
  type PpuCase,
  tpbFieldGreen,
  tpbUndecidedFields,
  type TpbItem,
  isActionable,
  isDecidable,
  leadScopeOf,
  type LeadScope,
  undecidedCommentFields,
} from './round-two-rules.js';
import {
  actingRoleOf,
  actsAsAdmin,
  effectiveRow,
  leadsType,
  resolveAccess,
  writeDecision,
  type MembershipFacts,
  type ReadOnlyReason,
  type WorklistAccess,
  type WriteDecision,
} from './scope.js';
import {
  WORKLIST_STORE,
  type WorklistStore,
  type WorklistTimeline,
} from './worklist.store.js';

/** Why the caller cannot write: the T-3 reasons, plus the end of the assessment (FR-16). */
export type AssessmentReadOnlyReason = ReadOnlyReason | 'finished';

/** The scope facts of a membership (scope rules, DD-T11 `effectiveRow`): one builder for the view, the writes and the AI route. */
export function membershipFacts(membership: MembershipRecord): MembershipFacts {
  return {
    resultType: membership.resultTypeKey,
    programId: membership.programId,
    round: membership.round,
    status: membership.status,
    ended: membership.ended,
    endReason: membership.endReason,
    leadEscalated: membership.leadAssessment?.status === 'escalated',
    tpbEscalated: membership.tpbAssessment?.status === 'escalated',
    // changes/lead-not-implemented-highlight (design 7.2): no TPB row and a PPU row.
    ppuStraight:
      membership.tpbAssessment === null && membership.ppuAssessment !== null,
    // changes/move-ahead-early (DD-6): the stored `moved_early_at` stamp.
    movedEarly: membership.movedEarly === true,
  };
}

export interface AssessmentHeader {
  resultCode: number;
  title: string | null;
  program: { id: number; code: string; name: string };
  resultType: { key: string; label: string };
  timeline: { id: number; name: string };
  /** The role's step; null when the timeline has none. */
  step: { position: number; name: string } | null;
  status: QaStatus | null;
  /**
   * DD-T11: the reviewer role this view was built for. With `X-Acting-Role`,
   * that role (when it fits the round); otherwise the caller's role whose step
   * the result is at (Pending → Lead, Pending for TPB review → TPB, Pending
   * PPU / Unresolved → PPU). `null` for ADMIN without `X-Acting-Role`.
   */
  reviewerRole: RoleCode | null;
  /** "Open in Reporting" (FR-2): the configured template filled with the result code; null when none is configured. */
  reportingUrl: string | null;
  /**
   * FR-3 (bugfix/lead-round-one-delete): the caller may delete another
   * reviewer's comment on this view: writable, the membership not ended, and
   * the Lead of the type (round 1, or an Admin acting as ASSESSOR) or the Lead
   * (round 2). Never inspects a comment; per-comment refusals stay the route's 409.
   */
  canDeleteComments: boolean;
}

export interface AssessmentSummary {
  status: 'pending' | 'quality_assessed' | 'returned' | 'escalated';
  /**
   * Round 1 (FR-5, design 7.10): every reviewer who validated, commented or
   * signed off, in order of first action. Round 2: the one who ended it (empty
   * while it is open). `admin: true` when a QA Admin acted as the role (admin/acts-as-reviewer R4).
   */
  assessedBy: ReviewerAuthor[];
  /**
   * Round 1 only (FR-2, FR-4, design 6): the sign-offs with "changed later by".
   * Absent in round 2, which has no sign-off.
   */
  signoffs?: Signoff[];
  finishedAt: string | null;
}

/** The request of `POST …/assessment/comments`: a field and a body already trimmed and length-checked by the DTO. */
export interface CommentInput {
  fieldKey: string;
  body: string;
}

/** The request of `PUT …/assessment/validations`: the new state, and the fields it applies to (exactly one of the two selectors, FR-10). */
export interface ValidateInput {
  validated: boolean;
  fieldKeys?: readonly string[];
  all?: boolean;
}

/** The answer of a validation write: the assessment's end state and every validation row it holds (design 6). */
export interface ValidationSummary extends AssessmentSummary {
  validations: Array<{ fieldKey: string; validated: boolean }>;
  /**
   * Round 2 only (design 6): the effective state of every core field after the
   * request (stored mark, else the carried round-1 green), by field key. Absent
   * in round 1, where `validations` already is the state.
   */
  effectiveValidated?: Array<{ fieldKey: string; validated: boolean }>;
}

/** The request of `PUT …/assessment/decisions/:commentId` (round-2 FR-8): the choice and its text, already trimmed and length-checked by the DTO. */
export interface DecisionInput {
  /** The Lead's values, or the TPB's (P2-3916); the service judges which the caller's role may set (409 `ASSESSMENT_DECISION_INVALID`). */
  decision: (typeof DECISION_VALUES)[number];
  /** `null` only for `ppu_done` (the DTO requires it for every other value). */
  body: string | null;
}

/** The answer of a decision write (round-2 design 6): the decision as stored (`null` after a clear) and the assessment as `validate` answers it. */
export interface DecisionResult extends ValidationSummary {
  decision: { decision: string; body: string | null; decidedAt: string } | null;
}

/** The answer of `GET …/results/:resultCode/assessment` (design 6). */
export interface AssessmentViewResponse {
  header: AssessmentHeader;
  /** The membership's round: 1 for the assessor, 2 for the Lead (round-2 design 6). */
  round: number;
  /**
   * LRL-R-4: the round-1 membership of this timeline a round-2 one follows (a
   * re-submission or a carry): the Admin's switch reads it with `?round=1`.
   * `null` on round 1 and on a new round 2 (`earlierRoundOf`).
   */
  previousMembershipId: number | null;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-11, DD-8): how far the
   * Lead's review reaches on this round-2 result: `all` for a result not
   * finished in round 1, `core` otherwise. Absent in round 1 and on a TPB or PPU read.
   */
  leadScope?: LeadScope;
  /**
   * @akili-spec changes/move-ahead-early-step-two (MAS-NFR-3, W-4): when and by
   * which move (`step_two_moves.id`) a round-1 result was moved to step 2.
   * Present only on a stamped membership; absent otherwise.
   */
  movedToStepTwo?: MovedToStepTwoMark;
  sections: RoundViewSection[];
  other: RoundViewField[];
  writable: boolean;
  readOnlyReason: AssessmentReadOnlyReason | null;
  assessment: AssessmentSummary | null;
  /**
   * ADMIN only (admin/acts-as-reviewer): the roles the Admin may act as on this
   * result (`X-Acting-Role`): the enabled reviewer roles of the membership's
   * round whose step the timeline has. Absent for any other caller.
   */
  actingRoles?: RoleCode[];
  /** ADMIN only: the role this view was built for (the header honored), `null` when read-only. */
  actingRole?: RoleCode | null;
  /**
   * @akili-spec changes/review-live-presence (FR-2, DD-4, W-2): the clock read
   * before the first statement of the read, floored to the second, minus 2 s
   * (ISO). The page sends it back as `since` to the presence route.
   */
  readAt: string;
}

/** A comment as the delete route answers: the comment with who deleted it and when (round-2 FR-10). */
export type DeletedViewComment = ViewComment & {
  deletedAt: string;
  deletedBy: number;
};

/** @akili-spec changes/round-one-finish-all-fields: what the round-1 fields of a view read from the pool or network before the store reads (configuration, catalog, snapshot). */
interface RoundViewSources {
  config: readonly ConfigItem[];
  catalog: Awaited<ReturnType<FieldCatalogSource['forYear']>>;
  snapshot: ResultSnapshotRecord;
}

/** @akili-spec changes/round-one-finish-all-fields: the reads of the view's fields; the pool stores (`open()`) and the transaction ones (the sign-off) both satisfy it. */
interface RoundViewReads {
  assessments: Pick<
    AssessmentStore,
    'findValidations' | 'findComments' | 'findReportingChanges'
  >;
  relocks: Pick<RelockStore, 'hasTakenRelock'> | undefined;
}

const toViewComment = (row: CommentRecord): ViewComment => ({
  id: row.id,
  fieldKey: row.fieldKey,
  author: reviewerAuthor(row.authorId, row.authorNickname, row.authorAsAdmin),
  body: row.body,
  state: row.state,
  stepPosition: row.stepPosition,
  round: row.round,
  valueCopy: row.valueCopy,
  valueTruncated: row.valueTruncated,
  createdAt: row.createdAt.toISOString(),
  withdrawnAt: row.withdrawnAt === null ? null : row.withdrawnAt.toISOString(),
});

/**
 * The assessment row of the caller's step as the first read saw it, `null`
 * when there is none. The membership read carries the current step's row and
 * the Lead's step-3 row (P2-3916): once the TPB opened step 4, a Lead write
 * still finds its own ended row here and is refused 409 `ASSESSMENT_FINISHED`.
 */
function heldAt(
  membership: MembershipRecord,
  stepPosition: number,
): MembershipRecord['assessment'] {
  if (membership.assessment?.stepPosition === stepPosition) {
    return membership.assessment;
  }
  if (membership.leadAssessment?.stepPosition === stepPosition) {
    return membership.leadAssessment;
  }
  return membership.tpbAssessment?.stepPosition === stepPosition
    ? membership.tpbAssessment
    : null;
}

/** A datetime column keeps whole seconds, so a stamp is cut to them: what an answer says is then what a re-read gives. */
const wholeSecond = (at: Date): Date =>
  new Date(Math.floor(at.getTime() / 1000) * 1000);

/**
 * Raised under the assessment lock when the row pins another field-configuration
 * version than the one the request judged its keys by: a second first writer
 * created the row with a version the first request did not read (T-10). The
 * transaction rolls back and the request runs once more, now against the row.
 */
class PinnedVersionChangedError extends Error {}

/** What the transaction of a write knows before the lock: the request side of design 7.5. */
interface WriteContext {
  timeline: WorklistTimeline;
  access: WorklistAccess;
  membership: MembershipRecord;
  facts: MembershipFacts;
  hasLoad: boolean;
  now: RomeMinute;
  at: Date;
  stepPosition: number;
  roleCode: string;
  /** The assessment row as the first read saw it; `null` = it did not exist. */
  held: MembershipRecord['assessment'];
  /** The version the request judged its keys by. */
  version: number;
  user: ReviewerCaller;
}

/** What `lockForWrite` hands back: the locked row and the state of the step the write lands in, as judged under the timeline share lock. */
type LockedWrite = LockedAssessment & { stepState: TimelineStepState };

/** The audit action of each end (`applyEnd`). */
const END_AUDIT_ACTION = {
  quality_assessed: 'end_quality_assessed',
  returned: 'end_returned',
  escalated: 'end_escalated',
} as const satisfies Record<EndStatus, string>;

/**
 * A decision counts only while its comment is live: not withdrawn and not
 * deleted (FR-10, FR-11). A deleted comment keeps its state, so both are read.
 */
function isLiveDecision(decision: DecisionRecord): boolean {
  return decision.commentState !== 'withdrawn' && !decision.commentDeleted;
}

/**
 * The core fields that carry a live `escalate` decision (FR-11) or a live
 * `not_implemented` one (LNI-R-1, DD-5): both highlight the field, so neither
 * allows an Agree beside it nor Check all.
 */
function escalatedFieldKeys(
  decisions: readonly DecisionRecord[],
): ReadonlySet<string> {
  return new Set(
    decisions
      .filter(
        (d) =>
          (d.decision === 'escalate' || d.decision === 'not_implemented') &&
          isLiveDecision(d),
      )
      .map((d) => d.fieldKey),
  );
}

/**
 * changes/lead-not-implemented-highlight (DD-5, C-3): whether any live decision
 * is an `escalate`. It routes the Lead's end: with one the result goes to the
 * TPB first; with none (only `not_implemented`) it goes straight to the PPU.
 * `escalatedFieldKeys` cannot tell the two apart, so it does not serve here.
 */
export function hasLiveEscalate(decisions: readonly DecisionRecord[]): boolean {
  return decisions.some((d) => d.decision === 'escalate' && isLiveDecision(d));
}

/**
 * LNI-R-1, DD-6: the timeline configures a PPU step. Read with the role-step
 * table's own lookup (`stepOfRole` on the PPU row, by audience), the rule the PPU's write path uses.
 */
function timelineHasPpuStep(steps: readonly TimelineViewStep[]): boolean {
  return stepOfRole(findRoleStep(RoleCode.PPU)!, steps) !== undefined;
}

/** The end an in-transaction write applied. */
type EndStatus = 'quality_assessed' | 'returned' | 'escalated';

/** The audit action of an end the system made at the step-1 close (it has no actor, DD-2). */
const CLOSE_AUDIT_ACTION = {
  quality_assessed: 'close_quality_assessed',
  returned: 'close_returned',
} as const satisfies Record<Exclude<EndStatus, 'escalated'>, string>;

/** What the end core needs; nothing of a request (`WriteContext`, a user, a role). */
export type EndCoreInput = {
  assessmentId: number;
  timelineResultId: number;
  resultId: number;
  phaseYear: number;
  /** 1 makes the comments visible to the program; 2 runs `applyRoundTwo` instead (DD-8). */
  round: number;
  /** The end instant as the caller read it; `finished_at`, the release and the visibility use it to the whole second. */
  at: Date;
  requestId: string;
  /** Round 2: the deciding role's decisions become comment states, in the place round 1 makes comments visible. */
  applyRoundTwo?: () => Promise<void>;
  /** A person's end only, "Release as is" (design 7.5): its one audit row says it was a release, not a review. */
  auditAction?: 'release_as_is';
} & (
  | {
      /** A person ends it (Finish, or an Admin acting as the role). */
      actor: { kind: 'user'; id: number; asAdmin: boolean };
      status: EndStatus;
    }
  | {
      /** The system ends it at the step-1 close: `finished_by` NULL, `ended_by_system = 1`, a NULL audit actor. */
      actor: { kind: 'system' };
      status: Exclude<EndStatus, 'escalated'>;
    }
);

/**
 * The end of an assessment under its lock, with no request context (design
 * 7.3, judgment S-1). In order: the conditional UPDATE (0 rows is
 * `AssessmentFinishedError`, nothing else written), the one release row
 * (`escalated` queues none), the comments becoming visible to the program in
 * round 1 or the round-2 decisions, and the audit row. `applyEnd` (a person)
 * and the step-1 close (the system) both call it.
 */
export async function applyEndCore(
  assessments: AssessmentWriteStore,
  input: EndCoreInput,
): Promise<{ finishedAt: Date }> {
  const finishedAt = wholeSecond(input.at);
  const person = input.actor.kind === 'user' ? input.actor : null;
  const ended = await assessments.endAssessment({
    assessmentId: input.assessmentId,
    status: input.status,
    actorId: person === null ? null : person.id,
    asAdmin: person?.asAdmin,
    at: finishedAt,
  });
  if (!ended) throw new AssessmentFinishedError();
  if (input.status !== 'escalated') {
    await assessments.insertRelease({
      assessmentId: input.assessmentId,
      timelineResultId: input.timelineResultId,
      resultId: input.resultId,
      phaseYear: input.phaseYear,
      outcome: input.status === 'quality_assessed' ? 'qaed' : 'not_qaed',
      at: finishedAt,
    });
  }
  if (input.round === 1) {
    await assessments.markCommentsVisible(input.assessmentId, finishedAt);
  } else {
    await input.applyRoundTwo?.();
  }
  await assessments.insertAudit({
    assessmentId: input.assessmentId,
    actorId: person === null ? null : person.id,
    action:
      input.actor.kind === 'system'
        ? CLOSE_AUDIT_ACTION[input.status as keyof typeof CLOSE_AUDIT_ACTION]
        : (input.auditAction ?? END_AUDIT_ACTION[input.status]),
    fieldKeys: null,
    commentId: null,
    requestId: input.requestId,
    at: input.at,
  });
  return { finishedAt };
}

/**
 * @akili-spec changes/round-one-shared-assessment (FR-11, DD-8): the Lead's
 * scope on a membership, resolved once per request. Round 1 and every
 * membership whose previous one did not end `not_finished` stay `core`.
 * Callers that act as the TPB or the PPU pass `core` themselves.
 */
function leadScopeFor(membership: MembershipRecord): LeadScope {
  return membership.round === 1
    ? 'core'
    : leadScopeOf(membership.previousEndReason);
}

/**
 * @akili-spec escalation/round-2-live-result-list (LRL-R-4): the earlier round
 * the view names (`previousMembershipId`): the round-1 membership of this same
 * timeline that a re-submitted or carried round-2 membership follows. A round-1
 * membership and a new round-2 one name none: their stored previous is the
 * cycle's latest of the code (load-rules DD-6, the snapshot comparison), on
 * another timeline, which `?round=1` on this one answers with a 404.
 */
function earlierRoundOf(
  membership: MembershipRecord,
  timelineId: number,
): number | null {
  return membership.round === 2 &&
    membership.previousTimelineId === timelineId &&
    membership.previousRound === 1
    ? membership.previousMembershipId
    : null;
}

@Injectable()
export class AssessmentService {
  private readonly logger = new Logger(AssessmentService.name);

  constructor(
    @Inject(ASSESSMENT_STORE) private readonly store: AssessmentStore,
    @Inject(WORKLIST_STORE) private readonly worklist: WorklistStore,
    @Inject(TIMELINE_LOADS) private readonly loads: TimelineLoads,
    @Inject(SNAPSHOT_STORE) private readonly snapshots: SnapshotStore,
    @Inject(FIELD_CATALOG_SOURCE) private readonly catalogs: FieldCatalogSource,
    @Inject(FIELD_CONFIG_EFFECTIVE)
    private readonly fieldConfig: FieldConfigEffective,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    private readonly authorization: AuthorizationService,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(ASSESSMENT_UNIT_OF_WORK)
    private readonly unitOfWork: AssessmentUnitOfWork,
    @Inject(RELEASE_DISPATCHER) private readonly releases: ReleaseDispatcher,
    /** P2-3917 AC6 (DD-P6): Reporting's current values of the PPU's case fields; absent in unit specs that build the service by hand. */
    @Optional()
    @Inject(RESULTS_FEED)
    private readonly feed?: ResultsFeed,
    /** changes/review-open-in-reporting (DD-2): the "Open in Reporting" template; absent in unit specs that build the service by hand (header reads null). */
    @Optional()
    @Inject(spAccessConfig.KEY)
    private readonly spAccess?: ConfigType<typeof spAccessConfig>,
    /** reopen-step-one FR-6: whether a round-1 result was re-locked; absent in unit specs that build the service by hand. */
    @Optional()
    @Inject(RELOCK_STORE)
    private readonly relocks?: RelockStore,
  ) {}

  /**
   * FR-2, FR-10, FR-16, FR-21 (design 7.5): set one or more Assessed fields
   * green or grey, or every Assessed field (check all). The clock is read ONCE;
   * the same minute judges the step before the transaction and again under the
   * timeline lock (NFR-4).
   *
   * Before the transaction (no lock): the membership is resolved inside the
   * caller's scope (404, the same one the read answers), the step is judged
   * (403 `ASSESSMENT_READ_ONLY` for an ADMIN with no reviewer row, 409
   * `ASSESSMENT_STEP_CLOSED`), an ended assessment is refused (409
   * `ASSESSMENT_FINISHED`), and the keys are checked against the Assessed fields
   * of the PINNED version (400 naming each wrong key). A request that only greys
   * fields of an assessment that does not exist yet is answered without writing:
   * there is nothing to undo, and a no-op creates no row.
   *
   * In the transaction, in the lock order of design 5: the timeline `FOR SHARE`
   * (its steps are re-judged with the same minute), the assessment row created
   * on the first write and locked `FOR UPDATE`, and only then the status read as
   * it is under the lock (a finish that committed after the first read refuses
   * there, 409 `ASSESSMENT_FINISHED`). Only the fields whose state changes are
   * written, and one audit row names them; a request that changes nothing writes
   * no validation and no audit row. In round 1 a write that changed something also
   * records its writer (design 7.10) and never ends the assessment (FR-3); in round 2
   * a write that leaves every core field green ends it in the same transaction
   * (FR-14, OQ-2, `applyEnd`).
   */
  async validate(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    input: ValidateInput,
    requestId: string,
  ): Promise<ValidationSummary> {
    return await loggedWrite(
      this.logger,
      { action: 'validate', actorId: user.id, requestId, timelineId },
      async (trace) => {
        const at = this.clock();
        const summary = await this.withPinnedRetry(() =>
          this.validateAt(
            at,
            user,
            timelineId,
            resultCode,
            input,
            requestId,
            trace,
          ),
        );
        // Only a write that ended the assessment queued a release.
        if (summary.status !== 'pending') this.dispatchRelease();
        return summary;
      },
    );
  }

  private async validateAt(
    at: Date,
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    input: ValidateInput,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<ValidationSummary> {
    const now = nowInRome(at);

    const { timeline, access, membership, facts, hasLoad, decision } =
      await this.resolveWrite(user, timelineId, resultCode, now);
    trace.membershipId = membership.membershipId;
    trace.actingRole = actingRoleOf(access);
    const stepPosition = decision.stepPosition;
    // P2-3916 (FR-11, DD-T6) / P2-3917 (DD-P8): a TPB only decides and finishes; a PPU only marks Done.
    if (
      decision.row.role === RoleCode.TPB ||
      decision.row.role === RoleCode.PPU
    ) {
      throw new AssessmentReadOnlyError();
    }
    const held = heldAt(membership, stepPosition);

    // FR-16: an ended membership or assessment takes no more validations.
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }

    // @akili-spec changes/round-one-shared-assessment (FR-11, DD-8): `core` is the fields the Lead's scope reaches.
    const { assessed, core, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      null,
      leadScopeFor(membership),
    );
    // Round 2 (FR-3): only core fields take a write, and Check all / Uncheck all
    // act on them alone (every Assessed field for an `all` scope, FR-11); round 1 keeps every Assessed field.
    const roundTwo = membership.round !== 1;
    const target =
      input.all === true
        ? roundTwo
          ? core
          : assessed
        : [...new Set(input.fieldKeys ?? [])];
    const wrong = target.filter((key) => !assessed.includes(key));
    if (wrong.length > 0) throw new AssessmentFieldKeysInvalidError(wrong);
    if (roundTwo && target.some((key) => !core.includes(key))) {
      throw new AssessmentFieldNotCoreError();
    }

    // Nothing to write before the first write: no row, no transaction, no audit
    // (DD-3, "created lazily"). Greying fields has nothing to undo, and a check
    // all that targets no Assessed field has nothing to set.
    // Round 2 with a previous assessment: a carried green may be un-greened (FR-7), so only an empty target is nothing.
    const carriesGreens = roundTwo && membership.previousAssessmentId !== null;
    if (
      held === null &&
      (target.length === 0 || (!input.validated && !carriesGreens))
    ) {
      return {
        status: 'pending',
        assessedBy: [],
        // Round 1 (design 6): the sign-offs are always listed, none yet.
        ...(roundTwo ? {} : { signoffs: [] }),
        finishedAt: null,
        validations: [],
        // Nothing carried (`carriesGreens` is false) and nothing stored: every core field is grey.
        ...(roundTwo
          ? {
              effectiveValidated: this.effectiveRows(core, () => false),
            }
          : {}),
      };
    }

    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: decision.row.role,
      held,
      version,
      user,
    };
    return await this.unitOfWork.run(async ({ assessments }) => {
      const locked = await this.lockForWrite(assessments, context);

      const state = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      // Round 2 (FR-7, FR-8): the effective green (stored ?? carried) and the Lead's decisions.
      let decisions: DecisionRecord[] = roundTwo
        ? await assessments.findDecisions(locked.id)
        : [];
      const current = await this.effectiveOf(assessments, membership);
      if (roundTwo && input.validated) {
        // FR-8 *Escalate*: a field carrying an `escalate` decision cannot be validated, so green + escalate stays unreachable.
        const escalated = escalatedFieldKeys(decisions);
        const refused = target.filter((key) => escalated.has(key));
        if (refused.length > 0) {
          throw new AssessmentFieldEscalatedError([...new Set(refused)].sort());
        }
        // FR-8 *none (undecided)* (HITL O-1): a live round-1 comment with no decision blocks the green; the whole request is refused.
        const undecided = await this.undecidedFields(
          assessments,
          membership,
          decisions,
          new Set(target),
        );
        if (undecided.length > 0) {
          throw new AssessmentCoreCommentUndecidedError(undecided);
        }
      }
      // A field with no row is grey in round 1; in round 2 it may be a carried green (FR-10, FR-7).
      const changed = target.filter(
        (key) => current(key, state.get(key)) !== input.validated,
      );
      if (changed.length > 0) {
        await assessments.upsertValidations(
          locked.id,
          changed.map((fieldKey) => ({ fieldKey, validated: input.validated })),
          user.id,
          at,
        );
        await assessments.insertAudit({
          assessmentId: locked.id,
          actorId: user.id,
          action:
            input.all === true
              ? input.validated
                ? 'check_all'
                : 'uncheck_all'
              : input.validated
                ? 'validate'
                : 'unvalidate',
          fieldKeys: changed,
          commentId: null,
          requestId,
          at,
        });
        // Design 7.10: a round-1 write that changed something records its writer, in this transaction.
        if (!roundTwo) {
          await this.recordReviewer(assessments, context, locked.id);
        }
        for (const key of changed) state.set(key, input.validated);
        if (roundTwo && !input.validated) {
          // FR-8 *Un-green*: a field turned grey drops the `agree_program` decisions on it, in this transaction.
          decisions = await this.dropAgreeDecisions(
            assessments,
            context,
            locked.id,
            decisions,
            changed,
            requestId,
          );
        }
      }
      // Round 2 only (FR-14, OQ-2): the write that leaves every core field green ends the assessment, in this transaction.
      // Round 1 never ends here (FR-3, DD-11): its result ends at the step-1 close or through an Admin action.
      // Only a write that turned something green can complete the core; a configuration with no core field never ends here.
      // Round 1 answers with its reviewers (design 6, 7.10), read in this transaction after the upsert above.
      const reviewers = roundTwo
        ? null
        : reviewersView(await assessments.findReviewers(locked.id));
      let end: AssessmentSummary = {
        status: locked.status,
        assessedBy: reviewers?.assessedBy ?? [],
        ...(reviewers === null ? {} : { signoffs: reviewers.signoffs }),
        finishedAt: null,
      };
      // Round 2 judges EFFECTIVE greens (stored ?? carried) and never reads comments (design 7).
      const escalatedNow = escalatedFieldKeys(decisions);
      const coreEnds =
        roundTwo &&
        changed.length > 0 &&
        input.validated &&
        endRoundTwoAfterWrite(
          core.map((key) => ({
            key,
            effectiveGreen: current(key, state.get(key)),
            escalated: escalatedNow.has(key),
          })),
        ) === 'quality_assessed';
      if (coreEnds) {
        end = await this.applyEnd(
          assessments,
          context,
          locked,
          'quality_assessed',
          requestId,
          decisions,
        );
      }
      return {
        ...end,
        validations: this.validationRows(state),
        ...(roundTwo
          ? {
              effectiveValidated: this.effectiveRows(core, (key) =>
                current(key, state.get(key)),
              ),
            }
          : {}),
      };
    });
  }

  /**
   * DD-4: the state a core field has in this assessment, as a function of its
   * stored mark. Round 1: the mark, else grey. Round 2: the mark, else the
   * round-1 fact (green, uncommented, unchanged), read from the previous
   * assessment under the round-2 lock (the carried green is computed, never
   * copied). A new round-2 membership has no previous assessment and carries
   * nothing.
   */
  private async effectiveOf(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
  ): Promise<(key: string, stored: boolean | undefined) => boolean> {
    const previous = membership.previousAssessmentId;
    if (membership.round === 1 || previous === null) {
      return (_key, stored) => stored ?? false;
    }
    const greens = new Set(
      (await assessments.findValidations(previous))
        .filter((row) => row.validated)
        .map((row) => row.fieldKey),
    );
    const commented = new Set(
      await assessments.findLiveCommentedFieldKeys(previous),
    );
    const changedFields = new Set(membership.changedFields ?? []);
    return (key, stored) =>
      effectiveGreen(stored, {
        green: greens.has(key),
        commented: commented.has(key),
        changed: changedFields.has(key),
      });
  }

  /**
   * The fields among `fieldKeys` with a live decidable round-1 comment that has
   * no decision (`undecidedCommentFields`). Reads the round-1 comments, so a
   * result with no previous assessment answers empty without a statement.
   */
  private async undecidedFields(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
    decisions: readonly DecisionRecord[],
    fieldKeys: ReadonlySet<string>,
  ): Promise<string[]> {
    const previous = membership.previousAssessmentId;
    if (previous === null) return [];
    const comments: LiveCommentState[] =
      await assessments.findLiveCommentStates(previous);
    return undecidedCommentFields(
      comments,
      new Set(decisions.filter(isLiveDecision).map((d) => d.commentId)),
      fieldKeys,
    );
  }

  /**
   * Removes the Lead's `agree_program` decisions on `fieldKeys` (the fields just
   * turned grey) and writes one `decision_clear` audit row for each. Returns the
   * decisions that remain.
   */
  private async dropAgreeDecisions(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    assessmentId: number,
    decisions: readonly DecisionRecord[],
    fieldKeys: readonly string[],
    requestId: string,
  ): Promise<DecisionRecord[]> {
    const dropped = decisions.filter(
      (d) => d.decision === 'agree_program' && fieldKeys.includes(d.fieldKey),
    );
    for (const d of dropped) {
      await assessments.deleteDecision(d.commentId, context.roleCode);
      await assessments.insertAudit({
        assessmentId,
        actorId: context.user.id,
        action: 'decision_clear',
        fieldKeys: [d.fieldKey],
        commentId: d.commentId,
        requestId,
        at: context.at,
      });
    }
    return decisions.filter((d) => !dropped.includes(d));
  }

  /**
   * FR-14, FR-15, FR-16, FR-17, FR-21 (design 7.5, DD-5): Finish assessment.
   * Round 1, step 1 not closed (FR-2, design 7.1; `upcoming` and a timeline on hold
   * count, as the state `lockForWrite` judged under the share lock): a sign-off. Every
   * Assessed field the review page draws must be green or carry a live comment, core or
   * not (changes/round-one-finish-all-fields: else 409 `ASSESSMENT_FIELDS_UNREVIEWED`
   * naming them, nothing written). Then it records the reviewer's
   * `signed_at` and a `signoff` audit row; it ends nothing, queues no release and
   * leaves the result `pending` for every reviewer. The rest of this comment is the
   * end (round 2, and the step-1 Admin finish after the close).
   * The same steps as a validation, in the same lock order. Under the
   * assessment lock the round-2 end rule reads the core fields of the PINNED version:
   * none, or none grey, ends it `quality_assessed` (OQ-2); a grey core field
   * neither validated nor escalated is a 409 `ASSESSMENT_CORE_UNDECIDED` naming
   * the keys; otherwise it is `escalated`. The Admin's finish after the close reads
   * the FR-6 table. Either way Assessed by is the
   * caller. The end is ONE conditional UPDATE on `status = 'pending'`: of
   * several concurrent finishes the database lets one through and the others
   * get 409 `ASSESSMENT_FINISHED`, whatever the order they read the row in.
   * The release row, the comment visibility and the end audit row are written
   * after it, so a loser writes none of them. The clock is read once.
   */
  async finish(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    requestId: string,
  ): Promise<ValidationSummary> {
    return await loggedWrite(
      this.logger,
      { action: 'finish', actorId: user.id, requestId, timelineId },
      async (trace) => {
        const at = this.clock();
        const summary = await this.withPinnedRetry(() =>
          this.finishAt(at, user, timelineId, resultCode, requestId, trace),
        );
        // A round-1 sign-off ends nothing and queues no release (FR-2).
        if (summary.status !== 'pending') this.dispatchRelease();
        return summary;
      },
    );
  }

  /**
   * FR-10, design 7.5, judgment S-6 / S-8: an Admin releases a result "not
   * finished in round 1" as is. It ends `quality_assessed` whatever fields are
   * unreviewed, with the Admin as actor, and queues a `qaed` release. The client
   * asks for the confirmation first (FR-10 "BUT"); the server cannot tell.
   *
   * The ADMIN check is HERE, before any read, whatever the route guard did
   * (NFR-7, QAS-SEC-2): a non-Admin is 403. The round-1 membership is then
   * resolved (404 out of scope) and must be `round_one_unfinished_at` set, not
   * ended and its assessment `pending` or absent, else 409
   * `ASSESSMENT_NOT_UNFINISHED`: after the step-3 carry the membership is ended,
   * so a second release is refused. The ended flag and the status are judged
   * AGAIN under the assessment lock; so is `round_one_unfinished_at`, because a
   * reopen (changes/reopen-step-one) clears it.
   *
   * A result nobody opened has no assessment row: it is created here at the
   * assessors step, pinned at the timeline's CURRENT field-configuration
   * version (as a first write does) and `created_by` the Admin, and the
   * `release_as_is` audit row says it was a release, not a review. The kept
   * list of unreviewed fields is the one the close wrote (FR-12) and is not
   * touched. The Admin's reviewer row joins "Assessed by" (design 7.10).
   */
  async releaseAsIs(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    requestId: string,
  ): Promise<ValidationSummary> {
    if (!this.authorization.can(user, Permission.ADMIN_ACCESS)) {
      throw new AssessmentAdminOnlyError();
    }
    return await loggedWrite(
      this.logger,
      { action: 'release_as_is', actorId: user.id, requestId, timelineId },
      async (trace) => {
        const at = this.clock();
        const summary = await this.withPinnedRetry(() =>
          this.releaseAsIsAt(
            at,
            user,
            timelineId,
            resultCode,
            requestId,
            trace,
          ),
        );
        this.dispatchRelease();
        return summary;
      },
    );
  }

  private async releaseAsIsAt(
    at: Date,
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<ValidationSummary> {
    const [timeline] = await this.worklist.findTimelines(user.id, timelineId);
    if (timeline === undefined) throw new AssessmentNotFoundError();
    // The header is ignored: "Release as is" is the Admin's own action, never a role's.
    const access = resolveAccess(user, timeline.roleCodes, true, undefined);
    const steps = currentStepPositionsOf(timeline.steps);
    const membership = await this.store.findMembership({
      timelineId: timeline.id,
      resultCode,
      access,
      round: 1,
      ...steps,
    });
    if (membership === null) throw new AssessmentNotFoundError();
    trace.membershipId = membership.membershipId;
    const held = membership.assessment;
    if (
      !membership.roundOneUnfinished ||
      membership.ended ||
      (held !== null && held.status !== 'pending')
    ) {
      throw new AssessmentNotUnfinishedError();
    }
    const { version } = await this.assessedOf(timeline, membership, held);
    const stepPosition =
      held?.stepPosition ?? steps.assessmentStepPosition ?? 1;
    return await this.unitOfWork.run(async ({ assessments }) => {
      if ((await assessments.lockTimelineShared(timeline.id)) === null) {
        throw new AssessmentNotFoundError();
      }
      if (held === null) {
        await assessments.ensureAssessment({
          timelineResultId: membership.membershipId,
          stepPosition,
          roleCode: RoleCode.ASSESSOR,
          fieldConfigVersion: version,
          createdBy: user.id,
          at,
        });
      }
      const locked = await assessments.lockAssessment(
        membership.membershipId,
        stepPosition,
      );
      // The row was created or seen a moment ago and is never deleted: a miss is a defect, not a user error.
      if (locked === undefined) throw new Error('assessment_row_missing');
      // Judged again UNDER the lock: the step-3 carry or another end may have committed since the read.
      if (locked.membershipEnded || locked.status !== 'pending') {
        throw new AssessmentNotUnfinishedError();
      }
      // @akili-spec changes/reopen-step-one
      // The not-finished mark is read again: a reopen clears it, and it takes the timeline FOR UPDATE, so it cannot commit while this transaction holds the share lock.
      const marked = await this.store.findMembership({
        timelineId: timeline.id,
        resultCode,
        access,
        round: 1,
        ...steps,
      });
      if (marked === null || !marked.roundOneUnfinished) {
        throw new AssessmentNotUnfinishedError();
      }
      if (locked.fieldConfigVersion !== version) {
        throw new PinnedVersionChangedError();
      }
      const state = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      return await this.endAsAdmin(
        assessments,
        {
          timeline,
          access,
          membership,
          facts: membershipFacts(membership),
          hasLoad: false,
          now: nowInRome(at),
          at,
          stepPosition,
          roleCode: RoleCode.ASSESSOR,
          held,
          version,
          user,
        },
        locked,
        'quality_assessed',
        requestId,
        state,
        'release_as_is',
      );
    });
  }

  /**
   * After an end COMMITTED (DD-5): sends the queued release without making the
   * request wait. It is never awaited (NFR-6): Reporting being slow or down
   * must not slow or fail the end, which is already answered. A failure is
   * logged here; the row stays `pending` and the next dispatch sends it.
   */
  private dispatchRelease(): void {
    this.releases.dispatch().catch((error: unknown) => {
      this.logger.error(
        `assessment_release_dispatch_failed ${error instanceof Error ? error.name : 'error'}`,
      );
    });
  }

  private async finishAt(
    at: Date,
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<ValidationSummary> {
    const now = nowInRome(at);
    const { timeline, access, membership, facts, hasLoad, decision } =
      await this.resolveWrite(user, timelineId, resultCode, now);
    trace.membershipId = membership.membershipId;
    trace.actingRole = actingRoleOf(access);
    const stepPosition = decision.stepPosition;
    const held = heldAt(membership, stepPosition);

    // FR-16: an ended membership or assessment takes no finish.
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }

    // P2-3917 (DD-P2, DD-P8): the PPU has no Finish; its last Done ends the result.
    if (decision.row.role === RoleCode.PPU) throw new AssessmentReadOnlyError();
    const tpb = membership.round !== 1 && decision.row.role === RoleCode.TPB;
    const lead = tpb ? this.escalatedLead(membership) : null;
    // The TPB stays core-only (FR-11 AND IT MUST); the Lead's finish reads its own scope.
    const { assessed, core, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      lead,
      tpb ? 'core' : leadScopeFor(membership),
    );
    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: decision.row.role,
      held,
      version,
      user,
    };
    // @akili-spec changes/round-one-finish-all-fields (RFA-R-1, RFA-R-3, DD-7): the pool and network
    // half of the page's fields (configuration, catalog, snapshot) is read HERE, before any lock, and
    // only for a round-1 finish whose step 1 the pre-lock judgment does not call closed. Round 2, TPB,
    // PPU and the Admin after the close never read them, so they gain none of the view's failure modes.
    const stepBefore =
      membership.round === 1
        ? roleStepState(findRoleStep(decision.row.role)!, {
            steps: timeline.steps,
            now,
            hasLoad,
          })?.state
        : undefined;
    const fieldSources =
      membership.round === 1 && stepBefore !== 'closed'
        ? await this.fieldSourcesOf(timeline, membership)
        : null;
    return await this.unitOfWork.run(async ({ assessments, relocks }) => {
      const locked = await this.lockForWrite(assessments, context);
      const state = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      if (lead !== null) {
        // P2-3916 (FR-8, DD-T1): every escalated item decided, then the round-2 end mapping
        // with "escalated" read as "has a tpb_agree_assessor". Comments are not read otherwise.
        const decisions = await assessments.findDecisions(locked.id);
        const items = await this.tpbItems(
          assessments,
          membership,
          lead,
          decisions,
        );
        const undecided = tpbUndecidedFields(items);
        if (undecided.length > 0) {
          throw new AssessmentCoreUndecidedError(undecided);
        }
        const ni = await this.tpbNotImplementedFields(
          assessments,
          membership,
          lead,
        );
        const green = await this.tpbEffectiveOf(
          assessments,
          membership,
          lead,
          ni,
        );
        const withAssessor = new Set(
          items
            .filter((item) => item.decision === 'tpb_agree_assessor')
            .map((item) => item.fieldKey),
        );
        const outcome = endRoundTwoOnFinish(
          core.map((key) => ({
            key,
            effectiveGreen: green(key, state.get(key)),
            // @akili-spec changes/lead-not-implemented-highlight (LNI-R-4, round-2 N-1): a field with a live not_implemented case is grey and highlighted, so the TPB end escalates it to the PPU.
            escalated: withAssessor.has(key) || ni.has(key),
          })),
        );
        if (typeof outcome === 'object') {
          throw new AssessmentCoreUndecidedError([...outcome.fieldKeys]);
        }
        const end = await this.applyEnd(
          assessments,
          context,
          locked,
          outcome,
          requestId,
          decisions,
        );
        return { ...end, validations: this.validationRows(state) };
      }
      if (membership.round !== 1) {
        // Round 2 (FR-11, FR-12, FR-13, DD-5): effective greens (stored ?? carried)
        // and the live `escalate` decisions; comments are never read. It never returns.
        const decisions = await assessments.findDecisions(locked.id);
        const current = await this.effectiveOf(assessments, membership);
        const escalated = escalatedFieldKeys(decisions);
        const roundTwo = endRoundTwoOnFinish(
          core.map((key) => ({
            key,
            effectiveGreen: current(key, state.get(key)),
            escalated: escalated.has(key),
          })),
        );
        if (typeof roundTwo === 'object') {
          // Rolls the transaction back: a row created for this request goes with it.
          throw new AssessmentCoreUndecidedError([...roundTwo.fieldKeys]);
        }
        const end = await this.applyEnd(
          assessments,
          context,
          locked,
          roundTwo,
          requestId,
          decisions,
        );
        return { ...end, validations: this.validationRows(state) };
      }
      // Step 1 closed (only an Admin acting as Assessor still writes then): the FR-6 table, not
      // the core check (design 7.1, FR-10a). It applies whether or not the close has marked the
      // result yet; a result nobody opened (this request created its row) is never finished.
      if (locked.stepState === 'closed') {
        const live = await assessments.findLiveCommentedFieldKeys(locked.id);
        const unreviewed = unreviewedKeys(assessed, state, live);
        const closed = closeOutcome(live.length > 0, unreviewed, held !== null);
        if (closed === 'not_finished') {
          // Rolls the transaction back: a row created for this request goes with it.
          throw new AssessmentFieldsUnreviewedError(unreviewed);
        }
        // FR-12: the gaps are kept at the end, with the end, never recomputed.
        await assessments.keepUnreviewedKeys(
          membership.membershipId,
          unreviewed,
        );
        return await this.endAsAdmin(
          assessments,
          context,
          locked,
          closed,
          requestId,
          state,
        );
      }
      // @akili-spec changes/round-one-finish-all-fields (RFA-R-1, RFA-NFR-1, RFA-NFR-2; design 6.1-6.3):
      // the sign-off asks for every Assessed field the review page DRAWS: the same view fields `open()`
      // builds (the store half read through THIS transaction), the page's three hide rules, and the
      // step-1 close's "live" comment definition (not withdrawn, not deleted). A field neither green
      // nor live-commented is a 409 that rolls back, core or not. No `readCurrent`: the live Reporting
      // call that only fills a value would hold the row locks across the network. When the pre-lock
      // judgment said `closed` but the locked state says it is not (a reopen between the two reads),
      // the three pool/network reads happen here, under the locks: rare, and accepted (design 6.1 *Race*).
      const sources =
        fieldSources ?? (await this.fieldSourcesOf(timeline, membership));
      const { view } = await this.roundViewOf({
        reads: { assessments, relocks },
        sources,
        membership,
        assessment: locked,
        role: decision.row.role,
        annotation: {
          roundOneGreens: new Set<string>(),
          thread: [],
          userId: user.id,
          ownDecisions: new Map(),
          ended: false,
        },
      });
      const missing = unreviewedKeys(
        drawnOnPage(view.sections),
        state,
        await assessments.findLiveCommentedFieldKeys(locked.id),
      );
      if (missing.length > 0) {
        // Rolls the transaction back: a row created for this request goes with it.
        throw new AssessmentFieldsUnreviewedError(missing);
      }
      // FR-2, FR-3 (design 7.1, DD-11): Finish in round 1 is a sign-off. It ends nothing,
      // queues no release and makes no comment visible; it stays `pending` for every reviewer.
      // Every step state but `closed` is the "step 1 in progress" row: `upcoming` (before the
      // opening or a timeline on hold) too, which only an Admin acting as Assessor reaches.
      // The state is the one `lockForWrite` judged on the steps read under the share lock.
      await this.recordReviewer(assessments, context, locked.id, true);
      await assessments.insertAudit({
        assessmentId: locked.id,
        actorId: user.id,
        action: 'signoff',
        fieldKeys: null,
        commentId: null,
        requestId,
        at,
      });
      // FR-2, FR-4: the answer lists the reviewers and every sign-off with "changed later by".
      const reviewers = reviewersView(
        await assessments.findReviewers(locked.id),
      );
      return {
        status: locked.status,
        assessedBy: reviewers.assessedBy,
        signoffs: reviewers.signoffs,
        finishedAt: null,
        validations: this.validationRows(state),
      };
    });
  }

  /**
   * The Admin's end of a round-1 result after the step-1 close (design 7.1, 7.5,
   * 7.10): the Admin's reviewer row first (`as_admin = 1`, `last_change_at` and
   * `signed_at` untouched), then the end with the Admin as actor, then the
   * answer, which lists the reviewers and the sign-offs like the other round-1
   * answers. Finish (`closeOutcome`) and "Release as is" both end here.
   */
  private async endAsAdmin(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    locked: LockedAssessment,
    status: EndStatus,
    requestId: string,
    state: ReadonlyMap<string, boolean>,
    auditAction?: 'release_as_is',
  ): Promise<ValidationSummary> {
    await assessments.upsertReviewer({
      assessmentId: locked.id,
      userId: context.user.id,
      asAdmin: true,
      at: wholeSecond(context.at),
      end: true,
    });
    const { finishedAt } = await applyEndCore(assessments, {
      assessmentId: locked.id,
      timelineResultId: context.membership.membershipId,
      resultId: context.membership.resultId,
      phaseYear: context.membership.phaseYear,
      round: 1,
      status,
      actor: { kind: 'user', id: context.user.id, asAdmin: true },
      auditAction,
      at: context.at,
      requestId,
    });
    const reviewers = reviewersView(await assessments.findReviewers(locked.id));
    return {
      status,
      assessedBy: reviewers.assessedBy,
      signoffs: reviewers.signoffs,
      finishedAt: finishedAt.toISOString(),
      validations: this.validationRows(state),
    };
  }

  /**
   * Design 7.10, DD-1: records a round-1 write of the caller on the assessment,
   * in the transaction of the write (the row is created on the first one, then
   * `last_at` follows every write). A sign-off also sets `signed_at`. The
   * round-2 and end actions never call it. A quick-comment save has no assessment,
   * so it has no row to touch.
   */
  private async recordReviewer(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    assessmentId: number,
    signoff = false,
  ): Promise<void> {
    await assessments.upsertReviewer({
      assessmentId,
      userId: context.user.id,
      asAdmin: actsAsAdmin(context.access),
      at: wholeSecond(context.at),
      signoff,
    });
  }

  /** The effective state of each core field as the round-2 validations answer lists it, by field key. */
  private effectiveRows(
    core: readonly string[],
    green: (key: string) => boolean,
  ): Array<{ fieldKey: string; validated: boolean }> {
    return core
      .map((fieldKey) => ({ fieldKey, validated: green(fieldKey) }))
      .sort((x, y) => (x.fieldKey < y.fieldKey ? -1 : 1));
  }

  /** Every validation row as the answer lists it, by field key. */
  private validationRows(
    state: ReadonlyMap<string, boolean>,
  ): ValidationSummary['validations'] {
    return [...state]
      .map(([fieldKey, validated]) => ({ fieldKey, validated }))
      .sort((x, y) => (x.fieldKey < y.fieldKey ? -1 : 1));
  }

  /**
   * The first steps of every write under the lock, in the lock order of design
   * 5: the timeline `FOR SHARE` (the steps are judged again with the same
   * minute, and the step the role writes in must still be the position the
   * request judged), the assessment row created on the first write and locked
   * `FOR UPDATE`, then the facts read UNDER that lock: an ended membership or
   * a status that is no longer `pending` is 409 `ASSESSMENT_FINISHED` (FR-16),
   * and a row that pins another version than the request judged by sends the
   * request round once more (`PinnedVersionChangedError`). The answer also carries
   * `stepState`, the state of the step the write lands in on those same steps: a
   * decision that depends on it (the round-1 Finish, design 7.1) reads it here, never
   * from the steps read before the lock.
   */
  private async lockForWrite(
    assessments: AssessmentWriteStore,
    context: WriteContext,
  ): Promise<LockedWrite> {
    const { timeline, membership, stepPosition } = context;
    const steps = await assessments.lockTimelineShared(timeline.id);
    if (steps === null) throw new AssessmentNotFoundError();
    // The same minute, the steps as they are under the share lock (design 7.5, step 3).
    const timing: StepTiming = {
      steps,
      now: context.now,
      hasLoad: context.hasLoad,
    };
    const rejudged = this.assertWritable(
      writeDecision(context.access, context.facts, timing),
    );
    if (rejudged.stepPosition !== stepPosition) {
      throw new AssessmentStepClosedError();
    }
    // A writable decision has a role row with a step, so its state is never `null` here.
    const stepState = roleStepState(
      findRoleStep(rejudged.row.role)!,
      timing,
    )!.state;
    if (context.held === null) {
      await assessments.ensureAssessment({
        timelineResultId: membership.membershipId,
        stepPosition,
        roleCode: context.roleCode,
        fieldConfigVersion: context.version,
        createdBy: context.user.id,
        at: context.at,
      });
    }
    const locked = await assessments.lockAssessment(
      membership.membershipId,
      stepPosition,
    );
    // The row was created or seen a moment ago and is never deleted: a miss is a defect, not a user error.
    if (locked === undefined) throw new Error('assessment_row_missing');
    // FR-16, UNDER the lock: these reads decide (an end may have committed since the first read).
    if (locked.membershipEnded || locked.status !== 'pending') {
      throw new AssessmentFinishedError();
    }
    if (locked.fieldConfigVersion !== context.version) {
      throw new PinnedVersionChangedError();
    }
    return { ...locked, stepState };
  }

  /**
   * The end of an assessment, under its lock (design 7.5): the conditional
   * UPDATE first (0 rows is 409 `ASSESSMENT_FINISHED`, and nothing else was
   * written), then the one release row, the comments becoming visible to the
   * program, and the end audit row. `quality_assessed` queues a `qaed`
   * release, `returned` a `not_qaed` one (FR-18). T-12 dispatches it.
   * Round 2 (DD-7, DD-8): `escalated` queues NO release (the result stays in QA
   * for TPB review); both round-2 ends apply the Lead's decisions as comment
   * states and never make a comment visible to the program.
   */
  private async applyEnd(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    locked: LockedAssessment,
    status: EndStatus,
    requestId: string,
    decisions?: readonly DecisionRecord[],
  ): Promise<AssessmentSummary> {
    const { membership, user, at } = context;
    const asAdmin = actsAsAdmin(context.access);
    // changes/lead-not-implemented-highlight (LNI-R-3, DD-3, DD-6): the Lead's end that
    // escalates nothing to the TPB (only `not_implemented` decisions) goes straight to
    // the PPU, so it needs a step-5 row. The step is judged BEFORE any write: a
    // timeline with no PPU step refuses the end and nothing is written.
    const leadEscalates =
      status === 'escalated' &&
      membership.round !== 1 &&
      context.roleCode === RoleCode.LEAD_ASSESSOR;
    const leadDecisions = leadEscalates
      ? (decisions ?? (await assessments.findDecisions(locked.id)))
      : undefined;
    const straightToPpu =
      leadDecisions !== undefined && !hasLiveEscalate(leadDecisions);
    const ppuStep = straightToPpu
      ? stepOfRole(findRoleStep(RoleCode.PPU)!, context.timeline.steps)
      : undefined;
    if (straightToPpu && ppuStep === undefined) {
      throw new AssessmentPpuStepMissingError();
    }
    const { finishedAt } = await applyEndCore(assessments, {
      assessmentId: locked.id,
      timelineResultId: membership.membershipId,
      resultId: membership.resultId,
      phaseYear: membership.phaseYear,
      round: membership.round,
      status,
      actor: { kind: 'user', id: user.id, asAdmin },
      at,
      requestId,
      applyRoundTwo: async () => {
        // DD-7: the deciding role's decisions become comment states now; DD-8: round 2 never makes a comment visible to the program.
        const own = decisions ?? (await assessments.findDecisions(locked.id));
        if (context.roleCode === RoleCode.PPU) {
          await this.applyPpuDecisions(assessments, context, own);
        } else if (context.roleCode === RoleCode.TPB) {
          await this.applyTpbDecisions(assessments, context, own);
        } else {
          await this.applyLeadDecisions(assessments, context, own);
        }
      },
    });
    if (ppuStep !== undefined) {
      // DD-3: created here, not at the PPU's first write, so the status reads
      // "Pending PPU" from the end. Idempotent (`ON DUPLICATE KEY`, P-9); the row
      // is created after the Lead's own (ascending step order, the lock order).
      await assessments.ensureAssessment({
        timelineResultId: membership.membershipId,
        stepPosition: ppuStep.position,
        roleCode: RoleCode.PPU,
        fieldConfigVersion: context.version,
        createdBy: user.id,
        at,
      });
      const ppuRow = await assessments.lockAssessment(
        membership.membershipId,
        ppuStep.position,
      );
      // Created a statement ago and never deleted: a miss is a defect, not a user error.
      if (ppuRow === undefined) throw new Error('assessment_row_missing');
      // W-3: the one audit row of the creation. The audit catalog has no value of its
      // own for it (the enum is not widened here); the row is the Lead's end, seen from
      // the PPU row it opened, with the not-implemented field keys.
      await assessments.insertAudit({
        assessmentId: ppuRow.id,
        actorId: user.id,
        action: END_AUDIT_ACTION.escalated,
        fieldKeys: [
          ...new Set(
            (leadDecisions ?? [])
              .filter(
                (d) => d.decision === 'not_implemented' && isLiveDecision(d),
              )
              .map((d) => d.fieldKey),
          ),
        ].sort(),
        commentId: null,
        requestId,
        at,
      });
    }
    return {
      status,
      assessedBy: [reviewerAuthor(user.id, user.nickname, asAdmin)],
      finishedAt: finishedAt.toISOString(),
    };
  }

  /**
   * The end of a round-2 review writes the Lead's decisions as comment states
   * (DD-7): `agree_program` closes the comment as `lead_sided_program` and
   * `escalate` moves it to `escalated`, `not_implemented` moves an accepted
   * comment to `not_implemented` (the PPU's case), with one `comment_events`
   * row each. An `escalate` or `not_implemented` cannot exist on a green
   * field, so a Quality Assessed end has none. A decision on a withdrawn or
   * deleted comment moves nothing.
   */
  private async applyLeadDecisions(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    decisions: readonly DecisionRecord[],
  ): Promise<void> {
    for (const d of decisions) {
      if (!isLiveDecision(d)) continue;
      // changes/lead-not-implemented-highlight (LNI-R-1, P-3): each Lead decision names its
      // state; there is no fallback, so a new decision never lands on `lead_sided_program`.
      const to: CommentState | null =
        d.decision === 'escalate'
          ? 'escalated'
          : d.decision === 'not_implemented'
            ? 'not_implemented'
            : d.decision === 'agree_program'
              ? 'lead_sided_program'
              : null;
      if (to === null) continue;
      // ADR-006: the move must be in the transition table. A comment that left a
      // decidable state since the decision (nothing does today) is not moved.
      if (!isTransitionAllowed(d.commentState, to, 'lead')) continue;
      const moved = await assessments.setCommentState(
        d.commentId,
        d.commentState,
        to,
      );
      if (!moved) continue;
      await assessments.insertCommentEvent({
        commentId: d.commentId,
        actorId: context.user.id,
        actorRole: RoleCode.LEAD_ASSESSOR,
        fromState: d.commentState,
        toState: to,
        at: context.at,
      });
    }
  }

  /**
   * P2-3916 (DD-7, FR-6, FR-7): the end of the TPB's review writes its
   * decisions as comment states: `tpb_agree_program` closes the comment as
   * `tpb_sided_program`, `tpb_agree_assessor` moves it to `tpb_sided_assessor`
   * (the PPU case), from `escalated`, one `comment_events` row each (actor role
   * TPB). A decision on a deleted comment moves nothing.
   */
  private async applyTpbDecisions(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    decisions: readonly DecisionRecord[],
  ): Promise<void> {
    for (const d of decisions) {
      if (!isLiveDecision(d)) continue;
      const to: CommentState | null =
        d.decision === 'tpb_agree_program'
          ? 'tpb_sided_program'
          : d.decision === 'tpb_agree_assessor'
            ? 'tpb_sided_assessor'
            : null;
      if (to === null || !isTransitionAllowed(d.commentState, to, 'tpb')) {
        continue;
      }
      const moved = await assessments.setCommentState(
        d.commentId,
        d.commentState,
        to,
      );
      if (!moved) continue;
      await assessments.insertCommentEvent({
        commentId: d.commentId,
        actorId: context.user.id,
        actorRole: RoleCode.TPB,
        fromState: d.commentState,
        toState: to,
        at: context.at,
      });
    }
  }

  /**
   * P2-3917 (DD-7, FR-6): the end of the PPU's work writes its Done decisions
   * as comment states: `tpb_sided_assessor` to `done`, one `comment_events` row
   * each (actor role PPU). A decision on a deleted comment moves nothing.
   */
  private async applyPpuDecisions(
    assessments: AssessmentWriteStore,
    context: WriteContext,
    decisions: readonly DecisionRecord[],
  ): Promise<void> {
    for (const d of decisions) {
      if (!isLiveDecision(d) || d.decision !== 'ppu_done') continue;
      if (!isTransitionAllowed(d.commentState, 'done', 'ppu')) continue;
      const moved = await assessments.setCommentState(
        d.commentId,
        d.commentState,
        'done',
      );
      if (!moved) continue;
      await assessments.insertCommentEvent({
        commentId: d.commentId,
        actorId: context.user.id,
        actorRole: RoleCode.PPU,
        fromState: d.commentState,
        toState: 'done',
        at: context.at,
      });
    }
  }

  /**
   * P2-3917 (DD-P4): the TPB's step-4 row, which must have ended `escalated` for a PPU to work on the result.
   * changes/lead-not-implemented-highlight (LNI-R-3, DD-3): a result the Lead sent straight to the PPU has no
   * step-4 row, only its step-5 one: `null` then. A TPB row present keeps the strict rule.
   */
  private escalatedTpb(
    membership: MembershipRecord,
  ): NonNullable<MembershipRecord['tpbAssessment']> | null {
    const tpb = membership.tpbAssessment;
    if (tpb === null) {
      if (membership.ppuAssessment === null) {
        throw new AssessmentNotFoundError();
      }
      return null;
    }
    if (tpb.status !== 'escalated') {
      throw new AssessmentNotFoundError();
    }
    return tpb;
  }

  /**
   * P2-3917 (FR-4, FR-6): the PPU's cases under the step-5 lock: the live
   * `tpb_sided_assessor` or `not_implemented` (LNI-R-3, LNI-R-5) comments of the
   * round-1 assessment and of the Lead's step-3 one, each with the PPU's live
   * decision (`null` = not Done).
   */
  private async ppuCases(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
    decisions: readonly DecisionRecord[],
  ): Promise<PpuCase[]> {
    const ids = [
      membership.previousAssessmentId,
      membership.leadAssessment?.id ?? null,
    ].filter((id): id is number => id !== null);
    const live = (
      await Promise.all(ids.map((id) => assessments.findLiveCommentStates(id)))
    ).flat();
    const decided = new Map(
      decisions.filter(isLiveDecision).map((d) => [d.commentId, d.decision]),
    );
    return live
      .filter(
        (comment) =>
          comment.state === 'tpb_sided_assessor' ||
          comment.state === 'not_implemented',
      )
      .map((comment) => ({
        commentId: comment.id,
        fieldKey: comment.fieldKey,
        decision: decided.get(comment.id) ?? null,
      }));
  }

  /**
   * P2-3917 (design § 5): the step-5 effective green as a function of the
   * PPU's stored mark: the mark, else the TPB's (step 4), else the step-3
   * effective green. Computed, never copied (DD-4).
   */
  private async ppuEffectiveOf(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
    tpb: NonNullable<MembershipRecord['tpbAssessment']> | null,
  ): Promise<(key: string, stored: boolean | undefined) => boolean> {
    const lead = membership.leadAssessment;
    // LNI-R-5: a field with a live `not_implemented` case reads green at step 5 only through the PPU's own mark.
    const below =
      lead === null
        ? await this.effectiveOf(assessments, membership)
        : await this.tpbEffectiveOf(
            assessments,
            membership,
            lead,
            await this.tpbNotImplementedFields(assessments, membership, lead),
          );
    // No TPB row (a result straight to the PPU): nothing between the Lead's marks and the PPU's.
    const tpbMarks = new Map(
      (tpb === null ? [] : await assessments.findValidations(tpb.id)).map(
        (row) => [row.fieldKey, row.validated],
      ),
    );
    return (key, stored) => stored ?? below(key, tpbMarks.get(key));
  }

  /**
   * P2-3917 (FR-4 … FR-6, DD-P2, DD-P3): the PPU marks a case Done, or clears
   * its Done, until the result ends; no date window (DD-P1). The field's step-5
   * mark follows its cases (green once every case on it is Done). The Done that
   * leaves no case open and every core field green ends the result Quality
   * Assessed in this transaction (one `qaed` release). A clear never ends it.
   */
  private async ppuDecideAt(
    resolved: Awaited<ReturnType<AssessmentService['resolveWrite']>>,
    at: Date,
    now: RomeMinute,
    user: ReviewerCaller,
    commentId: number,
    input: DecisionInput | null,
    requestId: string,
  ): Promise<DecisionResult> {
    const { timeline, access, membership, facts, hasLoad, decision } = resolved;
    const stepPosition = decision.stepPosition;
    const held = heldAt(membership, stepPosition);
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }
    const tpb = this.escalatedTpb(membership);
    const sources = [
      membership.previousAssessmentId,
      membership.leadAssessment?.id ?? null,
    ];

    if (held === null && input === null) {
      // Nothing was marked, so there is nothing to clear: no row, no transaction. The comment is still checked.
      const found = await this.store.findCommentContext(commentId);
      if (found === null || !sources.includes(found.assessmentId)) {
        throw new AssessmentNotFoundError();
      }
      return {
        status: 'pending',
        assessedBy: [],
        finishedAt: null,
        validations: [],
        decision: null,
      };
    }

    const { assessed, core, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      // DD-3: with no TPB row the Lead row is `pinnedBy`.
      tpb ?? membership.leadAssessment,
      'core',
    );
    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: RoleCode.PPU,
      held,
      version,
      user,
    };
    const decidedAt = wholeSecond(at);
    return await this.unitOfWork.run(async ({ assessments }) => {
      const locked = await this.lockForWrite(assessments, context);
      // Design 7 *Write path*: the comment row after the step-5 assessment lock.
      const target = await assessments.lockDecisionTarget(commentId);
      if (target === undefined || !sources.includes(target.assessmentId)) {
        throw new AssessmentNotFoundError();
      }
      const audit = (action: 'decision_set' | 'decision_clear') =>
        assessments.insertAudit({
          assessmentId: locked.id,
          actorId: user.id,
          action,
          fieldKeys: [target.fieldKey],
          commentId,
          requestId,
          at,
        });
      let stored: DecisionResult['decision'] = null;
      if (input === null) {
        if (await assessments.deleteDecision(commentId, RoleCode.PPU)) {
          await audit('decision_clear');
        }
      } else {
        const choices = isPpuDecidable(
          { state: target.state, deleted: target.deleted },
          {
            visibility: assessed.includes(target.fieldKey)
              ? 'assessed'
              : 'view_only',
            isCore: core.includes(target.fieldKey),
          },
          RoleCode.PPU,
        );
        if (!(choices as readonly string[]).includes(input.decision)) {
          throw new AssessmentDecisionInvalidError();
        }
        await assessments.upsertDecision({
          commentId,
          assessmentId: locked.id,
          roleCode: RoleCode.PPU,
          decision: input.decision,
          body: input.body,
          actorId: user.id,
          asAdmin: actsAsAdmin(access),
          at: decidedAt,
        });
        await audit('decision_set');
        stored = {
          decision: input.decision,
          body: input.body,
          decidedAt: decidedAt.toISOString(),
        };
      }
      // FR-6: the field's step-5 mark follows its cases.
      const state = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      const decisions = await assessments.findDecisions(locked.id);
      const cases = await this.ppuCases(assessments, membership, decisions);
      const wanted = ppuFieldGreen(
        cases.filter((item) => item.fieldKey === target.fieldKey),
      );
      const green = await this.ppuEffectiveOf(assessments, membership, tpb);
      if (
        wanted !== null &&
        green(target.fieldKey, state.get(target.fieldKey)) !== wanted
      ) {
        await assessments.upsertValidations(
          locked.id,
          [{ fieldKey: target.fieldKey, validated: wanted }],
          user.id,
          at,
        );
        state.set(target.fieldKey, wanted);
      }
      // AC7 (DD-P2): the Done that leaves no case open and the core green ends the result.
      let end: AssessmentSummary = {
        status: locked.status,
        assessedBy: [],
        finishedAt: null,
      };
      if (
        input !== null &&
        ppuEnds(
          cases,
          core.map((key) => green(key, state.get(key))),
        )
      ) {
        end = await this.applyEnd(
          assessments,
          context,
          locked,
          'quality_assessed',
          requestId,
          decisions,
        );
      }
      return {
        ...end,
        validations: this.validationRows(state),
        decision: stored,
      };
    });
  }

  /** P2-3916 (DD-T2): the Lead's step-3 row, which must have ended `escalated` for a TPB to work on the result. */
  private escalatedLead(
    membership: MembershipRecord,
  ): NonNullable<MembershipRecord['leadAssessment']> {
    const lead = membership.leadAssessment;
    // The scope already requires it; a miss is the same 404 as a result out of scope.
    if (lead === null || lead.status !== 'escalated') {
      throw new AssessmentNotFoundError();
    }
    return lead;
  }

  /**
   * P2-3916 (FR-3, FR-6): the escalated items of the result, under the step-4
   * lock: the live `escalated` comments of the round-1 assessment and of the
   * Lead's step-3 one, each with the TPB's live decision (`null` = none).
   */
  private async tpbItems(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
    lead: NonNullable<MembershipRecord['leadAssessment']>,
    decisions: readonly DecisionRecord[],
  ): Promise<TpbItem[]> {
    const ids = [membership.previousAssessmentId, lead.id].filter(
      (id): id is number => id !== null,
    );
    const live = (
      await Promise.all(ids.map((id) => assessments.findLiveCommentStates(id)))
    ).flat();
    const decided = new Map(
      decisions.filter(isLiveDecision).map((d) => [d.commentId, d.decision]),
    );
    return live
      .filter((comment) => comment.state === 'escalated')
      .map((comment) => ({
        commentId: comment.id,
        fieldKey: comment.fieldKey,
        decision: decided.get(comment.id) ?? null,
      }));
  }

  /**
   * P2-3916 (design § 6): the step-4 effective green as a function of the
   * TPB's stored mark: the mark, else the step-3 effective green (the Lead's
   * mark, else the carried round-1 green). Computed, never copied (DD-4).
   */
  private async tpbEffectiveOf(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
    lead: NonNullable<MembershipRecord['leadAssessment']>,
    notImplemented: ReadonlySet<string> = new Set(),
  ): Promise<(key: string, stored: boolean | undefined) => boolean> {
    const carried = await this.effectiveOf(assessments, membership);
    const leadMarks = new Map(
      (await assessments.findValidations(lead.id)).map((row) => [
        row.fieldKey,
        row.validated,
      ]),
    );
    // LNI-R-2, DD-4: a field with a live not_implemented case is grey at step 4, whatever the marks below.
    return (key, stored) =>
      !notImplemented.has(key) &&
      (stored ?? carried(key, leadMarks.get(key)));
  }

  /**
   * changes/lead-not-implemented-highlight (LNI-R-4): the fields of the result
   * that carry a live `not_implemented` comment, over the round-1 assessment
   * and the Lead's step-3 one. Per field: the TPB never marks these green.
   */
  private async tpbNotImplementedFields(
    assessments: AssessmentWriteStore,
    membership: MembershipRecord,
    lead: NonNullable<MembershipRecord['leadAssessment']>,
  ): Promise<ReadonlySet<string>> {
    const ids = [membership.previousAssessmentId, lead.id].filter(
      (id): id is number => id !== null,
    );
    const live = (
      await Promise.all(ids.map((id) => assessments.findLiveCommentStates(id)))
    ).flat();
    return new Set(
      live
        .filter((comment) => comment.state === 'not_implemented')
        .map((comment) => comment.fieldKey),
    );
  }

  /**
   * P2-3916 (FR-5, FR-6, FR-7, DD-T1, DD-T8): a TPB sets or clears its decision
   * on one escalated comment, until its review ends. The field's step-4 green
   * follows its escalated items: green once every one sides with the program.
   * A decision never ends the review (only Finish does). Comment states change
   * at the end (DD-7).
   */
  private async tpbDecideAt(
    resolved: Awaited<ReturnType<AssessmentService['resolveWrite']>>,
    at: Date,
    now: RomeMinute,
    user: ReviewerCaller,
    commentId: number,
    input: DecisionInput | null,
    requestId: string,
  ): Promise<DecisionResult> {
    const { timeline, access, membership, facts, hasLoad, decision } = resolved;
    const stepPosition = decision.stepPosition;
    const held = heldAt(membership, stepPosition);
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }
    const lead = this.escalatedLead(membership);
    const sources = [membership.previousAssessmentId, lead.id];

    if (held === null && input === null) {
      // Nothing was decided, so there is nothing to clear: no row, no transaction. The comment is still checked.
      const found = await this.store.findCommentContext(commentId);
      if (found === null || !sources.includes(found.assessmentId)) {
        throw new AssessmentNotFoundError();
      }
      return {
        status: 'pending',
        assessedBy: [],
        finishedAt: null,
        validations: [],
        decision: null,
      };
    }

    const { assessed, core, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      lead,
      'core',
    );
    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: RoleCode.TPB,
      held,
      version,
      user,
    };
    const decidedAt = wholeSecond(at);
    return await this.unitOfWork.run(async ({ assessments }) => {
      const locked = await this.lockForWrite(assessments, context);
      // Design 7 *Write path*: the comment row after the step-4 assessment lock.
      const target = await assessments.lockDecisionTarget(commentId);
      if (target === undefined || !sources.includes(target.assessmentId)) {
        throw new AssessmentNotFoundError();
      }
      const audit = (action: 'decision_set' | 'decision_clear') =>
        assessments.insertAudit({
          assessmentId: locked.id,
          actorId: user.id,
          action,
          fieldKeys: [target.fieldKey],
          commentId,
          requestId,
          at,
        });
      let stored: DecisionResult['decision'] = null;
      if (input === null) {
        if (await assessments.deleteDecision(commentId, RoleCode.TPB)) {
          await audit('decision_clear');
        }
      } else {
        const choices = isTpbDecidable(
          { state: target.state, deleted: target.deleted },
          {
            visibility: assessed.includes(target.fieldKey)
              ? 'assessed'
              : 'view_only',
            isCore: core.includes(target.fieldKey),
          },
          RoleCode.TPB,
        );
        if (!(choices as readonly string[]).includes(input.decision)) {
          throw new AssessmentDecisionInvalidError();
        }
        await assessments.upsertDecision({
          commentId,
          assessmentId: locked.id,
          roleCode: RoleCode.TPB,
          decision: input.decision,
          body: input.body,
          actorId: user.id,
          asAdmin: actsAsAdmin(access),
          at: decidedAt,
        });
        await audit('decision_set');
        stored = {
          decision: input.decision,
          body: input.body,
          decidedAt: decidedAt.toISOString(),
        };
      }
      // FR-6, DD-T8: the field's step-4 mark follows its escalated items.
      const state = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      const items = await this.tpbItems(
        assessments,
        membership,
        lead,
        await assessments.findDecisions(locked.id),
      );
      const ni = await this.tpbNotImplementedFields(
        assessments,
        membership,
        lead,
      );
      const wanted = tpbFieldGreen(
        items.filter((item) => item.fieldKey === target.fieldKey),
        ni.has(target.fieldKey),
      );
      const green = await this.tpbEffectiveOf(
        assessments,
        membership,
        lead,
        ni,
      );
      if (
        wanted !== null &&
        green(target.fieldKey, state.get(target.fieldKey)) !== wanted
      ) {
        await assessments.upsertValidations(
          locked.id,
          [{ fieldKey: target.fieldKey, validated: wanted }],
          user.id,
          at,
        );
        state.set(target.fieldKey, wanted);
      }
      return {
        status: locked.status,
        assessedBy: [],
        finishedAt: null,
        validations: this.validationRows(state),
        decision: stored,
      };
    });
  }

  /**
   * Runs a write once more when it found, under the lock, another pinned
   * version than it judged by. A second mismatch is 503 `SERVICE_UNAVAILABLE`
   * (`AssessmentBusyError`), retryable and with nothing written, never an
   * unhandled error that the filter turns into a 500.
   */
  private async withPinnedRetry<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof PinnedVersionChangedError)) throw error;
    }
    try {
      return await run();
    } catch (error) {
      if (error instanceof PinnedVersionChangedError) {
        throw new AssessmentBusyError(error);
      }
      throw error;
    }
  }

  /**
   * The Assessed fields of the version in force for a write, and its number:
   * the PINNED version when the assessment row exists, the cycle's latest (F-012) when it
   * does not (DD-3). No version, or a type the timeline does not cover: 409
   * `ASSESSMENT_NO_FIELD_CONFIG`.
   */
  private async assessedOf(
    timeline: WorklistTimeline,
    membership: MembershipRecord,
    held: MembershipRecord['assessment'],
    /** P2-3916 (DD-T4): with no row yet, pin this row's version (the Lead's, for a TPB) instead of the cycle's latest. */
    pinnedBy: MembershipRecord['assessment'] = null,
    /** FR-11 (DD-8): the Lead's scope. The TPB and the PPU always read `core`. */
    scope: LeadScope = 'core',
  ): Promise<{
    assessed: string[];
    core: string[];
    /** The Assessed fields flagged `isCore`, whatever the scope: the only ones a Lead may escalate. */
    coreOnly: string[];
    version: number;
  }> {
    let items: readonly ConfigItem[];
    let version: number;
    const pinned = held ?? pinnedBy;
    if (pinned !== null) {
      if (pinned.fieldConfigVersionId === null) {
        throw new AssessmentNoFieldConfigError();
      }
      items = await this.fieldConfig.versionItems(
        pinned.fieldConfigVersionId,
        membership.resultTypeKey,
      );
      version = pinned.fieldConfigVersion;
    } else {
      const effective = await this.effectiveConfig(
        timeline,
        membership.resultTypeKey,
      );
      items = effective.items;
      version = effective.version;
    }
    const assessedItems = items.filter(
      (item) =>
        item.resultTypeKey === membership.resultTypeKey &&
        item.visibility === 'assessed',
    );
    return {
      assessed: assessedItems.map((item) => item.fieldKey),
      // The core fields are Assessed fields flagged `isCore` (FR-14), in configuration order;
      // with an `all` scope (FR-11) every Assessed field is returned here.
      core: assessedItems
        .filter((item) => isActionable(item, scope))
        .map((item) => item.fieldKey),
      coreOnly: assessedItems
        .filter((item) => item.isCore)
        .map((item) => item.fieldKey),
      version,
    };
  }

  /**
   * FR-2, FR-11, FR-16, FR-21, NFR-4, NFR-7 (design 7.5, 7.7, DD-8, P-17): add a
   * comment to an Assessed field. The same steps as a validation, in the same
   * lock order, with the comment, its `comment_events` row and the
   * `comment_add` audit row written under the assessment lock.
   *
   * Before the transaction (no lock): the membership in the caller's scope
   * (404), the step judged (403 / 409), an ended assessment refused (409
   * `ASSESSMENT_FINISHED`), the field checked against the Assessed fields of
   * the PINNED version (400 on `fieldKey`), then the value copy: read from THE
   * MEMBERSHIP'S OWN snapshot (`snapshot_sk`), never the latest snapshot of the
   * result, so a comment keeps the value its author saw after a re-sync. The
   * labels are the lists the field names; over 64 KiB the copy is cut and
   * flagged. In the transaction: the timeline `FOR SHARE` (steps re-judged with
   * the same minute), the assessment row (created on the first write) `FOR
   * UPDATE`, the status read under that lock, the comment, its event, the audit
   * row and, for a keyed request, the key mark: they commit together or not at
   * all. The clock is read once.
   */
  async comment(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    input: CommentInput,
    requestId: string,
    idempotency?: IdempotencyHandle,
  ): Promise<ViewComment> {
    return await loggedWrite(
      this.logger,
      { action: 'comment', actorId: user.id, requestId, timelineId },
      async (trace) => {
        const at = this.clock();
        return await this.withPinnedRetry(() =>
          this.commentAt(
            at,
            user,
            timelineId,
            resultCode,
            input,
            requestId,
            trace,
            idempotency,
          ),
        );
      },
    );
  }

  private async commentAt(
    at: Date,
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    input: CommentInput,
    requestId: string,
    trace: WriteLogTrace,
    idempotency?: IdempotencyHandle,
  ): Promise<ViewComment> {
    const now = nowInRome(at);

    const { timeline, access, membership, facts, hasLoad, decision } =
      await this.resolveWrite(user, timelineId, resultCode, now);
    trace.membershipId = membership.membershipId;
    trace.actingRole = actingRoleOf(access);
    const stepPosition = decision.stepPosition;
    // P2-3916 (FR-11, DD-T6) / P2-3917 (DD-P8): a TPB only decides and finishes; a PPU only marks Done.
    if (
      decision.row.role === RoleCode.TPB ||
      decision.row.role === RoleCode.PPU
    ) {
      throw new AssessmentReadOnlyError();
    }
    const held = heldAt(membership, stepPosition);

    // FR-16: an ended membership or assessment takes no more comments.
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }

    const { assessed, core, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      null,
      leadScopeFor(membership),
    );
    if (!assessed.includes(input.fieldKey)) {
      throw new AssessmentCommentFieldInvalidError();
    }
    // Round 2 (FR-3): a non-core field is context only; refused before any write.
    if (membership.round !== 1 && !core.includes(input.fieldKey)) {
      throw new AssessmentFieldNotCoreError();
    }

    const catalog = await this.catalogOf(membership.cycleYear);
    const snapshot = await this.snapshotOf(membership);
    const { valueCopy, truncated } = buildValueCopy({
      values: snapshot.values,
      labels: snapshot.labels,
      fieldKey: input.fieldKey,
      controlLists:
        catalog.fields.find((field) => field.key === input.fieldKey)
          ?.controlLists ?? [],
    });
    const createdAt = wholeSecond(at);

    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: decision.row.role,
      held,
      version,
      user,
    };
    const id = await this.unitOfWork.run(
      async ({ assessments, idempotency: fence }) => {
        const locked = await this.lockForWrite(assessments, context);

        const commentId = await assessments.insertComment({
          assessmentId: locked.id,
          fieldKey: input.fieldKey,
          authorId: user.id,
          stepPosition,
          round: membership.round,
          body: input.body,
          valueCopy,
          valueTruncated: truncated,
          asAdmin: actsAsAdmin(access),
          at: createdAt,
        });
        await assessments.insertCommentEvent({
          commentId,
          actorId: user.id,
          actorRole: decision.row.role,
          fromState: null,
          toState: 'open',
          at,
        });
        await assessments.insertAudit({
          assessmentId: locked.id,
          actorId: user.id,
          action: 'comment_add',
          fieldKeys: [input.fieldKey],
          commentId,
          requestId,
          at,
        });
        if (membership.round === 1) {
          await this.recordReviewer(assessments, context, locked.id);
        }
        // The exactly-once fence (P-17): `in_progress` to `executed`, in this transaction.
        if (idempotency !== undefined) {
          await fence.markExecuted(idempotency.reservation, commentId);
        }
        return commentId;
      },
    );

    return toViewComment({
      id,
      fieldKey: input.fieldKey,
      authorId: user.id,
      authorNickname: user.nickname,
      authorAsAdmin: actsAsAdmin(access),
      body: input.body,
      state: 'open',
      stepPosition,
      round: membership.round,
      valueCopy,
      valueTruncated: truncated,
      createdAt,
      withdrawnAt: null,
    });
  }

  /**
   * Round-2 FR-8 (design 6, 7): the Lead sets `agree_program` or `escalate` on a
   * round-1 comment of THIS result, or changes the decision it set. The same
   * steps and lock order as a validation (timeline `FOR SHARE`, the round-2
   * assessment `FOR UPDATE`), then the comment row `FOR UPDATE`; the round-1
   * assessment row is never locked. A comment of another result, or none, is the
   * 404 that tells nothing; a comment that cannot be decided is 409
   * `ASSESSMENT_DECISION_INVALID`.
   *
   * `agree_program` writes the field's validation green in the same transaction
   * and, when that leaves every core field effectively green, ends the review
   * Quality Assessed (FR-12). `escalate` greys the field (and refuses its
   * validation from then on). Comment states change only at the end (DD-7).
   */
  async decide(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    commentId: number,
    input: DecisionInput,
    requestId: string,
  ): Promise<DecisionResult> {
    return await loggedWrite(
      this.logger,
      { action: 'decide', actorId: user.id, requestId, timelineId },
      (trace) =>
        this.writeDecision(
          user,
          timelineId,
          resultCode,
          commentId,
          input,
          requestId,
          trace,
        ),
    );
  }

  /**
   * Round-2 FR-8: the Lead clears the decision it set, until the review ends.
   * Clearing an `agree_program` puts its field back to grey. Clearing where
   * there is no decision changes nothing (a DELETE is idempotent).
   */
  async clearDecision(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    commentId: number,
    requestId: string,
  ): Promise<DecisionResult> {
    return await loggedWrite(
      this.logger,
      { action: 'decision_clear', actorId: user.id, requestId, timelineId },
      (trace) =>
        this.writeDecision(
          user,
          timelineId,
          resultCode,
          commentId,
          null,
          requestId,
          trace,
        ),
    );
  }

  /** Both decision routes: `input` is `null` for a clear. The clock is read once. */
  private async writeDecision(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    commentId: number,
    input: DecisionInput | null,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<DecisionResult> {
    const at = this.clock();
    const result = await this.withPinnedRetry(() =>
      this.decideAt(
        at,
        user,
        timelineId,
        resultCode,
        commentId,
        input,
        requestId,
        trace,
      ),
    );
    // Only a decision that ended the review queued a release.
    if (result.status !== 'pending') this.dispatchRelease();
    return result;
  }

  private async decideAt(
    at: Date,
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    commentId: number,
    input: DecisionInput | null,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<DecisionResult> {
    const now = nowInRome(at);
    const { timeline, access, membership, facts, hasLoad, decision } =
      await this.resolveWrite(user, timelineId, resultCode, now);
    trace.membershipId = membership.membershipId;
    trace.actingRole = actingRoleOf(access);
    // P2-3917: the PPU marks the TPB's cases Done in step 5 (its own branch).
    if (membership.round !== 1 && decision.row.role === RoleCode.PPU) {
      return await this.ppuDecideAt(
        { timeline, access, membership, facts, hasLoad, decision },
        at,
        now,
        user,
        commentId,
        input,
        requestId,
      );
    }
    // P2-3916: the TPB decides the Lead's escalations in step 4 (its own branch).
    if (membership.round !== 1 && decision.row.role === RoleCode.TPB) {
      return await this.tpbDecideAt(
        { timeline, access, membership, facts, hasLoad, decision },
        at,
        now,
        user,
        commentId,
        input,
        requestId,
      );
    }
    // Only a Lead decides, and only in round 2: for any other caller the route is not there.
    if (
      membership.round === 1 ||
      decision.row.role !== RoleCode.LEAD_ASSESSOR
    ) {
      throw new AssessmentNotFoundError();
    }
    const stepPosition = decision.stepPosition;
    const held = heldAt(membership, stepPosition);

    // FR-16: an ended membership or assessment takes no more decisions.
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }
    // The decidable comments are the previous membership's step-1 ones and the Lead's own round-2 ones (FR-9).
    // A new round-2 result has no previous one, and no own comment until an assessment row exists.
    const previous = membership.previousAssessmentId;
    if (previous === null && held === null) throw new AssessmentNotFoundError();

    if (held === null && input === null) {
      // Nothing was decided, so there is nothing to clear: no row, no transaction. The comment is still checked.
      const found = await this.store.findCommentContext(commentId);
      if (found === null || found.assessmentId !== previous) {
        throw new AssessmentNotFoundError();
      }
      return {
        status: 'pending',
        assessedBy: [],
        finishedAt: null,
        validations: [],
        decision: null,
      };
    }

    const { assessed, core, coreOnly, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      null,
      leadScopeFor(membership),
    );
    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: decision.row.role,
      held,
      version,
      user,
    };
    const decidedAt = wholeSecond(at);
    return await this.unitOfWork.run(async ({ assessments }) => {
      const locked = await this.lockForWrite(assessments, context);
      // Design 7 *Write path*: the comment row after the round-2 assessment lock.
      const target = await assessments.lockDecisionTarget(commentId);
      // The previous step-1 comment, or the Lead's OWN comment on this assessment; any other is the 404.
      const ownComment =
        target !== undefined &&
        target.assessmentId === locked.id &&
        target.authorId === user.id;
      if (
        target === undefined ||
        (target.assessmentId !== previous && !ownComment)
      ) {
        throw new AssessmentNotFoundError();
      }
      const state = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      let decisions = await assessments.findDecisions(locked.id);
      const current = await this.effectiveOf(assessments, membership);
      const green = (key: string) => current(key, state.get(key));
      const setGreen = async (validated: boolean) => {
        await assessments.upsertValidations(
          locked.id,
          [{ fieldKey: target.fieldKey, validated }],
          user.id,
          at,
        );
        state.set(target.fieldKey, validated);
      };
      const audit = (
        action: 'decision_set' | 'decision_clear',
        fieldKey: string,
        comment: number,
      ) =>
        assessments.insertAudit({
          assessmentId: locked.id,
          actorId: user.id,
          action,
          fieldKeys: [fieldKey],
          commentId: comment,
          requestId,
          at,
        });
      const onField = decisions.filter((d) => d.fieldKey === target.fieldKey);
      let end: AssessmentSummary = {
        status: locked.status,
        assessedBy: [],
        finishedAt: null,
      };
      let stored: DecisionResult['decision'] = null;

      if (input === null) {
        const existing = decisions.find((d) => d.commentId === commentId);
        if (existing !== undefined) {
          await assessments.deleteDecision(commentId, context.roleCode);
          await audit('decision_clear', target.fieldKey, commentId);
          decisions = decisions.filter((d) => d !== existing);
          // FR-8: clearing an `agree_program` leaves its comment undecided, so the field turns grey (the other agrees on it are kept).
          if (existing.decision === 'agree_program' && green(target.fieldKey)) {
            await setGreen(false);
          }
        }
      } else {
        // Escalation stays core-only (design 7.7, amended 2026-12-09): the TPB and the PPU act on core fields only,
        // so an `escalate` on an Assessed non-core field is refused. A core-scope Lead never reaches a non-core field:
        // `isDecidable` below keeps its 409 `ASSESSMENT_DECISION_INVALID` (NFR-4).
        if (
          input.decision === 'escalate' &&
          leadScopeFor(membership) === 'all' &&
          assessed.includes(target.fieldKey) &&
          !coreOnly.includes(target.fieldKey)
        ) {
          throw new AssessmentFieldNotCoreError();
        }
        const choices = isDecidable(
          {
            origin: ownComment ? 'lead_round_two' : 'round_one',
            state: target.state,
            deleted: target.deleted,
          },
          {
            visibility: assessed.includes(target.fieldKey)
              ? 'assessed'
              : 'view_only',
            isCore: coreOnly.includes(target.fieldKey),
          },
          RoleCode.LEAD_ASSESSOR,
          leadScopeFor(membership),
          timelineHasPpuStep(timeline.steps),
        );
        if (!(choices as readonly string[]).includes(input.decision)) {
          throw new AssessmentDecisionInvalidError();
        }
        const others = onField.filter((d) => d.commentId !== commentId);
        // Green + escalate on one field stays unreachable: an agree cannot turn green a field another comment escalated.
        if (
          input.decision === 'agree_program' &&
          escalatedFieldKeys(others).has(target.fieldKey)
        ) {
          throw new AssessmentFieldEscalatedError([target.fieldKey]);
        }
        await assessments.upsertDecision({
          commentId,
          assessmentId: locked.id,
          roleCode: context.roleCode,
          decision: input.decision,
          body: input.body,
          actorId: user.id,
          asAdmin: actsAsAdmin(context.access),
          at: decidedAt,
        });
        await audit('decision_set', target.fieldKey, commentId);
        decisions = [
          ...decisions.filter((d) => d.commentId !== commentId),
          {
            commentId,
            fieldKey: target.fieldKey,
            decision: input.decision,
            body: input.body,
            decidedAt,
            commentState: target.state,
            commentDeleted: target.deleted,
          },
        ];
        stored = {
          decision: input.decision,
          body: input.body,
          decidedAt: decidedAt.toISOString(),
        };
        if (input.decision === 'agree_program') {
          // The agree is stored always; the field turns green only when no other live round-1 comment on it stays undecided.
          const stillUndecided =
            (
              await this.undecidedFields(
                assessments,
                membership,
                decisions,
                new Set([target.fieldKey]),
              )
            ).length > 0;
          if (!stillUndecided && !green(target.fieldKey)) await setGreen(true);
        } else if (green(target.fieldKey)) {
          // `escalate` and `not_implemented` keep the field grey; an agree on another comment of it no longer holds.
          await setGreen(false);
          decisions = await this.dropAgreeDecisions(
            assessments,
            context,
            locked.id,
            decisions,
            [target.fieldKey],
            requestId,
          );
        }
        // FR-12: the agree that leaves every core field effectively green ends the review, in this transaction.
        const escalatedNow = escalatedFieldKeys(decisions);
        if (
          input.decision === 'agree_program' &&
          endRoundTwoAfterWrite(
            core.map((key) => ({
              key,
              effectiveGreen: green(key),
              escalated: escalatedNow.has(key),
            })),
          ) === 'quality_assessed'
        ) {
          end = await this.applyEnd(
            assessments,
            context,
            locked,
            'quality_assessed',
            requestId,
            decisions,
          );
        }
      }
      return {
        ...end,
        validations: this.validationRows(state),
        decision: stored,
      };
    });
  }

  /**
   * FR-13, FR-19, FR-21, OQ-8 (design 7.7): the author withdraws their own
   * comment while it is `open` (the program has not answered) and step 1 or
   * step 2 of the timeline is open. A round-1 withdraw after the END is allowed
   * (OQ-8): it never refuses an ended assessment and never changes its status. A
   * round-2 comment is frozen by the end (FR-11): 409 `ASSESSMENT_FINISHED`.
   *
   * Before the transaction: the comment with its assessment and membership,
   * the caller's scope on that membership (a comment that is missing and one
   * outside the scope are one and the same 404), the author (403
   * `ASSESSMENT_NOT_COMMENT_AUTHOR`, only after the scope, so it tells nothing
   * to a stranger), the state (409 `ASSESSMENT_COMMENT_NOT_OPEN`) and the window
   * (409 `ASSESSMENT_STEP_CLOSED`). In the transaction, in the lock order of
   * design 5: the timeline `FOR SHARE` (window re-judged with the same minute),
   * the assessment row `FOR UPDATE` (so a finish counting the non-withdrawn
   * comments waits for this one), then ONE conditional UPDATE that matches only
   * while the comment is `open`, so a second withdraw or a program answer that
   * committed in between is decided by the database (409), then the
   * `comment_events` row and the `comment_withdraw` audit row. The clock is read
   * once.
   */
  async withdraw(
    user: ReviewerCaller,
    commentId: number,
    requestId: string,
  ): Promise<ViewComment> {
    return await loggedWrite(
      this.logger,
      { action: 'withdraw', actorId: user.id, requestId },
      (trace) => this.withdrawAt(user, commentId, requestId, trace),
    );
  }

  private async withdrawAt(
    user: ReviewerCaller,
    commentId: number,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<ViewComment> {
    const at = this.clock();
    const now = nowInRome(at);

    const context = await this.store.findCommentContext(commentId);
    if (context === null) throw new AssessmentNotFoundError();
    const [timeline] = await this.worklist.findTimelines(
      user.id,
      context.timelineId,
    );
    if (timeline === undefined) throw new AssessmentNotFoundError();
    const admin = this.authorization.can(user, Permission.ADMIN_ACCESS);
    const access = resolveAccess(
      user,
      timeline.roleCodes,
      admin,
      user.actingRole,
    );
    if (!admin && access.reviewerRows.length === 0) {
      throw new AssessmentNotFoundError();
    }
    const membership = await this.store.findMembership({
      timelineId: timeline.id,
      resultCode: context.resultCode,
      access,
      round: context.round,
      ...currentStepPositionsOf(timeline.steps),
    });
    // The membership of THIS comment, inside the caller's scope: any other is "not found".
    if (
      membership === null ||
      membership.membershipId !== context.timelineResultId
    ) {
      throw new AssessmentNotFoundError();
    }
    // Ids only, and only once the comment is inside the caller's scope.
    trace.timelineId = timeline.id;
    trace.membershipId = membership.membershipId;
    trace.actingRole = actingRoleOf(access);

    if (context.authorId !== user.id) {
      throw new AssessmentNotCommentAuthorError();
    }
    if (context.state !== 'open') throw new AssessmentCommentNotOpenError();
    // DD-9: a moved result refuses its round-1 withdraw, for an acting Admin too (rechecked under the lock).
    if (context.round === 1 && membership.movedToStepTwo === true) {
      throw new AssessmentStepClosedError();
    }
    const hasLoad = (await this.loads.withLoad([timeline.id])).has(timeline.id);
    // admin/acts-as-reviewer R2: an Admin acting as a role withdraws whatever the step dates.
    const anyTime = actsAsAdmin(access);
    if (
      !anyTime &&
      !isWithdrawWindowOpen(
        { steps: timeline.steps, now, hasLoad },
        context.round,
        membership.movedEarly === true,
      )
    ) {
      throw new AssessmentStepClosedError();
    }

    // DD-T11: the caller's effective role on this membership.
    const actorRole =
      effectiveRow(access, membershipFacts(membership))?.role ?? 'ADMIN';
    const withdrawnAt = wholeSecond(at);
    await this.unitOfWork.run(async ({ assessments }) => {
      const steps = await assessments.lockTimelineShared(timeline.id);
      if (steps === null) throw new AssessmentNotFoundError();
      if (
        !anyTime &&
        !isWithdrawWindowOpen(
          { steps, now, hasLoad },
          context.round,
          membership.movedEarly === true,
        )
      ) {
        throw new AssessmentStepClosedError();
      }
      const locked = await assessments.lockAssessment(
        context.timelineResultId,
        context.stepPosition,
      );
      if (locked === undefined) throw new Error('assessment_row_missing');
      // DD-9: the stamp read under the lock (a move that committed since the first read).
      if (context.round === 1 && locked.membershipMovedToStepTwo) {
        throw new AssessmentStepClosedError();
      }
      // Round 2 (FR-11): the end freezes the Lead's review, so a withdraw after it is refused.
      if (
        context.round !== 1 &&
        (locked.membershipEnded || locked.status !== 'pending')
      ) {
        throw new AssessmentFinishedError();
      }
      // No `status` check for round 1 on purpose (OQ-8): withdrawing after the end is allowed.
      if (!(await assessments.withdrawComment(commentId, withdrawnAt))) {
        throw new AssessmentCommentNotOpenError();
      }
      // Round 2 (FR-9): a withdrawn comment takes its decision with it, so a finish never counts it.
      if (
        context.round !== 1 &&
        (await assessments.deleteDecision(commentId, RoleCode.LEAD_ASSESSOR))
      ) {
        await assessments.insertAudit({
          assessmentId: context.assessmentId,
          actorId: user.id,
          action: 'decision_clear',
          fieldKeys: [context.fieldKey],
          commentId,
          requestId,
          at,
        });
      }
      await assessments.insertCommentEvent({
        commentId,
        actorId: user.id,
        actorRole,
        fromState: 'open',
        toState: 'withdrawn',
        at,
      });
      await assessments.insertAudit({
        assessmentId: context.assessmentId,
        actorId: user.id,
        action: 'comment_withdraw',
        fieldKeys: [context.fieldKey],
        commentId,
        requestId,
        at,
      });
      // Design 7.10: a round-1 withdraw is a write of the author, recorded in this transaction.
      if (context.round === 1) {
        await assessments.upsertReviewer({
          assessmentId: context.assessmentId,
          userId: user.id,
          asAdmin: actsAsAdmin(access),
          at: wholeSecond(at),
        });
      }
    });

    return toViewComment({ ...context, state: 'withdrawn', withdrawnAt });
  }

  /**
   * Round-2 FR-10, FR-11, OQ-8 (design 5, 6, 7, DD-9): the Lead soft-deletes
   * another reviewer's comment. The targets are the round-1 comments of the
   * previous membership's step-1 assessment of THIS result and the round-2
   * comments of other reviewers on this assessment (another Lead).
   *
   * Scope is the decision's: only a Lead, only the round-2 membership of its
   * result types, so another result, another type, a non-Lead and a comment that
   * is not there are one and the same 404; an ADMIN is 403; step 3 not open is
   * 409 `ASSESSMENT_STEP_CLOSED`; an ended review is 409 `ASSESSMENT_FINISHED`
   * (every delete after the end, FR-11). Round 1 (bugfix/lead-round-one-delete):
   * the Lead of the result's type (or an Admin acting as ASSESSOR) deletes a
   * comment of the held step-1 assessment; no decision is dropped and nothing
   * ends. In the transaction, in the lock order
   * of design 5: the timeline `FOR SHARE`, the round-2 assessment row `FOR
   * UPDATE`, the comment row `FOR UPDATE`, then ONE conditional UPDATE
   * (`deleted_at IS NULL` and no program response) so a second delete or a program
   * answer that committed in between is decided by the database. Refused with
   * 409 `ASSESSMENT_COMMENT_NOT_DELETABLE`: the Lead's own comment (it withdraws
   * it), a comment already deleted or withdrawn, one the program answered. The
   * comment keeps its state; the `comment_events` row repeats it (to = from) with
   * the Lead and its role, and the `comment_delete` audit row says who and when. A
   * decision on the comment is dropped in the same transaction (`decision_clear`):
   * an `agree_program` green goes back to grey unless another agree holds its
   * field. The clock is read once.
   */
  async deleteComment(
    user: ReviewerCaller,
    commentId: number,
    requestId: string,
  ): Promise<DeletedViewComment> {
    return await loggedWrite(
      this.logger,
      { action: 'delete', actorId: user.id, requestId },
      (trace) => this.deleteAt(user, commentId, requestId, trace),
    );
  }

  private async deleteAt(
    user: ReviewerCaller,
    commentId: number,
    requestId: string,
    trace: WriteLogTrace,
  ): Promise<DeletedViewComment> {
    const at = this.clock();
    const now = nowInRome(at);
    const target = await this.store.findCommentContext(commentId);
    if (target === null) throw new AssessmentNotFoundError();
    // The Lead's membership of the comment's result: the scope, the step and the end are the decision's.
    // @akili-spec bugfix/lead-round-one-delete (DD-2): a round-1 membership is refused here, before the
    // step window, unless the caller is an Admin (it keeps its own answers: 403 read only, or its acting
    // row's) or leads the result's type, so a non-Lead never learns the step state (NFR-1, 404).
    const { timeline, access, membership, facts, hasLoad, decision } =
      await this.resolveWrite(
        user,
        target.timelineId,
        target.resultCode,
        now,
        (found, scoped) =>
          found.round === 1 &&
          !scoped.admin &&
          !leadsType(scoped, membershipFacts(found))
            ? new AssessmentNotFoundError()
            : undefined,
      );
    // P2-3916 (FR-11, DD-T6) / P2-3917 (DD-P8): a TPB only decides and finishes; a PPU only marks Done.
    if (
      decision.row.role === RoleCode.TPB ||
      decision.row.role === RoleCode.PPU
    ) {
      throw new AssessmentReadOnlyError();
    }
    const roundOne = membership.round === 1;
    // @akili-spec bugfix/lead-round-one-delete
    // Round 1: the Lead works step 1 as an ASSESSOR, so the effective row is ASSESSOR and the caller
    // must lead the type (second guard: an Admin without the header who holds grants, P-11).
    // Round 2: the effective row is the Lead's.
    if (
      roundOne
        ? decision.row.role !== RoleCode.ASSESSOR || !leadsType(access, facts)
        : decision.row.role !== RoleCode.LEAD_ASSESSOR
    ) {
      throw new AssessmentNotFoundError();
    }
    trace.timelineId = timeline.id;
    trace.membershipId = membership.membershipId;
    trace.actingRole = actingRoleOf(access);
    const stepPosition = decision.stepPosition;
    const held = heldAt(membership, stepPosition);
    if (membership.ended || (held !== null && held.status !== 'pending')) {
      throw new AssessmentFinishedError();
    }
    // Round 1: only a comment of the held (step-1) assessment. Round 2: a round-1 comment of THIS
    // result's previous assessment, or one on the Lead's own round-2 assessment.
    if (
      roundOne
        ? held === null || target.assessmentId !== held.id
        : target.assessmentId !== membership.previousAssessmentId &&
          target.assessmentId !== held?.id
    ) {
      throw new AssessmentNotFoundError();
    }

    const { core, version } = await this.assessedOf(
      timeline,
      membership,
      held,
      null,
      leadScopeFor(membership),
    );
    const context: WriteContext = {
      timeline,
      access,
      membership,
      facts,
      hasLoad,
      now,
      at,
      stepPosition,
      roleCode: decision.row.role,
      held,
      version,
      user,
    };
    const deletedAt = wholeSecond(at);
    const ended = await this.unitOfWork.run(async ({ assessments }) => {
      const locked = await this.lockForWrite(assessments, context);
      // Design 7 *Write path*: the comment row after the round-2 assessment lock.
      const comment = await assessments.lockDecisionTarget(commentId);
      if (comment === undefined) throw new AssessmentNotFoundError();
      // The Lead withdraws its own comment; a deleted or withdrawn one is already out of every list.
      if (
        comment.authorId === user.id ||
        comment.deleted ||
        comment.state === 'withdrawn'
      ) {
        throw new AssessmentCommentNotDeletableError();
      }
      if (!(await assessments.deleteComment(commentId, user.id, deletedAt))) {
        throw new AssessmentCommentNotDeletableError();
      }
      // FR-8: a decision on a deleted comment no longer counts, so it goes with it.
      // Round 1 has no decisions (DD-3), so it neither reads nor drops one.
      const decisions = roundOne
        ? []
        : await assessments.findDecisions(locked.id);
      const dropped = decisions.find((d) => d.commentId === commentId);
      if (
        dropped !== undefined &&
        (await assessments.deleteDecision(commentId, context.roleCode))
      ) {
        await assessments.insertAudit({
          assessmentId: locked.id,
          actorId: user.id,
          action: 'decision_clear',
          fieldKeys: [comment.fieldKey],
          commentId,
          requestId,
          at,
        });
        const stillAgreed = decisions.some(
          (d) =>
            d !== dropped &&
            d.fieldKey === comment.fieldKey &&
            d.decision === 'agree_program' &&
            isLiveDecision(d),
        );
        if (dropped.decision === 'agree_program' && !stillAgreed) {
          const stored = new Map(
            (await assessments.findValidations(locked.id)).map((row) => [
              row.fieldKey,
              row.validated,
            ]),
          );
          const current = await this.effectiveOf(assessments, membership);
          if (current(comment.fieldKey, stored.get(comment.fieldKey))) {
            await assessments.upsertValidations(
              locked.id,
              [{ fieldKey: comment.fieldKey, validated: false }],
              user.id,
              at,
            );
          }
        }
      }
      await assessments.insertCommentEvent({
        commentId,
        actorId: user.id,
        // @akili-spec bugfix/lead-round-one-delete (DD-4): in round 1 the history names the acting role
        // of an Admin's row (FR-2), else the Lead (FR-1); keyed on the row, never on `access.admin` (P-11).
        actorRole: roundOne
          ? decision.row.byAdmin === true
            ? decision.row.role
            : RoleCode.LEAD_ASSESSOR
          : context.roleCode,
        fromState: comment.state,
        toState: comment.state,
        at,
      });
      await assessments.insertAudit({
        assessmentId: locked.id,
        actorId: user.id,
        action: 'comment_delete',
        fieldKeys: [comment.fieldKey],
        commentId,
        requestId,
        at,
      });
      // Round 1: a delete validates nothing and ends nothing (DD-3); no release is queued.
      if (roundOne) return false;
      // FR-12: a delete is a write. Taking the only live round-1 comment off a
      // field the assessor greened (nothing stored for it) makes it a carried
      // green; when that leaves every core field effectively green, the review
      // ends Quality Assessed in this transaction, as after a decision.
      const stored = new Map(
        (await assessments.findValidations(locked.id)).map((row) => [
          row.fieldKey,
          row.validated,
        ]),
      );
      const current = await this.effectiveOf(assessments, membership);
      if (
        comment.assessmentId === membership.previousAssessmentId &&
        core.includes(comment.fieldKey) &&
        !stored.has(comment.fieldKey) &&
        current(comment.fieldKey, undefined)
      ) {
        const remaining = (await assessments.findDecisions(locked.id)).filter(
          (d) => d.commentId !== commentId,
        );
        const escalated = escalatedFieldKeys(remaining);
        if (
          endRoundTwoAfterWrite(
            core.map((key) => ({
              key,
              effectiveGreen: current(key, stored.get(key)),
              escalated: escalated.has(key),
            })),
          ) === 'quality_assessed'
        ) {
          await this.applyEnd(
            assessments,
            context,
            locked,
            'quality_assessed',
            requestId,
            remaining,
          );
          return true;
        }
      }
      return false;
    });
    // Only a delete that ended the review queued a release.
    if (ended) this.dispatchRelease();
    return {
      ...toViewComment(target),
      deletedAt: deletedAt.toISOString(),
      deletedBy: user.id,
    };
  }

  /**
   * The answer of a comment create as recorded (P-17), for the idempotency
   * replay reader: the comment read back by id, with no scope check (the key
   * belongs to the caller who made it). The comment and the key mark commit
   * together, so a missing row is a bug: it throws, and the interceptor
   * answers 503. One read, no lock, no write.
   */
  async replayComment(commentId: number): Promise<ViewComment> {
    const context = await this.store.findCommentContext(commentId);
    if (context === null) {
      throw new Error(`Comment ${commentId} has no comment row`);
    }
    return toViewComment(context);
  }

  /**
   * Steps 1 and 2 of a write (design 7.5): the timeline, the caller's rows and
   * the membership inside them (one 404 for "not yours" and "not there"), then
   * the step judged at `now`. Three statements, as the read's first three: the
   * timeline and rows, the membership, the load probe.
   */
  private async resolveWrite(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    now: RomeMinute,
    /**
     * F-036: a refusal of the membership itself, judged before the step
     * window (the Lead's delete exists on round 2 only, so a round-1
     * membership is the 404, not a closed step).
     */
    refuse?: (
      membership: MembershipRecord,
      access: WorklistAccess,
    ) => Error | undefined,
  ) {
    const [timeline] = await this.worklist.findTimelines(user.id, timelineId);
    if (timeline === undefined) throw new AssessmentNotFoundError();
    const admin = this.authorization.can(user, Permission.ADMIN_ACCESS);
    const access = resolveAccess(
      user,
      timeline.roleCodes,
      admin,
      user.actingRole,
    );
    if (!admin && access.reviewerRows.length === 0) {
      throw new AssessmentNotFoundError();
    }
    const membership = await this.store.findMembership({
      timelineId: timeline.id,
      resultCode,
      access,
      round: null,
      ...currentStepPositionsOf(timeline.steps),
    });
    if (membership === null) throw new AssessmentNotFoundError();
    const refusal = refuse?.(membership, access);
    if (refusal !== undefined) throw refusal;
    const hasLoad = (await this.loads.withLoad([timeline.id])).has(timeline.id);
    const facts = membershipFacts(membership);
    const decision = this.assertWritable(
      writeDecision(access, facts, { steps: timeline.steps, now, hasLoad }),
    );
    return { timeline, access, membership, facts, hasLoad, decision };
  }

  /** The refusal of a write decision: 404 (not in scope), 403 (an ADMIN with no reviewer row), 409 (the step is not open). */
  private assertWritable(
    decision: WriteDecision,
  ): Extract<WriteDecision, { writable: true }> {
    if (decision.writable) return decision;
    switch (decision.reason) {
      case 'not_in_scope':
        throw new AssessmentNotFoundError();
      case 'admin_read_only':
        throw new AssessmentReadOnlyError();
      case 'auto_validated':
        throw new AssessmentFinishedError();
      default:
        throw new AssessmentStepClosedError();
    }
  }

  /**
   * FR-1, FR-2, FR-8, FR-9, FR-11 (read): the assessment view of one result.
   * Statements (NFR-2): the timeline and the caller's rows, whether it holds a
   * load, the membership with its assessment and the pinned version's id (three),
   * then the configuration. With no assessment row `effectiveFor` runs five
   * (three of `listTimelineStarts`, `listVersions`, `listVersionItems`): eight
   * in all. With a row, the items of its pinned version are one statement and
   * the validations and comments two more: six in all, whatever the size of the
   * result. One snapshot GetItem; two in parallel for a round-2 membership
   * with changed fields (F-064, the previous load's). A read never writes (DD-3). A round-1 view with
   * an assessment row reads its reviewers in the same parallel read (one more
   * statement: "Assessed by" and the sign-offs, design 7.10).
   *
   * Round 2 (escalation/round-2 T-6, NFR-1): two more statements when the
   * membership has a previous assessment, the thread (ONE SELECT for any number
   * of round-1 comments) and that assessment's validations; none for a new
   * round-2 membership. The view never gets a per-comment read. One more
   * (T-16, the Lead's decisions on its own comments) once the round-2
   * assessment row exists.
   *
   * An out-of-scope result, a result that does not exist and a timeline that is
   * not the caller's are one and the same 404 (FR-1 *Out-of-scope result by
   * URL*): nothing tells them apart.
   */
  async open(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    round?: number,
  ): Promise<AssessmentViewResponse> {
    // @akili-spec changes/review-live-presence (FR-2, DD-4, W-2): stamped BEFORE the first statement, so a write that commits during this read still counts as a change.
    const readAt = new Date(wholeSecond(this.clock()).getTime() - 2000);
    const { timeline, access, stepPosition, membership } =
      await this.resolveMembership(user, timelineId, resultCode, round ?? null);

    const timing: StepTiming = {
      steps: timeline.steps,
      now: nowInRome(this.clock()),
      hasLoad: (await this.loads.withLoad([timeline.id])).has(timeline.id),
    };

    // 409 and 503 come before any structure is built: never a guessed page (FR-8).
    // F-064: the previous load's snapshot rides in parallel with the snapshot; it never fails the view.
    const { config, catalog, snapshot, earlier } = await this.fieldSourcesOf(
      timeline,
      membership,
      () => this.earlierSnapshotOf(membership),
    );

    const facts = membershipFacts(membership);
    // DD-T11: the caller's effective reviewer role on this membership, whatever
    // the order of its rows (a Lead who is also TPB reads as the TPB once the
    // result reached step 4); `null` for ADMIN without `X-Acting-Role`.
    const role = effectiveRow(access, facts)?.role ?? null;
    // DD-T7 (P2-3916): a reviewer reads ITS OWN step's assessment: the Lead keeps
    // its step-3 review once the TPB starts step 4, and a TPB that has not
    // written yet has none. The status still reads the current step (DD-3).
    const assessment = this.ownAssessment(timeline, membership, role);
    // P2-3916 / P2-3917: the TPB and the PPU read the escalation thread and the earlier steps' greens.
    const tpb =
      membership.round !== 1 &&
      (role === RoleCode.TPB || role === RoleCode.PPU);
    const ppu = membership.round !== 1 && role === RoleCode.PPU;
    // FR-11, FR-12 (DD-8): the Lead's scope and the kept round-1 gaps; the TPB and the PPU read neither.
    const leadScope: LeadScope | null =
      membership.round === 1 || tpb ? null : leadScopeFor(membership);
    // Round 2 (design 7 *Thread read*, DD-4): the previous membership's step-1
    // thread (ONE statement for any number of comments) and its validations.
    // A new round-2 membership has no previous assessment: nothing is read.
    // P2-3916 (DD-T5): a TPB reads the escalation thread instead, over the
    // round-1 and step-3 assessments with the Lead's decision, and the Lead's greens.
    const previous =
      membership.round === 1 ? null : membership.previousAssessmentId;
    const lead = tpb ? membership.leadAssessment : null;
    const tpbRow = ppu ? membership.tpbAssessment : null;
    const [
      roundOneThread,
      roundOneValidations,
      leadValidations,
      tpbValidations,
      ownDecisions,
      reviewerRows,
    ] = await Promise.all([
      tpb
        ? this.store.findEscalationThread(
            [previous, lead?.id ?? null].filter(
              (id): id is number => id !== null,
            ),
            role,
            RoleCode.LEAD_ASSESSOR,
          )
        : previous === null
          ? Promise.resolve([])
          : this.store.findRoundOneThread(previous, RoleCode.LEAD_ASSESSOR),
      previous === null
        ? Promise.resolve([])
        : this.store.findValidations(previous),
      lead === null
        ? Promise.resolve(null)
        : this.store.findValidations(lead.id),
      tpbRow === null
        ? Promise.resolve(null)
        : this.store.findValidations(tpbRow.id),
      // T-16: the Lead's decisions on its own round-2 comments; only for the Lead in round 2 with an assessment row.
      assessment !== null &&
      membership.round !== 1 &&
      role === RoleCode.LEAD_ASSESSOR
        ? this.store.findDecisions(assessment.id)
        : Promise.resolve([]),
      // Design 7.10: the reviewers table holds round-1 assessments only; a round-2 view lists its finisher below.
      assessment !== null && membership.round === 1
        ? this.store.findReviewers(assessment.id)
        : Promise.resolve([]),
    ]);
    // P2-3917 AC6 (FR-9, DD-P6): a PPU reader compares the open cases' fields
    // with Reporting and stores the first sighting of a change; every reader
    // of a result that reached step 5 reads the stored dates (one statement).
    // @akili-spec bugfix/round-2-review-labels (FR-7): the values read here ride on the view only; nothing stores them.
    const reportingRead =
      ppu &&
      !membership.ended &&
      (assessment === null || assessment.status === 'pending')
        ? await this.checkReportingChanges(
            membership,
            snapshot.values,
            roundOneThread,
          )
        : { values: new Map<string, unknown>() };
    const decision = writeDecision(access, facts, timing);
    // FR-16: once the assessment ended, nothing is accepted on it.
    const finished = assessment !== null && assessment.status !== 'pending';
    // Additive members over the step-1 view (FR-3, FR-4, FR-5, FR-7). ADMIN has no
    // reviewer row at this round: it reads the thread and decides nothing.
    const { view: rounded, comments } = await this.roundViewOf({
      reads: { assessments: this.store, relocks: this.relocks },
      sources: { config, catalog, snapshot },
      membership,
      assessment,
      role,
      // reopen-step-one FR-6: a re-locked round-1 result reads Reporting's current value of the changed keys (the live call; the tag itself is stored).
      readCurrent: (changes, relockedRoundOne) =>
        relockedRoundOne
          ? this.readChangedValues(membership, changes)
          : Promise.resolve(reportingRead),
      annotation: {
        roundOneGreens: new Set(
          roundOneValidations.filter((v) => v.validated).map((v) => v.fieldKey),
        ),
        thread: roundOneThread,
        ...(leadValidations === null
          ? {}
          : {
              leadStored: new Map(
                leadValidations.map((v) => [v.fieldKey, v.validated]),
              ),
            }),
        ...(tpbValidations === null
          ? {}
          : {
              tpbStored: new Map(
                tpbValidations.map((v) => [v.fieldKey, v.validated]),
              ),
            }),
        ...(leadScope === null
          ? {}
          : {
              leadScope,
              roundOneUnreviewedKeys: membership.previousUnreviewedKeys ?? [],
            }),
        // F-064: the previous load's value of each changed key (round 2 only; annotateForRound keeps the updated ones).
        ...(earlier === null
          ? {}
          : {
              previousValues: previousValuesOf(
                earlier,
                membership.changedFields ?? [],
                (key) =>
                  catalog.fields.find((field) => field.key === key)
                    ?.controlLists ?? [],
              ),
            }),
        timelineHasPpuStep: timelineHasPpuStep(timeline.steps),
        userId: user.id,
        // T-17: whatever makes the view read-only (ended review, closed step) is a refusal of every decision.
        ended: !decision.writable || finished,
        ownDecisions: new Map(
          ownDecisions.filter(isLiveDecision).map((d) => [
            d.commentId,
            {
              decision: d.decision,
              body: d.body,
              decidedAt: d.decidedAt.toISOString(),
            },
          ]),
        ),
      },
    });
    const [programs, resultTypes] = await Promise.all([
      this.catalog.listSciencePrograms(),
      this.catalog.listResultTypes(),
    ]);

    const readOnlyReason: AssessmentReadOnlyReason | null = !decision.writable
      ? decision.reason === 'not_in_scope'
        ? 'admin_read_only'
        : decision.reason
      : finished
        ? 'finished'
        : null;

    const program = programs.find((p) => p.id === membership.programId);
    // @akili-spec bugfix/round-2-review-labels (FR-5, DD-2): a TPB/PPU reader (an
    // Admin acting as one included) sees ITS OWN step in the header, before its
    // first write too; everyone else keeps DD-3's `stepPosition`. Only the label
    // changes: `stepPosition`, the status and the writes keep DD-3.
    const ownRow = tpb && role !== null ? findRoleStep(role) : undefined;
    const headerPosition =
      (ownRow === undefined
        ? undefined
        : stepOfRole(ownRow, timeline.steps)?.position) ?? stepPosition;
    const step =
      headerPosition === null
        ? undefined
        : timeline.steps.find((s) => s.position === headerPosition);
    return {
      readAt: readAt.toISOString(),
      header: {
        resultCode: membership.resultCode,
        title: membership.title ?? titleOf(snapshot.values),
        program: {
          id: membership.programId,
          code: program?.code ?? String(membership.programId),
          name: program?.name ?? String(membership.programId),
        },
        resultType: {
          key: membership.resultTypeKey,
          label:
            resultTypes.find((t) => t.key === membership.resultTypeKey)?.name ??
            membership.resultTypeKey,
        },
        timeline: { id: timeline.id, name: timeline.name },
        step:
          step === undefined
            ? null
            : { position: step.position, name: step.name },
        status: statusOf({
          membershipStatus: membership.status,
          endReason: membership.endReason,
          // @akili-spec escalation/round-2-live-result-list (LRL-R-6): the header reads the list's status.
          reportingState: membership.reportingState,
          // DD-3: the status reads the CURRENT step's assessment, whoever reads it.
          assessmentStatus: membership.assessment?.status ?? null,
          // DD-T3: the step of the current assessment (step 4 tells Pending PPU apart).
          currentStep: this.audienceAt(
            timeline,
            membership.assessment?.stepPosition,
          ),
          // DD-P5: Pending PPU reads Unresolved once step 5 is closed.
          ppuStepClosed: audienceStepState('ppu', timing) === 'closed',
          // F-034: a returned assessment reads Assessed until step 2 starts, as in the list.
          // changes/move-ahead-early-step-two (P-12): or the row's own stamp.
          programsStepStarted: programsStepStarted(
            timing,
            membership.movedToStepTwo === true,
          ),
          // @akili-spec changes/round-one-shared-assessment (FR-9, FR-2, design 7.6): the list's two new inputs.
          roundOneUnfinished: membership.roundOneUnfinished,
          signedOff: membership.signedOff,
          hasClarificationThread: comments.some(
            (c) => c.state === 'clarification_requested',
          ),
        }),
        reviewerRole: role,
        // @akili-spec bugfix/open-in-reporting-ipsr (FR-1): a package takes the IPSR template and phase.
        reportingUrl: reportingUrlFor({
          templates: {
            result: this.spAccess?.reportingResultUrl,
            ipsr: this.spAccess?.reportingIpsrResultUrl,
          },
          resultCode: membership.resultCode,
          resultTypeKey: membership.resultTypeKey,
          phaseId: membership.reportingPhaseId,
          ipsrPhaseId: membership.reportingIpsrPhaseId,
        }),
        // @akili-spec bugfix/lead-round-one-delete (FR-3, DD-5): the route's own gates, read from the view.
        canDeleteComments:
          readOnlyReason === null &&
          !facts.ended &&
          (membership.round === 1
            ? role === RoleCode.ASSESSOR && leadsType(access, facts)
            : role === RoleCode.LEAD_ASSESSOR),
      },
      round: membership.round,
      previousMembershipId: earlierRoundOf(membership, timeline.id),
      ...(leadScope === null ? {} : { leadScope }),
      // MAS-NFR-3 (W-4): only when the membership is stamped; absent otherwise.
      ...movedToStepTwoOf(membership),
      sections: rounded.sections,
      other: rounded.other,
      writable: readOnlyReason === null,
      readOnlyReason,
      assessment:
        assessment === null
          ? null
          : {
              status: assessment.status,
              // FR-5, FR-4 (design 6, 7.10): round 1 lists its reviewers and sign-offs; a round-2 view keeps its finisher.
              ...(membership.round === 1
                ? reviewersView(reviewerRows)
                : {
                    assessedBy:
                      assessment.finishedById === null
                        ? []
                        : [
                            reviewerAuthor(
                              assessment.finishedById,
                              assessment.finishedByNickname,
                              assessment.finishedAsAdmin,
                            ),
                          ],
                  }),
              finishedAt:
                assessment.finishedAt === null
                  ? null
                  : assessment.finishedAt.toISOString(),
            },
      ...(access.admin
        ? {
            actingRoles: enabledReviewerRows()
              .filter(
                (row) =>
                  row.round === membership.round &&
                  stepOfRole(row, timeline.steps) !== undefined,
              )
              .map((row) => row.role),
            // The honored role only: one that does not fit the membership's round is read-only.
            actingRole: actsAsAdmin(access) ? role : null,
          }
        : {}),
    };
  }

  /**
   * DD-T7 (P2-3916): the assessment a reviewer's view is built from: the row of
   * the caller's own step (the current one, or the Lead's step-3 row when the
   * TPB has moved the result on). A reviewer whose step holds no row yet reads
   * none. ADMIN (no role) reads the current step's row (DD-3).
   */
  private ownAssessment(
    timeline: WorklistTimeline,
    membership: MembershipRecord,
    role: RoleCode | null,
  ): MembershipRecord['assessment'] {
    const row = role === null ? undefined : findRoleStep(role);
    const own =
      row === undefined ? undefined : stepOfRole(row, timeline.steps)?.position;
    if (own === undefined) return membership.assessment;
    if (membership.assessment?.stepPosition === own) {
      return membership.assessment;
    }
    if (membership.leadAssessment?.stepPosition === own) {
      return membership.leadAssessment;
    }
    // P2-3917: the TPB keeps its step-4 review once the PPU starts step 5.
    if (membership.tpbAssessment?.stepPosition === own) {
      return membership.tpbAssessment;
    }
    // The caller's own step holds no row yet (a TPB before its first write).
    return null;
  }

  /**
   * P2-3917 AC6 (DD-P6): one `details` call to Reporting for the fields of
   * the open PPU cases, compared with the membership's round-2 snapshot by the
   * loader's own rule (`changedFields`, canonical JSON). The fields that
   * differ are stored with today's date, the first date staying. Any failure
   * is logged with ids only and skipped: the view never fails on it (NFR-4).
   */
  private async checkReportingChanges(
    membership: MembershipRecord,
    snapshotValues: Readonly<Record<string, unknown>>,
    thread: readonly { fieldKey: string; state: CommentState }[],
  ): Promise<{
    values: ReadonlyMap<string, unknown>;
    labels?: FeedLabels;
  }> {
    const none = { values: new Map<string, unknown>() };
    const fields = [
      ...new Set(
        thread
          .filter(
            (row) =>
              row.state === 'tpb_sided_assessor' ||
              row.state === 'not_implemented',
          )
          .map((row) => row.fieldKey),
      ),
    ].sort();
    if (fields.length === 0 || this.feed === undefined) return none;
    try {
      const details = await this.feed.details({
        phaseYear: membership.phaseYear,
        resultIds: [membership.resultId],
        fieldKeys: fields,
      });
      const current = details.results.find(
        (r) => r.resultId === membership.resultId,
      );
      if (current === undefined) return none;
      const pick = (values: Readonly<Record<string, unknown>>) =>
        Object.fromEntries(
          fields
            .filter((key) => key in values)
            .map((key) => [key, values[key]]),
        );
      const now = pick(current.values);
      const changed = changedFields(pick(snapshotValues), now);
      if (changed.length > 0) {
        const at = wholeSecond(this.clock());
        await this.unitOfWork.run(({ assessments }) =>
          assessments.recordReportingChanges(
            membership.membershipId,
            changed,
            at,
          ),
        );
      }
      // A successful read returns the picked values even when nothing differs now.
      // @akili-spec bugfix/round-2-review-labels (FR-7, DD-5): the raw current values, for the view only.
      // @akili-spec bugfix/round-2-review-labels (FR-7, DD-5): plus the labels of that same read.
      return {
        values: new Map(Object.entries(now)),
        ...(current.labels === undefined ? {} : { labels: current.labels }),
      };
    } catch (error) {
      this.logger.warn(
        `reporting_change_check_failed membership=${membership.membershipId} ${error instanceof Error ? error.name : 'error'}`,
      );
      return none;
    }
  }

  /**
   * reopen-step-one FR-6: Reporting's current values of the fields the re-lock
   * recorded, ONE `details` call, nothing stored. A failure is logged with ids
   * only: the tag shows without a value and the view never fails (NFR-4).
   */
  private async readChangedValues(
    membership: MembershipRecord,
    changes: readonly { fieldKey: string }[],
  ): Promise<{ values: ReadonlyMap<string, unknown>; labels?: FeedLabels }> {
    const none = { values: new Map<string, unknown>() };
    if (changes.length === 0 || this.feed === undefined) return none;
    const fieldKeys = changes.map((row) => row.fieldKey);
    try {
      const details = await this.feed.details({
        phaseYear: membership.phaseYear,
        resultIds: [membership.resultId],
        fieldKeys,
      });
      const current = details.results.find(
        (r) => r.resultId === membership.resultId,
      );
      if (current === undefined) return none;
      return {
        values: new Map(
          fieldKeys
            .filter((key) => key in current.values)
            .map((key) => [key, current.values[key]]),
        ),
        ...(current.labels === undefined ? {} : { labels: current.labels }),
      };
    } catch (error) {
      this.logger.warn(
        `round_one_relock_values_failed membership=${membership.membershipId} ${error instanceof Error ? error.name : 'error'}`,
      );
      return none;
    }
  }

  /** The audience of a timeline step by position; `null` for none (DD-T3). */
  private audienceAt(
    timeline: Pick<WorklistTimeline, 'steps'>,
    position: number | undefined,
  ): StepAudience | null {
    if (position === undefined) return null;
    return (
      timeline.steps.find((step) => step.position === position)?.audience ??
      null
    );
  }

  /**
   * The read side of `open` up to the membership (FR-1): the caller's timeline
   * and rows, the step whose assessment is read, and the membership in scope.
   * An out-of-scope result, a missing one and a timeline that is not the
   * caller's are the same 404. Three statements; nothing is written.
   */
  private async resolveMembership(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    round: number | null,
  ): Promise<{
    timeline: WorklistTimeline;
    access: WorklistAccess;
    stepPosition: number | null;
    membership: MembershipRecord;
  }> {
    const [timeline] = await this.worklist.findTimelines(user.id, timelineId);
    if (timeline === undefined) throw new AssessmentNotFoundError();
    const admin = this.authorization.can(user, Permission.ADMIN_ACCESS);
    const access = resolveAccess(
      user,
      timeline.roleCodes,
      admin,
      user.actingRole,
    );
    if (!admin && access.reviewerRows.length === 0) {
      throw new AssessmentNotFoundError();
    }
    const steps = currentStepPositionsOf(timeline.steps);
    const membership = await this.store.findMembership({
      timelineId: timeline.id,
      resultCode,
      access,
      round,
      ...steps,
    });
    if (membership === null) throw new AssessmentNotFoundError();
    // DD-3: the step of the membership's own round, whoever reads it (ADMIN included).
    const stepPosition =
      membership.assessment?.stepPosition ??
      currentStepPosition(steps, membership.round, []);
    return { timeline, access, stepPosition, membership };
  }

  /**
   * @akili-spec changes/review-live-presence (DD-3, DD-5, P-4, P-5, P-11): what
   * the presence routes need, resolved exactly as `open` resolves it and with
   * nothing written: the same scope and 404, the membership's round, whether
   * the caller is present (`writeDecision` writable AND its own review not
   * finished, the rule `open` applies), whether it acts as an Admin, and, in
   * round 1 with an assessment row, the reviewers (the change source). Four
   * statements in round 1 with an assessment row, three without.
   */
  async resolvePresence(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
    round: number | null,
  ): Promise<{
    membershipId: number;
    round: number;
    writable: boolean;
    asAdmin: boolean;
    reviewers: Awaited<ReturnType<AssessmentStore['findReviewers']>>;
  }> {
    const { timeline, access, membership } = await this.resolveMembership(
      user,
      timelineId,
      resultCode,
      round,
    );
    const timing: StepTiming = {
      steps: timeline.steps,
      now: nowInRome(this.clock()),
      hasLoad: (await this.loads.withLoad([timeline.id])).has(timeline.id),
    };
    const facts = membershipFacts(membership);
    const decision = writeDecision(access, facts, timing);
    const role = effectiveRow(access, facts)?.role ?? null;
    const own = this.ownAssessment(timeline, membership, role);
    const finished = own !== null && own.status !== 'pending';
    return {
      membershipId: membership.membershipId,
      round: membership.round,
      writable: decision.writable && !finished,
      asAdmin: actsAsAdmin(access),
      reviewers:
        membership.round === 1 && own !== null
          ? await this.store.findReviewers(own.id)
          : [],
    };
  }

  /**
   * What the AI suggestion routes read (ai-suggestions FR-4, FR-8): the same
   * scope and 404 as `open`, the membership of the latest round, and the field
   * configuration it is judged by (the pinned version once an assessment
   * exists, else the cycle's latest, F-012). The caller decides what its role may see.
   * A read never creates the assessment (DD-3).
   */
  async resolveForAi(
    user: ReviewerCaller,
    timelineId: number,
    resultCode: number,
  ): Promise<{
    timeline: WorklistTimeline;
    access: WorklistAccess;
    stepPosition: number | null;
    membership: MembershipRecord;
    config: readonly ConfigItem[];
  }> {
    const { timeline, access, stepPosition, membership } =
      await this.resolveMembership(user, timelineId, resultCode, null);
    const config = await this.configOf(timeline, membership);
    return { timeline, access, stepPosition, membership, config };
  }

  /**
   * What the Science Program view (P2-3911) builds the same view from, resolved
   * exactly as `open` resolves it: the configuration (pinned version, else the
   * timeline's), the catalog of the cycle's year and the snapshot. The caller
   * has already decided the scope; the same 409 and 503 apply.
   */
  async viewInputsFor(
    timeline: Pick<WorklistTimeline, 'id' | 'cycleId'>,
    membership: MembershipRecord,
  ): Promise<{
    config: readonly ConfigItem[];
    catalog: Awaited<ReturnType<FieldCatalogSource['forYear']>>;
    snapshot: ResultSnapshotRecord;
  }> {
    const config = await this.configOf(timeline, membership);
    const catalog = await this.catalogOf(membership.cycleYear);
    const snapshot = await this.snapshotOf(membership);
    return { config, catalog, snapshot };
  }

  /**
   * The items the view follows (design 7.4, DD-3, P-16). With an assessment
   * row, the items of the version it PINNED, in one statement (the membership
   * statement already returned the version's id). With none, `currentFor`
   * reads the cycle's LATEST version (five statements, F-012): S-13 keeps a
   * version only for results that already carry work. No version, or a type
   * the timeline does not cover: 409 `ASSESSMENT_NO_FIELD_CONFIG`. A timeline
   * that vanished between two reads is the same 404 as any result not seen.
   *
   * F-005 (bugfix/live-field-visibility): the cycle's latest version is read
   * alongside (two statements, in parallel) and its Hidden / View only moves are
   * laid over the kept items (`withLiveVisibility`). Assessed, Core and AI input
   * stay as kept, so writes, which never read this, are unaffected. Only for a
   * pinned row: with none, the latest version is already what is read.
   */
  private async configOf(
    timeline: Pick<WorklistTimeline, 'id' | 'cycleId'>,
    membership: MembershipRecord,
  ): Promise<readonly ConfigItem[]> {
    const pinned = membership.assessment;
    // F-012: nobody started the result: the cycle's latest version, already
    // current, so no overlay and no extra read.
    if (pinned === null) {
      return (await this.effectiveConfig(timeline, membership.resultTypeKey))
        .items;
    }
    // A pinned number with no version row is a defect: no structure is guessed.
    if (pinned.fieldConfigVersionId === null) {
      throw new AssessmentNoFieldConfigError();
    }
    const [kept, latest] = await Promise.all([
      this.fieldConfig.versionItems(
        pinned.fieldConfigVersionId,
        membership.resultTypeKey,
      ),
      this.fieldConfig.latestVersionItems(
        timeline.cycleId,
        membership.resultTypeKey,
      ),
    ]);
    return latest === null
      ? kept
      : withLiveVisibility(membership.resultTypeKey, kept, latest);
  }

  /** The cycle's latest version for a result nobody started (F-012, `currentFor`, five statements): no version, or a type the timeline does not cover, is the 409; a vanished timeline the 404. */
  private async effectiveConfig(
    timeline: Pick<WorklistTimeline, 'id' | 'cycleId'>,
    resultTypeKey: string,
  ): Promise<EffectiveFieldConfig> {
    try {
      return await this.fieldConfig.currentFor(
        timeline.cycleId,
        timeline.id,
        resultTypeKey,
      );
    } catch (error) {
      if (
        error instanceof FieldConfigNoVersionError ||
        error instanceof FieldConfigTypeNotInTimelineError
      ) {
        throw new AssessmentNoFieldConfigError();
      }
      if (error instanceof TimelineNotFoundError) {
        throw new AssessmentNotFoundError();
      }
      throw error;
    }
  }

  /** The catalog of the cycle's year. A catalog that cannot be read is the catalog source's own 503; one Reporting does not have is the same 409 as no configuration. */
  private async catalogOf(year: number) {
    try {
      return await this.catalogs.forYear(year);
    } catch (error) {
      if (error instanceof FieldConfigCatalogMissingError) {
        throw new AssessmentNoFieldConfigError();
      }
      throw error;
    }
  }

  // @akili-spec bugfix/ai-reason-level-number
  /**
   * The snapshot's values of a membership (one GetItem), for the AI routes
   * that need a level number the view does not carry. A miss throws, as
   * `snapshotOf` does.
   */
  async snapshotValuesFor(
    membership: MembershipRecord,
  ): Promise<Readonly<Record<string, unknown>>> {
    return (await this.snapshotOf(membership)).values;
  }

  /**
   * F-064: the previous membership's snapshot, the one the loader computed
   * `changed_fields` against. Read only for a round-2 membership with changed
   * fields: `null` otherwise. A miss or a failed read logs ids only (NFR-5) and
   * gives `null`: the view goes out without `previous`, never broken.
   */
  private async earlierSnapshotOf(
    membership: MembershipRecord,
  ): Promise<ResultSnapshotRecord | null> {
    if (
      membership.round === 1 ||
      membership.previousSnapshotSk === null ||
      (membership.changedFields?.length ?? 0) === 0
    ) {
      return null;
    }
    try {
      const earlier = await this.snapshots.get(
        membership.resultCode,
        snapshotKeyOf(membership.previousSnapshotSk),
      );
      if (earlier !== null) return earlier;
    } catch {
      // Falls through to the warn below: the reason may hold values, so it is not logged.
    }
    this.logger.warn(
      `assessment_previous_snapshot_missing membership=${membership.membershipId}`,
    );
    return null;
  }

  /**
   * @akili-spec changes/round-one-finish-all-fields (RFA-NFR-1, DD-1, DD-7):
   * the pool and network half of the round-1 slice of the view: the
   * configuration, the catalog and the snapshot, in the order `open()` always
   * read them (409 and 503 first, then the snapshot). `alongside` is an extra
   * read that rides in parallel with the snapshot and never fails the view
   * (the previous load's snapshot, round 2). The sign-off reads these before
   * its unit of work, so no network read happens while a lock is held.
   */
  private async fieldSourcesOf(
    timeline: Pick<WorklistTimeline, 'id' | 'cycleId'>,
    membership: MembershipRecord,
    alongside?: () => Promise<ResultSnapshotRecord | null>,
  ): Promise<RoundViewSources & { earlier: ResultSnapshotRecord | null }> {
    const config = await this.configOf(timeline, membership);
    const catalog = await this.catalogOf(membership.cycleYear);
    const [snapshot, earlier] = await Promise.all([
      this.snapshotOf(membership),
      alongside === undefined ? Promise.resolve(null) : alongside(),
    ]);
    return { config, catalog, snapshot, earlier };
  }

  /**
   * @akili-spec changes/round-one-finish-all-fields (RFA-NFR-1, RFA-R-3, DD-1):
   * the store half of the view's fields: the assessment's validations and
   * comments (withdrawn ones included, deleted ones not), the re-lock state and
   * the changes Reporting made, then `buildAssessmentView` and
   * `annotateForRound`. It reads through `reads`, so the pool store (`open()`)
   * and the transaction store (the sign-off) answer from the same code.
   * Everything a round adds on top (the thread, the other steps' marks, the
   * Lead's scope, `ownDecisions`) rides in `annotation`. The live call that
   * only fills the current value of a changed field is `readCurrent`, never made here.
   * Only `open()` passes it: the round-1 sign-off must NOT, or it would hold the
   * row locks across a network call to Reporting (a spec pins it).
   */
  private async roundViewOf(input: {
    reads: RoundViewReads;
    sources: RoundViewSources;
    membership: MembershipRecord;
    assessment: { id: number } | null;
    role: RoleCode | null;
    readCurrent?: (
      changes: readonly ReportingChangeRecord[],
      relockedRoundOne: boolean,
    ) => Promise<{
      values: ReadonlyMap<string, unknown>;
      labels?: FeedLabels;
    }>;
    annotation: Omit<
      RoundViewInput,
      | 'round'
      | 'role'
      | 'changedFields'
      | 'stored'
      | 'reportingChanges'
      | 'reportingNow'
    >;
  }): Promise<{ view: RoundView; comments: CommentRecord[] }> {
    const { reads, sources, membership, assessment, role, annotation } = input;
    const { config, catalog, snapshot } = sources;
    const [validations, comments] =
      assessment === null
        ? [[], []]
        : await Promise.all([
            reads.assessments.findValidations(assessment.id),
            reads.assessments.findComments(assessment.id),
          ]);
    // reopen-step-one FR-6: a re-locked round-1 result reads the changes the re-lock outbox recorded (read only).
    const relockedRoundOne =
      membership.round === 1 &&
      (await reads.relocks?.hasTakenRelock(membership.membershipId)) === true;
    const reportingChanges =
      relockedRoundOne ||
      (membership.round !== 1 &&
        (membership.tpbAssessment !== null ||
          membership.ppuAssessment !== null))
        ? await reads.assessments.findReportingChanges(membership.membershipId)
        : [];
    const none: { values: ReadonlyMap<string, unknown>; labels?: FeedLabels } = {
      values: new Map<string, unknown>(),
    };
    const current =
      input.readCurrent === undefined
        ? none
        : await input.readCurrent(reportingChanges, relockedRoundOne);

    const stored = new Map(validations.map((v) => [v.fieldKey, v.validated]));
    const view = buildAssessmentView({
      catalog,
      resultType: membership.resultTypeKey,
      config,
      values: snapshot.values,
      labels: snapshot.labels,
      validated: stored,
      comments: comments.map(toViewComment),
    });
    return {
      comments,
      view: annotateForRound(view, {
        ...annotation,
        round: membership.round,
        role,
        changedFields: membership.changedFields,
        stored,
        ...(reportingChanges.length === 0
          ? {}
          : {
              reportingChanges: new Map(
                reportingChanges.map((r) => [
                  r.fieldKey,
                  r.detectedAt.toISOString(),
                ]),
              ),
              reportingNow: reportingNowOf(
                current.values,
                current.labels,
                (key) =>
                  catalog.fields.find((field) => field.key === key)
                    ?.controlLists ?? [],
              ),
            }),
      }),
    };
  }

  /** One GetItem through `snapshotKeyOf`, the strip the loader's key needs (DD-7, P-7). */
  private async snapshotOf(
    membership: MembershipRecord,
  ): Promise<ResultSnapshotRecord> {
    const snapshot = await this.snapshots.get(
      membership.resultCode,
      snapshotKeyOf(membership.snapshotSk),
    );
    if (snapshot === null) {
      // The snapshot is written before its membership and never deleted: a miss is a defect, not a user error.
      this.logger.error(
        `assessment_snapshot_missing membership=${membership.membershipId}`,
      );
      throw new Error('assessment_snapshot_missing');
    }
    return snapshot;
  }
}
