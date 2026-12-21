import {
  WorklistOrigin,
  WorklistReadOnlyReason,
  WorklistRow,
  WorklistStep,
  WorklistTimeline,
} from '../../../core/api/assessment.models';
import { reviewersLabel } from '../../../core/api/acting-role';
import { holdsLead } from '../../../core/access/holds-lead';
import type { Assignment } from '../../../core/auth/auth.models';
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

/** Mark of an unmoved row on a page the caller can write early (move-ahead-early § 4). */
const LOCKED_NOTE = 'Read only until your step opens';

/**
 * API row → table row. Program code always; "· nickname" once someone assessed it ("Assessor #<id>" without one, F-055).
 * `pageWritable`: on a writable page a row still waiting for the caller's step (`step_upcoming`, move-ahead-early § 4) is
 * marked read only; on a read-only page the banner says it once, so no row is marked.
 * `assignments`: the caller's roles; a Lead of the row's result type gets `lead` (Léa, 16-Dec: she did not see she leads them).
 */
export function toRowVm(row: WorklistRow, pageWritable = false, assignments: readonly Assignment[] = []): ResultRowVm {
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
    lead: holdsLead(assignments, row.resultType.key),
    // A missing block (older server) is null, never zeros: zeros would draw "Nothing left" on every row (LWC-NFR-3).
    leadPending: row.leadPending ? { ...row.leadPending } : null,
    unsent: row.leadUnsent === true,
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

/** Reviewer roles whose step opens early on a moved result (server `role-steps.ts`: `earlyOpen: true`). */
const EARLY_ROLES: ReadonlySet<string> = new Set(['LEAD_ASSESSOR', 'TPB']);

/**
 * The caller's step has not opened, the timeline holds results moved early (`earlyOpen`, per timeline, sent to every
 * role) and that step is the one of a role that opens early. A PPU, an Admin with no reviewer role or an Assessor on a
 * paused timeline also read `upcoming` on an early-open timeline, but cannot write early. An older server without
 * `roleSteps` falls back to the caller's roles.
 */
function opensEarly(t: WorklistTimeline): boolean {
  const step = t.step;
  if (t.earlyOpen !== true || step?.state !== 'upcoming') return false;
  if (!t.roleSteps) return t.roles.some((r) => EARLY_ROLES.has(r));
  return t.roleSteps.some((s) => EARLY_ROLES.has(s.role) && s.state === 'upcoming' && s.position === step.position);
}

/**
 * Label only (Santi, 15-Dec): an Admin with no reviewer role also sees an early-open timeline as "Open early" with its
 * step's real date, not "Upcoming". It changes no permission: `opensEarly` still decides what the page lets them do.
 */
function readsOpenEarly(t: WorklistTimeline): boolean {
  if (opensEarly(t)) return true;
  return t.earlyOpen === true && t.step?.state === 'upcoming' && t.roles.length > 0 && t.roles.every((r) => r === 'ADMIN');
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
 * An Admin with no reviewer role has no step of their own: the server sends the next reviewer row, which skips a step
 * nobody of theirs works (step 2 Programs), so during it `step` reads the next one as upcoming. Overview and Cycle read
 * `steps[]`. For that caller the picker does too: the step in progress, else the first upcoming, else the last.
 * Any other caller keeps their own step. Without `steps[]` (older server) nothing changes.
 */
function pickerStep(t: WorklistTimeline): WorklistStep | null {
  const all = t.steps;
  if (!all?.length || t.roles.length === 0 || !t.roles.every((r) => r === 'ADMIN')) return t.step;
  const ordered = [...all].sort((a, b) => a.position - b.position);
  const live = ordered.find((s) => s.status === 'in_progress') ?? ordered.find((s) => s.status === 'upcoming') ?? ordered[ordered.length - 1];
  return { position: live.position, name: live.name, opensAt: live.opensAt, closesAt: live.closesAt, state: live.status };
}

/**
 * Timeline picker: the official one first ("Main batch"), then the additional ones. The tag (next to the chosen
 * timeline) is the caller's step state (the timeline's live step for an Admin, see `pickerStep`); the second line of
 * every option adds when that step closes or opens, so a finished timeline is told apart before it is opened.
 */
export function timelineOptions(timelines: readonly WorklistTimeline[]): readonly QaSelectOption[] {
  return [...timelines]
    .sort((a, b) => Number(a.kind !== 'official') - Number(b.kind !== 'official'))
    .map((t) => {
      const view = { ...t, step: pickerStep(t) };
      const early = readsOpenEarly(view);
      return {
        value: String(t.id),
        label: t.name,
        group: t.kind === 'official' ? 'Main batch' : 'Complementary batches',
        description: view.step ? stepNote(view.step, early) : undefined,
        tag: view.step ? (early ? OPEN_EARLY : STEP_STATE[view.step.state]) : undefined,
      };
    });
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

/** Early note when a listed row can be worked now (`readOnlyReason: null`). */
const EARLY_SOME = 'Results moved ahead early can be assessed now; those marked read only open when your step does.';
/** Early note when no listed row can be worked: `writable` is per timeline, not per caller scope. */
const EARLY_NONE =
  'Some results were moved ahead early, but none listed here can be assessed yet; those marked read only open when your step does.';

/**
 * move-ahead-early (§ 4): the note of a page the caller may write before their step opens (results moved early).
 * Only when the server says the page is writable; otherwise the step-upcoming banner stays. `writable` comes from the
 * timeline (`movedEarly`), not from the caller's scope, so the note only claims a result can be assessed when a listed
 * row can (`readOnlyReason: null`). It promises a later opening only to the rows marked read only (`step_upcoming`),
 * never to a round-1 row whose step closed (F-036). `null` = no note.
 */
export function earlyOpenText(
  timeline: WorklistTimeline | null,
  writable: boolean,
  rows: readonly Pick<WorklistRow, 'readOnlyReason'>[],
): string | null {
  if (!writable || !timeline || !opensEarly(timeline)) return null;
  return rows.some((r) => r.readOnlyReason === null) ? EARLY_SOME : EARLY_NONE;
}

/** Read-only banner text per reason. */
export function readOnlyText(reason: WorklistReadOnlyReason | null): string | null {
  switch (reason) {
    case null:
      return null;
    case 'admin_read_only':
      return 'You are viewing this timeline as an admin: results open as Assessor (Lead Assessor in round 2). To only look, open a result and pick Read only in Act as.';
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

/** RSG-R-5: what a Lead reads while the Lead step is open and the Admin has not brought anything into Round 2. */
const ROUND_TWO_WAITING = 'The QA Admin has not brought results into Round 2 yet. They show here once they do.';

/**
 * The line for an assigned Lead (a `LEAD_ASSESSOR` entry in `roleSteps`, so an Admin without a Lead assignment, an
 * Assessor-only, a TPB or a PPU read none) whose Lead step is in progress while `roundTwoHasResults` is `false`. An absent
 * field (older server) is unknown, not empty: no line (RSG-N-3). It is independent of the read-only banner.
 */
/**
 * changes/lead-unsent-escalation-warning: results where the Lead escalated a comment and has not clicked Finish. Only a
 * Lead of this timeline or an Admin is told; the words follow the Lead step (still open: Finish before it closes;
 * closed: only an Admin acting as Lead Assessor can still send them). `null` = nothing to say.
 */
export function leadUnsentText(t: WorklistTimeline | null, unsent: number | undefined, isAdmin: boolean): string | null {
  if (!t || !unsent || unsent <= 0) return null;
  const isLead = t.roles.includes('LEAD_ASSESSOR');
  if (!isLead && !isAdmin) return null;
  const lead = t.steps?.find((s) => s.audience === 'lead_assessors');
  const leadState = lead?.status ?? t.roleSteps?.find((s) => s.role === 'LEAD_ASSESSOR')?.state;
  const closesAt = lead?.closesAt ?? t.roleSteps?.find((s) => s.role === 'LEAD_ASSESSOR')?.closesAt;
  const results = unsent === 1 ? '1 result has' : `${unsent.toLocaleString('en-US')} results have`;
  const them = unsent === 1 ? 'it' : 'them';
  if (leadState === 'closed') {
    return isAdmin
      ? `${results} escalated comments that never reached the Third-Party Broker: the Lead step closed before Finish was clicked. Open each one, act as Lead Assessor and click Finish to send ${them}.`
      : `${results} escalated comments that never reached the Third-Party Broker: the Lead step closed before Finish was clicked. Ask a QA Admin to send ${them}.`;
  }
  const at = closesAt ? stepMoment(closesAt) : null;
  const deadline = at ? ` before the Lead step closes (${at})` : ' before the Lead step closes';
  return `${results} escalated comments that have not reached the Third-Party Broker yet. Open each one and click Finish${deadline}: the TPB sees a result only after that.`;
}

export function roundTwoWaitingText(t: WorklistTimeline | null): string | null {
  if (t?.roundTwoHasResults !== false) return null;
  return t.roleSteps?.some((s) => s.role === 'LEAD_ASSESSOR' && s.state === 'in_progress') ? ROUND_TWO_WAITING : null;
}
