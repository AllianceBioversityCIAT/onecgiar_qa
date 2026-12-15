// @akili-spec assessment/step-1-assessment
import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
  type ApiPropertyOptions,
} from '@nestjs/swagger';
import { commentStates } from '../../database/drizzle/schema/assessment-comments.js';
import {
  MovedToStepTwoModel,
  SpClarificationModel,
  SpResponseModel,
} from '../sp-view/models/sp-view.model.js';
import { QA_STATUSES, type QaStatus } from '../qa-status.js';
import {
  WorklistAssessedByModel,
  WorklistProgramModel,
  WorklistResultTypeModel,
} from './worklist.model.js';

/** OpenAPI models of the assessment view (design 6, FR-8, FR-9). The service's view is what they describe. */

/** Any JSON value, as the snapshot holds it: no `type`, so the schema says "anything" (3.0 has no type list). */
const anyValue = (description: string, required = true): ApiPropertyOptions =>
  ({
    nullable: true,
    required,
    description,
    oneOf: [
      { type: 'string' },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'array', items: {} },
      { type: 'object', additionalProperties: true },
    ],
  }) as unknown as ApiPropertyOptions;

export class AssessmentTimelineModel {
  @ApiProperty({ type: Number, example: 4 })
  id!: number;

  @ApiProperty({ type: String, example: 'Official' })
  name!: string;
}

export class AssessmentStepModel {
  @ApiProperty({ type: Number, example: 1 })
  position!: number;

  @ApiProperty({ type: String, example: 'Step 1' })
  name!: string;
}

export class AssessmentHeaderModel {
  @ApiProperty({ type: Number, example: 4021 })
  resultCode!: number;

  @ApiProperty({ type: String, nullable: true })
  title!: string | null;

  @ApiProperty({ type: WorklistProgramModel })
  program!: WorklistProgramModel;

  @ApiProperty({ type: WorklistResultTypeModel })
  resultType!: WorklistResultTypeModel;

  @ApiProperty({ type: AssessmentTimelineModel })
  timeline!: AssessmentTimelineModel;

  @ApiProperty({
    type: AssessmentStepModel,
    nullable: true,
    description: 'The step of the caller role; null when the timeline has none',
  })
  step!: AssessmentStepModel | null;

  @ApiProperty({ type: String, enum: QA_STATUSES, nullable: true })
  status!: QaStatus | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU'],
    example: 'TPB',
    description:
      'The reviewer role this view was built for (DD-T11). With `X-Acting-Role`, that role when it fits the round. Otherwise the caller role whose step the result is at, among the roles the caller holds: `pending` → `LEAD_ASSESSOR`, `pending_tpb_review` → `TPB`, `pending_ppu` / `unresolved` → `PPU`; a result that ended reads the role of the step that ended it. `null` for ADMIN without `X-Acting-Role`. `assessment`, `writable`, `decidable` and `choices` follow it',
  })
  reviewerRole!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'https://reporting.example.org/result/4021/general-information',
    description:
      'The "Open in Reporting" address of the result: the configured template (`SP_REPORTING_RESULT_URL`, or `SP_REPORTING_IPSR_RESULT_URL` for an Innovation Package) with `{resultCode}` replaced, the same address as the Science Program view. `null` when no template applies',
  })
  reportingUrl!: string | null;

  @ApiProperty({
    type: Boolean,
    example: false,
    description:
      "The caller may delete another reviewer's comment on this view (`POST /assessment-comments/:id/delete`): the view is writable, the membership has not ended, and the caller leads the result type in round 1 (or is an Admin acting as `ASSESSOR`) or is the Lead in round 2. It never inspects a comment: a comment the route refuses (own, deleted, withdrawn, answered) stays a 409",
  })
  canDeleteComments!: boolean;
}

export class AssessmentCommentAuthorModel {
  @ApiProperty({ type: Number, example: 7 })
  id!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Ana',
    description: 'Authors are shown by nickname only',
  })
  nickname!: string | null;

  @ApiPropertyOptional({
    type: Boolean,
    enum: [true],
    description:
      'Present (true) only when a QA Admin wrote it acting as a reviewer role (`X-Acting-Role`); absent otherwise. Reviewers and admins see it; the program view never carries an author',
  })
  admin?: true;
}

