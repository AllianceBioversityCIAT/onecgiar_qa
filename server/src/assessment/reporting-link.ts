// @akili-spec changes/review-open-in-reporting
/**
 * "Open in Reporting": a configured template with every `{resultCode}` replaced
 * by the URI-encoded result code, or `null` when no template applies. Shared by
 * the assessment view and the SP view so both return the same address for the
 * same result (FR-2, DD-1).
 *
 * Two templates: `SP_REPORTING_RESULT_URL` (`templates.result`) for every result
 * type, and `SP_REPORTING_IPSR_RESULT_URL` (`templates.ipsr`) for an
 * `innovation_package`, whose PRMS route and phase differ. A package takes the
 * IPSR template with `ipsrPhaseId` (never the PRMS `phaseId`: a null IPSR phase
 * gives no `phase=`); with the IPSR template unset it falls back to the result
 * template and `phaseId`, as before. Any other type uses the result template
 * and `phaseId`.
 *
 * With a phase id the address also carries `phase=<digits>`, inserted as text
 * before the first `#` (joined with `?` when the part before it has no `?`,
 * else `&`); the template is never parsed, so every other character stays as
 * configured. J-12: a template that already holds `phase=` or ends in `&` is
 * not handled; none is deployed.
 */
// @akili-spec bugfix/open-in-reporting-ipsr (FR-1, FR-2; design 3 builder signature)
export interface ReportingUrlInput {
  templates: { result: string | undefined; ipsr: string | undefined };
  resultCode: number;
  resultTypeKey: string;
  phaseId?: number | null;
  ipsrPhaseId?: number | null;
}

// @akili-spec bugfix/open-in-reporting-ipsr (FR-1, FR-2; design 3 builder signature)
export function reportingUrlFor({
  templates,
  resultCode,
  resultTypeKey,
  phaseId,
  ipsrPhaseId,
}: ReportingUrlInput): string | null {
  const ipsr =
    resultTypeKey === 'innovation_package' && templates.ipsr !== undefined;
  const template = ipsr ? templates.ipsr : templates.result;
  if (template === undefined) return null;
  const phase = ipsr ? ipsrPhaseId : phaseId;
  const filled = template
    .split('{resultCode}')
    .join(encodeURIComponent(resultCode));
  // @akili-spec changes/cycle-reporting-phase (FR-3)
  if (typeof phase !== 'number') return filled;
  const hash = filled.indexOf('#');
  const before = hash === -1 ? filled : filled.slice(0, hash);
  const after = hash === -1 ? '' : filled.slice(hash);
  return `${before}${before.includes('?') ? '&' : '?'}phase=${phase}${after}`;
}
