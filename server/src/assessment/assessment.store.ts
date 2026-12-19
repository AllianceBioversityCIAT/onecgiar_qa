// @akili-spec assessment/step-1-assessment
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias, type AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  assessmentComments,
  type CommentState,
  type CommentValueCopy,
} from '../database/drizzle/schema/assessment-comments.js';
import { commentEvents } from '../database/drizzle/schema/comment-events.js';
import { commentClarificationAnswers } from '../database/drizzle/schema/comment-clarification-answers.js';
import {
  commentDecisions,
  type CommentDecisionKind,
} from '../database/drizzle/schema/comment-decisions.js';
import {
  spCommentResponses,
  type SpResponseKind,
} from '../database/drizzle/schema/sp-comment-responses.js';
import { assessmentFieldValidations } from '../database/drizzle/schema/assessment-field-validations.js';
import { cycles } from '../database/drizzle/schema/cycles.js';
import { fieldConfigVersions } from '../database/drizzle/schema/field-config-versions.js';
import {
  resultAssessments,
  type ResultAssessmentStatus,
} from '../database/drizzle/schema/result-assessments.js';
import {
  timelineResults,
  type TimelineResultEndReason,
  type TimelineResultReportingState,
  type TimelineResultStatus,
} from '../database/drizzle/schema/timeline-results.js';
import { users } from '../database/drizzle/schema/users.js';
import {
  assessmentAuditEvents,
  type AssessmentAuditAction,
} from '../database/drizzle/schema/assessment-audit-events.js';
import { assessmentReleases } from '../database/drizzle/schema/assessment-releases.js';
import { assessmentReviewers } from '../database/drizzle/schema/assessment-reviewers.js';
import { quickComments } from '../database/drizzle/schema/quick-comments.js';
import { reportingFieldChanges } from '../database/drizzle/schema/reporting-field-changes.js';
import { isDuplicateKeyError } from '../common/idempotency/idempotency.errors.js';
import { timelineSteps } from '../database/drizzle/schema/timeline-steps.js';
import { timelines } from '../database/drizzle/schema/timelines.js';
import type { WorklistAccess } from './scope.js';
import {
  currentStepSql,
  leadStepSql,
  ppuStepSql,
  scopeCondition,
  signedOffSql,
  tpbStepSql,
  type WorklistStep,
} from './worklist.store.js';

// Port of the assessment reads (design 5, 6, 7.4; DD-3: a read never writes):
// three methods, one statement each. The write side below (T-10) is a second
// port that only the unit of work builds, on its transaction.

export const ASSESSMENT_STORE = Symbol('ASSESSMENT_STORE');

/**
 * A decision body as the readers see it (LRM-R-6, DD-5): an agree with no text
 * is stored as `''` (the table's CHECK refuses NULL for it), read back as null.
 */
const nullIfEmpty = (column: AnyMySqlColumn) =>
  sql<string | null>`nullif(${column}, '')`;

export interface MembershipCriteria {
  timelineId: number;
  resultCode: number;
  /** The same access the worklist is scoped by (FR-1): a membership outside it is not found. */
  access: WorklistAccess;
  /**
   * The round asked for; `null` = the latest round in scope. An ADMIN reads only
   * that round (none: not found). A reviewer reads that round when its scope holds
   * it, else the latest in scope as with `null` (F-036: a Lead holds round 1 as
   * Assessor and round 2 as Lead of one result; a round never widens the scope).
   */
  round: number | null;
  /** The `assessors` step, where a round-1 membership's assessment lives; `null` when the timeline has none. */
  assessmentStepPosition: number | null;
  /** The round-2 steps in order: a round-2 membership reads the latest assessment among them, else the first (DD-3). */
  roundTwoStepPositions: readonly number[];
}

/** A membership in scope, with the assessment of the role's step when one exists. */
export interface MembershipRecord {
  membershipId: number;
  resultCode: number;
  /** The phase's own result id and year, carried onto the release row of an end (FR-18). */
  resultId: number;
  phaseYear: number;
  /** The title copied at load time; null until the backfill reaches the row. */
  title: string | null;
  programId: number;
  resultTypeKey: string;
  round: number;
  status: TimelineResultStatus;
  ended: boolean;
  endReason: TimelineResultEndReason | null;
  // @akili-spec escalation/round-2-live-result-list (LRL-R-6)
  /** The stored Reporting state of the membership; `null` = as submitted. Read by the SP view only. */
  reportingState: TimelineResultReportingState | null;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-9, design 7.6):
   * `timeline_results.round_one_unfinished_at` is set. An input of the status
   * (`not_finished`); the SP view never reads it.
   */
  roundOneUnfinished: boolean;
  /**
   * @akili-spec changes/move-ahead-early (DD-6, design 7.4): `timeline_results.moved_early_at`
   * is set, so the membership was moved ahead to step 3 early. An input of the
   * write gate (`MembershipFacts.movedEarly`); absent reads `false`.
   */
  movedEarly?: boolean;
  /**
   * @akili-spec changes/move-ahead-early-step-two (DD-9, design 7.4):
   * `timeline_results.moved_to_step_two_at` is set. Only the round-1 withdraw
   * reads it; absent reads `false`.
   */
  movedToStepTwo?: boolean;
  /**
   * @akili-spec changes/move-ahead-early-step-two (MAS-NFR-3, design 6.4): the
   * stamp's instant and the `step_two_moves` id, set only on a stamped
   * membership. They feed the `movedToStepTwo` key of the result detail.
   */
  movedToStepTwoAt?: Date | null;
  stepTwoMoveId?: number | null;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-2, design 7.6): the
   * current assessment holds a sign-off (`assessment_reviewers.signed_at`). An
   * input of the status (the sign-off `assessed`); the SP view never reads it.
   */
  signedOff: boolean;
  /** `timeline_results.snapshot_sk`, with the `SNAP#` prefix as the load runner wrote it (P-7). */
  snapshotSk: string;
  /** The year of the membership's cycle: the catalog year (P-14). */
  cycleYear: number;
  /** The PRMS phase id of the membership's cycle; `null` = none set (cycle-reporting-phase FR-3). */
  reportingPhaseId: number | null;
  /** The PRMS IPSR phase id of the membership's cycle, used for Innovation Packages; `null` = none set (bugfix/open-in-reporting-ipsr FR-3). */
  reportingIpsrPhaseId: number | null;
  /**
   * `timeline_results.previous_membership_id`: for a re-submitted or carried
   * round-2 membership, the round-1 membership of this timeline it follows; for
   * a new one, the cycle's latest membership of the code (load-rules DD-6, the
   * snapshot comparison), on another timeline. `null` when the cycle had none.
   * The view names it only in the first case (`earlierRoundOf`, LRL-R-4).
   */
  previousMembershipId: number | null;
  /**
   * @akili-spec escalation/round-2-live-result-list (LRL-R-4): the previous
   * membership's own timeline and entry round (`prev_membership`, the same
   * statement): only a round-1 membership of this timeline is an earlier round
   * of it. `null` with no previous membership.
   */
  previousTimelineId: number | null;
  previousRound: number | null;
  /**
   * F-064: the previous membership's `snapshot_sk` (with the `SNAP#` prefix),
   * the snapshot `changedFields` was computed against; `null` with no previous
   * membership. Joined in the membership statement (no new JOIN).
   */
  previousSnapshotSk: string | null;
  /** Keys whose value changed since the previous membership; `null` = none (round-2 FR-5). */
  changedFields: string[] | null;
  /** The previous membership's step-1 assessment, joined in the membership statement (round-2 DD-4); `null` when there is none. */
  previousAssessmentId: number | null;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-11, DD-8): how the
   * previous membership ended; `not_finished` gives the Lead the `all` scope.
   * `null` with no previous membership.
   */
  previousEndReason: TimelineResultEndReason | null;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-12, S-5): the Assessed
   * fields nobody reviewed in round 1, KEPT on the previous membership at its end
   * and never recomputed. `null` (no previous membership, or never kept) and `[]`
   * read alike: no tag.
   */
  previousUnreviewedKeys: string[] | null;
  /**
   * P2-3916: the membership's assessment at its timeline's `lead_assessors`
   * step (step 3), whatever the current step is; `null` when there is none.
   * The TPB reads the Lead's greens, decisions and own comments through it, and
   * pins its version (DD-T4).
   */
  leadAssessment: {
    id: number;
    status: ResultAssessmentStatus;
    stepPosition: number;
    fieldConfigVersion: number;
    fieldConfigVersionId: number | null;
    finishedAt: Date | null;
    finishedById: number | null;
    finishedByNickname: string | null;
    finishedAsAdmin: boolean;
  } | null;
  /**
   * P2-3917: the membership's assessment at its timeline's `tpb` step (step
   * 4), whatever the current step is; `null` when there is none. The PPU reads
   * the TPB's greens through it.
   */
  tpbAssessment: MembershipRecord['leadAssessment'];
  /**
   * changes/lead-not-implemented-highlight (P-11, DD-3): the membership's
   * assessment at its timeline's `ppu` step (step 5), whatever the current
   * step is; `null` when there is none. With no TPB row it is the "straight to
   * the PPU" fact (`ppuStraight`); the Lead's end creates it.
   */
  ppuAssessment: {
    id: number;
    status: ResultAssessmentStatus;
    stepPosition: number;
    /** The version NUMBER the row pinned (the Lead's, at creation). */
    fieldConfigVersion: number;
  } | null;
  assessment: {
    id: number;
    status: ResultAssessmentStatus;
    /** The step the row belongs to: the membership's current step (DD-3). */
    stepPosition: number;
    /** The version NUMBER the assessment pinned (DD-3). */
    fieldConfigVersion: number;
    /** The id of that version's row, joined by (cycle, number); null when no such row exists (a defect). */
    fieldConfigVersionId: number | null;
    finishedAt: Date | null;
    finishedById: number | null;
    finishedByNickname: string | null;
    /** admin/acts-as-reviewer R4: a QA Admin acting as the role ended it. */
    finishedAsAdmin: boolean;
  } | null;
}

