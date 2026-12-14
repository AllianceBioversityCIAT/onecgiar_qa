// @akili-spec ingestion/step-1-loads
// @akili-spec changes/move-ahead-early
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** The most cells one early move names (design 6.2). */
export const EARLY_CELLS_MAX = 200;

/** One cell of an early move: a science program by a result type (design 5, 6.2). Shape only. */
export class EarlyCellDto {
  @ApiProperty({
    type: Number,
    minimum: 1,
    example: 1234,
    description: 'The CLARISA id of the program of the round-1 result',
  })
  @IsInt()
  @Min(1)
  programId!: number;

  @ApiProperty({
    type: String,
    maxLength: 64,
    example: 'innovation_development',
    description: 'The result type key of the round-1 result',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  resultTypeKey!: string;
}

/**
 * The body of `POST /timelines/:id/loads`. `{}` is today's load: the scope is
 * the timeline's own. `earlyCells` starts an early move (move-ahead-early
 * MAE-R-2): the pipe judges the shape only (a list of 1 to 200 distinct
 * cells); whether a cell is ready is data and is judged by the service. The
 * global pipe still refuses any other key (`forbidNonWhitelisted`).
 */
export class StartLoadDto {
  @ApiPropertyOptional({
    type: [EarlyCellDto],
    minItems: 1,
    maxItems: EARLY_CELLS_MAX,
    description:
      'The cells to move to the Lead early, each at most once. Left out: a normal load',
  })
  // `null` is not "left out": it fails `IsArray` as REQUIRED.
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(EARLY_CELLS_MAX)
  @ArrayUnique(
    (cell: unknown) => {
      const { programId, resultTypeKey } = (cell ?? {}) as Partial<EarlyCellDto>;
      return `${String(programId)}\u0000${String(resultTypeKey)}`;
    },
  )
  @ValidateNested({ each: true })
  @Type(() => EarlyCellDto)
  earlyCells?: EarlyCellDto[];
}
