// @akili-spec assessment/step-1-assessment
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { stepAudiences } from '../../database/drizzle/schema/timeline-steps.js';
import type { StepAudience } from '../../admin-config/timelines/default-steps.js';
import type { TimelineStepState } from '../../admin-config/timelines/timeline-view.js';
import { QA_STATUSES, type QaStatus } from '../qa-status.js';

/** OpenAPI models of the worklist routes (design 6). The service's views are what they describe. */

export class WorklistStepModel {
  @ApiProperty({ type: Number, example: 1 })
  position!: number;

  @ApiProperty({ type: String, example: 'Step 1' })
  name!: string;

  @ApiProperty({
    type: String,
    example: '2026-03-01T00:00',
    description: 'Rome wall-clock minute, no offset',
  })
  opensAt!: string;

  @ApiProperty({ type: String, example: '2026-03-31T23:59' })
  closesAt!: string;

  @ApiProperty({
    type: String,
    example: 'in_progress',
    description:
      'The step state of the caller role at the server clock: `upcoming`, `in_progress` or `closed`',
  })
  state!: string;
}

export class WorklistRoleStepModel extends WorklistStepModel {
  @ApiProperty({ type: String, example: 'ASSESSOR' })
  role!: string;
}

// @akili-spec changes/worklist-timeline-steps
export class WorklistTimelineStepModel {
  @ApiProperty({ type: Number, example: 1 })
  position!: number;

  @ApiProperty({ type: String, example: 'QA Platform open for assessors' })
  name!: string;

  @ApiProperty({ type: String, enum: stepAudiences, example: 'assessors' })
  audience!: StepAudience;

  @ApiProperty({
    type: String,
    example: '2026-03-01T00:00',
    description: 'Rome wall-clock minute, `YYYY-MM-DDTHH:mm`, no offset',
  })
  opensAt!: string;

  @ApiProperty({ type: String, example: '2026-03-31T23:59' })
  closesAt!: string;

  @ApiProperty({
    type: String,
    enum: ['closed', 'in_progress', 'upcoming'],
    example: 'in_progress',
    description:
      'The timeline date state of the step at the server clock, not the caller own step. A timeline on hold (step 1 opened and no load yet) reads every step `upcoming`',
  })
  status!: TimelineStepState;
}

export class WorklistTimelineModel {
  @ApiProperty({ type: Number, example: 4 })
  id!: number;

  @ApiProperty({ type: String, example: 'Official' })
  name!: string;

  @ApiProperty({ type: String, enum: ['official', 'additional'] })
  kind!: 'official' | 'additional';

  @ApiProperty({
    type: [String],
    example: ['ASSESSOR'],
    description:
      'The roles the caller reads this timeline with: their enabled reviewer roles (`ASSESSOR`), and `ADMIN` when the caller holds the admin permission, so an admin sees `["ADMIN"]` on a timeline they are not assigned to',
  })
  roles!: string[];

  @ApiProperty({
    type: WorklistStepModel,
    nullable: true,
    description:
      'The step of the caller role in force: among the caller reviewer roles, the one whose step is in progress, else the next to open, else the last that closed (F-036: a Lead assessor also works step 1). Null when the timeline has none',
  })
  step!: WorklistStepModel | null;

  @ApiProperty({
    type: [WorklistRoleStepModel],
    description:
      'The step of each reviewer role of the caller, in step order (F-036: a Lead assessor reads `ASSESSOR` step 1 and `LEAD_ASSESSOR` step 3). Empty for an Admin with no reviewer role',
  })
  roleSteps!: WorklistRoleStepModel[];

  @ApiProperty({
    type: [WorklistTimelineStepModel],
    description:
      'Every step of the timeline, by position, the same for every caller (it does not depend on the caller roles, unlike `step` and `roleSteps`). `status` is the timeline date state of the step, with the hold rule: step 1 opened and no load reads every step `upcoming`. Empty when the timeline has no steps',
  })
  steps!: WorklistTimelineStepModel[];

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'changes/round-two-sync-guard: the timeline holds at least one round-2 membership of any state, whatever the caller scope or role. `false` = Round 2 is empty. Optional: a client that finds it absent must treat it as unknown, never as empty',
  })
  roundTwoHasResults?: boolean;
}

