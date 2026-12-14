// @akili-spec ingestion/step-1-loads
// @akili-spec ingestion/timeline-sync
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  KpGroupsView,
  LoadDetail,
  LoadItem,
  LoadPreview,
  LoadSummaryView,
  ReturnedNotResubmittedView,
  SkippedView,
  StartedLoad,
} from '../loads.service.js';

/** OpenAPI model of the loads API (design 6). The service's views are what the models implement. */

export class SkippedTimelineModel {
  @ApiProperty({ type: Number, example: 12 })
  id!: number;

  @ApiProperty({ type: String, example: 'August 2026' })
  name!: string;

  @ApiProperty({ type: Number, example: 3 })
  count!: number;
}

export class SkippedModel implements SkippedView {
  @ApiProperty({
    type: String,
    example: 'ACTIVE_IN_OTHER_TIMELINE',
    description:
      "`ACTIVE_IN_OTHER_TIMELINE`, `ALREADY_IN_THIS_TIMELINE`, `RETURNED_NOT_RESUBMITTED`, `DUPLICATE_RESULT_CODE`, or Reporting's own reason as given (`not_found`, `not_submitted`, `other_phase`, `not_w1w2`, `type_not_catalogued`, `no_lead_program`, ...)",
  })
  reason!: string;

  @ApiProperty({ type: Number, example: 3 })
  count!: number;

  @ApiPropertyOptional({
    type: [SkippedTimelineModel],
    description:
      'Only for `ACTIVE_IN_OTHER_TIMELINE`: the timelines that hold the results',
  })
  timelines?: SkippedTimelineModel[];
}

export class KpGroupsModel implements KpGroupsView {
  @ApiProperty({ type: Number, example: 4 })
  notInQa!: number;

  @ApiProperty({ type: Number, example: 10 })
  autoChecked!: number;

  @ApiProperty({ type: Number, example: 6 })
  review!: number;
}

export class ByProgramModel {
  @ApiProperty({ type: Number, example: 2, description: 'CLARISA id' })
  programId!: number;

  @ApiProperty({ type: String, example: 'SP02' })
  code!: string;

  @ApiProperty({ type: Number, example: 120 })
  count!: number;
}

export class ByResultTypeModel {
  @ApiProperty({ type: String, example: 'knowledge_product' })
  key!: string;

  @ApiProperty({ type: Number, example: 80 })
  count!: number;
}

export class ToLoadModel {
  @ApiProperty({ type: Number, example: 200 })
  total!: number;

  @ApiProperty({
    type: Number,
    example: 180,
    description:
      'Results new to the timeline, and the carried ones; `new + resubmitted = total`',
  })
  new!: number;

  @ApiProperty({
    type: Number,
    example: 20,
    description:
      'Results returned in round 1 of this timeline and submitted again since',
  })
  resubmitted!: number;

  @ApiPropertyOptional({
    type: Number,
    example: 3,
    description:
      'Of the `new` ones, the round-1 results the step-1 close marked not finished, which a round-2 load carries to the Lead. Left out when there are none',
  })
  carried?: number;

  @ApiProperty({ type: [ByProgramModel] })
  byProgram!: ByProgramModel[];

  @ApiProperty({ type: [ByResultTypeModel] })
  byResultType!: ByResultTypeModel[];
}

export class ReturnedByProgramModel {
  @ApiProperty({ type: Number, example: 2, description: 'CLARISA id' })
  programId!: number;

  @ApiPropertyOptional({
    type: String,
    example: 'SP02',
    description:
      'Only in the preview, and only while the feed still lists a result of the program',
  })
  code?: string;

  @ApiProperty({ type: Number, example: 3 })
  count!: number;
}

/** FR-9: the results this timeline returned in round 1 and that have not entered round 2. */
export class ReturnedNotResubmittedModel implements ReturnedNotResubmittedView {
  @ApiProperty({ type: Number, example: 5 })
  total!: number;

  @ApiProperty({
    type: [ReturnedByProgramModel],
    description: 'Under the program of the round-1 membership',
  })
  byProgram!: ReturnedByProgramModel[];

  @ApiProperty({
    type: [ByResultTypeModel],
    description: 'Under the result type of the round-1 membership',
  })
  byResultType!: ByResultTypeModel[];
}

/** What a sync would do now; nothing was written (FR-1). */
export class LoadPreviewModel implements LoadPreview {
  @ApiProperty({ type: Number, example: 2026 })
  phaseYear!: number;

  @ApiProperty({
    type: String,
    enum: ['open', 'closed'],
    example: 'open',
    description:
      '`closed` when the cycle is closed or the last step of the timeline has closed (its closing minute is still open): the start is refused. The front disables the start on it',
  })
  window!: 'open' | 'closed';

  @ApiProperty({
    type: Number,
    enum: [1, 2],
    example: 1,
    description:
      'The round a sync started now would be recorded with: the stored round of the step in force (step 1 before any step opens)',
  })
  round!: number;

  @ApiProperty({
    type: Number,
    example: 1,
    description: 'The position of the step in force',
  })
  stepPosition!: number;

