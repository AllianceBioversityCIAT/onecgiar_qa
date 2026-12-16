// @akili-spec changes/move-ahead-early-step-two
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  StepTwoReadinessCellView,
  StepTwoReadinessView,
} from '../step-two-move.service.js';
import type {
  StepTwoTarget,
  StepTwoUnavailableReason,
} from '../step-two-readiness.js';

/** OpenAPI model of `GET /timelines/:id/step-two-moves/readiness` (move-ahead-early-step-two design 6.1). */

export class StepTwoTargetModel implements StepTwoTarget {
  @ApiProperty({ type: Number, enum: [1], example: 1 })
  round!: 1;

  @ApiProperty({
    type: Number,
    example: 2,
    description: 'The position of the programs step',
  })
  stepPosition!: number;

  @ApiProperty({ type: String, example: 'Programs' })
  stepName!: string;
}

export class StepTwoReadinessCellModel implements StepTwoReadinessCellView {
  @ApiProperty({
    type: Number,
    example: 441,
    description: 'CLARISA id of the lead program of the result',
  })
  programId!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'SP03',
    description: 'From the catalog; null when it does not know the program',
  })
  programCode!: string | null;

  @ApiProperty({ type: String, example: 'knowledge_product' })
  resultTypeKey!: string;

  @ApiProperty({
    type: Number,
    example: 9,
    description:
      'Candidates every assessor who wrote on them gave Finish, with nothing changed after it, that the step-1 close would end (returned or quality assessed)',
  })
  assessed!: number;

  @ApiProperty({
    type: Number,
    example: 0,
    description:
      'Candidates not yet Assessed: no Finish by someone who wrote on it, changed after a Finish, or never opened',
  })
  notAssessed!: number;

  @ApiProperty({
    type: Number,
    example: 0,
    description:
      'Assessed candidates with unreviewed fields and no live comment: the close would not finish them',
  })
  wouldNotFinish!: number;

  @ApiProperty({
    type: Number,
    example: 0,
    description: 'Results an earlier move already took to step 2',
  })
  moved!: number;

  @ApiProperty({
    type: Boolean,
    example: true,
    description:
      '`notAssessed` and `wouldNotFinish` are 0 and `assessed` is above 0. A cell with only `moved` is not ready',
  })
  ready!: boolean;
}

export class StepTwoReadinessTotalsModel {
  @ApiProperty({ type: Number, example: 9 })
  assessed!: number;

  @ApiProperty({ type: Number, example: 1 })
  notAssessed!: number;

  @ApiProperty({ type: Number, example: 0 })
  wouldNotFinish!: number;

  @ApiProperty({ type: Number, example: 0 })
  moved!: number;
}

export class StepTwoReadinessModel implements StepTwoReadinessView {
  @ApiProperty({
    type: Boolean,
    example: true,
    description: 'True when a move to step 2 may start now',
  })
  available!: boolean;

  @ApiPropertyOptional({
    type: String,
    enum: [
      'STEP_NOT_ASSESSORS',
      'NO_PROGRAMS_STEP',
      'WINDOW_CLOSED',
      'CYCLE_CLOSED',
    ],
    example: 'STEP_NOT_ASSESSORS',
    description: 'Why a move cannot start now. Left out when `available`',
  })
  reason?: StepTwoUnavailableReason;

  @ApiProperty({
    type: StepTwoTargetModel,
    nullable: true,
    description:
      'The programs step the moved results enter; null with `NO_PROGRAMS_STEP`',
  })
  target!: StepTwoTargetModel | null;

  @ApiProperty({
    type: [StepTwoReadinessCellModel],
    description:
      'One entry per program and result type with candidates or moved results, ordered by program id then result type',
  })
  cells!: StepTwoReadinessCellModel[];

  @ApiProperty({
    type: StepTwoReadinessTotalsModel,
    description: 'The same counts summed over the cells',
  })
  totals!: StepTwoReadinessTotalsModel;
}