export class WorklistTimelinesModel {
  @ApiProperty({ type: [WorklistTimelineModel] })
  timelines!: WorklistTimelineModel[];

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4,
    description:
      'The official timeline when offered, else the earliest step-1 opening; null when none is offered',
  })
  defaultTimelineId!: number | null;

  @ApiProperty({
    type: String,
    example: 'Europe/Rome',
    description: 'The time zone the step minutes are written in',
  })
  timeZone!: string;
}

export class WorklistProgramModel {
  @ApiProperty({ type: Number, example: 3, description: 'CLARISA id' })
  id!: number;

  @ApiProperty({ type: String, example: 'SP03' })
  code!: string;

  @ApiProperty({ type: String, example: 'Climate action' })
  name!: string;
}

export class WorklistResultTypeModel {
  @ApiProperty({ type: String, example: 'KP' })
  key!: string;

  @ApiProperty({ type: String, example: 'Knowledge product' })
  label!: string;
}

export class WorklistKpModel {
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Journal Article',
    description: 'The KP type as stored; null when unknown',
  })
  type!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'journal_article',
    description:
      'The KP type key (the `kpType` filter value); null when unknown',
  })
  typeKey!: string | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'The MELIA flag; null when unknown',
  })
  isMelia!: boolean | null;

  @ApiProperty({
    type: String,
    enum: ['not_in_qa', 'auto_checked', 'review'],
    nullable: true,
    example: 'review',
  })
  group!: string | null;
}

export class WorklistKpTypeOptionModel {
  @ApiProperty({ type: String, example: 'journal_article' })
  key!: string;

  @ApiProperty({
    type: String,
    example: 'Journal Article',
    description:
      'The most frequent stored spelling of the type among the listed memberships',
  })
  label!: string;
}

export class WorklistAssessedByModel {
  @ApiProperty({ type: Number, example: 7 })
  id!: number;

  @ApiProperty({ type: String, nullable: true, example: 'Ana' })
  nickname!: string | null;

  @ApiPropertyOptional({
    type: Boolean,
    enum: [true],
    description:
      'Present (true) only when a QA Admin acted as the role (`X-Acting-Role`); absent otherwise',
  })
  admin?: true;
}

export class WorklistLeadPendingModel {
  @ApiProperty({
    type: Number,
    example: 2,
    description:
      'Disagreed pending: comments the Lead still has to decide on a field the Lead must decide (core, or every assessed field when the previous round ended `not_finished`) whose program state is `disagreed`, `open` or `clarification_requested`. Lowered by any Lead decision on the comment',
  })
  disagreed!: number;

  @ApiProperty({
    type: Number,
    example: 1,
    description:
      'Accepted unchanged pending: comments on a core assessed field the program accepted (`accepted` or `accepted_with_comment`) whose field did not change for round 2, with no Lead decision and the field not approved by the Lead. Lowered by a Lead decision on the comment, or by approving the field',
  })
  acceptedUnchanged!: number;

  @ApiProperty({
    type: Number,
    example: 3,
    description:
      'Accepted changed: comments on a core assessed field the program accepted whose field changed for round 2, with no Lead decision (nothing to decide: the Lead checks the changes). Not part of the pending sum',
  })
  acceptedChanged!: number;
}

export class WorklistRowModel {
  @ApiProperty({ type: Number, example: 51 })
  membershipId!: number;

  @ApiProperty({ type: Number, example: 4021 })
  resultCode!: number;

  @ApiProperty({ type: String, nullable: true })
  title!: string | null;

  @ApiProperty({
    type: Number,
    enum: [1, 2],
    example: 1,
    description:
      'The round of the membership. A Lead Assessor can list one result twice (round 1 as Assessor, round 2 as Lead): pass it as `round` to the assessment view so the row opens its own round',
  })
  round!: number;