export interface ValidationRecord {
  fieldKey: string;
  validated: boolean;
}

/**
 * One `assessment_reviewers` row with the reviewer's nickname (design 7.10):
 * who wrote on a round-1 assessment, in order of first action, and who signed off.
 */
export interface ReviewerRecord {
  userId: number;
  nickname: string | null;
  /** The reviewer acted as a QA Admin (shown as "Admin"). */
  asAdmin: boolean;
  firstAt: Date;
  /** The last write that is not a sign-off; `null` for a reviewer who only signed (FR-4, amended 2026-12-09). */
  lastChangeAt: Date | null;
  /** The last sign-off; `null` for a reviewer who never signed. */
  signedAt: Date | null;
}

export interface CommentRecord {
  id: number;
  fieldKey: string;
  authorId: number;
  authorNickname: string | null;
  /** admin/acts-as-reviewer R4: written by a QA Admin acting as a reviewer role. */
  authorAsAdmin: boolean;
  body: string;
  state: CommentState;
  stepPosition: number;
  round: number;
  valueCopy: CommentValueCopy;
  valueTruncated: boolean;
  createdAt: Date;
  withdrawnAt: Date | null;
}

/**
 * One line of the round-1 thread read (round-2 FR-4, design 7 *Thread read*):
 * a comment joined to the program response it shows (the latest, and every
 * clarification request), that request's answer and the Lead's decision. A
 * comment with several lines to show repeats its own columns. No responder
 * email is selected: the QA view carries the name only.
 */
export interface RoundOneThreadRow {
  commentId: number;
  fieldKey: string;
  authorId: number;
  authorNickname: string | null;
  /** admin/acts-as-reviewer R4: written by a QA Admin acting as the Assessor. */
  authorAsAdmin: boolean;
  body: string;
  state: CommentState;
  valueCopy: CommentValueCopy;
  valueTruncated: boolean;
  createdAt: Date;
  responseId: number | null;
  responseKind: SpResponseKind | null;
  responseBody: string | null;
  responderName: string | null;
  respondedAt: Date | null;
  answerBody: string | null;
  answeredAt: Date | null;
  decision: CommentDecisionKind | null;
  decisionBody: string | null;
  decidedAt: Date | null;
}

/**
 * One line of the TPB's thread read (P2-3916 FR-4, DD-T5): a round-1 line
 * plus the comment's round and the Lead's decision on it, which travels as the
 * context of the escalation. `decision` is the reading role's (the TPB's).
 */
export interface EscalationThreadRow extends RoundOneThreadRow {
  /** 1 for a round-1 comment, 2 for the Lead's own. */
  round: number;
  leadDecision: CommentDecisionKind | null;
  leadDecisionBody: string | null;
  leadDecidedAt: Date | null;
  /** P2-3917 (DD-P7): the TPB's decision on the comment (the PPU's context). */
  tpbDecision: CommentDecisionKind | null;
  tpbDecisionBody: string | null;
  tpbDecidedAt: Date | null;
}

/** A comment with where it lives: its assessment and membership (withdraw, and the replay reader). */
export interface CommentContext extends CommentRecord {
  assessmentId: number;
  timelineResultId: number;
  timelineId: number;
  resultCode: number;
}

export interface AssessmentStore {
  /**
   * One statement: the membership of (timeline, result code) inside the
   * caller's scope, its cycle year, the assessment of the role's step and the
   * id of the field-configuration version that assessment pinned.
   * `null` when none is in scope, which is the same as none existing.
   */
  findMembership(
    criteria: MembershipCriteria,
  ): Promise<MembershipRecord | null>;
  /** One statement: the field validations of an assessment. */
  findValidations(assessmentId: number): Promise<ValidationRecord[]>;
  /**
   * One statement: the reviewers of a round-1 assessment with their nicknames,
   * ordered by first action (`first_at`, then user id), design 7.10. Empty for a
   * round-2 assessment: the table holds round-1 (step 1) assessments only.
   */
  findReviewers(assessmentId: number): Promise<ReviewerRecord[]>;
  /** One statement: the comments of an assessment, oldest first, with the author's nickname. */
  findComments(assessmentId: number): Promise<CommentRecord[]>;
  /**
   * One statement: a comment by id with its author's nickname, its assessment
   * and its membership. `null` when there is none. Nothing here checks the
   * caller's scope: the service does, and answers the same 404.
   */
  findCommentContext(commentId: number): Promise<CommentContext | null>;
  /** One statement: the quick comments of a role, newest first (FR-12). */
  listQuickComments(roleCode: string): Promise<QuickCommentRecord[]>;
  /**
   * ONE statement for the whole thread of a round-2 view, whatever the number
   * of comments (round-2 NFR-1): the comments of the previous membership's
   * step-1 assessment that are neither withdrawn nor deleted, with the latest
   * program response of each, every clarification request and its answer, and
   * the decision of `roleCode`. Ordered by field, comment, response.
   */
  findRoundOneThread(
    assessmentId: number,
    roleCode: string,
  ): Promise<RoundOneThreadRow[]>;
  /** One statement: every decision of this assessment with its comment's field and state (the Lead's own round-2 comments, T-16). */
  findDecisions(assessmentId: number): Promise<DecisionRecord[]>;
  /**
   * P2-3916 (DD-T5): ONE statement for the TPB's whole thread: the live
   * (neither withdrawn nor deleted) comments of `assessmentIds` (the round-1
   * assessment and the Lead's step-3 one), each with its latest program
   * response, every clarification and its answer, the decision of `roleCode`
   * and the decision of `contextRoleCode` (the Lead's). Same order as the
   * round-1 thread read.
   */
  findEscalationThread(
    assessmentIds: readonly number[],
    roleCode: string,
    contextRoleCode: string,
  ): Promise<EscalationThreadRow[]>;
  /** P2-3917 AC6 (DD-P6): one statement: the fields of a membership seen changed in Reporting, with the first date. */
  findReportingChanges(
    timelineResultId: number,
  ): Promise<ReportingChangeRecord[]>;
}

/** P2-3917 AC6: a case field whose Reporting value was first seen different from the snapshot on `detectedAt`. */
export interface ReportingChangeRecord {
  fieldKey: string;
  detectedAt: Date;
}

/** A reusable comment text of a role (FR-12). */
export interface QuickCommentRecord {
  id: number;
  body: string;
  createdAt: Date;
  /** Who saved it: the only user who may edit or delete it (F-006). */
  createdBy: number;
}

/** A saved quick comment locked for an edit or a delete: the row plus its role. */
export interface LockedQuickComment extends QuickCommentRecord {
  roleCode: string;
}

/** What an edit of a quick comment's text did: `duplicate` is the 1062 of `uq_quick_comments_role_hash`. */
export type QuickCommentUpdate = 'updated' | 'duplicate';

// ---- Write port (T-10) -----------------------------------------------------

/** The assessment row to create on the first write (DD-3): it pins the field-configuration version. */
export interface NewAssessmentRow {
  timelineResultId: number;
  stepPosition: number;
  roleCode: string;
  /** The version NUMBER `effectiveFor` resolved at the first write. */
  fieldConfigVersion: number;
  createdBy: number;
  at: Date;
}

/** The assessment row as read under `FOR UPDATE`. */
export interface LockedAssessment {
  id: number;
  status: ResultAssessmentStatus;
  fieldConfigVersion: number;
  /** The membership has ended, read in the same statement as the lock (design 5, 7.5). */
  membershipEnded: boolean;
  /** The membership is stamped `moved_to_step_two_at`, read in the same statement as the lock (DD-9). */
  membershipMovedToStepTwo: boolean;
}

/** The end of an assessment (FR-14, FR-15): the status to set and who ends it. */
export interface AssessmentEndWrite {
  assessmentId: number;
  status: Exclude<ResultAssessmentStatus, 'pending'>;
  /**
   * Who ends it. `null` is the system (the step-1 close, DD-2): the row gets
   * `finished_by` NULL and `ended_by_system = 1`, which is the only pair the
   * end CHECK allows for an end with no person.
   */
  actorId: number | null;
  /** admin/acts-as-reviewer R4: the actor is a QA Admin acting as the role. */
  asAdmin?: boolean;
  at: Date;
}

/** The release row an end queues (FR-18, NFR-3): `pending`, one per assessment. */
export interface NewReleaseRow {
  assessmentId: number;
  timelineResultId: number;
  resultId: number;
  phaseYear: number;
  outcome: 'qaed' | 'not_qaed';
  at: Date;
}

/** A quick comment to save (FR-12): the body is already trimmed, the hash is its sha-256. */
export interface NewQuickCommentRow {
  roleCode: string;
  body: string;
  bodyHash: string;
  createdBy: number;
  at: Date;
}

/** What a quick-comment save found or made: `created` is false when the text was already saved. */
export interface SavedQuickComment extends QuickCommentRecord {
  created: boolean;
}

export interface ValidationWrite {
  fieldKey: string;
  validated: boolean;
}

/**
 * One round-1 write by a reviewer (design 5 and 7.10, DD-1): the row of
 * (assessment, user) is created on the first write and touched on every later one.
 */
