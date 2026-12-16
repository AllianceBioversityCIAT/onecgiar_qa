// @akili-spec assessment/step-1-assessment
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Own file (not assessment.model.ts): sp-view.model.ts uses it and assessment.model.ts imports
 * sp-view.model.ts, so keeping it there made a circular import that crashed the ESM boot (TDZ).
 */
/** P2-3917 AC6: when a field's Reporting value was first seen changed. */
export class AssessmentReportingChangeModel {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'The first time the PPU view saw the Reporting value differ from the value the Lead and the TPB judged (the round-2 snapshot)',
  })
  detectedAt!: string;

  @ApiProperty({
    required: false,
    description:
      "The field's current Reporting value, raw (the client formats it with the field's labels). Present only when this request read it from Reporting (the PPU, on a pending result); absent otherwise",
  })
  value?: unknown;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: {
      type: 'object',
      additionalProperties: { type: 'string', nullable: true },
    },
    description:
      "The Reporting labels of the same read as `value`, as `{ control list: { id: label } }`, cut to the lists the field names (the field's own `labels` hold only what the snapshot had). Present only next to `value` and only when Reporting sent labels for those lists; the client merges them over the field's `labels` to format `value`",
  })
  labels?: Record<string, Record<string, string | null>>;
}
