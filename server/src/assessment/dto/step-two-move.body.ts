// @akili-spec changes/move-ahead-early-step-two
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  ValidateNested,
} from 'class-validator';
import {
  EARLY_CELLS_MAX,
  EarlyCellDto,
} from '../../ingestion/dto/start-load.dto.js';

/**
 * The body of `POST /timelines/:id/step-two-moves` (move-ahead-early-step-two
 * design 6.2). Shape only, the rules of the step-3 move: 1 to 200 distinct
 * cells, a positive `programId` and a `resultTypeKey` of 1 to 64 characters.
 * Whether a cell is ready is data and is judged by the service. The global
 * pipe still refuses any other key (`forbidNonWhitelisted`).
 */
export class StepTwoMoveDto {
  @ApiProperty({
    type: [EarlyCellDto],
    minItems: 1,
    maxItems: EARLY_CELLS_MAX,
    description:
      'The cells to move to step 2, each at most once: a science program by a result type',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(EARLY_CELLS_MAX)
  @ArrayUnique((cell: unknown) => {
    const { programId, resultTypeKey } = (cell ?? {}) as Partial<EarlyCellDto>;
    return `${String(programId)}\u0000${String(resultTypeKey)}`;
  })
  @ValidateNested({ each: true })
  @Type(() => EarlyCellDto)
  earlyCells!: EarlyCellDto[];
}
