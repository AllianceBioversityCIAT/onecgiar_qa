// When a step closes, said so the admin cannot miss it (F-060). A step stays open through its closing minute
// (Rome) and then closes on its own: its finished results go to Reporting and the server locks its dates
// (timeline-rules `checkLocks`: a closed step answers LOCKED). Nothing undoes it from the platform, so the step
// drawers show the closing moment on the admin's own clock, how far away it is, and ask before saving a new
// closing moment that is less than a day away. The server rules do not change; this only warns.
//
// Rome minutes stay strings everywhere else (`core/domain/rome-date`); here they become real instants (epoch ms)
// through the Rome offset of that minute (CET +1, CEST +2), so the distance counts real hours across a clock change.
import { InjectionToken } from '@angular/core';
import { DEFAULT_CLOSES_TIME, parseDay, parseTime, splitMoment, zoneAt } from '../../../core/domain/rome-date';
import { toApiDay } from './cycle.mapper';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A new closing moment closer than this asks for an explicit confirmation before saving. 24 hours covers every
 * "today" on any clock, and the hours where a wrong day or a time read on the wrong clock (Rome vs the admin's)
 * leaves no time to notice before the step locks. Steps run for days, so a real close this near is rare and one
 * extra click costs little.
 */
export const CONFIRM_WITHIN_MS = DAY;

/** What a step closing means, in the words of the dates editor. */
export const CLOSE_CONSEQUENCE = 'Then the step closes: its finished results go to Reporting and its dates can no longer be moved.';

/** The admin's time zone (IANA name); the drawers read it through this token so tests can pin it. */
export const VIEWER_TIME_ZONE = new InjectionToken<string>('VIEWER_TIME_ZONE', { providedIn: 'root', factory: viewerTimeZone });

export function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export type DeadlineLevel = 'later' | 'soon' | 'past';

export interface StepDeadline {
  /** 1-based step number. */
  readonly step: number;
  /** The minute as typed, on the Rome clock: "Fri 11 Dec 2026, 23:59 CET". */
  readonly rome: string;
  /** The same minute on the admin's clock: "Fri 11 Dec 2026, 17:59". */
  readonly local: string;
  /** The admin's zone: "Bogota, GMT-5". */
  readonly zone: string;
  /** The admin's clock reads Rome time at that minute: no second time is shown. */
  readonly sameAsRome: boolean;
  /** On the admin's clock. */
  readonly dayWord: 'today' | 'tomorrow' | '';
  /** "in 2 hours", "in 3 days", "already passed". */
  readonly left: string;
  readonly level: DeadlineLevel;
  /** The closing moment differs from the saved one (or the step is new). */
  readonly changed: boolean;
  /** Saving asks first: a changed closing moment under `CONFIRM_WITHIN_MS` away, or already passed. */
  readonly confirm: boolean;
}

export interface DeadlineInput {
  readonly step: number;
  /** The closing day as the drawers show it ("11 Dec 2026"). */
  readonly day: string;
  /** `HH:mm` as typed; empty = 23:59, what a day-only close means on the server. */
  readonly time: string;
  /** The stored closing day and time; null for a step that is not saved yet. */
  readonly saved: { readonly day: string; readonly time: string } | null;
}

/** A Rome wall minute (`YYYY-MM-DD`, `HH:mm`) as an instant (epoch ms); null when either is not real. */
export function romeInstant(day: string, time: string): number | null {
  const d = parseDay(day);
  const t = /^\d{2}:\d{2}$/.test(time) ? parseTime(time) : null;
  if (!d || !t) return null;
  const [h, m] = t.split(':').map(Number);
  const offset = zoneAt(day, t) === 'CEST' ? 2 : 1;
  return Date.UTC(d.year, d.month - 1, d.day, h, m) - offset * HOUR;
}

/** The `YYYY-MM-DDTHH:mm` Rome minute of `RomeClock` as an instant. */
export function romeMinuteInstant(moment: string): number | null {
  const m = splitMoment(moment);
  return m ? romeInstant(m.day, m.time) : null;
}

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How far away, rounded down so it never sounds later than it is: "in 2 hours 5 minutes", "in 3 days". */
export function timeUntil(ms: number): string {
  if (ms < 0) return 'already passed';
  if (ms < MINUTE) return 'in less than a minute';
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (days >= 2) return `in ${unit(days, 'day')}`;
  if (days === 1) return hours ? `in 1 day ${unit(hours, 'hour')}` : 'in 1 day';
  if (hours) return minutes ? `in ${unit(hours, 'hour')} ${unit(minutes, 'minute')}` : `in ${unit(hours, 'hour')}`;
  return `in ${unit(minutes, 'minute')}`;
}

/** `YYYY-MM-DD` and `HH:mm` of an instant on a zone's clock. */
function wallClock(instant: number, timeZone: string): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** "GMT-5" (the offset at that instant), or the zone's own short name where the browser has no offset form. */
function offsetName(instant: number, timeZone: string): string {
  for (const timeZoneName of ['shortOffset', 'short'] as const) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName }).formatToParts(instant);
      const name = parts.find((p) => p.type === 'timeZoneName')?.value;
      if (name) return name;
    } catch {
      // older engine: try the next form
    }
  }
  return '';
}