  @ApiProperty({
    type: Boolean,
    description:
      'A round-2 re-entry whose fields changed since the previous round',
  })
  updated!: boolean;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'From Reporting at load: true = updated from an earlier phase, false = new, null = unknown. Not the `updated` flag',
  })
  isReplicated!: boolean | null;

  @ApiProperty({ type: WorklistProgramModel })
  program!: WorklistProgramModel;

  @ApiProperty({ type: WorklistResultTypeModel })
  resultType!: WorklistResultTypeModel;

  @ApiProperty({
    type: WorklistKpModel,
    nullable: true,
    description:
      'The knowledge product facts of a KP row (each value null when unknown); null on any other row. Always present',
  })
  kp!: WorklistKpModel | null;

  @ApiProperty({ type: Number, example: 2, description: 'Open comments' })
  comments!: number;

  @ApiProperty({
    type: Number,
    example: 1,
    description:
      'Comments the Science Program answered: accepted, accepted with a comment, or disagreed (P2-3911)',
  })
  answeredBySp!: number;

  @ApiProperty({
    type: WorklistLeadPendingModel,
    description:
      "The Lead's round-2 comments of this row by kind, sent on every row and to every caller (the front decides who sees it). All zeros on a round-1 row, and whenever the Lead cannot decide now (Lead step closed or not open yet and the result not moved early, Auto-validated, ended membership, Lead review finished). Counted per comment, from the comments of the previous membership's assessment, not withdrawn, not deleted",
  })
  leadPending!: WorklistLeadPendingModel;

  // @akili-spec changes/lead-unsent-escalation-warning (LUE-R-2)
  @ApiProperty({
    example: false,
    description:
      'The Lead escalated at least one live comment of this round-2 row and has not clicked Finish: the row has not reached the Third-Party Broker yet. False on a round-1 row, an ended or Auto-validated membership, and once the Lead finished',
  })
  leadUnsent!: boolean;

  @ApiProperty({
    type: [WorklistAssessedByModel],
    description:
      'Every reviewer of a round-1 result who validated a field, commented or signed off, in order of first action (never one who only opened it); a round-2 row lists its finisher. Empty when nobody has written. Never sent to the program view',
  })
  assessedBy!: WorklistAssessedByModel[];

  @ApiProperty({ type: String, enum: QA_STATUSES, nullable: true })
  status!: QaStatus | null;

  @ApiProperty({ type: Boolean, description: 'Rows always open the view' })
  canOpen!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why the caller cannot write on it; null when they can',
  })
  readOnlyReason!: string | null;
}

export class WorklistRoundTwoLeadModel {
  @ApiProperty({
    type: Number,
    example: 4,
    description:
      'Round-2 memberships whose Lead row ended `quality_assessed`. Stays counted when the membership later ends',
  })
  validated!: number;

  @ApiProperty({
    type: Number,
    example: 2,
    description:
      'Round-2 memberships whose Lead row ended `escalated`. A result stays escalated after the TPB and the PPU act on it; it never moves to `validated`',
  })
  escalated!: number;

  @ApiProperty({
    type: Number,
    example: 5,
    description:
      'Round-2 memberships not ended and not Auto-validated with no finished Lead row (no row, or still `pending`)',
  })
  notYetAssessed!: number;

  // @akili-spec changes/lead-unsent-escalation-warning (LUE-R-1)
  @ApiProperty({
    example: 1,
    description:
      'Round-2 memberships, open and pending, where the Lead escalated a live comment and has not clicked Finish: the Third-Party Broker does not see them yet. Counted inside `notYetAssessed`',
  })
  unsent!: number;
}

export class WorklistLeadCommentsModel {
  @ApiProperty({
    type: Number,
    example: 5,
    description: 'Disagreed pending comments summed over the round-2 rows',
  })
  disagreedPending!: number;

  @ApiProperty({
    type: Number,
    example: 4,
    description:
      'Accepted unchanged pending comments summed over the round-2 rows',
  })
  acceptedUnchangedPending!: number;

  @ApiProperty({
    type: Number,
    example: 14,
    description:
      'Comments in scope that the Lead decided, approved (accepted unchanged), or whose Lead review finished. Stays counted after the Lead finishes, so it never goes down',
  })
  decided!: number;

  @ApiProperty({
    type: Number,
    example: 23,
    description:
      '`disagreedPending + acceptedUnchangedPending + decided`. An untouched comment on a Lead step that is closed or not open yet (and not moved early) is in neither pending nor decided, so it is not in the total',
  })
  total!: number;
}