export interface ReviewerWrite {
  assessmentId: number;
  userId: number;
  /** The writer acted as a QA Admin (shown as "Admin"). */
  asAdmin: boolean;
  at: Date;
  /**
   * A sign-off: also sets `signed_at`, or moves it on a later sign-off (FR-2).
   * Any other write leaves it. A sign-off alone is not a change, so it never
   * sets `last_change_at` (FR-4, design 7.10, amended 2026-12-09).
   */
  signoff?: boolean;
  /**
   * The Admin's end after the step-1 close (Finish, or "Release as is"; design
   * 7.10, T-7): inserts the row or moves `last_at` and `as_admin`, and leaves
   * `last_change_at` and `signed_at` as they are (NULL on insert). The end is
   * neither a change nor a sign-off.
   */
  end?: boolean;
}

/** One append-only audit row (FR-21): ids and keys only, never a body or a value. */
export interface AuditEventWrite {
  /** `null` for an event that belongs to no assessment (a quick-comment save). */
  assessmentId: number | null;
  /** `null` for a system action (the step-1 close, DD-2, P-2). */
  actorId: number | null;
  action: AssessmentAuditAction;
  fieldKeys: readonly string[] | null;
  commentId: number | null;
  requestId: string | null;
  at: Date;
}

/** The comment to insert (FR-11): always `open`, never visible to the program yet. */
export interface NewCommentRow {
  assessmentId: number;
  fieldKey: string;
  authorId: number;
  stepPosition: number;
  round: number;
  body: string;
  valueCopy: CommentValueCopy;
  valueTruncated: boolean;
  /** admin/acts-as-reviewer R4: the author is a QA Admin acting as the role. */
  asAdmin?: boolean;
  at: Date;
}

/** One append-only `comment_events` row (ADR-006): ids and states, never a body. */
export interface CommentEventWrite {
  commentId: number;
  /** The QA user; `null` for a Science Program response (P2-3911), which sets `spResponseId`. */
  actorId: number | null;
  actorRole: string;
  fromState: CommentState | null;
  toState: CommentState;
  /** P2-3911: the `sp_comment_responses` row that made this move. */
  spResponseId?: number | null;
  at: Date;
}

/**
 * The round-1 comment a decision targets, read `FOR UPDATE` after the round-2
 * assessment lock (round-2 design 7 *Write path*). The round-1 assessment row
 * is never locked: it is finished.
 */
export interface DecisionTarget {
  id: number;
  /** The assessment the comment belongs to: it must be the previous membership's step-1 one. */
  assessmentId: number;
  /** The comment's author: the Lead's OWN round-2 comment is decidable (FR-9). */
  authorId: number;
  fieldKey: string;
  state: CommentState;
  /** `deleted_at` is set (FR-10). */
  deleted: boolean;
}

/** A live (not withdrawn, not deleted) comment: its id, field and state. */
export interface LiveCommentState {
  id: number;
  fieldKey: string;
  state: CommentState;
}

/** One decision of an assessment, with the comment it is on (round-2 FR-8). */
export interface DecisionRecord {
  commentId: number;
  fieldKey: string;
  decision: CommentDecisionKind;
  body: string | null;
  decidedAt: Date;
  /** The comment's state now: the `from` of the move the end applies (DD-7). */
  commentState: CommentState;
  /** `deleted_at` is set (FR-10): the decision no longer counts. */
  commentDeleted: boolean;
}

/** A decision to store: one per (comment, role); a second write replaces the first (DD-2). */
export interface DecisionWrite {
  commentId: number;
  /** The deciding role's assessment. */
  assessmentId: number;
  roleCode: string;
  decision: CommentDecisionKind;
  /** `null` only for `ppu_done` (the table's CHECK). */
  body: string | null;
  actorId: number;
  /** admin/acts-as-reviewer R4: the actor is a QA Admin acting as the role. */
  asAdmin?: boolean;
  at: Date;
}

/**
 * The statements of one assessment write, bound to ONE transaction by the unit
 * of work (design 5, 7.5). Their order is the lock order: the timeline
 * `FOR SHARE`, then the assessment row `FOR UPDATE`, then the rows under it.
 */
export interface AssessmentWriteStore {
  /**
   * Two statements: the timeline row `FOR SHARE`, then its steps (stable under
   * that lock, because a timeline edit takes the row `FOR UPDATE` first).
   * `null` when the timeline is gone.
   */
  lockTimelineShared(timelineId: number): Promise<WorklistStep[] | null>;
  /**
   * One statement: `INSERT … ON DUPLICATE KEY UPDATE id = id`. A duplicate
   * changes nothing (the pinned version and the creator stay), but it is not a
   * free no-op: the duplicate-key path takes an EXCLUSIVE lock on the existing
   * row, so a second first writer waits here for the first one's commit.
   */
  ensureAssessment(row: NewAssessmentRow): Promise<void>;
  /** One statement: the row of (membership, step) `FOR UPDATE`. */
  lockAssessment(
    timelineResultId: number,
    stepPosition: number,
  ): Promise<LockedAssessment | undefined>;
  /** One statement: the validations of the assessment, read under its lock. */
  findValidations(assessmentId: number): Promise<ValidationRecord[]>;
  /** One statement: the reviewers of the assessment, in this transaction (design 7.10); the round-1 answers list them. */
  findReviewers(assessmentId: number): Promise<ReviewerRecord[]>;
  /** One statement for any number of rows; none for an empty list. */
  upsertValidations(
    assessmentId: number,
    rows: readonly ValidationWrite[],
    actorId: number,
    at: Date,
  ): Promise<void>;
  /** One statement. */
  insertAudit(event: AuditEventWrite): Promise<void>;
  /**
   * One statement: `INSERT … ON DUPLICATE KEY UPDATE` on (assessment, user) for
   * a round-1 write (design 7.10). `first_at` is set on insert only, `last_at`
   * and `as_admin` on every write, `last_change_at` on every write except a
   * sign-off, `signed_at` only on a sign-off.
   */
  upsertReviewer(write: ReviewerWrite): Promise<void>;
  /**
   * One statement: keeps the Assessed fields nobody reviewed on the membership
   * (`round_one_unreviewed_keys`, FR-12) at an Admin end, as the step-1 close
   * keeps them. Taken after the assessment lock, so the order is the release
   * ack's: the assessment row, then the membership row.
   */
  keepUnreviewedKeys(
    membershipId: number,
    keys: readonly string[],
  ): Promise<void>;
  /** One statement: the comment, `open`. Returns its id. */
  insertComment(row: NewCommentRow): Promise<number>;
  /**
   * One conditional statement: `open` to `withdrawn` where the comment is
   * still `open`. `false` when it matched nothing (another request got there,
   * or the program answered): the database decides the race, not a prior read.
   */
  withdrawComment(commentId: number, at: Date): Promise<boolean>;
  /**
   * One conditional statement (round-2 FR-10): sets `deleted_at` and
   * `deleted_by` where the comment is not deleted yet and no program response
   * points at it. `false` when it matched nothing (another delete got there, or
   * the program answered): the database decides the race, not a prior read.
   */
  deleteComment(commentId: number, actorId: number, at: Date): Promise<boolean>;
  /** One statement. */
  insertCommentEvent(event: CommentEventWrite): Promise<void>;
  /**
   * One conditional statement: `UPDATE … SET status, finished_at, finished_by
   * WHERE id = ? AND status = 'pending'`. `false` when it matched nothing:
   * another end got there, and the database decides the race (FR-17).
   */
  endAssessment(end: AssessmentEndWrite): Promise<boolean>;
  /** One statement: the distinct field keys that carry a non-withdrawn comment. */
  findCommentedFieldKeys(assessmentId: number): Promise<string[]>;
  /**
   * One statement: the distinct field keys that carry a LIVE comment, neither
   * withdrawn nor deleted (round-2 FR-7: such a field is not a carried green).
   */
  findLiveCommentedFieldKeys(assessmentId: number): Promise<string[]>;
  /** One statement, ON the transaction: the comments of an assessment (withdrawn ones included, deleted ones not), oldest first. */
  findComments(assessmentId: number): Promise<CommentRecord[]>;
  /** One statement, ON the transaction: the fields of a membership seen changed in Reporting. */
  findReportingChanges(
    timelineResultId: number,
  ): Promise<ReportingChangeRecord[]>;
  /**
   * One statement: the comments of an assessment that are neither withdrawn nor
   * deleted, with their field and state (round-2 FR-8, HITL O-1: the Lead's
   * decidable round-1 comments).
   */
  findLiveCommentStates(assessmentId: number): Promise<LiveCommentState[]>;
  /** One statement: every non-withdrawn, non-deleted comment not yet visible becomes visible to the program at `at`. */
  markCommentsVisible(assessmentId: number, at: Date): Promise<void>;
  /** One statement: the `pending` release of an end. Unique per assessment. */
  insertRelease(row: NewReleaseRow): Promise<void>;
  /**
   * One `INSERT`, plus one `SELECT` when the text was already saved (the 1062
   * of `uq_quick_comments_role_hash`): the existing row is returned with
   * `created: false`.
   */
  saveQuickComment(row: NewQuickCommentRow): Promise<SavedQuickComment>;
  /** One statement: the saved quick comment `FOR UPDATE`; `undefined` when there is none (F-006). */
  lockQuickComment(id: number): Promise<LockedQuickComment | undefined>;
  /**
   * One `UPDATE` of the text and its hash (the row keeps its id, owner and
   * `created_at`, so it keeps its place in the list). `duplicate` when the
   * role already holds that text (the 1062 of `uq_quick_comments_role_hash`);
   * nothing is written then.
   */
  updateQuickComment(
    id: number,
    body: string,
    bodyHash: string,
  ): Promise<QuickCommentUpdate>;
  /** One `DELETE` by id: a hard delete, the table carries no soft-delete column and no row refers to it. */
  deleteQuickComment(id: number): Promise<void>;
  /** One statement: the comment `FOR UPDATE`; `undefined` when there is none. Taken after the assessment lock. */
  lockDecisionTarget(commentId: number): Promise<DecisionTarget | undefined>;
  /** One statement: every decision whose `assessment_id` is this assessment, with its comment's field and state. */
  findDecisions(assessmentId: number): Promise<DecisionRecord[]>;
  /**
   * One statement: `INSERT … ON DUPLICATE KEY UPDATE` on (comment, role). A
   * second decision replaces the first, with its author and time; `updated_at`
   * is set explicitly because the column has no ON UPDATE (T-3).
   */
  upsertDecision(write: DecisionWrite): Promise<void>;
  /** One statement: removes the role's decision on the comment; `false` when there was none. */
  deleteDecision(commentId: number, roleCode: string): Promise<boolean>;
  /** One conditional statement: `from` to `to` where the comment is still in `from`; `false` when it matched nothing. */
  setCommentState(
    commentId: number,
    from: CommentState,
    to: CommentState,
  ): Promise<boolean>;
  /**
   * P2-3917 AC6 (DD-P6): one statement for any number of fields; none for an
   * empty list. `INSERT … ON DUPLICATE KEY UPDATE id = id`: the first date stays.
   */
  recordReportingChanges(
    timelineResultId: number,
    fieldKeys: readonly string[],
    at: Date,
  ): Promise<void>;
}

