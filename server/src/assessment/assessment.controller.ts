// @akili-spec assessment/step-1-assessment
// @akili-spec admin/acts-as-reviewer
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { ReadAccess } from '../auth/decorators/read-access.decorator.js';
import { RequirePermission } from '../auth/decorators/require-permission.decorator.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../common/api-response.js';
import { idempotencyHandleOf } from '../common/idempotency/idempotency.context.js';
import {
  IDEMPOTENCY_REPLAYED_HEADERS,
  withIdempotencyErrors,
} from '../common/idempotency/idempotency.openapi.js';
import { Idempotent } from '../common/idempotency/idempotent.decorator.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import { requestIdOf, type RequestWithId } from '../common/request-id.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { Permission, type RoleCode } from '../users/permissions.js';
import { ActingRole, ApiActingRole, asCaller } from './acting-role.js';
import {
  AssessmentService,
  type AssessmentSummary,
  type AssessmentViewResponse,
  type DecisionResult,
  type DeletedViewComment,
  type ValidationSummary,
} from './assessment.service.js';
import type { ViewComment } from './assessment-view.js';
import {
  AssessmentParams,
  AssessmentViewQuery,
  CommentParams,
  DecisionParams,
} from './dto/assessment-params.js';
import { CreateCommentBody } from './dto/create-comment.body.js';
import { DecideCommentBody } from './dto/decide-comment.body.js';
import { SetFurtherAssessmentBody } from './dto/set-further-assessment.body.js';
import { ValidateAssessmentBody } from './dto/validate-assessment.body.js';
import {
  AssessmentCommentModel,
  AssessmentDeletedCommentModel,
  AssessmentSummaryModel,
  AssessmentViewModel,
  DecisionResultModel,
  ValidationSummaryModel,
} from './models/assessment.model.js';

/**
 * The assessment routes (design 6). A thin HTTP layer over `AssessmentService`,
 * which owns the scope, the 404 that tells nothing, the 409 / 503 of an
 * unreadable structure, and the removal of Hidden fields (FR-9): nothing is
 * filtered here.
 */
@ApiTags('assessment')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@ReadAccess()
@Controller()
export class AssessmentController {
  constructor(
    @Inject(AssessmentService) private readonly assessments: AssessmentService,
  ) {}

