// @akili-spec bugfix/open-in-reporting-ipsr
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { UNSIGNED_INT_MAX } from './cycle-params.js';

/**
 * Body of `PUT /cycles/:id/reporting-ipsr-phase`. Same rule as the PRMS phase
 * body: `null` clears the value and skips every rule; anything else,
 * `undefined` included, must be an integer from 1 to `int unsigned`'s maximum,
 * so a missing field fails `IsInt` and answers `REQUIRED`.
 */
export class UpdateCycleReportingIpsrPhaseDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: UNSIGNED_INT_MAX,
    example: 9,
    description:
      'The `phase=` number in the PRMS IPSR address of an Innovation Package; null clears the value',
  })
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsInt()
  @Min(1)
  @Max(UNSIGNED_INT_MAX)
  reportingIpsrPhaseId!: number | null;
}
