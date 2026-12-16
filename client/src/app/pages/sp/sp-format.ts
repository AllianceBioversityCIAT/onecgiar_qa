import type { QaBadgeStatus } from '../../ui';
import type { QaStatus, StepState } from '../../core/api/assessment.models';
import { formatMoment, nowInRome, splitMoment } from '../../core/domain/rome-date';
import { entryElementNames } from '../../core/domain/complementary-innovations';
import type { SpField, SpFieldLabels, SpResponseKind, SpStep } from '../../core/api/sp.models';
import { evidenceEntry } from '../../core/domain/evidence-entry';
import { evidenceTags } from '../../core/domain/tag-evidence';
import { mergeLabels } from '../../core/domain/merge-labels';
import { TOC_LEVELS_LIST, TOC_STATEMENT_KEY, tocStatementLabel } from '../../core/domain/toc-statement-label';

/** QA status labels of the SP view (P2-3911 AC5). */
export const SP_STATUS_LABEL: Readonly<Record<QaStatus, string>> = {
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
  // changes/round-one-shared-assessment FR-9: an internal QA state, never shown to the program; it reads as Pending.
  not_finished: 'Pending',
};

const STATUS_TONE: Readonly<Record<QaStatus, QaBadgeStatus>> = {
  pending: 'pending',
  assessed: 'assessed',
  returned_to_program: 'editing',
  clarification_requested: 'awaiting',
  pending_tpb_review: 'indigo',
  pending_ppu: 'indigo',
  unresolved: 'rejected',
  quality_assessed: 'approved',
  auto_validated: 'neutral',
  removed: 'neutral',
  removed_not_submitted: 'neutral',
  not_finished: 'pending',
};

export function statusLabel(status: string | null): string {
  return status && status in SP_STATUS_LABEL ? SP_STATUS_LABEL[status as QaStatus] : 'Not started';
}

export function statusTone(status: string | null): QaBadgeStatus {
  return status && status in STATUS_TONE ? STATUS_TONE[status as QaStatus] : 'neutral';
}

export const STEP_STATE_LABEL: Readonly<Record<StepState, string>> = {
  upcoming: 'Upcoming',
  in_progress: 'Open for responses',
  closed: 'Closed',
};

export function stepTone(state: StepState): QaBadgeStatus {
  return state === 'in_progress' ? 'approved' : state === 'upcoming' ? 'submitted' : 'neutral';
}

/** `21 Nov 2026, 09:00 – 30 Nov 2026, 17:30 (Rome time)`. */
export function stepWindow(step: SpStep): string {
  return `${formatMoment(step.opensAt)} – ${formatMoment(step.closesAt)} (Rome time)`;
}

/**
 * A moment the API sends as an instant (`2026-11-10T09:00:00.000Z`) shown on the Rome clock, like the
 * rest of the SP view: `10 Nov 2026, 10:00`. A Rome wall-clock moment (`2026-11-10T10:00`) is formatted
 * as is; anything unreadable is returned as given.
 */
export function romeMoment(text: string): string {
  if (splitMoment(text)) return formatMoment(text);
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? text : formatMoment(nowInRome(at));
}

/**
 * What the program picks in the response form (MG and Santi, 14 Dec 2026): Accept, with an optional note, or
 * Disagree, with a required text. Accept is sent as `accept` without a note and `accept_with_comment` with one;
 * `request_clarification` is no longer offered, though saved ones still read through RESPONSE_KIND_LABEL.
 */
export type SpResponseChoice = 'accept' | 'disagree';

/** Choices of the response form, in the order the form shows them. */
export const RESPONSE_OPTIONS: readonly { readonly kind: SpResponseChoice; readonly label: string; readonly hint: string }[] = [
  { kind: 'accept', label: 'Accept', hint: 'You agree and will correct it in Reporting. A note is optional.' },
  { kind: 'disagree', label: 'Disagree', hint: 'Explain why the value is right.' },
];

/** How a saved response reads. */
export const RESPONSE_KIND_LABEL: Readonly<Record<SpResponseKind, string>> = {
  accept: 'Accepted',
  accept_with_comment: 'Accepted with comment',
  disagree: 'Disagreed',
  request_clarification: 'Clarification requested',
};

export function responseKindLabel(kind: string): string {
  return kind in RESPONSE_KIND_LABEL ? RESPONSE_KIND_LABEL[kind as SpResponseKind] : kind;
}

/** Text length as the server counts it (code points, so an emoji is one). */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/** One line of a rendered value: `label` is set for an object's member. */
export interface ValueLine {
  readonly label: string | null;
  readonly text: string;
}

/**
 * A reported value as plain lines: ids get their catalog label when the field carries one, lists
 * become one line per item, an object one line per member. Never HTML.
 */
