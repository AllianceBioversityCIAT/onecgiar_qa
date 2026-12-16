// @akili-spec assessment/step-1-assessment
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { errorBody, FIELD_ERRORS } from '../common/error-codes.js';

// Typed refusals of the assessment routes (FR-25, design 6). Like the loads
// errors they extend the Nest HTTP exceptions, so the global filter maps them
// to the error envelope, and every text comes from the catalog.
// `TIMELINES_NOT_FOUND` is reused (`TimelineNotFoundError`).

/** No such membership in this timeline, or it is outside the caller's rows. */
export class AssessmentNotFoundError extends NotFoundException {
  constructor() {
    super(errorBody('ASSESSMENT_NOT_FOUND'));
  }
}

/** The caller has no writer row for this result (an admin, for example). */
export class AssessmentReadOnlyError extends ForbiddenException {
  constructor() {
    super(errorBody('ASSESSMENT_READ_ONLY'));
  }
}

/** The role's step is not open now. */
export class AssessmentStepClosedError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_STEP_CLOSED'));
  }
}

/**
 * changes/lead-not-implemented-highlight (DD-6, W-4): the Lead's end would send
 * the result straight to the PPU, and the timeline has no PPU step (removed
 * after the decision was made). Nothing is written.
 */
export class AssessmentPpuStepMissingError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_PPU_STEP_MISSING'));
  }
}

/** The assessment already ended; its status is no longer pending. */
export class AssessmentFinishedError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_FINISHED'));
  }
}

/**
 * A write kept finding another pinned configuration version under the lock than
 * the one it judged by, even after its one retry: 503 `SERVICE_UNAVAILABLE`,
 * retryable, nothing committed. The pin is set once, on the row's creation, so
 * a second mismatch means the row changed under the request twice; the step is
 * not closed and the assessment not ended, so no 409 of this module fits. The
 * cause is the mismatch itself, never part of the answer.
 */
export class AssessmentBusyError extends ServiceUnavailableException {
  constructor(cause?: unknown) {
    super(errorBody('SERVICE_UNAVAILABLE'), { cause });
  }
}

/** The timeline resolves to no field configuration for the result's type. */
export class AssessmentNoFieldConfigError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_NO_FIELD_CONFIG'));
  }
}

/**
 * Finish refused: grey core fields without a non-withdrawn comment. `fields`
 * are the uncommented core keys, carried for the 409 response details (design 6,
 * FR-15): the global filter forwards them as `error.fields`.
 */
export class AssessmentCoreUncommentedError extends ConflictException {
  constructor(readonly fields: string[]) {
    super({ ...errorBody('ASSESSMENT_CORE_UNCOMMENTED'), fields });
  }
}

/**
 * An Admin finish after the step-1 close with no live comment and Assessed
 * fields still grey and uncommented (FR-10, design 7.1). `fields` are those
 * keys, forwarded by the global filter as `error.fields`; nothing is written.
 */
export class AssessmentFieldsUnreviewedError extends ConflictException {
  constructor(readonly fields: string[]) {
    super({ ...errorBody('ASSESSMENT_FIELDS_UNREVIEWED'), fields });
  }
}

/**
 * "Release as is" on a result that is not "not finished in round 1", whose
 * round-1 membership has ended (carried into round 2), or whose assessment is
 * no longer pending (FR-10, design 7.5, judgment S-6).
 */
export class AssessmentNotUnfinishedError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_NOT_UNFINISHED'));
  }
}

/** The step-1 reopen was refused for a business reason (changes/reopen-step-one FR-1); each code names which one. */
export class ReopenNotClosedError extends ConflictException {
  constructor() {
    super(errorBody('REOPEN_NOT_CLOSED'));
  }
}

export class ReopenStepTwoStartedError extends ConflictException {
  constructor() {
    super(errorBody('REOPEN_STEP_TWO_STARTED'));
  }
}

export class ReopenProgramsRespondedError extends ConflictException {
  constructor() {
    super(errorBody('REOPEN_PROGRAMS_RESPONDED'));
  }
}

export class ReopenRoundTwoStartedError extends ConflictException {
  constructor() {
    super(errorBody('REOPEN_ROUND_TWO_STARTED'));
  }
}

/** An Admin-only action asked by someone who is not an ADMIN (FR-9, NFR-7): checked in the service, whatever the route guard did. */
export class AssessmentAdminOnlyError extends ForbiddenException {
  constructor() {
    super(errorBody('AUTH_PERMISSION_DENIED'));
  }
}

/**
 * The quick comments of a role are for the users who hold a live grant of that
 * role (FR-12), or a QA Admin (admin/acts-as-reviewer): any other caller is refused.
 */
export class AssessmentQuickCommentsForbiddenError extends ForbiddenException {
  constructor() {
    super(errorBody('AUTH_PERMISSION_DENIED'));
  }
}

/** Edit or delete of a quick comment that is not there (never saved, or deleted meanwhile). */
export class AssessmentQuickCommentNotFoundError extends NotFoundException {
  constructor() {
    super(errorBody('ASSESSMENT_QUICK_COMMENT_NOT_FOUND'));
  }
}

