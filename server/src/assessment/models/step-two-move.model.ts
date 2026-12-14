// @akili-spec changes/move-ahead-early-step-two
import { ApiProperty } from '@nestjs/swagger';
import type { StepTwoMoveItem } from '../step-two-move.service.js';
import type { StepTwoMoveResult } from '../step-two-move.unit-of-work.js';

/** OpenAPI models of the move and its history (move-ahead-early-step-two design 6.2, 6.3). */

export class StepTwoMoveCellModel {
  @ApiProperty({
    type: Number,
    example: 441,
    description: 'CLARISA id of the program',
  })
  programId!: number;

  @ApiProperty({ type: String, example: 'knowledge_product' })
  resultTypeKey!: string;
}

export class StepTwoMoveCountsModel {
  @ApiProperty({
    type: Number,
    example: 7,
    description:
      'Results that ended returned to the program (they have a live comment)',
  })
  returned!: number;

  @ApiProperty({
    type: Number,
    example: 2,
    description: 'Results that ended quality assessed (nothing to fix)',
  })
  qualityAssessed!: number;
}

export class StepTwoMoveResultModel implements StepTwoMoveResult {
  @ApiProperty({ type: Number, example: 12, description: 'The id of the move' })
  id!: number;

  @ApiProperty({ type: StepTwoMoveCountsModel })
  counts!: StepTwoMoveCountsModel;

  @ApiProperty({ type: [StepTwoMoveCellModel] })
  cells!: StepTwoMoveCellModel[];
}

export class StepTwoMovedByModel {
  @ApiProperty({ type: Number, example: 3 })
  id!: number;

  @ApiProperty({ type: String, nullable: true, example: 'santi' })
  nickname!: string | null;
}

export class StepTwoMoveItemModel implements StepTwoMoveItem {
  @ApiProperty({ type: Number, example: 12 })
  id!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-14T15:00:00.000Z',
  })
  movedAt!: Date;

  @ApiProperty({ type: StepTwoMovedByModel })
  movedBy!: StepTwoMovedByModel;

  @ApiProperty({ type: [StepTwoMoveCellModel] })
  cells!: StepTwoMoveCellModel[];

  @ApiProperty({ type: StepTwoMoveCountsModel })
  counts!: StepTwoMoveCountsModel;
}