// ---- Drizzle adapter -------------------------------------------------------

type AssessmentDb = Pick<DrizzleDB, 'select'>;

const t = timelineResults;
const a = resultAssessments;
/** The previous membership's step-1 assessment (round-2 DD-4): its row id and its validations feed the round-2 view. */
const prevA = alias(resultAssessments, 'prev_assessment');
/** @akili-spec changes/round-one-shared-assessment (FR-11, FR-12): the previous membership itself: how it ended (the Lead's scope) and the round-1 fields nobody reviewed, kept at its end. */
const prevT = alias(timelineResults, 'prev_membership');
/** P2-3916: the membership's step-3 (Lead) assessment, the version it pinned and who ended it. */
const leadA = alias(resultAssessments, 'lead_assessment');
const leadFcv = alias(fieldConfigVersions, 'lead_fcv');
const leadUser = alias(users, 'lead_finisher');
/** P2-3916: the Lead's decision on a comment, read beside the TPB's in the escalation thread. */
const contextDecision = alias(commentDecisions, 'context_decision');
/** P2-3917: the membership's step-4 (TPB) row and its pinned version. */
const tpbA = alias(resultAssessments, 'tpb_assessment');
const tpbFcv = alias(fieldConfigVersions, 'tpb_fcv');
const tpbUser = alias(users, 'tpb_finisher');
/** changes/lead-not-implemented-highlight (P-11): the membership's step-5 (PPU) row. */
const ppuA = alias(resultAssessments, 'ppu_assessment');
/** P2-3917 (DD-P7): the TPB's decision, read beside the reading role's in the escalation thread. */
const tpbDecision = alias(commentDecisions, 'tpb_decision');
const MEMBERSHIP_TABLE = sql.identifier('timeline_results');
const ASSESSMENT_TABLE = sql.identifier('result_assessments');

/** Drizzle adapter of `AssessmentStore`: read-only. */
@Injectable()
export class DrizzleAssessmentStore implements AssessmentStore {
  constructor(@Inject(DRIZZLE) private readonly db: AssessmentDb) {}

  /** The membership statement; public so a spec can read its SQL. */
  buildMembershipQuery(criteria: MembershipCriteria) {
    const round: SQL | undefined =
      criteria.access.admin && criteria.round !== null
        ? eq(t.entryRound, criteria.round)
        : undefined;
    // F-036: a reviewer's asked round is an order inside the scope, never a filter.
    const preferred: SQL | undefined =
      !criteria.access.admin && criteria.round !== null
        ? sql`(${t.entryRound} = ${criteria.round})`
        : undefined;
    return (
      this.db
        .select({
          membershipId: t.id,
          resultCode: t.resultCode,
          resultId: t.resultId,
          phaseYear: t.phaseYear,
          title: t.title,
          programId: t.programClarisaId,
          resultTypeKey: t.resultTypeKey,
          round: t.entryRound,
          status: t.status,
          endedAt: t.endedAt,
          endReason: t.endReason,
          reportingState: t.reportingState,
          // FR-9: `round_one_unfinished_at` is set (a boolean on purpose: the date is not read here).
          roundOneUnfinished: sql<number>`(${t.roundOneUnfinishedAt} IS NOT NULL)`,
          // changes/move-ahead-early (DD-6): a boolean on purpose, the date is not read here.
          movedEarly: sql<number>`(${t.movedEarlyAt} IS NOT NULL)`,
          // changes/move-ahead-early-step-two (DD-9): a boolean on purpose, the date is not read here.
          movedToStepTwo: sql<number>`(${t.movedToStepTwoAt} IS NOT NULL)`,
          // MAS-NFR-3: the instant and the move id, for the `movedToStepTwo` mark of the detail.
          movedToStepTwoAt: t.movedToStepTwoAt,
          stepTwoMoveId: t.stepTwoMoveId,
          // FR-2: the current assessment holds a sign-off (design 7.6), in this same statement.
          signedOff: sql<number>`${signedOffSql(a.id)}`,
          snapshotSk: t.snapshotSk,
          cycleYear: cycles.year,
          reportingPhaseId: cycles.reportingPhaseId,
          reportingIpsrPhaseId: cycles.reportingIpsrPhaseId,
          previousMembershipId: t.previousMembershipId,
          // F-064: the snapshot `changed_fields` was computed against, on the prevT JOIN below.
          previousSnapshotSk: prevT.snapshotSk,
          changedFields: t.changedFields,
          previousAssessmentId: prevA.id,
          previousTimelineId: prevT.timelineId,
          previousRound: prevT.entryRound,
          previousEndReason: prevT.endReason,
          previousUnreviewedKeys: prevT.roundOneUnreviewedKeys,
          leadAssessmentId: leadA.id,
          leadAssessmentStatus: leadA.status,
          leadStepPosition: leadA.stepPosition,
          leadFieldConfigVersion: leadA.fieldConfigVersion,
          leadFieldConfigVersionId: leadFcv.id,
          leadFinishedAt: leadA.finishedAt,
          leadFinishedById: leadUser.id,
          leadFinishedByNickname: leadUser.nickname,
          leadFinishedAsAdmin: leadA.finishedAsAdmin,
          tpbAssessmentId: tpbA.id,
          tpbAssessmentStatus: tpbA.status,
          tpbStepPosition: tpbA.stepPosition,
          tpbFieldConfigVersion: tpbA.fieldConfigVersion,
          tpbFieldConfigVersionId: tpbFcv.id,
          tpbFinishedAt: tpbA.finishedAt,
          tpbFinishedById: tpbUser.id,
          tpbFinishedByNickname: tpbUser.nickname,
          tpbFinishedAsAdmin: tpbA.finishedAsAdmin,
          ppuAssessmentId: ppuA.id,
          ppuAssessmentStatus: ppuA.status,
          ppuStepPosition: ppuA.stepPosition,
          ppuFieldConfigVersion: ppuA.fieldConfigVersion,
          assessmentId: a.id,
          assessmentStatus: a.status,
          assessmentStepPosition: a.stepPosition,
          fieldConfigVersion: a.fieldConfigVersion,
          fieldConfigVersionId: fieldConfigVersions.id,
          finishedAt: a.finishedAt,
          finishedById: users.id,
          finishedByNickname: users.nickname,
          finishedAsAdmin: a.finishedAsAdmin,
        })
        .from(t)
        .innerJoin(cycles, eq(cycles.id, t.cycleId))
        .leftJoin(
          a,
          and(
            eq(a.timelineResultId, t.id),
            eq(a.stepPosition, currentStepSql(criteria)),
          ),
        )
        // Round 2 only: the returned round-1 membership's assessment, in this same
        // statement (DD-4). A round-1 membership holds the one assessment of the
        // assessors step (a role writes only in its own round's step), so no step
        // filter is needed and the statement binds nothing new.
        .leftJoin(prevA, eq(prevA.timelineResultId, t.previousMembershipId))
        // The previous membership's own row: how it ended and the kept unreviewed keys (FR-11, FR-12), in this same statement.
        .leftJoin(prevT, eq(prevT.id, t.previousMembershipId))
        // P2-3916: the step-3 row, by the timeline's `lead_assessors` step (unique per timeline).
        .leftJoin(
          leadA,
          and(
            eq(leadA.timelineResultId, t.id),
            eq(leadA.stepPosition, leadStepSql()),
          ),
        )
        .leftJoin(
          leadFcv,
          and(
            eq(leadFcv.cycleId, t.cycleId),
            eq(leadFcv.number, leadA.fieldConfigVersion),
          ),
        )
        .leftJoin(leadUser, eq(leadUser.id, leadA.finishedBy))
        // P2-3917: the step-4 row, by the timeline's `tpb` step (unique per timeline).
        .leftJoin(
          tpbA,
          and(
            eq(tpbA.timelineResultId, t.id),
            eq(tpbA.stepPosition, tpbStepSql()),
          ),
        )
        .leftJoin(
          tpbFcv,
          and(
            eq(tpbFcv.cycleId, t.cycleId),
            eq(tpbFcv.number, tpbA.fieldConfigVersion),
          ),
        )
        .leftJoin(tpbUser, eq(tpbUser.id, tpbA.finishedBy))
        // changes/lead-not-implemented-highlight (P-11): the step-5 row, by the timeline's `ppu` step (unique per timeline).
        .leftJoin(
          ppuA,
          and(
            eq(ppuA.timelineResultId, t.id),
            eq(ppuA.stepPosition, ppuStepSql()),
          ),
        )
        .leftJoin(users, eq(users.id, a.finishedBy))
        // The pinned NUMBER is the version of the membership's cycle: its row id, with no extra statement.
        .leftJoin(
          fieldConfigVersions,
          and(
            eq(fieldConfigVersions.cycleId, t.cycleId),
            eq(fieldConfigVersions.number, a.fieldConfigVersion),
          ),
        )
        .where(
          and(
            eq(t.timelineId, criteria.timelineId),
            eq(t.resultCode, criteria.resultCode),
            // The worklist's own scope condition: one definition of "in scope".
            scopeCondition(criteria.access),
            round,
          ),
        )
        // Two rounds of one result: the latest in scope, unless a reviewer asked for one its scope holds (F-036).
        .orderBy(
          ...(preferred === undefined ? [] : [desc(preferred)]),
          desc(t.entryRound),
        )
        .limit(1)
    );
  }

