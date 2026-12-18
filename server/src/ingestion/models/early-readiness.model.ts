// @akili-spec changes/move-ahead-early
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  EarlyTarget,
  EarlyUnavailableReason,
} from '../early-readiness.js';
import type {
  EarlyReadinessCellView,
  EarlyReadinessView,
} from '../loads.service.js';

/** OpenAPI model of `GET /timelines/:id/loads/early-readiness` (move-ahead-early design 6.1). */

export class EarlyTargetModel implements EarlyTarget {
  @ApiProperty({ type: Number, enum: [2], example: 2 })
  round!: 2;

  @ApiProperty({
    type: Number,
    example: 3,
    description: 'The position of the Lead assessors step',
  })
  stepPosition!: number;

  @ApiProperty({ type: String, example: 'Lead assessors' })
  stepName!: string;
}

export class EarlyCellModel implements EarlyReadinessCellView {
  @ApiProperty({
    type: Number,
    example: 441,
    description:
      'CLARISA id of the lead program of the result in round 1 (never the feed value after a resubmit)',
  })
  programId!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'SP03',
    description:
      'From the feed when it lists a result of the program, otherwise from the catalog; null when neither knows it',
  })
  programCode!: string | null;

  @ApiProperty({
    type: String,
    example: 'innovation_development',
    description: 'Result type of the result in round 1',
  })
  resultTypeKey!: string;

  @ApiProperty({
    type: Number,
    example: 9,
    description:
      'Returned results that Reporting shows submitted again after the return',
  })
  resubmitted!: number;

  @ApiProperty({
    type: Number,
    example: 0,
    description:
      'Results the step-1 close marked not finished, carried to the Lead',
  })
  carried!: number;

  @ApiProperty({
    type: Number,
    example: 0,
    description:
      'Candidates the load would not take: not submitted again, listed twice, not listed or held elsewhere',
  })
  waiting!: number;

  @ApiProperty({
    type: Number,
    example: 0,
    description: 'Results an early move already took to round 2',
  })
  moved!: number;

  @ApiPropertyOptional({
    type: [Number],
    example: [28859, 28871],
    description:
      'The result codes counted as back (`resubmitted` + `carried`), ascending. Always present on the early-readiness answer',
  })
  backCodes?: number[];

  @ApiPropertyOptional({
    type: [Number],
    example: [28886],
    description:
      'The result codes counted as `waiting`, ascending. Always present on the early-readiness answer',
  })
  waitingCodes?: number[];

  @ApiProperty({
    type: Boolean,
    example: true,
    description:
      '`waiting` is 0 and `resubmitted + carried` is above 0. A cell with only `moved` is not ready',
  })
  ready!: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    example: true,
    description:
      'Only while the step 1 is in force or step 2 is still upcoming, and only when true: every round-1 result of the cell under assessment was moved to step 2 early, so the cell may chain to step 3',
  })
  inStepTwo?: true;
}

export class EarlyTotalsModel {
  @ApiProperty({ type: Number, example: 9 })
  resubmitted!: number;

  @ApiProperty({ type: Number, example: 0 })
  carried!: number;

  @ApiProperty({ type: Number, example: 7 })
  waiting!: number;

  @ApiProperty({ type: Number, example: 0 })
  moved!: number;
}

export class EarlyReadinessModel implements EarlyReadinessView {
  @ApiProperty({
    type: Boolean,
    example: true,
    description: 'True when an early move may start now',
  })
  available!: boolean;

  @ApiPropertyOptional({
    type: String,
    enum: [
      'STEP_NOT_PROGRAMS',
      'ROUND_ONE_OPEN',
      'NO_LEAD_STEP',
      'WINDOW_CLOSED',
      'CYCLE_CLOSED',
    ],
    example: 'STEP_NOT_PROGRAMS',
    description: 'Why a move cannot start now. Left out when `available`',
  })
  reason?: EarlyUnavailableReason;

  @ApiPropertyOptional({
    type: Number,
    example: 3,
    description:
      'Only with `ROUND_ONE_OPEN`: the round-1 results the step-1 close has not reached',
  })
  roundOneOpen?: number;

  @ApiProperty({
    type: EarlyTargetModel,
    nullable: true,
    description:
      'The Lead assessors step the moved results enter, in round 2; null with `NO_LEAD_STEP`',
  })
  target!: EarlyTargetModel | null;

  @ApiProperty({
    type: [EarlyCellModel],
    description:
      'One entry per program and result type with candidates or moved results, ordered by program id then result type',
  })
  cells!: EarlyCellModel[];

  @ApiProperty({
    type: EarlyTotalsModel,
    description: 'The same counts summed over the cells',
  })
  totals!: EarlyTotalsModel;
}