export class AssessmentCommentValueCopyModel {
  @ApiProperty(
    anyValue('The field value as the snapshot held it at writing (DD-8)'),
  )
  value!: unknown;

  @ApiProperty(
    anyValue(
      'Its labels when the snapshot had them; ids are shown otherwise',
      false,
    ),
  )
  labels?: unknown;
}

export class AssessmentCommentModel {
  @ApiProperty({ type: Number, example: 12 })
  id!: number;

  @ApiProperty({ type: String, example: 'general.title' })
  fieldKey!: string;

  @ApiProperty({ type: AssessmentCommentAuthorModel })
  author!: AssessmentCommentAuthorModel;

  @ApiProperty({ type: String })
  body!: string;

  @ApiProperty({ type: String, enum: commentStates, example: 'open' })
  state!: string;

  @ApiProperty({ type: Number, example: 1 })
  stepPosition!: number;

  @ApiProperty({ type: Number, example: 1 })
  round!: number;

  @ApiProperty({ type: AssessmentCommentValueCopyModel })
  valueCopy!: AssessmentCommentValueCopyModel;

  @ApiProperty({ type: Boolean })
  valueTruncated!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  withdrawnAt!: string | null;
}

/** The delete route's answer: the comment with who deleted it and when (round-2 FR-10). */
export class AssessmentDeletedCommentModel extends AssessmentCommentModel {
  @ApiProperty({ type: String, format: 'date-time' })
  deletedAt!: string;

  @ApiProperty({ type: Number, example: 20 })
  deletedBy!: number;
}

export class AssessmentThreadDecisionModel {
  @ApiProperty({
    type: String,
    example: 'escalate',
    description:
      "A decision: the Lead's `agree_program` / `escalate`, the TPB's `tpb_agree_program` / `tpb_agree_assessor` (P2-3916), or the PPU's `ppu_done` (P2-3917)",
  })
  decision!: string;

  @ApiProperty({ type: String, nullable: true })
  body!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  decidedAt!: string;
}

/** A round-1 comment as the Lead reads it (round-2 FR-4). Never an email: the responder is named. */
export class AssessmentThreadItemModel {
  @ApiProperty({ type: Number, example: 12 })
  commentId!: number;

  @ApiProperty({ type: AssessmentCommentAuthorModel })
  author!: AssessmentCommentAuthorModel;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String })
  body!: string;

  @ApiProperty({
    type: AssessmentCommentValueCopyModel,
    description:
      "The field value when the comment was written; the current value is the field's own `value`",
  })
  valueCopy!: AssessmentCommentValueCopyModel;

  @ApiProperty({ type: Boolean })
  valueTruncated!: boolean;

  @ApiProperty({ type: String, enum: commentStates, example: 'disagreed' })
  state!: string;

  @ApiPropertyOptional({
    type: SpResponseModel,
    description:
      "The program's latest response; absent when the program has not responded",
  })
  response?: SpResponseModel;

  @ApiProperty({
    type: [SpClarificationModel],
    description: 'Every clarification request with its answer, oldest first',
  })
  clarifications!: SpClarificationModel[];

  @ApiPropertyOptional({
    type: AssessmentThreadDecisionModel,
    description:
      "The reading role's current decision (the Lead's, the TPB's for a TPB, the PPU's Done for a PPU); absent when none is set",
  })
  decision?: AssessmentThreadDecisionModel;

  @ApiPropertyOptional({
    type: Number,
    enum: [1, 2],
    description:
      "TPB and PPU views only (P2-3916, P2-3917): 1 for an assessor's round-1 comment, 2 for the Lead's own comment. Absent for the Lead",
  })
  round?: number;

  @ApiPropertyOptional({
    type: AssessmentThreadDecisionModel,
    description:
      "TPB and PPU views only: the Lead's decision on the comment and its reason (on an escalated comment, the Lead's escalation comment). Absent when the Lead set none",
  })
  leadDecision?: AssessmentThreadDecisionModel;

  @ApiPropertyOptional({
    type: AssessmentThreadDecisionModel,
    description:
      "PPU view only (P2-3917): the TPB's decision on the comment and its justification. Absent when the TPB set none",
  })
  tpbDecision?: AssessmentThreadDecisionModel;

  @ApiProperty({
    type: Boolean,
    description:
      'The caller may decide this comment now (`choices` is not empty). It already folds in the end of the review and a read-only view: false once the review ended or the view is not writable, so a client gates decision controls on this flag alone',
  })
  decidable!: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The comment must be decided before the Lead can finish: it is in `disagreed`, `open` or `clarification_requested` AND decidable for the caller. False for an accepted comment (`accepted`, `accepted_with_comment`: escalating it is optional), for a comment that is not decidable, and always for a TPB, a PPU and an ADMIN without `X-Acting-Role`',
  })
  decisionRequired!: boolean;

  @ApiProperty({
    type: [String],
    enum: [
      'agree_program',
      'escalate',
      'tpb_agree_program',
      'tpb_agree_assessor',
      'ppu_done',
    ],
    description:
      'The decisions the caller may set; empty for ADMIN, for a comment that is not decidable and always once the review ended (`decision` is kept). Lead: `agree_program` / `escalate` on a `disagreed`, `open` or `clarification_requested` comment (`agree_program` is left out while another live comment on the same field carries an `escalate`); `escalate` only on an accepted core comment (`accepted`, `accepted_with_comment`). TPB, on an escalated comment: `tpb_agree_program` / `tpb_agree_assessor`. PPU, on a case: `ppu_done`',
  })
  choices!: string[];
}

