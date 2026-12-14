import {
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

/** Mark of an unmoved row on a page the caller can write early (move-ahead-early § 4). */
const LOCKED_NOTE = 'Read only until your step opens';

/**
 * API row → table row. Program code always; "· nickname" once someone assessed it ("Assessor #<id>" without one, F-055).
 * `pageWritable`: on a writable page a row still waiting for the caller's step (`step_upcoming`, move-ahead-early § 4) is
 * marked read only; on a read-only page the banner says it once, so no row is marked.
 */
export function toRowVm(row: WorklistRow, pageWritable = false): ResultRowVm {
  const assessor = row.assessedBy.length ? ` · ${reviewersLabel(row.assessedBy)}` : '';
  return {
    id: row.membershipId,
    code: String(row.resultCode),
    round: row.round ?? null,
    title: row.title ?? String(row.resultCode),
    meta: `${row.program.code}${assessor}`,
    type: row.resultType.label,
    comments: row.comments,
    answeredBySp: row.answeredBySp,
    updated: row.updated,
    status: row.status,
    statusLabel: STATUS_LABELS[row.status] ?? row.status,
    statusClass: STATUS_CLASSES[row.status] ?? STATUS_CLASSES.pending,
    lockedNote: pageWritable && row.readOnlyReason === 'step_upcoming' ? LOCKED_NOTE : null,
  };
}

const STEP_STATE: Readonly<Record<WorklistStep['state'], string>> = {
  upcoming: 'Upcoming',
  in_progress: 'Open',
  closed: 'Closed',
};

/** Tag of a timeline whose results were moved to the caller's step before it opens (move-ahead-early § 4). */
const OPEN_EARLY = 'Open early';

/** The caller's step has not opened, but the timeline holds results moved to it early (`earlyOpen`, per timeline). */
function opensEarly(t: WorklistTimeline): boolean {
  return t.earlyOpen === true && t.step?.state === 'upcoming';
}

/** `05 Nov 2026, 23:59 CET (Rome)` for a step moment; null when it is not a real `YYYY-MM-DDTHH:mm`. */
function stepMoment(text: string): string | null {
  const m = splitMoment(text);
  return m && parseDay(m.day) ? `${formatDay(m.day)}, ${m.time} ${zoneAt(m.day, m.time)} (Rome)` : null;
}

/**
 * Second line of a timeline option: where the caller's step stands and when, on the Rome clock (as wherever a
 * step moment shows). Without a readable moment it is the state alone; no date is invented.
 */
function stepNote(step: WorklistStep, early: boolean): string {
  const at = stepMoment(step.state === 'upcoming' ? step.opensAt : step.closesAt);
  if (early) return at ? `${OPEN_EARLY} · step opens ${at}` : OPEN_EARLY;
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
      description: t.step ? stepNote(t.step, opensEarly(t)) : undefined,
      tag: t.step ? (opensEarly(t) ? OPEN_EARLY : STEP_STATE[t.step.state]) : undefined,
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

/**
 * move-ahead-early (§ 4): the note of a page the caller may write before their step opens (results moved early).
 * Only when the server says the page is writable; otherwise the step-upcoming banner stays. `null` = no note.
 */
export function earlyOpenText(timeline: WorklistTimeline | null, writable: boolean): string | null {
  if (!writable || !timeline || !opensEarly(timeline)) return null;
  return 'Some results were moved to your step early: you can assess those now; the rest open when your step does.';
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
