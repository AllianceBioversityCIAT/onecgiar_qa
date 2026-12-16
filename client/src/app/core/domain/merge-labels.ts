import type { FieldLabels } from '../api/assessment.models';

/**
 * The field's labels plus those sent with the current Reporting value, list by list. The field's own only hold the
 * snapshot's options, so a value Reporting holds now may be named only in the ones sent with it. Shared by the review
 * page (FR-7) and the Science Program view (QA-21).
 */
export function mergeLabels<T extends FieldLabels>(own: T | null, sent: T | null | undefined): T | null {
  if (!sent) return own;
  const merged: Record<string, Readonly<Record<string, string | null>>> = { ...own };
  for (const [list, names] of Object.entries(sent)) merged[list] = { ...own?.[list], ...names };
  return merged as T;
}