/** P2-3917 AC6: when a field's Reporting value was first seen changed. */
export class AssessmentReportingChangeModel {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'The first time the PPU view saw the Reporting value differ from the value the Lead and the TPB judged (the round-2 snapshot)',
  })
  detectedAt!: string;

  @ApiProperty({
    required: false,
    description:
      "The field's current Reporting value, raw (the client formats it with the field's labels). Present only when this request read it from Reporting (the PPU, on a pending result); absent otherwise",
  })
  value?: unknown;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: {
      type: 'object',
      additionalProperties: { type: 'string', nullable: true },
    },
    description:
      "The Reporting labels of the same read as `value`, as `{ control list: { id: label } }`, cut to the lists the field names (the field's own `labels` hold only what the snapshot had). Present only next to `value` and only when Reporting sent labels for those lists; the client merges them over the field's `labels` to format `value`",
  })
  labels?: Record<string, Record<string, string | null>>;
}

/** F-064: the value the previous load held for an updated round-2 field. */
export class AssessmentPreviousValueModel {
  @ApiProperty({
    description:
      "The raw value the previous membership's snapshot held (the snapshot `changed_fields` was computed against); `null` when that snapshot had no key for the field. The client formats it with `labels`",
    nullable: true,
  })
  value!: unknown;

  @ApiProperty({
    type: 'object',
    nullable: true,
    additionalProperties: {
      type: 'object',
      additionalProperties: { type: 'string', nullable: true },
    },
    description:
      "The labels of that earlier snapshot, as `{ control list: { id: label } }`, cut to the lists the field names; `null` when it has none. The client merges them over the field's `labels`",
  })
  labels!: Record<string, Record<string, string | null>> | null;

  @ApiProperty({
    type: Boolean,
    description: 'The earlier snapshot had no key for the field',
  })
  notApplicable!: boolean;
}

/** The Lead's own round-2 comment (round 2, Lead only): the comment plus the members of a `thread[]` item (T-16). */
export class AssessmentOwnCommentModel extends AssessmentCommentModel {
  @ApiProperty({
    type: AssessmentThreadDecisionModel,
    nullable: true,
    description:
      "The Lead's current decision on its own comment (`escalate`); `null` when none is set. Present only on the Lead's own round-2 comments, in round 2",
  })
  decision!: AssessmentThreadDecisionModel | null;

  @ApiProperty({
    type: Boolean,
    description:
      'The comment can take a decision from the caller: true while it is open and the review has not ended; false once withdrawn, after the review ends or when the view is not writable (whatever the comment state). Same rule as `thread[]` items: gate decision controls on this flag alone',
  })
  decidable!: boolean;