  async findMembership(
    criteria: MembershipCriteria,
  ): Promise<MembershipRecord | null> {
    const [row] = await this.buildMembershipQuery(criteria);
    if (row === undefined) return null;
    return {
      membershipId: row.membershipId,
      resultCode: row.resultCode,
      resultId: row.resultId,
      phaseYear: row.phaseYear,
      title: row.title,
      programId: row.programId,
      resultTypeKey: row.resultTypeKey,
      round: row.round,
      status: row.status,
      ended: row.endedAt !== null,
      endReason: row.endReason,
      reportingState: row.reportingState,
      roundOneUnfinished: Number(row.roundOneUnfinished) === 1,
      movedEarly: Number(row.movedEarly) === 1,
      movedToStepTwo: Number(row.movedToStepTwo) === 1,
      // Only a stamped membership carries them (the key stays absent otherwise).
      ...(row.movedToStepTwoAt != null && row.stepTwoMoveId != null
        ? {
            movedToStepTwoAt: row.movedToStepTwoAt,
            stepTwoMoveId: row.stepTwoMoveId,
          }
        : {}),
      signedOff: Number(row.signedOff) === 1,
      snapshotSk: row.snapshotSk,
      cycleYear: row.cycleYear,
      reportingPhaseId: row.reportingPhaseId,
      reportingIpsrPhaseId: row.reportingIpsrPhaseId,
      previousMembershipId: row.previousMembershipId,
      previousSnapshotSk: row.previousSnapshotSk,
      changedFields: row.changedFields,
      previousAssessmentId: row.previousAssessmentId,
      previousTimelineId: row.previousTimelineId,
      previousRound: row.previousRound,
      previousEndReason: row.previousEndReason,
      previousUnreviewedKeys: row.previousUnreviewedKeys,
      leadAssessment:
        row.leadAssessmentId === null ||
        row.leadAssessmentStatus === null ||
        row.leadStepPosition === null ||
        row.leadFieldConfigVersion === null
          ? null
          : {
              id: row.leadAssessmentId,
              status: row.leadAssessmentStatus,
              stepPosition: row.leadStepPosition,
              fieldConfigVersion: row.leadFieldConfigVersion,
              fieldConfigVersionId: row.leadFieldConfigVersionId,
              finishedAt: row.leadFinishedAt,
              finishedById: row.leadFinishedById,
              finishedByNickname: row.leadFinishedByNickname,
              finishedAsAdmin: row.leadFinishedAsAdmin ?? false,
            },
      tpbAssessment:
        row.tpbAssessmentId === null ||
        row.tpbAssessmentStatus === null ||
        row.tpbStepPosition === null ||
        row.tpbFieldConfigVersion === null
          ? null
          : {
              id: row.tpbAssessmentId,
              status: row.tpbAssessmentStatus,
              stepPosition: row.tpbStepPosition,
              fieldConfigVersion: row.tpbFieldConfigVersion,
              fieldConfigVersionId: row.tpbFieldConfigVersionId,
              finishedAt: row.tpbFinishedAt,
              finishedById: row.tpbFinishedById,
              finishedByNickname: row.tpbFinishedByNickname,
              finishedAsAdmin: row.tpbFinishedAsAdmin ?? false,
            },
      ppuAssessment:
        row.ppuAssessmentId === null ||
        row.ppuAssessmentStatus === null ||
        row.ppuStepPosition === null ||
        row.ppuFieldConfigVersion === null
          ? null
          : {
              id: row.ppuAssessmentId,
              status: row.ppuAssessmentStatus,
              stepPosition: row.ppuStepPosition,
              fieldConfigVersion: row.ppuFieldConfigVersion,
            },
      assessment:
        row.assessmentId === null ||
        row.assessmentStatus === null ||
        row.assessmentStepPosition === null ||
        row.fieldConfigVersion === null
          ? null
          : {
              id: row.assessmentId,
              status: row.assessmentStatus,
              stepPosition: row.assessmentStepPosition,
              fieldConfigVersion: row.fieldConfigVersion,
              fieldConfigVersionId: row.fieldConfigVersionId,
              finishedAt: row.finishedAt,
              finishedById: row.finishedById,
              finishedByNickname: row.finishedByNickname,
              finishedAsAdmin: row.finishedAsAdmin ?? false,
            },
    };
  }

  /** The validations statement; public so a spec can read its SQL. */
  buildValidationsQuery(assessmentId: number) {
    return this.db
      .select({
        fieldKey: assessmentFieldValidations.fieldKey,
        validated: assessmentFieldValidations.validated,
      })
      .from(assessmentFieldValidations)
      .where(eq(assessmentFieldValidations.assessmentId, assessmentId));
  }

  /** The reviewers statement; public so a spec can read its SQL. */
  buildReviewersQuery(assessmentId: number) {
    return this.db
      .select({
        userId: assessmentReviewers.userId,
        nickname: users.nickname,
        asAdmin: assessmentReviewers.asAdmin,
        firstAt: assessmentReviewers.firstAt,
        lastChangeAt: assessmentReviewers.lastChangeAt,
        signedAt: assessmentReviewers.signedAt,
      })
      .from(assessmentReviewers)
      .innerJoin(users, eq(users.id, assessmentReviewers.userId))
      .where(eq(assessmentReviewers.assessmentId, assessmentId))
      .orderBy(
        asc(assessmentReviewers.firstAt),
        asc(assessmentReviewers.userId),
      );
  }

  async findReviewers(assessmentId: number): Promise<ReviewerRecord[]> {
    const rows = await this.buildReviewersQuery(assessmentId);
    return rows.map((row) => ({ ...row, asAdmin: Boolean(row.asAdmin) }));
  }

  async findValidations(assessmentId: number): Promise<ValidationRecord[]> {
    const rows = await this.buildValidationsQuery(assessmentId);
    return rows.map((row) => ({
      fieldKey: row.fieldKey,
      validated: row.validated,
    }));
  }

  /** The comments statement; public so a spec can read its SQL. */
  buildCommentsQuery(assessmentId: number) {
    return this.db
      .select({
        id: assessmentComments.id,
        fieldKey: assessmentComments.fieldKey,
        authorId: assessmentComments.authorId,
        authorNickname: users.nickname,
        authorAsAdmin: assessmentComments.actedAsAdmin,
        body: assessmentComments.body,
        state: assessmentComments.state,
        stepPosition: assessmentComments.stepPosition,
        round: assessmentComments.round,
        valueCopy: assessmentComments.valueCopy,
        valueTruncated: assessmentComments.valueTruncated,
        createdAt: assessmentComments.createdAt,
        withdrawnAt: assessmentComments.withdrawnAt,
      })
      .from(assessmentComments)
      .innerJoin(users, eq(users.id, assessmentComments.authorId))
      .where(
        and(
          eq(assessmentComments.assessmentId, assessmentId),
          // FR-10: a deleted comment is in no list.
          isNull(assessmentComments.deletedAt),
        ),
      )
      .orderBy(asc(assessmentComments.createdAt), asc(assessmentComments.id));
  }

  buildDecisions(assessmentId: number) {
    return this.db
      .select({
        commentId: commentDecisions.commentId,
        fieldKey: assessmentComments.fieldKey,
        decision: commentDecisions.decision,
        body: nullIfEmpty(commentDecisions.body),
        decidedAt: commentDecisions.decidedAt,
        commentState: assessmentComments.state,
        commentDeletedAt: assessmentComments.deletedAt,
      })
      .from(commentDecisions)
      .innerJoin(
        assessmentComments,
        eq(assessmentComments.id, commentDecisions.commentId),
      )
      .where(eq(commentDecisions.assessmentId, assessmentId))
      .orderBy(asc(commentDecisions.commentId));
  }

  async findDecisions(assessmentId: number): Promise<DecisionRecord[]> {
    const rows = await this.buildDecisions(assessmentId);
    return rows.map(({ commentDeletedAt, ...row }) => ({
      ...row,
      commentDeleted: commentDeletedAt !== null,
    }));
  }

  async findComments(assessmentId: number): Promise<CommentRecord[]> {
    return await this.buildCommentsQuery(assessmentId);
  }

