// @akili-spec changes/review-open-in-reporting
/**
 * "Open in Reporting": the configured template (`SP_REPORTING_RESULT_URL`) with
 * every `{resultCode}` replaced by the URI-encoded result code, or `null` when
 * no template is configured. Shared by the assessment view and the SP view so
 * both return the same address for the same result (FR-2, DD-1).
 *
 * With a `phaseId` the address also carries `phase=<digits>`, inserted as text
 * before the first `#` (joined with `?` when the part before it has no `?`,
 * else `&`); the template is never parsed, so every other character stays as
 * configured. J-12: a template that already holds `phase=` or ends in `&` is
 * not handled; none is deployed.
 */
export function reportingUrlFor(
  template: string | undefined,
  resultCode: number,
  phaseId?: number | null,
): string | null {
  if (template === undefined) return null;
  const filled = template
    .split('{resultCode}')
    .join(encodeURIComponent(resultCode));
  // @akili-spec changes/cycle-reporting-phase (FR-3)
  if (typeof phaseId !== 'number') return filled;
  const hash = filled.indexOf('#');
  const before = hash === -1 ? filled : filled.slice(0, hash);
  const after = hash === -1 ? '' : filled.slice(hash);
  return `${before}${before.includes('?') ? '&' : '?'}phase=${phaseId}${after}`;
}