export function valueLines(value: unknown, labels: SpFieldLabels | null | undefined, entryElements?: unknown): readonly ValueLine[] {
  if (isEmpty(value)) return [];
  if (Array.isArray(value)) {
    // QA-15: the element behind each entry names its line; paired by index BEFORE the empty entries drop.
    const names = entryElementNames(value, entryElements);
    return value.flatMap((item, i) => {
      if (isEmpty(item)) return [];
      const label = names?.[i] ?? null;
      return [{ label, text: isPlainObject(item) ? objectText(item, labels) : scalarText(item, labels) }];
    });
  }
  if (isPlainObject(value)) {
    return Object.entries(value)
      .filter(([, v]) => !isEmpty(v))
      .map(([key, v]) => ({ label: memberLabel(key, value, labels), text: Array.isArray(v) || isPlainObject(v) ? nestedText(v, labels) : scalarText(v, labels) }));
  }
  return [{ label: null, text: scalarText(value, labels) }];
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scalarText(value: unknown, labels: SpFieldLabels | null | undefined): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') {
    const label = lookup(String(value), labels);
    return label ?? String(value);
  }
  return nestedText(value, labels);
}

function objectText(value: Readonly<Record<string, unknown>>, labels: SpFieldLabels | null | undefined): string {
  // F-022: an evidence reads without its *_related flags, with "(Private)" and "Where to find it".
  const parts = Object.entries(evidenceEntry(value))
    .filter(([, v]) => !isEmpty(v))
    .map(([k, v]) => `${memberLabel(k, value, labels)}: ${Array.isArray(v) || isPlainObject(v) ? nestedText(v, labels) : scalarText(v, labels)}`);
  // F-028: no chips here, so the tags an evidence is marked for (Impact Areas, result types) read as one last part.
  const tags = evidenceTags(value);
  if (tags.length) parts.push(`Tagged for: ${tags.join(', ')}`);
  return parts.join(' · ');
}

function nestedText(value: unknown, labels: SpFieldLabels | null | undefined): string {
  if (Array.isArray(value)) return value.map((v) => (isPlainObject(v) ? objectText(v, labels) : scalarText(v, labels))).join(', ');
  if (isPlainObject(value)) return objectText(value, labels);
  return String(value);
}

/** The first catalog that knows this id. */
function lookup(id: string, labels: SpFieldLabels | null | undefined): string | null {
  if (!labels) return null;
  for (const list of Object.values(labels)) {
    const label = list[id];
    if (label) return label;
  }
  return null;
}

/**
 * The label of an object's member. The ToC statement is named after the level of the same entry, by the shared rule
 * (`core/domain/toc-statement-label.ts`, F-025 / F-012); no level: the key, as before.
 */
function memberLabel(key: string, entry: Readonly<Record<string, unknown>>, labels: SpFieldLabels | null | undefined): string {
  if (key === TOC_STATEMENT_KEY) {
    const title = tocStatementLabel(entry['level'], labels?.[TOC_LEVELS_LIST]);
    if (title) return title;
  }
  return humanize(key);
}

/** `result_type_id` → `Result type id`. */
function humanize(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

/** Same value now as when the comment was written (to hide a repeated "value when commented"). */
export function sameValue(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Comment states where the program accepted the change and nobody closed it yet (`done` = the PPU marked it made). */
const ACCEPTED_STATES: readonly string[] = ['accepted', 'accepted_with_comment'];

/**
 * MG, 14-Dec: "prompts them to implement the changes they accepted, as before". As in the old QA ("This field has not
 * been updated": the value still equal to the one the comment was written on), a field asks for its update while one of
 * its accepted comments was written on the value it still shows. A shortened copy cannot be compared: it still asks.
 * The value is the result's load snapshot, not a live read of the Reporting Tool, so an edit made there shows only after
 * a new load.
 */
export function pendingUpdate(field: Pick<SpField, 'value' | 'comments' | 'changedInReporting'>): boolean {
  // QA-21: the program already changed it in Reporting (the back saw the difference): nothing left to ask.
  if (field.changedInReporting) return false;
  return field.comments.some(
    (c) => ACCEPTED_STATES.includes(c.state) && (c.valueTruncated || sameValue(c.valueCopy.value, field.value)),
  );
}

/** What the SP view tells about a field the program already changed in Reporting (QA-21). */
export interface ReportingChange {
  /** When QA first saw the difference, on the Rome clock. */
  readonly detectedAt: string;
  /** Reporting's current value with the field's labels merged with the ones sent along; null when this load did not read Reporting. */
  readonly current: { readonly value: unknown; readonly labels: SpFieldLabels | null } | null;
}

/**
 * "Now in Reporting: …" of a field, like the review page (`review.mapper.ts` FR-7): the raw current value with the field's
 * labels merged with those sent with it. Without `value` (read-only result, Reporting unreachable) there is no current value.
 */
export function reportingChange(field: Pick<SpField, 'labels' | 'changedInReporting'>): ReportingChange | null {
  const c = field.changedInReporting;
  if (!c) return null;
  return {
    detectedAt: romeMoment(c.detectedAt),
    current: 'value' in c ? { value: c.value, labels: mergeLabels(field.labels, c.labels) } : null,
  };
}