/** Edit or delete of a quick comment another user saved: each user changes only their own. */
export class AssessmentQuickCommentNotOwnerError extends ForbiddenException {
  constructor() {
    super(errorBody('ASSESSMENT_QUICK_COMMENT_NOT_OWNER'));
  }
}

/** Edit or delete of a fixed text of the old platform (negative id): it lives in code, not in a row. */
export class AssessmentQuickCommentFixedError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_QUICK_COMMENT_FIXED'));
  }
}

/** An edit would make the text equal to another entry of the role (saved, or a fixed text). */
export class AssessmentQuickCommentDuplicateError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_QUICK_COMMENT_DUPLICATE'));
  }
}

/** Withdraw refused: the caller did not write the comment. */
export class AssessmentNotCommentAuthorError extends ForbiddenException {
  constructor() {
    super(errorBody('ASSESSMENT_NOT_COMMENT_AUTHOR'));
  }
}

/** Withdraw refused: the comment is no longer open. */
export class AssessmentCommentNotOpenError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_COMMENT_NOT_OPEN'));
  }
}

/**
 * A comment names a field that is not Assessed in the pinned configuration:
 * View only, Hidden or unknown (FR-11 *Comment on a non-assessed field*). A 400
 * `VALIDATION_FAILED` on `fieldKey`, the property; the key the caller sent is
 * not echoed back.
 */
export class AssessmentCommentFieldInvalidError extends BadRequestException {
  constructor() {
    super({
      ...errorBody('VALIDATION_FAILED'),
      fields: [
        { field: 'fieldKey', code: 'INVALID', message: FIELD_ERRORS.INVALID() },
      ],
    });
  }
}

/**
 * A validation request names a field that is not Assessed in the pinned
 * configuration: View only, Hidden or unknown (FR-10 *Check all skips other
 * fields*). A 400 `VALIDATION_FAILED` whose `fields` name each wrong key as the
 * client sent it, in the order sent.
 */
export class AssessmentFieldKeysInvalidError extends BadRequestException {
  constructor(readonly fieldKeys: readonly string[]) {
    super({
      ...errorBody('VALIDATION_FAILED'),
      fields: fieldKeys.map((field) => ({
        field,
        code: 'INVALID',
        message: FIELD_ERRORS.INVALID(),
      })),
    });
  }
}

/**
 * Round 2 (FR-3): a validation or a comment names an Assessed field that is not
 * core in the pinned configuration. It is context only for the Lead. Nothing is
 * written.
 */
export class AssessmentFieldNotCoreError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_FIELD_NOT_CORE'));
  }
}

/**
 * Round 2: a field carrying an `escalate` decision cannot be validated, and an
 * agree cannot green a field another comment escalated. `fields` are the
 * escalated keys the request named, sorted; the global filter forwards them as `error.fields`.
 */
export class AssessmentFieldEscalatedError extends ConflictException {
  constructor(readonly fields: string[]) {
    super({ ...errorBody('ASSESSMENT_FIELD_ESCALATED'), fields });
  }
}

/**
 * Round 2: validating a core field whose round-1 comment has no Lead decision is refused
 * (HITL O-1). `fields` are the undecided core keys, sorted; the global filter forwards them as `error.fields`.
 */
export class AssessmentCoreCommentUndecidedError extends ConflictException {
  constructor(readonly fields: string[]) {
    super({ ...errorBody('ASSESSMENT_CORE_COMMENT_UNDECIDED'), fields });
  }
}

/** Round 2: the decision does not apply to this comment (declared here, thrown by the decision task). */
export class AssessmentDecisionInvalidError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_DECISION_INVALID'));
  }
}

/**
 * Round 2 finish refused: grey core fields with no `escalate` decision. `fields`
 * are the undecided core keys; the global filter forwards them as `error.fields`
 * (declared here, thrown by the finish task).
 */
export class AssessmentCoreUndecidedError extends ConflictException {
  constructor(readonly fields: string[]) {
    super({ ...errorBody('ASSESSMENT_CORE_UNDECIDED'), fields });
  }
}

/** Round 2: the comment is already deleted or is not one the Lead may delete (declared here, thrown by the delete task). */
export class AssessmentCommentNotDeletableError extends ConflictException {
  constructor() {
    super(errorBody('ASSESSMENT_COMMENT_NOT_DELETABLE'));
  }
}

// @akili-spec changes/move-ahead-early-step-two (MAS-R-2, design 6.2)

/** A move to step 2 was asked while step 1 is not in progress. */
export class EarlyStepNotAssessorsError extends ConflictException {
  constructor() {
    super(errorBody('EARLY_STEP_NOT_ASSESSORS'));
  }
}

/** The timeline has no programs step for a move to step 2 to enter. */
export class EarlyNoProgramsStepError extends ConflictException {
  constructor() {
    super(errorBody('EARLY_NO_PROGRAMS_STEP'));
  }
}