export class WorklistCountersModel {
  @ApiProperty({ type: Number, example: 12, description: 'Status `pending`' })
  pending!: number;

  @ApiProperty({
    type: Number,
    example: 7,
    description:
      '`quality_assessed`, `returned_to_program` and `clarification_requested`',
  })
  finished!: number;

  @ApiProperty({
    type: Number,
    example: 10,
    description:
      'Every membership of the caller scope, Auto-validated included. Filters and the page do not change it',
  })
  total!: number;

  @ApiProperty({
    type: Number,
    example: 2,
    description:
      'The Auto-validated memberships among `total` (not assessed: never pending nor finished). Filters and the page do not change it',
  })
  autoValidated!: number;

  @ApiProperty({
    type: 'object',
    description:
      'The memberships of `total` by QA status: every status is present, 0 when none. Same scope as `total`: filters and the page do not change it',
    properties: Object.fromEntries(
      QA_STATUSES.map((key) => [key, { type: 'number' }]),
    ),
    required: [...QA_STATUSES],
    example: {
      pending: 3,
      returned_to_program: 0,
      clarification_requested: 1,
      pending_tpb_review: 2,
      pending_ppu: 1,
      unresolved: 0,
      quality_assessed: 1,
      auto_validated: 2,
    },
  })
  byStatus!: Record<QaStatus, number>;

  @ApiProperty({
    type: WorklistRoundTwoLeadModel,
    description:
      'The Lead round-2 work by result state. Same scope as `total`: filters and the page do not change it. The three numbers may add up to less than the round-2 memberships: one ended (`released_qaed`) or Auto-validated without a Lead finish counts in none. For a TPB-only or PPU-only caller, `validated` and `notYetAssessed` are always 0 (that scope holds only Lead-escalated memberships)',
  })
  roundTwoLead!: WorklistRoundTwoLeadModel;

  @ApiProperty({
    type: WorklistLeadCommentsModel,
    description:
      "The Lead's round-2 comments to decide, summed over the round-2 rows of the caller scope and sent to every caller. Same scope as `total`: filters, search and the page do not change it. All zeros when the scope holds no round-2 row",
  })
  leadComments!: WorklistLeadCommentsModel;
}

export class WorklistPageModel {
  @ApiProperty({ type: [WorklistRowModel] })
  rows!: WorklistRowModel[];

  @ApiProperty({ type: WorklistCountersModel })
  counters!: WorklistCountersModel;

  @ApiProperty({
    type: Boolean,
    description:
      'The caller can write now: an enabled reviewer role whose step is open. An admin without a reviewer row is never writable',
  })
  writable!: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The caller is assigned to the timeline but no enabled role of theirs has a worklist (the page is empty)',
  })
  noActiveRole!: boolean;
}

export class WorklistStatusOptionModel {
  @ApiProperty({ type: String, enum: QA_STATUSES, example: 'pending' })
  key!: QaStatus;

  @ApiProperty({ type: String, example: 'Pending' })
  label!: string;
}

/** @akili-spec changes/worklist-assessor-filter (WAF-R-2, DD-3): a person as a row shows them, without an email. */
export class WorklistAssessorModel {
  @ApiProperty({ type: Number, example: 7 })
  id!: number;

  @ApiProperty({ type: String, nullable: true, example: 'Ana' })
  nickname!: string | null;
}

export class WorklistOptionsModel {
  @ApiProperty({ type: [WorklistProgramModel] })
  programs!: WorklistProgramModel[];

  @ApiProperty({ type: [WorklistResultTypeModel] })
  resultTypes!: WorklistResultTypeModel[];

  @ApiProperty({ type: [WorklistStatusOptionModel] })
  statuses!: WorklistStatusOptionModel[];

  @ApiProperty({
    type: [WorklistKpTypeOptionModel],
    description:
      'The KP types of the memberships the caller lists in the timeline, sorted by label; empty when there are none',
  })
  kpTypes!: WorklistKpTypeOptionModel[];

  @ApiProperty({
    type: [WorklistAssessorModel],
    description:
      'Users who appear in "Assessed by" of a row inside the caller scope (Auto-validated included), once each, by nickname (none last), then id',
  })
  assessors!: WorklistAssessorModel[];
}
