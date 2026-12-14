import {
  WorklistOrigin,
  WorklistReadOnlyReason,
  WorklistRow,
  WorklistStep,
  WorklistTimeline,
} from '../../../core/api/assessment.models';
import { reviewersLabel } from '../../../core/api/acting-role';
import { formatDay, parseDay, splitMoment, zoneAt } from '../../../core/domain/rome-date';
import { QaSelectOption } from '../../../ui';
import { STATUS_CLASSES, STATUS_LABELS } from './qa-status';
import type { ResultRowVm } from './results-table';

export { STATUS_CLASSES, STATUS_LABELS };

/**
 * MG, 14-Dec: a result reported for the first time vs one updated from an earlier report (Reporting's `is_replicated`;
 * the old QA's «New Result» / «Updated Result»). Full words on purpose: never the round-2 "Updated" (F-064, fields that
 * changed between rounds). Pill, tooltip and the Origin filter read the same text.
 */
export const ORIGIN_TEXT: Readonly<Record<WorklistOrigin, { readonly label: string; readonly hint: string }>> = {
  new: { label: 'New result', hint: 'First time reported' },
  updated: { label: 'Updated result', hint: 'Updated from an earlier report' },
};

/** API row → table row. Program code always; "· nickname" once someone assessed it ("Assessor #<id>" without one, F-055). */
export function toRowVm(row: WorklistRow): ResultRowVm {
  const assessor = row.assessedBy.length ? ` · ${reviewersLabel(row.assessedBy)}` : '';
  return {
    id: row.membershipId,
    code: String(row.resultCode),
    round: row.round ?? null,
    title: row.title ?? String(row.resultCode),
    meta: `${row.program.code}${assessor}`,
    type: row.resultType.label,
    // Sara, 14-Dec: Knowledge Products say which kind they are and whether they are MELIA (`group` is not shown yet).
    // Only text counts: an unexpected shape from a new server shows no type rather than breaking the list.
    kpType: (typeof row.kp?.type === 'string' && row.kp.type.trim()) || null,
    melia: row.kp?.isMelia === true,
    comments: row.comments,
    answeredBySp: row.answeredBySp,
    updated: row.updated,
    // Only a real boolean says it; unknown (null) or an older server (no field) shows nothing.
    origin: row.isReplicated === true ? ORIGIN_TEXT.updated : row.isReplicated === false ? ORIGIN_TEXT.new : null,
    status: row.status,
    statusLabel: STATUS_LABELS[row.status] ?? row.status,
    statusClass: STATUS_CLASSES[row.status] ?? STATUS_CLASSES.pending,
  };
}

const STEP_STATE: Readonly<Record<WorklistStep['state'], string>> = {
  upcoming: 'Upcoming',
  in_progress: 'Open',
  closed: 'Closed',
};

/** `05 Nov 2026, 23:59 CET (Rome)` for a step moment; null when it is not a real `YYYY-MM-DDTHH:mm`. */
function stepMoment(text: string): string | null {
  const m = splitMoment(text);
  return m && parseDay(m.day) ? `${formatDay(m.day)}, ${m.time} ${zoneAt(m.day, m.time)} (Rome)` : null;
}

/**
 * Second line of a timeline option: where the caller's step stands and when, on the Rome clock (as wherever a
 * step moment shows). Without a readable moment it is the state alone; no date is invented.
 */
function stepNote(step: WorklistStep): string {
  const at = stepMoment(step.state === 'upcoming' ? step.opensAt : step.closesAt);
  if (!at) return STEP_STATE[step.state];
  if (step.state === 'upcoming') return `Opens ${at}`;
  return step.state === 'closed' ? `Closed ${at}` : `Open · closes ${at}`;
}

/**
 * Timeline picker: the official one first ("Main batch"), then the additional ones. The tag (next to the chosen
 * timeline) is the caller's step state; the second line of every option adds when that step closes or opens, so
 * a finished timeline is told apart before it is opened.
 */
export function timelineOptions(timelines: readonly WorklistTimeline[]): readonly QaSelectOption[] {
  return [...timelines]
    .sort((a, b) => Number(a.kind !== 'official') - Number(b.kind !== 'official'))
    .map((t) => ({
      value: String(t.id),
      label: t.name,
      group: t.kind === 'official' ? 'Main batch' : 'Complementary batches',
      description: t.step ? stepNote(t.step) : undefined,
      tag: t.step ? STEP_STATE[t.step.state] : undefined,
    }));
}

/**
 * Why the worklist is read only, from what the timelines answer already says (the page answer only has
 * `writable`). Same words as the rows' `readOnlyReason` (§ 3.2). `null` = the caller can write.
 */
export function readOnlyReasonOf(
  timeline: WorklistTimeline | null,
  writable: boolean,
): WorklistReadOnlyReason | null {
  if (writable || !timeline) return null;
  if (!timeline.roles.some((r) => r !== 'ADMIN')) return 'admin_read_only';
  if (!timeline.step) return 'no_step';
  if (timeline.step.state === 'upcoming') return 'step_upcoming';
  if (timeline.step.state === 'closed') return 'step_closed';
  return null;
}

/** Read-only banner text per reason. */
export function readOnlyText(reason: WorklistReadOnlyReason | null): string | null {
  switch (reason) {
    case null:
      return null;
    case 'admin_read_only':
      return 'You are viewing this timeline as an admin: results open as Assessor (Lead Assessor in round 2). Switch to Read only in Act as.';
    case 'step_upcoming':
      return 'Your assessment step has not opened yet: results open read only until it does.';
    case 'step_closed':
      return 'Your assessment step has closed: results open read only.';
    case 'no_step':
      return 'This timeline has no step for your role: results open read only.';
    case 'auto_validated':
      return 'Auto-validated: this result is not assessed.';
  }
}
