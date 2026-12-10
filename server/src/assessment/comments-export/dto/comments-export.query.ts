// F-061: the query of `GET /timelines/:timelineId/comments.xlsx`. The three
// list filters are the worklist's own (same parsing and limits); anything not
// listed here is a 400.
import { ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ListWorklistQuery } from '../../dto/worklist.query.js';

/** `true` / `false` as text; anything else stays as it came so `IsBoolean` refuses it. */
const toBoolean = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

export class CommentsExportQueryDto extends PickType(ListWorklistQuery, [
  'status',
  'programId',
  'resultTypeKey',
] as const) {
  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: 5,
    description:
      'Only the comments of this step position. When that step is the Programs step (by audience) = the assessors-step comments the program saw, with their responses',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  step?: number;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description:
      'Also the withdrawn and deleted comments, marked in the Comment state column',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeDeleted?: boolean;
}
