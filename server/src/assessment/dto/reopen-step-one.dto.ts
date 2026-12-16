// @akili-spec changes/reopen-step-one
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Min, ValidateIf } from 'class-validator';
import type { ReopenRequest } from '../step-reopen.service.js';

/**
 * Body of `POST /timelines/:id/steps/1/reopen` (design 6). Rome-local strings,
 * the same shape as the timeline edit: a moment that is not real, in a
 * daylight-saving hour or in the past is named by the rules in one 400 with
 * the other date problems of the request (`BEFORE_TODAY`,
 * `OVERLAPS_PREVIOUS_STEP`, `CLOSES_BEFORE_OPENS`). A key outside this class
 * is a 400 from the global pipe.
 */
export class ReopenStepOneDto implements ReopenRequest {
  @ApiProperty({
    type: Number,
    minimum: 1,
    example: 4,
    description:
      'The version the timeline had when the admin read it (the preview answers it). When it moved since, nothing is written: 409 `TIMELINES_VERSION_STALE`',
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({
    type: String,
    example: '2026-11-12T17:30',
    description:
      'New closing moment of step 1, Rome time, `YYYY-MM-DDTHH:mm`; not earlier than the current minute',
  })
  @IsString()
  closesAt!: string;

  @ApiProperty({
    type: String,
    required: false,
    example: '2026-11-16T00:00',
    description:
      'New opening moment of step 2, Rome time, `YYYY-MM-DDTHH:mm`; left out keeps the stored one',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  step2OpensAt?: string;
}