  /**
   * The thread statement of a round-2 view; public so a spec can read its SQL.
   * One SELECT: the program responses join as the latest per comment OR a
   * clarification request, so a comment never costs a statement of its own.
   * No `responder_email` column, no per-row subquery on the comment list.
   */
  buildRoundOneThreadQuery(assessmentId: number, roleCode: string) {
    // The latest response of the comment, as a scalar inside this same statement.
    // Written with qualified identifiers (as `currentStepSql` is) so the inner
    // `id` can never be read as the outer join's.
    const latest = sql.identifier('latest_response');
    const latestId = sql`(SELECT MAX(${latest}.${sql.identifier('id')}) FROM ${sql.identifier('sp_comment_responses')} ${latest} WHERE ${latest}.${sql.identifier('comment_id')} = ${assessmentComments.id})`;
    return this.db
      .select({
        commentId: assessmentComments.id,
        fieldKey: assessmentComments.fieldKey,
        authorId: assessmentComments.authorId,
        authorNickname: users.nickname,
        authorAsAdmin: assessmentComments.actedAsAdmin,
        body: assessmentComments.body,
        state: assessmentComments.state,
        valueCopy: assessmentComments.valueCopy,
        valueTruncated: assessmentComments.valueTruncated,
        createdAt: assessmentComments.createdAt,
        responseId: spCommentResponses.id,
        responseKind: spCommentResponses.kind,
        responseBody: spCommentResponses.body,
        responderName: spCommentResponses.responderName,
        respondedAt: spCommentResponses.createdAt,
        answerBody: commentClarificationAnswers.body,
        answeredAt: commentClarificationAnswers.createdAt,
        decision: commentDecisions.decision,
        decisionBody: nullIfEmpty(commentDecisions.body),
        decidedAt: commentDecisions.decidedAt,
      })
      .from(assessmentComments)
      .innerJoin(users, eq(users.id, assessmentComments.authorId))
      .leftJoin(
        spCommentResponses,
        and(
          eq(spCommentResponses.commentId, assessmentComments.id),
          or(
            eq(spCommentResponses.kind, 'request_clarification'),
            eq(spCommentResponses.id, latestId),
          ),
        ),
      )
      .leftJoin(
        commentClarificationAnswers,
        eq(commentClarificationAnswers.responseId, spCommentResponses.id),
      )
      .leftJoin(
        commentDecisions,
        and(
          eq(commentDecisions.commentId, assessmentComments.id),
          eq(commentDecisions.roleCode, roleCode),
        ),
      )
      .where(
        and(
          eq(assessmentComments.assessmentId, assessmentId),
          isNull(assessmentComments.withdrawnAt),
          isNull(assessmentComments.deletedAt),
        ),
      )
      .orderBy(
        asc(assessmentComments.fieldKey),
        asc(assessmentComments.createdAt),
        asc(assessmentComments.id),
        asc(spCommentResponses.id),
      );
  }

  async findRoundOneThread(
    assessmentId: number,
    roleCode: string,
  ): Promise<RoundOneThreadRow[]> {
    return await this.buildRoundOneThreadQuery(assessmentId, roleCode);
  }

  /**
   * The TPB's thread statement (DD-T5); public so a spec can read its SQL. The
   * round-1 read over several assessments, plus the comment's round and a
   * second decision join (the context role's, the Lead's).
   */
  buildEscalationThreadQuery(
    assessmentIds: readonly number[],
    roleCode: string,
    contextRoleCode: string,
  ) {
    const latest = sql.identifier('latest_response');
    const latestId = sql`(SELECT MAX(${latest}.${sql.identifier('id')}) FROM ${sql.identifier('sp_comment_responses')} ${latest} WHERE ${latest}.${sql.identifier('comment_id')} = ${assessmentComments.id})`;
    return this.db
      .select({
        commentId: assessmentComments.id,
        fieldKey: assessmentComments.fieldKey,
        authorId: assessmentComments.authorId,
        authorNickname: users.nickname,
        authorAsAdmin: assessmentComments.actedAsAdmin,
        body: assessmentComments.body,
        state: assessmentComments.state,
        round: assessmentComments.round,
        valueCopy: assessmentComments.valueCopy,
        valueTruncated: assessmentComments.valueTruncated,
        createdAt: assessmentComments.createdAt,
        responseId: spCommentResponses.id,
        responseKind: spCommentResponses.kind,
        responseBody: spCommentResponses.body,
        responderName: spCommentResponses.responderName,
        respondedAt: spCommentResponses.createdAt,
        answerBody: commentClarificationAnswers.body,
        answeredAt: commentClarificationAnswers.createdAt,
        decision: commentDecisions.decision,
        decisionBody: nullIfEmpty(commentDecisions.body),
        decidedAt: commentDecisions.decidedAt,
        leadDecision: contextDecision.decision,
        leadDecisionBody: nullIfEmpty(contextDecision.body),
        leadDecidedAt: contextDecision.decidedAt,
        tpbDecision: tpbDecision.decision,
        tpbDecisionBody: nullIfEmpty(tpbDecision.body),
        tpbDecidedAt: tpbDecision.decidedAt,
      })
      .from(assessmentComments)
      .innerJoin(users, eq(users.id, assessmentComments.authorId))
      .leftJoin(
        spCommentResponses,
        and(
          eq(spCommentResponses.commentId, assessmentComments.id),
          or(
            eq(spCommentResponses.kind, 'request_clarification'),
            eq(spCommentResponses.id, latestId),
          ),
        ),
      )
      .leftJoin(
        commentClarificationAnswers,
        eq(commentClarificationAnswers.responseId, spCommentResponses.id),
      )
      .leftJoin(
        commentDecisions,
        and(
          eq(commentDecisions.commentId, assessmentComments.id),
          eq(commentDecisions.roleCode, roleCode),
        ),
      )
      .leftJoin(
        contextDecision,
        and(
          eq(contextDecision.commentId, assessmentComments.id),
          eq(contextDecision.roleCode, contextRoleCode),
        ),
      )
      .leftJoin(
        tpbDecision,
        and(
          eq(tpbDecision.commentId, assessmentComments.id),
          eq(tpbDecision.roleCode, sql.raw("'TPB'")),
        ),
      )
      .where(
        and(
          inArray(assessmentComments.assessmentId, [...assessmentIds]),
          isNull(assessmentComments.withdrawnAt),
          isNull(assessmentComments.deletedAt),
        ),
      )
      .orderBy(
        asc(assessmentComments.fieldKey),
        asc(assessmentComments.createdAt),
        asc(assessmentComments.id),
        asc(spCommentResponses.id),
      );
  }

  /** The AC6 read; public so a spec can read its SQL. */
  buildReportingChangesQuery(timelineResultId: number) {
    return this.db
      .select({
        fieldKey: reportingFieldChanges.fieldKey,
        detectedAt: reportingFieldChanges.detectedAt,
      })
      .from(reportingFieldChanges)
      .where(eq(reportingFieldChanges.timelineResultId, timelineResultId))
      .orderBy(asc(reportingFieldChanges.fieldKey));
  }

  async findReportingChanges(
    timelineResultId: number,
  ): Promise<ReportingChangeRecord[]> {
    return await this.buildReportingChangesQuery(timelineResultId);
  }

  async findEscalationThread(
    assessmentIds: readonly number[],
    roleCode: string,
    contextRoleCode: string,
  ): Promise<EscalationThreadRow[]> {
    if (assessmentIds.length === 0) return [];
    return await this.buildEscalationThreadQuery(
      assessmentIds,
      roleCode,
      contextRoleCode,
    );
  }

  /** The comment-context statement; public so a spec can read its SQL. */
  buildCommentContextQuery(commentId: number) {
    return this.db
      .select({
        id: assessmentComments.id,
        fieldKey: assessmentComments.fieldKey,
        authorId: assessmentComments.authorId,
        authorNickname: users.nickname,
        authorAsAdmin: assessmentComments.actedAsAdmin,
        body: assessmentComments.body,
        state: assessmentComments.state,
        stepPosition: assessmentComments.stepPosition,
        round: assessmentComments.round,
        valueCopy: assessmentComments.valueCopy,
        valueTruncated: assessmentComments.valueTruncated,
        createdAt: assessmentComments.createdAt,
        withdrawnAt: assessmentComments.withdrawnAt,
        assessmentId: a.id,
        timelineResultId: t.id,
        timelineId: t.timelineId,
        resultCode: t.resultCode,
      })
      .from(assessmentComments)
      .innerJoin(users, eq(users.id, assessmentComments.authorId))
      .innerJoin(a, eq(a.id, assessmentComments.assessmentId))
      .innerJoin(t, eq(t.id, a.timelineResultId))
      .where(eq(assessmentComments.id, commentId))
      .limit(1);
  }

  async findCommentContext(commentId: number): Promise<CommentContext | null> {
    const [row] = await this.buildCommentContextQuery(commentId);
    return row ?? null;
  }

  /** The quick-comments statement; public so a spec can read its SQL. */
  buildQuickCommentsQuery(roleCode: string) {
    return this.db
      .select({
        id: quickComments.id,
        body: quickComments.body,
        createdAt: quickComments.createdAt,
        createdBy: quickComments.createdBy,
      })
      .from(quickComments)
      .where(eq(quickComments.roleCode, roleCode))
      .orderBy(desc(quickComments.createdAt), desc(quickComments.id));
  }

  async listQuickComments(roleCode: string): Promise<QuickCommentRecord[]> {
    return await this.buildQuickCommentsQuery(roleCode);
  }
}

// ---- Drizzle write adapter (T-10) -------------------------------------------

type AssessmentWriteDb = Pick<
  DrizzleDB,
  'select' | 'selectDistinct' | 'insert' | 'update' | 'delete'
>;

/**
 * Drizzle adapter of `AssessmentWriteStore`. It is built ON a transaction by
 * `DrizzleAssessmentUnitOfWork`, never on the pool, so the locks it takes live
 * as long as that transaction. The `build*` methods are public so a spec can
 * read each statement's SQL.
 */
export class DrizzleAssessmentWriteStore implements AssessmentWriteStore {
  private readonly reads: DrizzleAssessmentStore;

  constructor(private readonly db: AssessmentWriteDb) {
    this.reads = new DrizzleAssessmentStore(db);
  }

  buildTimelineLock(timelineId: number) {
    return this.db
      .select({ id: timelines.id })
      .from(timelines)
      .where(eq(timelines.id, timelineId))
      .limit(1)
      .for('share');
  }