  @ApiProperty({
    type: [String],
    enum: ['agree_program', 'escalate'],
    description:
      "`['escalate']` while decidable (the Lead's own comment takes no `agree_program`); `[]` otherwise",
  })
  choices!: string[];
}

@ApiExtraModels(AssessmentCommentModel, AssessmentOwnCommentModel)
export class AssessmentFieldModel {
  @ApiProperty({ type: String, example: 'general.title' })
  key!: string;

  @ApiProperty({ type: String, example: 'Title' })
  label!: string;

  @ApiProperty({
    type: String,
    required: false,
    example: 'Provide a clear, informative name of the result.',
    description:
      "Reporting's help text for the field tooltip (catalog `description`); absent when the catalog row has none and on fields under `other`",
  })
  description?: string;

  @ApiProperty({
    type: String,
    example: 'text',
    description: 'The catalog type of the field; `unknown` under `other`',
  })
  type!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { actor_type: 'actor_types' },
    description:
      'Subfield key -> the control list in `labels` that names its option ids (e.g. `actor_type` -> `actor_types`); absent when no subfield names a list',
  })
  subfieldLists?: Record<string, string>;

  @ApiProperty({
    type: String,
    enum: ['view', 'assessed'],
    description:
      '`view`: value only. `assessed`: value, validation mark and comment action. A Hidden field is never returned, except the Theory of Change group, which is shown as `view`',
  })
  mode!: 'view' | 'assessed';

  @ApiProperty({
    type: Boolean,
    description: 'The "Core" tag; only on an `assessed` field',
  })
  core!: boolean;

  @ApiProperty(anyValue('The snapshot value; null when `notApplicable`'))
  value!: unknown;

  @ApiProperty({
    type: 'object',
    additionalProperties: {
      type: 'object',
      additionalProperties: { type: 'string', nullable: true },
    },
    nullable: true,
    example: { initiatives: { '3': 'SP03 Apple' } },
    description:
      'Display labels of the ids in `value`, as Reporting sends them: `{ control list: { id: label } }`, filtered to the lists the catalog field names. A null label is an id with no row. The whole object is null when the snapshot has none for this field, and the ids are shown then',
  })
  labels!: Record<string, Record<string, string | null>> | null;

  @ApiProperty({
    type: Boolean,
    description: 'The green mark; always false on a `view` field',
  })
  validated!: boolean;

  @ApiProperty({
    type: 'array',
    items: {
      anyOf: [
        { $ref: getSchemaPath(AssessmentCommentModel) },
        { $ref: getSchemaPath(AssessmentOwnCommentModel) },
      ],
    },
    description:
      "The field's comments. In round 2 the Lead's OWN round-2 comments also carry `decision` (`{ decision, body, decidedAt }` or `null`), `decidable` and `choices`, so a reload shows whether the Lead escalated them (T-16). Round 1, the Assessor view and every other comment: those keys are absent",
  })
  comments!: Array<AssessmentCommentModel | AssessmentOwnCommentModel>;

  @ApiProperty({
    type: Boolean,
    description: 'The catalog has the field and the snapshot has no key for it',
  })
  notApplicable!: boolean;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 7,
    description:
      'Only on the AI level fields (IRL, IUL): the PRMS level number (0-9) of the snapshot, or null when it has none (loaded before the number was captured). `value` is an option id, never the level',
  })
  reportedLevel?: number | null;

  // @akili-spec changes/review-evidence-per-entry
  @ApiPropertyOptional({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        resultId: { type: 'number', example: 101 },
        label: { type: 'string', nullable: true, example: 'P-101 - Seed kit' },
      },
      required: ['resultId', 'label'],
    },
    description:
      'Only on the complementary field (`ipsr_step_3.complementary_components`): the element behind each entry, aligned with `value` (same length and order). Absent when the pairing with the bundle field cannot be trusted',
  })
  entryElements?: Array<{ resultId: number; label: string | null }>;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'F-033: Reporting requires the field for this result (`required`, or a `required_when` that holds on the values; one the values cannot judge reads as true). The review page hides an empty field that is not required. Absent under `other`',
  })
  required?: boolean;

  @ApiPropertyOptional({
    type: AssessmentReportingChangeModel,
    description:
      'Round 2, once the result reached step 5 (P2-3917 AC6): present only when the field changed in the Reporting Tool after the round-2 load. Show "Changed in Reporting Tool on <detectedAt>"',
  })
  changedInReporting?: AssessmentReportingChangeModel;

  @ApiProperty({
    type: Boolean,
    description:
      "Round 2: the field's key is in the membership's `changed_fields`. Always false in round 1 and on a new round-2 membership",
  })
  updated!: boolean;

  @ApiPropertyOptional({
    type: AssessmentPreviousValueModel,
    description:
      'Round 2, only when `updated` is true: the value the previous load held (F-064). Absent otherwise, and when the earlier snapshot could not be read',
  })
  previous?: AssessmentPreviousValueModel;

  @ApiProperty({
    type: Boolean,
    description:
      'The field takes a write. Round 1: an Assessed field. Round 2: an Assessed core field, or every Assessed field when the Lead scope is `all` (a result not finished in round 1); every other field is read-only context',
  })
  actionable!: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Round 2: nobody reviewed the field in round 1 ("Not reviewed in round 1"), read from the keys kept at the round-1 end and never recomputed. Only an actionable field carries it, so with scope `core` only core fields do. Always false in round 1 and for a TPB or PPU reader',
  })
  notReviewedInRoundOne!: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Round 2: the stored validation, else the carried green. Equals `validated` in round 1 and on a field that is not actionable',
  })
  effectiveValidated!: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Round 2: the green is the round-1 one, carried because the Lead stored nothing. False in round 1',
  })
  carried!: boolean;

  @ApiProperty({
    type: [AssessmentThreadItemModel],
    description:
      'Round 2: the round-1 thread of a core field (comments neither withdrawn nor deleted). Always empty in round 1 and on a new round-2 membership',
  })
  thread!: AssessmentThreadItemModel[];
}

