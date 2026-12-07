// @akili-spec changes/round-one-second-assessment (FR-1; design 6 row 1)
import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/** `PUT …/assessment/further-assessment`: the value the flag must have (idempotent by value). */
export class SetFurtherAssessmentBody {
  @ApiProperty({
    type: Boolean,
    description:
      'true marks the result for a second assessment, false clears the mark. Sending the value it already has changes nothing',
  })
  @IsBoolean()
  value!: boolean;
}
