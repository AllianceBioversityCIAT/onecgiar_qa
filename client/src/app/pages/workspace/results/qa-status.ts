import { QaStatus } from '../../../core/api/assessment.models';

/*
 * The 12 QA statuses as text and pill, shared by Results and Review (one home, so both screens always agree).
 */

/** FR-5 labels, as the contract spells them (§ 3.1). The server also sends them in `/worklist/options`. */
export const STATUS_LABELS: Readonly<Record<QaStatus, string>> = {
  pending: 'Pending',
  assessed: 'Assessed',
  returned_to_program: 'Returned to program',
  clarification_requested: 'Clarification requested',
  pending_tpb_review: 'Pending for TPB review',
  pending_ppu: 'Pending PPU',
  unresolved: 'Unresolved',
  quality_assessed: 'Quality Assessed',
  auto_validated: 'Auto-validated',
  removed: 'Removed',
  removed_not_submitted: 'Removed from QA process (Not submitted)',
  // FR-9: Admin lists only; the program reads such a result as Pending (sp-format.ts).
  not_finished: 'Not finished in round 1',
};

/**
 * Badge classes: each status has its own tint (qa-tag, styles.css; Yeck 2026-11-30, F-008), with its dot. The templates
 * add their own padding and size utilities on top. The round-2 tint follows who acts, as the field chips in Review do:
 * program blue (clarification, like "Answered"), TPB indigo (like "Agreed"), PPU cyan (like "Required changes").
 */
const BADGE = 'qa-tag qa-dot';
export const STATUS_CLASSES: Readonly<Record<QaStatus, string>> = {
  pending: `${BADGE} qa-tag--neutral`,
  // F-034: the assessor's part is done, nothing is with the program yet (blue, like "Submitted").
  assessed: `${BADGE} qa-tag--info`,
  returned_to_program: `${BADGE} qa-tag--warn`,
  clarification_requested: `${BADGE} qa-tag--info`,
  pending_tpb_review: `${BADGE} qa-tag--indigo`,
  pending_ppu: `${BADGE} qa-tag--cyan`,
  unresolved: `${BADGE} qa-tag--danger`,
  quality_assessed: `${BADGE} qa-tag--ok`,
  auto_validated: `${BADGE} qa-tag--muted`,
  removed: `${BADGE} qa-tag--muted`,
  removed_not_submitted: `${BADGE} qa-tag--muted`,
  // FR-9: stuck until an Admin acts, so the red tint ("will go wrong without action"), like Unresolved.
  not_finished: `${BADGE} qa-tag--danger`,
};

/** Label and pill class of a status; an unknown value (a newer server) shows as sent, in the neutral pill. */
export function qaStatusPill(status: string): { readonly label: string; readonly cls: string } {
  const known = Object.hasOwn(STATUS_LABELS, status) ? (status as QaStatus) : null;
  return known
    ? { label: STATUS_LABELS[known], cls: STATUS_CLASSES[known] }
    : { label: status, cls: STATUS_CLASSES.pending };
}
