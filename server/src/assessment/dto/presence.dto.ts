// @akili-spec changes/review-live-presence
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/** A full date-time with a zone: the shape `readAt` has. A date alone, a week date or an ordinal date is refused. */
const FULL_ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

/** `PUT|DELETE …/assessment/presence` (design 6). Anything not listed is a 400 `UNKNOWN_FIELD`. */
export class PresenceQuery {
  @ApiPropertyOptional({
    type: Number,
    enum: [1, 2],
    description:
      'The round of the membership the page shows (`round` of the view, 1 when the view leaves it out). Resolved exactly as the view resolves it: without it, the latest round in the caller scope',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2)
  round?: number;
}

/** `PUT …/assessment/presence` (design 6). Anything not listed is a 400 `UNKNOWN_FIELD`. */
export class PresenceBody {
  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    example: '2026-12-11T15:04:05.000Z',
    description:
      'The `readAt` of the view the page holds (ISO-8601 date-time with a zone). Round 1 only: the answer lists the changes other reviewers made at or after it. Without it, `changes` is empty',
  })
  // `@IsOptional()` would let `null` through: only a missing field is allowed.
  @ValidateIf((_body: PresenceBody, value: unknown) => value !== undefined)
  @Matches(FULL_ISO_DATE_TIME)
  @IsISO8601({ strict: true, strictSeparator: true })
  since?: string;
}
