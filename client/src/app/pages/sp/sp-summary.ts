import type { QaStatus } from '../../core/api/assessment.models';
import type { SpResultRow } from '../../core/api/sp.models';
import { statusLabel } from './sp-format';

/** One part of the QA status ring: a status, how many results read it, and its colour. */
export interface SpStatusSlice {
  /** The status key (`pending` also holds `not_finished`), or `none` for a row without a QA status. */
  readonly key: string;
  readonly label: string;
  readonly count: number;
  /** 0..1 of the results. */
  readonly share: number;
  /** `60%`, or `<1%` for a share that rounds to zero. */
  readonly percent: string;
  /** A CSS colour of the app's tokens (`var(--…)`), so it follows light and dark. */
  readonly color: string;
}

/** QA-23: the numbers of the overview band of the SP results page. */
export interface SpResultsSummary {
  readonly results: number;
  /** Results with at least one QA comment visible to the program. */
  readonly withComments: number;
  readonly comments: number;
  readonly answered: number;
  readonly slices: readonly SpStatusSlice[];
}

export interface SpDonutSegment {
  /** Drawn length on the ring (`stroke-dasharray` dash). */
  readonly dash: number;
  /** The rest of the ring (`stroke-dasharray` gap). */
  readonly gap: number;
  /** Where the segment starts (`stroke-dashoffset`). */
  readonly offset: number;
}

type SliceKey = Exclude<QaStatus, 'not_finished'> | 'none';

/**
 * The ring's order and colours. Fixed, never by count: a status keeps its place and colour whatever else is in the
 * list. Done first (green), then what waits for the program (amber, blue), the later rounds, Pending, and the results
 * out of the process (grey like their badge). The colours are the badge tones of the table (st-*-fg tokens); green,
 * amber and blue pass the palette checks of the dataviz validator (adjacent CVD ΔE ≥ 23 on white). The legend prints
 * every name and number, so the colour is never the only way to read a part.
 * Every part reads at least 3:1 on the card (WCAG 1.4.11), light and dark: the statuses out of the process and
 * Not started share one neutral grey (`NEUTRAL`, like their neutral badge), Pending is the darker slate of its badge.
 */
/** Neutral grey mixed from the theme's own tokens: 3.35:1 on the light card, 4.01:1 on the dark one (dataviz validator). */
const NEUTRAL = 'color-mix(in oklab, var(--text-4) 72%, var(--surface))';

const SLICES: readonly { readonly key: SliceKey; readonly color: string }[] = [
  { key: 'quality_assessed', color: 'var(--st-approved-fg)' },
  { key: 'assessed', color: 'var(--st-approved-fg)' },
  { key: 'returned_to_program', color: 'var(--st-editing-fg)' },
  { key: 'clarification_requested', color: 'var(--st-submitted-fg)' },
  { key: 'pending_tpb_review', color: 'var(--st-indigo-fg)' },
  { key: 'pending_ppu', color: 'var(--st-qa-fg)' },
  { key: 'unresolved', color: 'var(--st-rejected-fg)' },
  { key: 'pending', color: 'var(--st-pending-fg)' },
  { key: 'auto_validated', color: NEUTRAL },
  { key: 'removed', color: NEUTRAL },
  { key: 'removed_not_submitted', color: NEUTRAL },
  { key: 'none', color: NEUTRAL },
];

/** The ring's and the legend's order of the statuses: the QA status filter lists its options the same way (UX sweep 15-Dec). */
export const SP_STATUS_ORDER: readonly string[] = SLICES.map((s) => s.key).filter((k) => k !== 'none');

/** `items` in the ring's order (`SP_STATUS_ORDER`); a status it does not know goes last, in the order it came. */
export function inStatusOrder<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const rank = (item: T) => {
    const key = keyOf(item) === 'not_finished' ? 'pending' : keyOf(item);
    const i = SP_STATUS_ORDER.indexOf(key);
    return i === -1 ? SP_STATUS_ORDER.length : i;
  };
  return items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i).map((x) => x.item);
}

/** The program reads `not_finished` as Pending (changes/round-one-shared-assessment FR-9): it joins that slice. */
function sliceKeyOf(status: QaStatus | null): SliceKey {
  if (status === null) return 'none';
  return status === 'not_finished' ? 'pending' : status;
}

function percentOf(share: number): string {
  const rounded = Math.round(share * 100);
  return rounded === 0 && share > 0 ? '<1%' : `${rounded}%`;
}

/** QA-23: counts and the results by QA status, over the rows given (the whole timeline, filters ignored). */
export function summarizeResults(rows: readonly SpResultRow[]): SpResultsSummary {
  const counts = new Map<SliceKey, number>();
  let withComments = 0;
  let comments = 0;
  let answered = 0;
  for (const row of rows) {
    const key = sliceKeyOf(row.status);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (row.comments > 0) withComments++;
    comments += row.comments;
    answered += row.answered;
  }
  const slices = SLICES.filter((s) => counts.has(s.key)).map((s) => {
    const count = counts.get(s.key) ?? 0;
    const share = count / rows.length;
    return {
      key: s.key,
      label: s.key === 'none' ? statusLabel(null) : statusLabel(s.key),
      count,
      share,
      percent: percentOf(share),
      color: s.color,
    };
  });
  return { results: rows.length, withComments, comments, answered, slices };
}

/**
 * The ring's segments for a circle of radius `r`: each starts where the previous ended, from 12 o'clock clockwise
 * (the circle is rotated -90°), and is `gap` shorter so a sliver of the surface separates two parts. One part draws
 * the whole ring; a part thinner than the gap draws nothing.
 */
export function donutSegments(shares: readonly number[], r: number, gap: number): SpDonutSegment[] {
  const circumference = 2 * Math.PI * r;
  const cut = shares.length > 1 ? gap : 0;
  let start = 0;
  return shares.map((share) => {
    const length = share * circumference;
    const dash = Math.max(0, length - cut);
    const segment = { dash, gap: circumference - dash, offset: start === 0 ? 0 : -start };
    start += length;
    return segment;
  });
}

/** The QA status keys of a slice: Pending also holds `not_finished`; Not started has none (no status to filter by). */
function sliceStatuses(key: string): readonly string[] {
  if (key === 'none') return [];
  return key === 'pending' ? ['pending', 'not_finished'] : [key];
}

/** The keys of a slice the list's QA status filter offers; empty when the slice cannot filter the table. */
export function offeredStatuses(key: string, offered: readonly string[]): readonly string[] {
  return sliceStatuses(key).filter((status) => offered.includes(status));
}

/**
 * A slice picked in the overview (MG, 14-Dec: "filter results that need their action"): the table shows only its
 * results; picked again (any of its statuses on), it lets them go and keeps the rest. Same `status` filter as the chip.
 */
export function toggleSlice(key: string, offered: readonly string[], current: readonly string[]): readonly string[] {
  const keys = offeredStatuses(key, offered);
  if (!keys.length) return current;
  return keys.some((status) => current.includes(status)) ? current.filter((status) => !keys.includes(status)) : keys;
}
