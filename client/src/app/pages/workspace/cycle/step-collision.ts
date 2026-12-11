import { DEFAULT_CLOSES_TIME, DEFAULT_OPENS_TIME, formatDay, parseDay, splitMoment, zoneAt } from '../../../core/domain/rome-date';
import { StepDraftRow } from './cycle.logic';
import { StepDateIssue, stepDateIssues, toApiMoment } from './cycle.mapper';

type Dates = Pick<StepDraftRow, 'start' | 'end' | 'startTime' | 'endTime'>;

/**
 * A step's closing that runs into the next step's opening (the server's order rule, `OVERLAPS_PREVIOUS_STEP`), said
 * from the closing side: which step it hits, when that step opens, and the latest closing that would be valid.
 */
export interface StepCollision {
  /** 1-based number of the step whose closing collides. */
  readonly step: number;
  /** 1-based number of the next step (the one it runs into). */
  readonly next: number;
  /** "15 Dec 2026, 00:00 CET". */
  readonly nextOpens: string;
  /** One minute before the next opening: "14 Dec 2026, 23:59 CET". */
  readonly latestClose: string;
}

/** `2026-12-15T00:00` → `15 Dec 2026, 00:00 CET` (Rome zone of that minute). */
function romeLabel(moment: string): string {
  const m = splitMoment(moment);
  return m ? `${formatDay(m.day)}, ${m.time} ${zoneAt(m.day, m.time)}` : moment;
}

/** The Rome minute before `moment` (`2026-12-15T00:00` → `2026-12-14T23:59`), as a calendar, never as an instant. */
export function minuteBefore(moment: string): string {
  const m = splitMoment(moment);
  const d = m ? parseDay(m.day) : null;
  if (!m || !d) return '';
  const total = Number(m.time.slice(0, 2)) * 60 + Number(m.time.slice(3)) - 1;
  if (total >= 0) return `${m.day}T${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  // Calendar arithmetic in UTC (no clock change there): 1 Jan → 31 Dec of the year before.
  const prev = new Date(Date.UTC(d.year, d.month - 1, d.day - 1));
  const day = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}-${String(prev.getUTCDate()).padStart(2, '0')}`;
  return `${day}T23:59`;
}

/**
 * The collision of step `i`'s closing with step `i + 1`'s opening, or null. Only when both boundaries are readable and
 * the order rule is the problem (a mistyped day or time keeps its own message), and step `i` has no closing problem
 * of its own (closing before its opening comes first).
 */
export function closingCollision(rows: readonly Dates[], i: number, issues: readonly StepDateIssue[] = stepDateIssues(rows)): StepCollision | null {
  const row = rows[i];
  const next = rows[i + 1];
  if (!row || !next || issues[i]?.end || !issues[i + 1]?.startOrder) return null;
  const opens = toApiMoment(next.start, next.startTime);
  const closes = toApiMoment(row.end, row.endTime);
  if (!opens || !closes || opens > closes) return null;
  return { step: i + 1, next: i + 2, nextOpens: romeLabel(opens), latestClose: romeLabel(minuteBefore(opens)) };
}

/** "Step 1 closes on or after step 2 opens (15 Dec 2026, 00:00 CET)." */
export function collisionMessage(c: StepCollision): string {
  return `Step ${c.step} closes on or after step ${c.next} opens (${c.nextOpens}).`;
}

/** "Latest valid closing: 14 Dec 2026, 23:59 CET." */
export function latestCloseMessage(c: StepCollision): string {
  return `Latest valid closing: ${c.latestClose}.`;
}

/**
 * The steps after `i` whose dates can be cleared (0-based): the run of steps that have not opened yet, starting right
 * after `i`. Empty when the next step already opened or closed (its dates are fixed: the server answers LOCKED).
 */
export function clearableAfter(i: number, notOpened: readonly boolean[]): number[] {
  const out: number[] = [];
  for (let k = i + 1; k < notOpened.length && notOpened[k]; k++) out.push(k);
  return out;
}

/** "Clear step 2 dates" / "Clear dates of steps 2–4" (1-based in the text). */
export function clearNextLabel(next: number): string {
  return `Clear step ${next + 1} dates`;
}
export function clearRangeLabel(range: readonly number[]): string {
  return `Clear dates of steps ${range[0] + 1}–${range[range.length - 1] + 1}`;
}

/** A row with its dates emptied for re-entry; times go back to the server defaults, as on a new timeline. */
export function clearedDates<T extends Dates>(row: T): T {
  return { ...row, start: '', end: '', startTime: DEFAULT_OPENS_TIME, endTime: DEFAULT_CLOSES_TIME };
}

/** "Step 2 dates cleared. Enter them again, then save." / "Steps 2–4 dates cleared. …" */
export function clearedNote(range: readonly number[]): string {
  const who = range.length === 1 ? `Step ${range[0] + 1} dates` : `Steps ${range[0] + 1}–${range[range.length - 1] + 1} dates`;
  return `${who} cleared. Enter them again, then save.`;
}