/** "Fri 11 Dec 2026" for a `YYYY-MM-DD` day. */
function longDay(day: string): string {
  const d = parseDay(day);
  if (!d) return day;
  return `${WEEKDAYS[new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay()]} ${String(d.day).padStart(2, '0')} ${MONTHS[d.month - 1]} ${d.year}`;
}

const dayNumber = (day: string) => {
  const d = parseDay(day);
  return d ? Date.UTC(d.year, d.month - 1, d.day) / DAY : NaN;
};

/** The closing minute on the admin's clock, with the day word ("today", "tomorrow") of that clock. */
export function localMoment(
  instant: number,
  now: number,
  timeZone: string,
  romeDay: string,
  romeTime: string,
): { text: string; zone: string; dayWord: StepDeadline['dayWord']; sameAsRome: boolean } {
  let at: { day: string; time: string };
  let today: string;
  try {
    at = wallClock(instant, timeZone);
    today = wallClock(now, timeZone).day;
  } catch {
    // An unknown zone name: say it on the Rome clock only.
    return { text: `${longDay(romeDay)}, ${romeTime}`, zone: 'Rome', dayWord: '', sameAsRome: true };
  }
  const city = timeZone.includes('/') ? (timeZone.split('/').pop() ?? '').replace(/_/g, ' ') : '';
  const offset = offsetName(instant, timeZone);
  const zone = [city, offset].filter(Boolean).join(', ') || timeZone;
  const gap = dayNumber(at.day) - dayNumber(today);
  return {
    text: `${longDay(at.day)}, ${at.time}`,
    zone,
    dayWord: gap === 0 ? 'today' : gap === 1 ? 'tomorrow' : '',
    sameAsRome: at.day === romeDay && at.time === romeTime,
  };
}

/** The minute a closing day and time mean (`YYYY-MM-DDTHH:mm`), '' when unreadable; empty time = 23:59. */
function closingMinute(day: string, time: string): string {
  const d = toApiDay(day);
  const t = time.trim() ? parseTime(time) : DEFAULT_CLOSES_TIME;
  return d && t ? `${d}T${t}` : '';
}

/**
 * What the dates editor says about a step's closing moment at `now` (epoch ms), or null while the day or time is
 * not readable (the field errors speak then). `timeZone` = the admin's clock.
 */
export function stepDeadline(input: DeadlineInput, now: number, timeZone: string): StepDeadline | null {
  const minute = closingMinute(input.day, input.time);
  const m = splitMoment(minute);
  const at = m ? romeInstant(m.day, m.time) : null;
  if (!m || at == null) return null;
  const ms = at - now;
  const level: DeadlineLevel = ms < 0 ? 'past' : ms < CONFIRM_WITHIN_MS ? 'soon' : 'later';
  const changed = !input.saved || closingMinute(input.saved.day, input.saved.time) !== minute;
  const local = localMoment(at, now, timeZone, m.day, m.time);
  return {
    step: input.step,
    rome: `${longDay(m.day)}, ${m.time} ${zoneAt(m.day, m.time)}`,
    local: local.text,
    zone: local.zone,
    sameAsRome: local.sameAsRome,
    dayWord: local.dayWord,
    left: timeUntil(ms),
    level,
    changed,
    confirm: changed && level !== 'later',
  };
}

/** The steps the confirmation lists: only those whose new closing moment needs it (never an untouched step). */
export function deadlinesToConfirm(list: readonly (StepDeadline | null | undefined)[]): StepDeadline[] {
  return list.filter((d): d is StepDeadline => !!d?.confirm);
}

/** Title of the confirmation: the step and when, or how many steps (never "within a day" about a passed one). */
export function confirmTitle(list: readonly StepDeadline[]): string {
  if (list.length !== 1) {
    return list.some((d) => d.level === 'past') ? `${list.length} closing times are near or have already passed` : `${list.length} steps close within a day`;
  }
  const [d] = list;
  return d.level === 'past' ? `The closing time of step ${d.step} has already passed` : `Step ${d.step} closes ${d.left}`;
}