  @ApiProperty({ type: ToLoadModel })
  toLoad!: ToLoadModel;

  @ApiProperty({ type: ReturnedNotResubmittedModel })
  returnedNotResubmitted!: ReturnedNotResubmittedModel;

  @ApiProperty({ type: KpGroupsModel })
  kpGroups!: KpGroupsModel;

  @ApiProperty({ type: [SkippedModel] })
  skipped!: SkippedModel[];

  @ApiPropertyOptional({
    type: Number,
    example: 2,
    description:
      'Round 2 only: the round-1 results the step-1 close has not reached yet. While it is above 0 the start is refused with 409 `LOAD_ROUND_ONE_OPEN` and the same count. Left out when 0',
  })
  roundOneOpen?: number;
}

/** The 202 answer of a start. */
export class StartedLoadModel implements StartedLoad {
  @ApiProperty({ type: Number, example: 7 })
  id!: number;

  @ApiProperty({ type: String, enum: ['running'], example: 'running' })
  status!: 'running';
}

export class StartedByModel {
  @ApiProperty({ type: Number, example: 1 })
  id!: number;

  @ApiProperty({ type: String, nullable: true, example: 'Ada' })
  nickname!: string | null;
}

/** One cell of an early move (move-ahead-early design 6.3). */
export class EarlyLoadCellModel {
  @ApiProperty({ type: Number, example: 1234, description: 'CLARISA id' })
  programId!: number;

  @ApiProperty({ type: String, example: 'innovation_development' })
  resultTypeKey!: string;
}

/** The cells an early move was started for (move-ahead-early design 6.3). */
export class EarlyLoadModel {
  @ApiProperty({ type: [EarlyLoadCellModel] })
  cells!: EarlyLoadCellModel[];
}

/** A load as the list shows it. */
export class LoadItemModel implements LoadItem {
  @ApiProperty({ type: Number, example: 7 })
  id!: number;

  @ApiProperty({
    type: String,
    enum: ['running', 'completed', 'failed'],
    example: 'running',
    description:
      'A `running` load whose heartbeat expired reads `failed` with `ABANDONED` on every read',
  })
  status!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 420,
    description: 'Results the run found; null until it has listed the feed',
  })
  total!: number | null;

  @ApiProperty({ type: Number, example: 150 })
  processed!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-10T08:00:00.000Z',
  })
  startedAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
  })
  finishedAt!: string | null;

  @ApiProperty({ type: StartedByModel })
  startedBy!: StartedByModel;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description:
      '`REPORTING_UNAUTHORIZED`, `REPORTING_REJECTED`, `REPORTING_UNAVAILABLE`, `CATALOG_VERSION_MISMATCH`, `STORE_UNAVAILABLE`, `ABANDONED` or `INTERNAL`; never a secret',
  })
  failureReason!: string | null;

  @ApiProperty({
    type: Number,
    enum: [1, 2],
    example: 1,
    description:
      'The round of the sync. A load recorded before rounds existed reads 1',
  })
  round!: number;

  @ApiProperty({
    type: Number,
    example: 1,
    description:
      'The position of the step in force when the sync started. A load recorded before rounds existed reads 1',
  })
  stepPosition!: number;

  @ApiPropertyOptional({
    type: EarlyLoadModel,
    description:
      'Only on an early move: the cells it was started for. A normal load has no such key',
  })
  early?: EarlyLoadModel;
}

export class SummaryByProgramModel {
  @ApiProperty({ type: Number, example: 2, description: 'CLARISA id' })
  programId!: number;

  @ApiProperty({ type: Number, example: 120 })
  count!: number;
}

export class LoadSummaryModel implements LoadSummaryView {
  @ApiProperty({ type: Number, example: 190 })
  loaded!: number;

  @ApiProperty({
    type: Number,
    example: 170,
    description: 'Of `loaded`, the results new to the timeline',
  })
  loadedNew!: number;

  @ApiProperty({
    type: Number,
    example: 20,
    description: 'Of `loaded`, the results re-submitted after a return',
  })
  loadedResubmitted!: number;

  @ApiProperty({ type: Number, enum: [1, 2], example: 2 })
  round!: number;

  @ApiProperty({
    type: ReturnedNotResubmittedModel,
    description:
      "Counted once when the run ends, from QA's own memberships (so it includes a returned result the feed no longer lists)",
  })
  returnedNotResubmitted!: ReturnedNotResubmittedModel;

  @ApiProperty({ type: [SummaryByProgramModel] })
  byProgram!: SummaryByProgramModel[];

  @ApiProperty({ type: [ByResultTypeModel] })
  byResultType!: ByResultTypeModel[];

  @ApiProperty({ type: KpGroupsModel })
  kpGroups!: KpGroupsModel;

  @ApiProperty({ type: [SkippedModel] })
  skipped!: SkippedModel[];
}

/** One load: the list item plus its summary. */
export class LoadDetailModel extends LoadItemModel implements LoadDetail {
  @ApiProperty({ type: LoadSummaryModel })
  summary!: LoadSummaryModel;
}