export class AssessmentSectionModel {
  @ApiProperty({
    type: String,
    example: 'general_information',
    description:
      'A catalog section key, or `theory_of_change` for the virtual section of the ToC group',
  })
  key!: string;

  @ApiProperty({ type: String, example: 'General information' })
  label!: string;

  @ApiProperty({ type: [AssessmentFieldModel] })
  fields!: AssessmentFieldModel[];
}

/** A round-1 sign-off (FR-2, FR-4): who finished, when, and who changed the assessment after. */
export class AssessmentSignoffModel extends WorklistAssessedByModel {
  @ApiProperty({ type: String, format: 'date-time' })
  signedAt!: string;

  @ApiProperty({
    type: [WorklistAssessedByModel],
    description:
      'The other reviewers who validated, checked all or commented on the assessment after this sign-off. A later write by the signer does not count, nor does a sign-off alone',
  })
  changedLaterBy!: WorklistAssessedByModel[];
}

export class AssessmentSummaryModel {
  @ApiProperty({
    type: String,
    enum: ['pending', 'quality_assessed', 'returned', 'escalated'],
    description:
      '`escalated`: a round-2 review that ended with at least one grey core field escalated (Pending for TPB review). Round 2 never ends `returned`; round 1 never ends `escalated`',
  })
  status!: 'pending' | 'quality_assessed' | 'returned' | 'escalated';

  @ApiProperty({
    type: [WorklistAssessedByModel],
    description:
      'Every reviewer of a round-1 assessment who validated a field, commented or signed off, in order of first action; a round-2 assessment lists its finisher. Empty when nobody has written',
  })
  assessedBy!: WorklistAssessedByModel[];

  @ApiPropertyOptional({
    type: [AssessmentSignoffModel],
    description:
      'Round 1 only: the reviewers who signed off, oldest sign-off first, each with the other reviewers who changed the assessment after it. Absent in round 2',
  })
  signoffs?: AssessmentSignoffModel[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  finishedAt!: string | null;
}

export class AssessmentValidationModel {
  @ApiProperty({ type: String, example: 'general.title' })
  fieldKey!: string;

  @ApiProperty({
    type: Boolean,
    description: 'true = green; false = set back to grey',
  })
  validated!: boolean;
}

/** The answer of `PUT …/assessment/validations`: the end state and every validation the assessment holds. */
export class ValidationSummaryModel extends AssessmentSummaryModel {
  @ApiProperty({
    type: [AssessmentValidationModel],
    description:
      'Every validation row of the assessment after the request, by field key. Empty when the assessment does not exist yet',
  })
  validations!: AssessmentValidationModel[];

