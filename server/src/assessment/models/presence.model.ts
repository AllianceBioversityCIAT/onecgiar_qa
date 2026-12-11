// @akili-spec changes/review-live-presence
import { ApiProperty } from '@nestjs/swagger';
import { AssessmentCommentAuthorModel } from './assessment.model.js';

/** A change another reviewer made to the round-1 result: who and when. */
export class PresenceChangeModel {
  @ApiProperty({
    type: AssessmentCommentAuthorModel,
    description:
      'Shown by nickname only (the `admin` mark when an Admin acted as a reviewer); never an email or a name',
  })
  author!: AssessmentCommentAuthorModel;

  @ApiProperty({ type: String, format: 'date-time' })
  at!: string;
}

/** The answer of `PUT …/assessment/presence`. */
export class PresenceModel {
  @ApiProperty({
    type: [AssessmentCommentAuthorModel],
    description:
      'The other reviewers on this result now, oldest arrival first; never the caller. Someone who beat in the last 45 seconds',
  })
  present!: AssessmentCommentAuthorModel[];

  @ApiProperty({
    type: [PresenceChangeModel],
    description:
      'Round 1 with `since` only: every other reviewer who changed the result at or after `since`, most recent first. Otherwise empty',
  })
  changes!: PresenceChangeModel[];
}