  @ApiActingRole()
  @ApiOperation({
    summary: 'Open the assessment view of a result',
    description:
      'The header, the sections and fields in the order of the cycle catalog (only those that apply to the result type and are not Hidden), each with its value, labels, configuration, validation and comments; the snapshot keys the catalog lacks under `other`; and whether the caller may write and why not. A result outside the caller scope is the same 404 as a code that does not exist. Without `round` the caller reads the latest round in its scope; with it, an ADMIN reads that round and a reviewer reads it when its scope holds it (else the latest, as without it). A read never creates the assessment.',
  })
  @ApiOkEnvelope(AssessmentViewModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: ['ASSESSMENT_NO_FIELD_CONFIG'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:timelineId/results/:resultCode/assessment')
  open(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Param() params: AssessmentParams,
    @Query() query: AssessmentViewQuery,
  ): Promise<AssessmentViewResponse> {
    return this.assessments.open(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      query.round,
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Set Assessed fields green or grey, or check all',
    description:
      'Send `validated` and exactly one of `fieldKeys` (1 to 200 Assessed fields of the pinned configuration) and `all: true` (every Assessed field). Setting a field to the state it already has succeeds and changes nothing. Only the fields that change are written, with one audit row. A View only, Hidden or unknown key is a 400 naming it. The assessment row is created at the first write. A write that leaves every core field green ends the assessment as `quality_assessed` in the same transaction, with the caller as "Assessed by" (an assessment with no core field never ends this way). Refused with 409 once the step is not open or the assessment ended. In round 2 only Assessed core fields take a write: a non-core key is 409 `ASSESSMENT_FIELD_NOT_CORE` (nothing written) and `all: true` acts on the core fields only; the answer also carries `effectiveValidated` for every core field (carried greens included). Round 2, `validated: true` only: a core field with a live round-1 comment (`disagreed`, `open` or `clarification_requested`) that has no Lead decision is 409 `ASSESSMENT_CORE_COMMENT_UNDECIDED` whose `error.fields` are those keys, sorted (the whole request is refused, nothing written; an escalated field is still 409 `ASSESSMENT_FIELD_ESCALATED` first, whose `error.fields` are the escalated keys the request named, sorted). Un-validating is never refused.',
  })
  @ApiOkEnvelope(ValidationSummaryModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['ASSESSMENT_READ_ONLY'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_STEP_CLOSED',
      'ASSESSMENT_FINISHED',
      'ASSESSMENT_NO_FIELD_CONFIG',
      'ASSESSMENT_FIELD_NOT_CORE',
      'ASSESSMENT_CORE_COMMENT_UNDECIDED',
    ],
    413: ['PAYLOAD_TOO_LARGE'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Put('timelines/:timelineId/results/:resultCode/assessment/validations')
  validate(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: AssessmentParams,
    @Body() body: ValidateAssessmentBody,
  ): Promise<ValidationSummary> {
    return this.assessments.validate(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      {
        validated: body.validated,
        ...(body.fieldKeys === undefined ? {} : { fieldKeys: body.fieldKeys }),
        ...(body.all === undefined ? {} : { all: true }),
      },
      requestIdOf(request),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Comment on an Assessed field',
    description:
      'Adds a comment of 1 to 2,000 characters (trimmed) to an Assessed field of the pinned configuration. The comment copies the field value, and its labels when the snapshot had them, from the snapshot of the membership it is written on, so it keeps what its author saw; a value over 64 KiB is stored cut, with `valueTruncated`. The assessment row is created at the first write. Refused with 409 once the step is not open or the assessment ended. Safe to retry with the same `Idempotency-Key`. One audit row per comment.',
  })
  @ApiOkEnvelope(AssessmentCommentModel, {
    status: 201,
    headers: IDEMPOTENCY_REPLAYED_HEADERS,
  })
  @ApiErrorResponses(
    withIdempotencyErrors({
      400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
      401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
      403: ['ASSESSMENT_READ_ONLY'],
      404: ['ASSESSMENT_NOT_FOUND'],
      409: [
        'ASSESSMENT_STEP_CLOSED',
        'ASSESSMENT_FINISHED',
        'ASSESSMENT_NO_FIELD_CONFIG',
        'ASSESSMENT_FIELD_NOT_CORE',
      ],
      413: ['PAYLOAD_TOO_LARGE'],
      503: ['SERVICE_UNAVAILABLE'],
    }),
  )
  @Idempotent()
  @Post('timelines/:timelineId/results/:resultCode/assessment/comments')
  comment(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: AssessmentParams,
    @Body() body: CreateCommentBody,
  ): Promise<ViewComment> {
    return this.assessments.comment(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      { fieldKey: body.fieldKey, body: body.body },
      requestIdOf(request),
      idempotencyHandleOf(request),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Decide a round-1 comment (Lead Assessor, round 2)',
    description:
      'Sets `agree_program` or `escalate` on a round-1 core comment of this result that is `disagreed`, `open` or `clarification_requested`, with a comment of 1 to 2,000 characters (trimmed). A second call replaces the decision. `agree_program` is always stored and turns the field green in the same transaction, unless another live round-1 comment on that field is still undecided (the field stays grey until the last one is decided); when that leaves every core field green the review ends `quality_assessed` with one `qaed` release. `escalate` keeps the field grey, and validating it is 409 `ASSESSMENT_FIELD_ESCALATED`; so is an agree on a field another comment of it escalated. Its `error.fields` are the escalated field keys, sorted. A comment that cannot be decided is 409 `ASSESSMENT_DECISION_INVALID`; a comment of another result is the same 404 as a missing one. The comment states change when the review ends. Refused with 409 once the step is not open or the assessment ended. One audit row.',
  })
  @ApiOkEnvelope(DecisionResultModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['ASSESSMENT_READ_ONLY'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_DECISION_INVALID',
      'ASSESSMENT_FIELD_ESCALATED',
      'ASSESSMENT_STEP_CLOSED',
      'ASSESSMENT_FINISHED',
      'ASSESSMENT_NO_FIELD_CONFIG',
    ],
    413: ['PAYLOAD_TOO_LARGE'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Put(
    'timelines/:timelineId/results/:resultCode/assessment/decisions/:commentId',
  )
  decide(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: DecisionParams,
    @Body() body: DecideCommentBody,
  ): Promise<DecisionResult> {
    return this.assessments.decide(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      params.commentId,
      { decision: body.decision, body: body.body ?? null },
      requestIdOf(request),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Clear a decision (Lead Assessor, round 2)',
    description:
      'Removes the decision the Lead set on a round-1 comment, until the review ends. Clearing an `agree_program` turns its field back to grey. Clearing where there is no decision succeeds and changes nothing. A comment of another result is the same 404 as a missing one. Refused with 409 once the step is not open or the assessment ended. One audit row when a decision was removed.',
  })
  @ApiOkEnvelope(DecisionResultModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['ASSESSMENT_READ_ONLY'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_STEP_CLOSED',
      'ASSESSMENT_FINISHED',
      'ASSESSMENT_NO_FIELD_CONFIG',
    ],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Delete(
    'timelines/:timelineId/results/:resultCode/assessment/decisions/:commentId',
  )
  clearDecision(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: DecisionParams,
  ): Promise<DecisionResult> {
    return this.assessments.clearDecision(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      params.commentId,
      requestIdOf(request),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Finish the assessment',
    description:
      'Ends a pending assessment with the caller as "Assessed by". With no grey core field (or no core field at all) it becomes `quality_assessed`; if every grey core field carries a non-withdrawn comment it becomes `returned`; otherwise it is a 409 `ASSESSMENT_CORE_UNCOMMENTED` whose `error.fields` are the core field keys still to validate or comment on. The end queues one release to Reporting and makes every non-withdrawn comment visible to the program. Round 2 (Lead Assessor) never returns: an effectively grey core field needs a live `escalate` decision, else 409 `ASSESSMENT_CORE_UNDECIDED` whose `error.fields` name the undecided core fields (nothing is written); with at least one grey core field the assessment ends `escalated` (Pending for TPB review), applies the Lead decisions to the comment states, queues no release and makes nothing visible to the program; with none it ends `quality_assessed` as in round 1. Of several concurrent finishes exactly one succeeds and the others get 409 `ASSESSMENT_FINISHED`. One audit row.',
  })
  @ApiOkEnvelope(ValidationSummaryModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['ASSESSMENT_READ_ONLY'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_CORE_UNCOMMENTED',
      'ASSESSMENT_CORE_UNDECIDED',
      'ASSESSMENT_FINISHED',
      'ASSESSMENT_STEP_CLOSED',
      'ASSESSMENT_NO_FIELD_CONFIG',
    ],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @HttpCode(200)
  @Post('timelines/:timelineId/results/:resultCode/assessment/finish')
  finish(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: AssessmentParams,
  ): Promise<ValidationSummary> {
    return this.assessments.finish(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      requestIdOf(request),
    );
  }

  // @akili-spec changes/round-one-second-assessment (FR-1; design 6 row 1)
  @ApiActingRole()
  @ApiOperation({
    summary: 'Mark or unmark the result for a further assessment',
    description:
      'Sets `value` as the "Further assessment" flag of a round-1 assessment that is pending and has no first end, for a reviewer with write rights (an ADMIN needs an acting role). The flag decides what the first end does: on a marked result it records the first reviewer and the outcome and leaves the result Pending for a second reviewer. Sending the value the flag already has succeeds and changes nothing (no audit row). Every applied change writes one audit row (`flag_set` or `flag_clear`). Refused: 403 `ASSESSMENT_READ_ONLY` for an ADMIN with no acting role (and a TPB or PPU on a round-2 membership); 404 `ASSESSMENT_NOT_FOUND` for a caller with no reviewer row on a round-1 result (a PROGRAM, TPB or PPU user), the same answer as a result that does not exist; 409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY` on a round-2 membership; 409 `ASSESSMENT_STEP_CLOSED` when step 1 is not open; 409 `ASSESSMENT_FINISHED` once the assessment or the membership ended; 409 `ASSESSMENT_FLAG_LOCKED` once a first end is recorded (checked before the first-end reviewer check, so every non-admin caller gets it). Safe to retry with the same `Idempotency-Key`.',
  })
  @ApiOkEnvelope(AssessmentSummaryModel, {
    headers: IDEMPOTENCY_REPLAYED_HEADERS,
  })
  @ApiErrorResponses(
    withIdempotencyErrors({
      400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
      401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
      403: ['ASSESSMENT_READ_ONLY'],
      404: ['ASSESSMENT_NOT_FOUND'],
      409: [
        'ASSESSMENT_STEP_CLOSED',
        'ASSESSMENT_FINISHED',
        'ASSESSMENT_NO_FIELD_CONFIG',
        'ASSESSMENT_FLAG_ROUND_ONE_ONLY',
        'ASSESSMENT_FLAG_LOCKED',
      ],
      413: ['PAYLOAD_TOO_LARGE'],
      503: ['SERVICE_UNAVAILABLE'],
    }),
  )
  @Idempotent()
  @Put(
    'timelines/:timelineId/results/:resultCode/assessment/further-assessment',
  )
  setFurtherAssessment(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: AssessmentParams,
    @Body() body: SetFurtherAssessmentBody,
  ): Promise<AssessmentSummary> {
    return this.assessments.setFlag(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      body.value,
      requestIdOf(request),
    );
  }

  // @akili-spec changes/round-one-second-assessment (FR-4, FR-5; design 6 row 2, DD-7)
  @ApiActingRole()
  @ApiOperation({
    summary: 'Validate the first assessment (second reviewer)',
    description:
      'The second reviewer ends a first-ended round-1 assessment as it stands, as the final end, with no edit and no comment needed. The outcome follows the current state by the Finish rules: no comment and no grey core field is `quality_assessed` (one `qaed` release); any comment, with every grey core field commented, is `returned` (one `not_qaed` release); an uncommented grey core field is 409 `ASSESSMENT_CORE_UNCOMMENTED` whose `error.fields` are the core field keys still to validate or comment on. The answer names the final reviewer in `assessedBy` and the first reviewer in `firstAssessedBy`. Comments of both reviewers become visible to the program. Refused: 403 `ASSESSMENT_READ_ONLY` for an ADMIN with no acting role (and a TPB or PPU on a round-2 membership); 404 `ASSESSMENT_NOT_FOUND` for a caller with no reviewer row on the result (a PROGRAM, TPB or PPU user on round 1); 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED` for the first-end reviewer; 409 `ASSESSMENT_NO_FIRST_END` before a first end (and on a round-2 membership); 409 `ASSESSMENT_STEP_CLOSED`; 409 `ASSESSMENT_FINISHED`. One `validate_first` audit row and the end audit row. Safe to retry with the same `Idempotency-Key`.',
  })
  @ApiOkEnvelope(AssessmentSummaryModel, {
    headers: IDEMPOTENCY_REPLAYED_HEADERS,
  })
  @ApiErrorResponses(
    withIdempotencyErrors({
      400: ['VALIDATION_FAILED'],
      401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
      403: ['ASSESSMENT_READ_ONLY'],
      404: ['ASSESSMENT_NOT_FOUND'],
      409: [
        'ASSESSMENT_STEP_CLOSED',
        'ASSESSMENT_FINISHED',
        'ASSESSMENT_NO_FIELD_CONFIG',
        'ASSESSMENT_NO_FIRST_END',
        'ASSESSMENT_SECOND_REVIEWER_REQUIRED',
        'ASSESSMENT_CORE_UNCOMMENTED',
      ],
      503: ['SERVICE_UNAVAILABLE'],
    }),
  )
  @Idempotent()
  @HttpCode(200)
  @Post('timelines/:timelineId/results/:resultCode/assessment/validate-first')
  validateFirst(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: AssessmentParams,
  ): Promise<AssessmentSummary> {
    return this.assessments.validateFirst(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      requestIdOf(request),
    );
  }

  // @akili-spec changes/round-one-second-assessment (FR-7; design 6 row 3, DD-6)
  @RequirePermission(Permission.ADMIN_ACCESS)
  @ApiOperation({
    summary: 'Release a first-ended result with one assessment (Admin)',
    description:
      'An Admin releases a round-1 result that has a first end and no final end, with one assessment: nobody did the second check. It needs the ADMIN role and no acting role, and works when step 1 is closed. The flag is cleared and the first end becomes the final end with the outcome the end rules give on the current state, as for Validate first assessment: the assessment locks, its comments become visible to the program and one release is queued. The answer and the assessment name the first-end reviewer in `assessedBy`; the audit rows (`flag_clear` and the end row) name the Admin. A membership that left QA is refused, except one ended by the timeline closing while the assessment waited for the second check, which is released. Refused: 403 `AUTH_PERMISSION_DENIED` for a caller who is not an Admin; 404 `ASSESSMENT_NOT_FOUND`; 409 `ASSESSMENT_FINISHED` when the assessment or the membership ended; 409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY` on a round-2 membership; 409 `ASSESSMENT_NO_FIRST_END` before a first end; 409 `ASSESSMENT_CORE_UNCOMMENTED` whose `error.fields` are the core field keys still to validate or comment on (the Admin cannot edit, so the result stays as it is). Safe to retry with the same `Idempotency-Key`.',
  })
  @ApiOkEnvelope(AssessmentSummaryModel, {
    headers: IDEMPOTENCY_REPLAYED_HEADERS,
  })
  @ApiErrorResponses(
    withIdempotencyErrors({
      400: ['VALIDATION_FAILED'],
      401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
      403: ['AUTH_PERMISSION_DENIED'],
      404: ['ASSESSMENT_NOT_FOUND'],
      409: [
        'ASSESSMENT_FINISHED',
        'ASSESSMENT_NO_FIELD_CONFIG',
        'ASSESSMENT_FLAG_ROUND_ONE_ONLY',
        'ASSESSMENT_NO_FIRST_END',
        'ASSESSMENT_CORE_UNCOMMENTED',
      ],
      503: ['SERVICE_UNAVAILABLE'],
    }),
  )
  @Idempotent()
  @HttpCode(200)
  @Post('timelines/:timelineId/results/:resultCode/assessment/release-single')
  releaseSingle(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() params: AssessmentParams,
  ): Promise<AssessmentSummary> {
    // The Admin acts as no role here: an `X-Acting-Role` header is ignored.
    return this.assessments.releaseSingle(
      asCaller(user, undefined),
      params.timelineId,
      params.resultCode,
      requestIdOf(request),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Withdraw your own comment',
    description:
      'The author withdraws a comment while it is still open (the program has not answered) and step 1 or step 2 of the timeline is open. A withdrawn comment leaves the counts and the program view and stays in the audit and the comment events. Allowed after a round-1 assessment ended; a round-2 comment is frozen by the end (409 `ASSESSMENT_FINISHED`). A comment of someone else is a 403; a comment that does not exist or is outside the caller scope is the same 404.',
  })
  @ApiOkEnvelope(AssessmentCommentModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['ASSESSMENT_NOT_COMMENT_AUTHOR'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_COMMENT_NOT_OPEN',
      'ASSESSMENT_STEP_CLOSED',
      'ASSESSMENT_FINISHED',
    ],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @HttpCode(200)
  @Post('assessment-comments/:commentId/withdraw')
  withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: CommentParams,
  ): Promise<ViewComment> {
    return this.assessments.withdraw(
      asCaller(user, actingRole),
      params.commentId,
      requestIdOf(request),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: "Delete another reviewer's comment (Lead Assessor)",
    description:
      "The Lead soft-deletes a comment of another reviewer while step 3 is in progress: a round-1 comment of this result, or another Lead's round-2 comment on this assessment. On a round-1 result the Lead of its type (or an Admin acting as ASSESSOR) deletes another assessor's comment while step 1 is in progress and the round-1 assessment is pending (409 `ASSESSMENT_FINISHED` when the assessment is not pending or the review ended, 409 `ASSESSMENT_STEP_CLOSED` when step 1 is not in progress; the comment history names LEAD_ASSESSOR, or ASSESSOR for an acting Admin); a caller who does not lead the type, such as a plain Assessor, gets the 404. The row stays; the answer carries `deletedAt` and `deletedBy`, the comment history shows who and when, and a decision the Lead set on the comment is dropped with it. The comment leaves the thread, the counts, the end rules and the program view. Refused with 409 `ASSESSMENT_COMMENT_NOT_DELETABLE`: the Lead's own comment (it withdraws it), a comment already deleted or withdrawn, a comment the program already answered. 409 `ASSESSMENT_FINISHED` once the Lead review ended; 409 `ASSESSMENT_STEP_CLOSED` when step 3 is not open. A comment that does not exist, a result outside the Lead's result types and a caller who is not a Lead are the same 404.",
  })
  @ApiOkEnvelope(AssessmentDeletedCommentModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['ASSESSMENT_READ_ONLY'],
    404: ['ASSESSMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_COMMENT_NOT_DELETABLE',
      'ASSESSMENT_STEP_CLOSED',
      'ASSESSMENT_FINISHED',
    ],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @HttpCode(200)
  @Post('assessment-comments/:commentId/delete')
  deleteComment(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Req() request: RequestWithId,
    @Param() params: CommentParams,
  ): Promise<DeletedViewComment> {
    return this.assessments.deleteComment(
      asCaller(user, actingRole),
      params.commentId,
      requestIdOf(request),
    );
  }
}
