// @akili-spec changes/review-open-in-reporting
/**
 * "Open in Reporting": the configured template (`SP_REPORTING_RESULT_URL`) with
 * every `{resultCode}` replaced by the URI-encoded result code, or `null` when
 * no template is configured. Shared by the assessment view and the SP view so
 * both return the same address for the same result (FR-2, DD-1).
 */
export function reportingUrlFor(
  template: string | undefined,
  resultCode: number,
): string | null {
  return template === undefined
    ? null
    : template.split('{resultCode}').join(encodeURIComponent(resultCode));
}
