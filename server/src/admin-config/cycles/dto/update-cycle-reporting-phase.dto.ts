// @akili-spec changes/cycle-reporting-phase
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { UNSIGNED_INT_MAX } from './cycle-params.js';

/**
 * Body of `PUT /cycles/:id/reporting-phase`. `null` clears the value and skips
 * every rule; anything else, `undefined` included, must be an integer from 1 to
 * `int unsigned`'s maximum. So a missing field fails `IsInt` and answers
 * `REQUIRED`. Neither `IsOptional` nor the `sentOnly` idiom of the timeline
 * update would do: both let a missing field through (design 7, judgment J-2).
 */
export class UpdateCycleReportingPhaseDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: UNSIGNED_INT_MAX,
    example: 36,
    description:
      'The `phase=` number in the PRMS address of a result; null clears the value',
  })
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsInt()
  @Min(1)
  @Max(UNSIGNED_INT_MAX)
  reportingPhaseId!: number | null;
}