  buildTimelineSteps(timelineId: number) {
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

  async lockTimelineShared(timelineId: number): Promise<WorklistStep[] | null> {
    const [row] = await this.buildTimelineLock(timelineId);
    if (row === undefined) return null;
    return await this.buildTimelineSteps(timelineId);
  }

  buildEnsureAssessment(row: NewAssessmentRow) {
    return (
      this.db
        .insert(a)
        .values({
          timelineResultId: row.timelineResultId,
          stepPosition: row.stepPosition,
          roleCode: row.roleCode,
          fieldConfigVersion: row.fieldConfigVersion,
          createdAt: row.at,
          createdBy: row.createdBy,
        })
        // The key onto itself: on a duplicate nothing changes (the pinned version stays).
        .onDuplicateKeyUpdate({ set: { id: sql`${sql.identifier('id')}` } })
    );
  }

  async ensureAssessment(row: NewAssessmentRow): Promise<void> {
    await this.buildEnsureAssessment(row);
  }

  buildAssessmentLock(timelineResultId: number, stepPosition: number) {
    return this.db
      .select({
        id: a.id,
        status: a.status,
        fieldConfigVersion: a.fieldConfigVersion,
        // A scalar subquery of the select list: it adds no statement and no lock (the `FOR UPDATE` covers the assessment row only).
        // Spelled with table-qualified identifiers: drizzle drops the qualifier of a column in a single-table select.
        membershipEnded: sql<number>`(select ${MEMBERSHIP_TABLE}.${sql.identifier('ended_at')} is not null from ${MEMBERSHIP_TABLE} where ${MEMBERSHIP_TABLE}.${sql.identifier('id')} = ${ASSESSMENT_TABLE}.${sql.identifier('timeline_result_id')})`,
        membershipMovedToStepTwo: sql<number>`(select ${MEMBERSHIP_TABLE}.${sql.identifier('moved_to_step_two_at')} is not null from ${MEMBERSHIP_TABLE} where ${MEMBERSHIP_TABLE}.${sql.identifier('id')} = ${ASSESSMENT_TABLE}.${sql.identifier('timeline_result_id')})`,
      })
      .from(a)
      .where(
        and(
          eq(a.timelineResultId, timelineResultId),
          eq(a.stepPosition, stepPosition),
        ),
      )
      .limit(1)
      .for('update');
  }

  async lockAssessment(
    timelineResultId: number,
    stepPosition: number,
  ): Promise<LockedAssessment | undefined> {
    const [row] = await this.buildAssessmentLock(
      timelineResultId,
      stepPosition,
    );
    return row === undefined
      ? undefined
      : {
          ...row,
          membershipEnded: Number(row.membershipEnded) === 1,
          membershipMovedToStepTwo: Number(row.membershipMovedToStepTwo) === 1,
        };
  }

  findValidations(assessmentId: number): Promise<ValidationRecord[]> {
    return this.reads.findValidations(assessmentId);
  }

  findReviewers(assessmentId: number): Promise<ReviewerRecord[]> {
    return this.reads.findReviewers(assessmentId);
  }

  buildUpsertValidations(
    assessmentId: number,
    rows: readonly ValidationWrite[],
    actorId: number,
    at: Date,
  ) {
    // `VALUES()` is deprecated since MySQL 8.0.20 but supported on 8.x; the
    // row-alias form has no drizzle builder (the same call as the field
    // configuration's draft items).
    const column = (name: string) => sql`values(${sql.identifier(name)})`;
    return this.db
      .insert(assessmentFieldValidations)
      .values(
        rows.map((row) => ({
          assessmentId,
          fieldKey: row.fieldKey,
          validated: row.validated,
          updatedAt: at,
          updatedBy: actorId,
        })),
      )
      .onDuplicateKeyUpdate({
        set: {
          validated: column('validated'),
          updatedAt: column('updated_at'),
          updatedBy: column('updated_by'),
        },
      });
  }

  async upsertValidations(
    assessmentId: number,
    rows: readonly ValidationWrite[],
    actorId: number,
    at: Date,
  ): Promise<void> {
    if (rows.length === 0) return;
    await this.buildUpsertValidations(assessmentId, rows, actorId, at);
  }

  buildInsertAudit(event: AuditEventWrite) {
    return this.db.insert(assessmentAuditEvents).values({
      assessmentId: event.assessmentId,
      actorId: event.actorId,
      action: event.action,
      fieldKeys: event.fieldKeys === null ? null : [...event.fieldKeys],
      commentId: event.commentId,
      requestId: event.requestId,
      createdAt: event.at,
    });
  }

  async insertAudit(event: AuditEventWrite): Promise<void> {
    await this.buildInsertAudit(event);
  }

  buildUpsertReviewer(write: ReviewerWrite) {
    // Same `VALUES()` form as the validations upsert (no row-alias builder in drizzle).
    const column = (name: string) => sql`values(${sql.identifier(name)})`;
    return this.db
      .insert(assessmentReviewers)
      .values({
        assessmentId: write.assessmentId,
        userId: write.userId,
        asAdmin: write.asAdmin,
        firstAt: write.at,
        lastAt: write.at,
        // A sign-off alone is not a change (FR-4), nor is the Admin's end: NULL until a real write.
        lastChangeAt:
          write.signoff === true || write.end === true ? null : write.at,
        signedAt: write.signoff === true ? write.at : null,
      })
      .onDuplicateKeyUpdate({
        set: {
          // `first_at` stays: the order of "Assessed by" is the order of the first action.
          lastAt: column('last_at'),
          asAdmin: column('as_admin'),
          ...(write.signoff === true
            ? { signedAt: column('signed_at') }
            : write.end === true
              ? {}
              : { lastChangeAt: column('last_change_at') }),
        },
      });
  }

  async upsertReviewer(write: ReviewerWrite): Promise<void> {
    await this.buildUpsertReviewer(write);
  }

  buildKeepUnreviewedKeys(membershipId: number, keys: readonly string[]) {
    return this.db
      .update(t)
      .set({ roundOneUnreviewedKeys: [...keys] })
      .where(eq(t.id, membershipId));
  }

  async keepUnreviewedKeys(
    membershipId: number,
    keys: readonly string[],
  ): Promise<void> {
    await this.buildKeepUnreviewedKeys(membershipId, keys);
  }

  buildInsertComment(row: NewCommentRow) {
    // `state` takes its default (`open`); the program visibility and the
    // withdraw time are never set at creation.
    return this.db.insert(assessmentComments).values({
      assessmentId: row.assessmentId,
      fieldKey: row.fieldKey,
      authorId: row.authorId,
      stepPosition: row.stepPosition,
      round: row.round,
      body: row.body,
      valueCopy: row.valueCopy,
      valueTruncated: row.valueTruncated,
      actedAsAdmin: row.asAdmin ?? false,
      createdAt: row.at,
    });
  }

  async insertComment(row: NewCommentRow): Promise<number> {
    const [header] = await this.buildInsertComment(row);
    return header.insertId;
  }

  buildWithdrawComment(commentId: number, at: Date) {
    return this.db
      .update(assessmentComments)
      .set({ state: 'withdrawn', withdrawnAt: at })
      .where(
        and(
          eq(assessmentComments.id, commentId),
          // The guard: only an open comment is withdrawn, so a second request
          // or a program answer in between matches nothing.
          eq(assessmentComments.state, 'open'),
          // A delete wins over a withdraw: a deleted comment is out of every list.
          isNull(assessmentComments.deletedAt),
        ),
      );
  }

  async withdrawComment(commentId: number, at: Date): Promise<boolean> {
    const [header] = await this.buildWithdrawComment(commentId, at);
    return header.affectedRows > 0;
  }

  buildDeleteComment(commentId: number, actorId: number, at: Date) {
    const responses = sql.identifier('sp_comment_responses');
    return this.db
      .update(assessmentComments)
      .set({ deletedAt: at, deletedBy: actorId })
      .where(
        and(
          eq(assessmentComments.id, commentId),
          // The guards: a second delete matches nothing, and a comment the
          // program answered (any response row) is never deleted.
          isNull(assessmentComments.deletedAt),
          sql`NOT EXISTS (SELECT 1 FROM ${responses} WHERE ${responses}.${sql.identifier('comment_id')} = ${assessmentComments.id})`,
        ),
      );
  }

  async deleteComment(
    commentId: number,
    actorId: number,
    at: Date,
  ): Promise<boolean> {
    const [header] = await this.buildDeleteComment(commentId, actorId, at);
    return header.affectedRows > 0;
  }

  buildInsertCommentEvent(event: CommentEventWrite) {
    return this.db.insert(commentEvents).values({
      commentId: event.commentId,
      actorId: event.actorId,
      actorRole: event.actorRole,
      fromState: event.fromState,
      toState: event.toState,
      spResponseId: event.spResponseId ?? null,
      createdAt: event.at,
    });
  }

  async insertCommentEvent(event: CommentEventWrite): Promise<void> {
    await this.buildInsertCommentEvent(event);
  }
  buildEndAssessment(end: AssessmentEndWrite) {
    return this.db
      .update(a)
      .set({
        status: end.status,
        finishedAt: end.at,
        finishedBy: end.actorId,
        finishedAsAdmin: end.asAdmin ?? false,
        // A person's end leaves the column at its default (0, the row is still pending); only the system end sets it.
        ...(end.actorId === null ? { endedBySystem: true } : {}),
      })
      .where(
        and(
          eq(a.id, end.assessmentId),
          // The guard: only a pending assessment ends, so the second of two
          // concurrent ends matches nothing (FR-17).
          eq(a.status, 'pending'),
        ),
      );
  }

  async endAssessment(end: AssessmentEndWrite): Promise<boolean> {
    const [header] = await this.buildEndAssessment(end);
    return header.affectedRows > 0;
  }

  buildCommentedFieldKeys(assessmentId: number) {
    return this.db
      .selectDistinct({ fieldKey: assessmentComments.fieldKey })
      .from(assessmentComments)
      .where(
        and(
          eq(assessmentComments.assessmentId, assessmentId),
          ne(assessmentComments.state, 'withdrawn'),
        ),
      );
  }

  async findCommentedFieldKeys(assessmentId: number): Promise<string[]> {
    const rows = await this.buildCommentedFieldKeys(assessmentId);
    return rows.map((row) => row.fieldKey);
  }

  async findComments(assessmentId: number): Promise<CommentRecord[]> {
    return await this.reads.findComments(assessmentId);
  }

  async findReportingChanges(
    timelineResultId: number,
  ): Promise<ReportingChangeRecord[]> {
    return await this.reads.findReportingChanges(timelineResultId);
  }

  buildLiveCommentedFieldKeys(assessmentId: number) {
    return this.db
      .selectDistinct({ fieldKey: assessmentComments.fieldKey })
      .from(assessmentComments)
      .where(
        and(
          eq(assessmentComments.assessmentId, assessmentId),
          ne(assessmentComments.state, 'withdrawn'),
          isNull(assessmentComments.deletedAt),
        ),
      );
  }

  async findLiveCommentedFieldKeys(assessmentId: number): Promise<string[]> {
    const rows = await this.buildLiveCommentedFieldKeys(assessmentId);
    return rows.map((row) => row.fieldKey);
  }

  buildLiveCommentStates(assessmentId: number) {
    return this.db
      .select({
        id: assessmentComments.id,
        fieldKey: assessmentComments.fieldKey,
        state: assessmentComments.state,
      })
      .from(assessmentComments)
      .where(
        and(
          eq(assessmentComments.assessmentId, assessmentId),
          ne(assessmentComments.state, 'withdrawn'),
          isNull(assessmentComments.deletedAt),
        ),
      );
  }

  async findLiveCommentStates(
    assessmentId: number,
  ): Promise<LiveCommentState[]> {
    return await this.buildLiveCommentStates(assessmentId);
  }

  buildMarkCommentsVisible(assessmentId: number, at: Date) {
    return this.db
      .update(assessmentComments)
      .set({ visibleToProgramAt: at })
      .where(
        and(
          eq(assessmentComments.assessmentId, assessmentId),
          ne(assessmentComments.state, 'withdrawn'),
          isNull(assessmentComments.deletedAt),
          isNull(assessmentComments.visibleToProgramAt),
        ),
      );
  }

  async markCommentsVisible(assessmentId: number, at: Date): Promise<void> {
    await this.buildMarkCommentsVisible(assessmentId, at);
  }

  buildInsertRelease(row: NewReleaseRow) {
    // `status` takes its default (`pending`), `attempts` 0, no lease.
    return this.db.insert(assessmentReleases).values({
      assessmentId: row.assessmentId,
      timelineResultId: row.timelineResultId,
      resultId: row.resultId,
      phaseYear: row.phaseYear,
      outcome: row.outcome,
      createdAt: row.at,
    });
  }

  async insertRelease(row: NewReleaseRow): Promise<void> {
    await this.buildInsertRelease(row);
  }

  buildInsertQuickComment(row: NewQuickCommentRow) {
    return this.db.insert(quickComments).values({
      roleCode: row.roleCode,
      body: row.body,
      bodyHash: row.bodyHash,
      createdBy: row.createdBy,
      createdAt: row.at,
    });
  }

  buildFindQuickComment(roleCode: string, bodyHash: string) {
    return this.db
      .select({
        id: quickComments.id,
        body: quickComments.body,
        createdAt: quickComments.createdAt,
        createdBy: quickComments.createdBy,
      })
      .from(quickComments)
      .where(
        and(
          eq(quickComments.roleCode, roleCode),
          eq(quickComments.bodyHash, bodyHash),
        ),
      )
      .limit(1);
  }

  async saveQuickComment(row: NewQuickCommentRow): Promise<SavedQuickComment> {
    try {
      const [header] = await this.buildInsertQuickComment(row);
      return {
        id: header.insertId,
        body: row.body,
        createdAt: row.at,
        createdBy: row.createdBy,
        created: true,
      };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      // The same text of the same role is already saved: answer that row.
      const [existing] = await this.buildFindQuickComment(
        row.roleCode,
        row.bodyHash,
      );
      if (existing === undefined) throw error;
      return { ...existing, created: false };
    }
  }

  buildLockQuickComment(id: number) {
    return this.db
      .select({
        id: quickComments.id,
        roleCode: quickComments.roleCode,
        body: quickComments.body,
        createdAt: quickComments.createdAt,
        createdBy: quickComments.createdBy,
      })
      .from(quickComments)
      .where(eq(quickComments.id, id))
      .limit(1)
      .for('update');
  }

  async lockQuickComment(id: number): Promise<LockedQuickComment | undefined> {
    const [row] = await this.buildLockQuickComment(id);
    return row;
  }

  buildUpdateQuickComment(id: number, body: string, bodyHash: string) {
    return this.db
      .update(quickComments)
      .set({ body, bodyHash })
      .where(eq(quickComments.id, id));
  }

  async updateQuickComment(
    id: number,
    body: string,
    bodyHash: string,
  ): Promise<QuickCommentUpdate> {
    try {
      await this.buildUpdateQuickComment(id, body, bodyHash);
      return 'updated';
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      return 'duplicate';
    }
  }

  buildDeleteQuickComment(id: number) {
    return this.db.delete(quickComments).where(eq(quickComments.id, id));
  }

  async deleteQuickComment(id: number): Promise<void> {
    await this.buildDeleteQuickComment(id);
  }

  buildDecisionTargetLock(commentId: number) {
    return this.db
      .select({
        id: assessmentComments.id,
        assessmentId: assessmentComments.assessmentId,
        authorId: assessmentComments.authorId,
        fieldKey: assessmentComments.fieldKey,
        state: assessmentComments.state,
        deletedAt: assessmentComments.deletedAt,
      })
      .from(assessmentComments)
      .where(eq(assessmentComments.id, commentId))
      .limit(1)
      .for('update');
  }

  async lockDecisionTarget(
    commentId: number,
  ): Promise<DecisionTarget | undefined> {
    const [row] = await this.buildDecisionTargetLock(commentId);
    if (row === undefined) return undefined;
    return {
      id: row.id,
      assessmentId: row.assessmentId,
      authorId: row.authorId,
      fieldKey: row.fieldKey,
      state: row.state,
      deleted: row.deletedAt !== null,
    };
  }

  buildDecisions(assessmentId: number) {
    return this.reads.buildDecisions(assessmentId);
  }

  async findDecisions(assessmentId: number): Promise<DecisionRecord[]> {
    return await this.reads.findDecisions(assessmentId);
  }

  buildRecordReportingChanges(
    timelineResultId: number,
    fieldKeys: readonly string[],
    at: Date,
  ) {
    return this.db
      .insert(reportingFieldChanges)
      .values(
        fieldKeys.map((fieldKey) => ({
          timelineResultId,
          fieldKey,
          detectedAt: at,
        })),
      )
      .onDuplicateKeyUpdate({ set: { id: sql`${sql.identifier('id')}` } });
  }

  async recordReportingChanges(
    timelineResultId: number,
    fieldKeys: readonly string[],
    at: Date,
  ): Promise<void> {
    if (fieldKeys.length === 0) return;
    await this.buildRecordReportingChanges(timelineResultId, fieldKeys, at);
  }

  buildUpsertDecision(write: DecisionWrite) {
    const column = (name: string) => sql`values(${sql.identifier(name)})`;
    return (
      this.db
        .insert(commentDecisions)
        .values({
          commentId: write.commentId,
          assessmentId: write.assessmentId,
          roleCode: write.roleCode,
          decision: write.decision,
          // LRM-R-6, DD-5: the CHECK refuses NULL for every decision but
          // `ppu_done`, so an agree with no text is stored as '' (read back as null).
          body:
            write.body === null && write.decision === 'agree_program'
              ? ''
              : write.body,
          decidedBy: write.actorId,
          actedAsAdmin: write.asAdmin ?? false,
          decidedAt: write.at,
          updatedAt: write.at,
        })
        // The key is (comment, role): the second decision replaces the first.
        // `assessment_id` and `role_code` never move; `updated_at` has no ON UPDATE, so it is set here.
        .onDuplicateKeyUpdate({
          set: {
            decision: column('decision'),
            body: column('body'),
            decidedBy: column('decided_by'),
            actedAsAdmin: column('acted_as_admin'),
            decidedAt: column('decided_at'),
            updatedAt: column('updated_at'),
          },
        })
    );
  }

  async upsertDecision(write: DecisionWrite): Promise<void> {
    await this.buildUpsertDecision(write);
  }

  buildDeleteDecision(commentId: number, roleCode: string) {
    return this.db
      .delete(commentDecisions)
      .where(
        and(
          eq(commentDecisions.commentId, commentId),
          eq(commentDecisions.roleCode, roleCode),
        ),
      );
  }

  async deleteDecision(commentId: number, roleCode: string): Promise<boolean> {
    const [header] = await this.buildDeleteDecision(commentId, roleCode);
    return header.affectedRows > 0;
  }

  buildSetCommentState(
    commentId: number,
    from: CommentState,
    to: CommentState,
  ) {
    return this.db
      .update(assessmentComments)
      .set({ state: to })
      .where(
        and(
          eq(assessmentComments.id, commentId),
          // The guard: only a comment still in the state the end read moves.
          eq(assessmentComments.state, from),
        ),
      );
  }

  async setCommentState(
    commentId: number,
    from: CommentState,
    to: CommentState,
  ): Promise<boolean> {
    const [header] = await this.buildSetCommentState(commentId, from, to);
    return header.affectedRows > 0;
  }
}