  @ApiPropertyOptional({
    type: [AssessmentValidationModel],
    description:
      'Round 2 only: the effective state of every core field after the request, by field key (the stored mark, else the green carried from round 1). Absent in round 1',
  })
  effectiveValidated?: AssessmentValidationModel[];
}

/** The answer of `PUT` and `DELETE …/assessment/decisions/:commentId` (round-2 design 6). */
export class DecisionResultModel extends ValidationSummaryModel {
  @ApiProperty({
    type: AssessmentThreadDecisionModel,
    nullable: true,
    description:
      "The Lead's decision on the comment as stored; `null` after a clear",
  })
  decision!: AssessmentThreadDecisionModel | null;
}

export class AssessmentViewModel {
  @ApiProperty({ type: AssessmentHeaderModel })
  header!: AssessmentHeaderModel;

  @ApiProperty({
    type: Number,
    example: 2,
    description:
      "The membership's round: 1 for an assessor, 2 for a Lead Assessor; ADMIN reads the latest",
  })
  round!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4012,
    description:
      "The id of the membership this one replaced: set on a round-2 membership that follows the round-1 membership of the same result in this timeline (a re-submission or a carry), null on a round-1 membership or a new round-2 membership (even when the load compared it with a membership of another timeline of the cycle). The Admin's Round 1 / Round 2 switch is offered when it is set (read the earlier round with `?round=1`)",
  })
  previousMembershipId!: number | null;

  @ApiPropertyOptional({
    enum: ['core', 'all'],
    example: 'all',
    description:
      "Round 2: how far the Lead's review reaches. `all` when the result was not finished in round 1 (every Assessed field takes a validation and a comment), `core` otherwise (core fields only). Absent in round 1 and for a TPB or PPU reader, who stay core-only",
  })
  leadScope?: 'core' | 'all';

  @ApiPropertyOptional({
    type: MovedToStepTwoModel,
    description:
      'Present only when the result was moved to step 2 before it opened by date (when and by which move); absent otherwise',
  })
  movedToStepTwo?: MovedToStepTwoModel;

  @ApiProperty({
    type: [AssessmentSectionModel],
    description:
      'In catalog order, only the fields that apply to the result type and are not Hidden; the Theory of Change group is one section at the position of its first field',
  })
  sections!: AssessmentSectionModel[];

  @ApiProperty({
    type: [AssessmentFieldModel],
    description:
      'Snapshot keys missing from the catalog ("Other fields"), read only',
  })
  other!: AssessmentFieldModel[];

  @ApiProperty({ type: Boolean })
  writable!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: [
      'admin_read_only',
      'step_upcoming',
      'step_closed',
      'no_step',
      'finished',
      'auto_validated',
    ],
    description: 'Why the caller cannot write; null when they can',
  })
  readOnlyReason!: string | null;

  @ApiProperty({
    type: AssessmentSummaryModel,
    nullable: true,
    description: 'null until the first write creates the assessment (DD-3)',
  })
  assessment!: AssessmentSummaryModel | null;

  @ApiPropertyOptional({
    type: String,
    isArray: true,
    enum: ['ASSESSOR', 'LEAD_ASSESSOR'],
    description:
      'ADMIN only: the roles the Admin may act as on this result with the `X-Acting-Role` header (round 1: `ASSESSOR`; round 2: `LEAD_ASSESSOR`, `TPB`, `PPU`), when the timeline has that step. Absent for any other caller',
  })
  actingRoles?: string[];

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: ['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU'],
    description:
      'ADMIN only: the role this view was built for (the `X-Acting-Role` header that was honored); null when the Admin reads without one, or the role does not fit this result. `writable`, `decidable` and `choices` follow it. Absent for any other caller',
  })
  actingRole?: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-11T15:04:05.000Z',
    description:
      'The clock read before the view was built, cut to the second, minus 2 seconds. The page sends it back as `since` to `PUT …/assessment/presence`, so a change made while this view was being read still counts as a change',
  })
  readAt!: string;
}
