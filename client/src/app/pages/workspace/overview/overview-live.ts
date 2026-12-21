// Real QA data for the Overview (30-nov-2026): the blocks the current API can answer read it; the rest keep the design
// prototype's figures under a "Sample" tag (ov-sample.ts). Built only on endpoints that exist today:
// GET /cycles, GET /cycles/:id/timelines (admin), GET /worklist/timelines and GET /timelines/:t/worklist (every role).
import { EMPTY, Observable, expand, forkJoin, map, of, reduce, switchMap } from 'rxjs';
import { reviewersLabel } from '../../../core/api/acting-role';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { KeyLabel, ProgramRef, QaStatus, WorklistRow, WorklistTimeline } from '../../../core/api/assessment.models';
import { CyclesApi } from '../../../core/api/cycles-api';
import { StepAudience, StepState, Timeline, TimelineStatus } from '../../../core/api/cycles.models';
import { formatDay, todayInRome } from '../../../core/domain/rome-date';
import { fmt } from './overview-calc';

/** Reviewing roles of the Overview, as the API names them. */
export type ReviewRole = 'ASSESSOR' | 'LEAD_ASSESSOR' | 'TPB' | 'PPU';

export interface OvStep {
  readonly name: string;
  readonly audience: StepAudience | null;
  readonly round: number;
  /** Rome wall-clock `YYYY-MM-DDTHH:mm`. */
  readonly opensAt: string;
  readonly closesAt: string;
  readonly state: StepState;
  /** F-096: the step of the role on screen (set only when the role is known: not for the admin). */
  readonly yours?: boolean;
  /** F-096: the step's number in its timeline (1-based; a timeline can have fewer than five steps). */
  readonly position?: number;
}

export interface OvTimeline {
  readonly id: number;
  readonly name: string;
  readonly kind: 'official' | 'additional';
  readonly status: TimelineStatus;
  readonly allPrograms: boolean;
  readonly programIds: readonly number[];
  readonly allResultTypes: boolean;
  readonly resultTypeKeys: readonly string[];
  readonly steps: readonly OvStep[];
  /** F-096: every step of the timeline for the read-only dates card, when a non-admin role got them from the server. `steps` stays as it was. */
  readonly allSteps?: readonly OvStep[];
  /** F-096: a non-admin role whose server did not send `steps`: the dates card knows only their step. */
  readonly onlyYourStep?: boolean;
  /** round-two-sync-guard: Round 2 holds a result (admin timeline list only; reviewer lanes never copy it, so they never warn). Absent = unknown. */
  readonly roundTwoHasResults?: boolean;
}

export interface OvRow {
  readonly timelineId: number;
  readonly code: number;
  /** F-036: the membership's round (a Lead lists one result in both); absent on an older server. */
  readonly round?: 1 | 2;
  readonly status: QaStatus;
  readonly program: ProgramRef;
  readonly type: KeyLabel;
  /** "A, B": every reviewer in order of first action (FR-5); null when nobody has written. */
  readonly assessedBy: string | null;
  /** The caller may write it now (no read-only reason). */
  readonly open: boolean;
}

export interface OvData {
  readonly timelines: readonly OvTimeline[];
  readonly rows: readonly OvRow[];
}

/** Short step names, same as the prototype's lanes. */
export const AUDIENCE_SHORT: Readonly<Record<StepAudience, string>> = {
  assessors: 'Assessors',
  programs: 'Programs correct',
  lead_assessors: 'Lead assessor',
  tpb: 'Third-party broker',
  ppu: 'PPU',
};

/** What closes each step (the prototype's wording, by audience). */
export const AUDIENCE_CRITERIA: Readonly<Record<StepAudience, string>> = {
  assessors: 'Closes when every assigned assessor has reviewed all of their results.',
  programs: 'Closes when every returned result has been corrected in the reporting tool or the window ends.',
  lead_assessors: 'Closes when every escalated case has a decision from a lead assessor.',
  tpb: 'Closes when every escalated comment has a final decision from a broker.',
  ppu: 'Closes when PPU has closed every result in the timeline.',
};

/** The audience a reviewing role works in. */
export const ROLE_AUDIENCE: Readonly<Record<ReviewRole, StepAudience>> = {
  ASSESSOR: 'assessors',
  LEAD_ASSESSOR: 'lead_assessors',
  TPB: 'tpb',
  PPU: 'ppu',
};

/** Statuses that still need each role (the worklist counts them as pending for that role). */
export const ROLE_PENDING: Readonly<Record<ReviewRole, readonly QaStatus[]>> = {
  ASSESSOR: ['pending'],
  LEAD_ASSESSOR: ['pending'],
  TPB: ['pending_tpb_review'],
  PPU: ['pending_ppu', 'unresolved'],
};

/** The round each reviewing role works in; TPB and PPU only ever see round 2. */
const ROLE_ROUND: Readonly<Partial<Record<ReviewRole, 1 | 2>>> = { ASSESSOR: 1, LEAD_ASSESSOR: 2 };

/**
 * F-056: is the row in the round of the role? A Lead's worklist lists one result in both rounds (F-036), and `pending`
 * is the status of both: a round-1 pending waits for the assessors, a round-2 one for the Lead. A row without `round`
 * (an older server) counts for every role, as before.
 */
export function inRoleRound(role: ReviewRole, row: Pick<OvRow, 'round'>): boolean {
  const round = ROLE_ROUND[role];
  return row.round === undefined || round === undefined || row.round === round;
}

/**
 * Does this row still need the role's work? The status list above, in the role's own round (F-056), plus one case the
 * status alone cannot tell (design 7.6): an Assessor's `assessed` from a round-1 sign-off is still
 * pending work in step 1, while an F-034 `assessed` (the assessment ended, or the step closed)
 * is not. A sign-off leaves the page writable (`open`); an ended one reads read-only.
 */
export function isPendingFor(role: ReviewRole, row: Pick<OvRow, 'status' | 'open' | 'round'>): boolean {
  if (!inRoleRound(role, row)) return false;
  if (ROLE_PENDING[role].includes(row.status)) return true;
  return role === 'ASSESSOR' && row.status === 'assessed' && row.open;
}

/** Statuses an older server's row (no `round`) is counted in Round 1 by; every other one is Round 2. */
const ROUND_ONE_STATUSES: readonly QaStatus[] = ['pending', 'assessed', 'not_finished', 'returned_to_program', 'clarification_requested'];

/** F-056: the row's round, from the server (F-036); by its status only on an older server without it. */
export const roundOf = (r: Pick<OvRow, 'round' | 'status'>): 1 | 2 => r.round ?? (ROUND_ONE_STATUSES.includes(r.status) ? 1 : 2);

/** Round 1 results nobody has signed off yet: pending or not finished, the same reading as the FR-13 reminder. */
const isRoundOnePending = (r: OvRow) => roundOf(r) === 1 && (r.status === 'pending' || r.status === 'not_finished');

const PAGE = 100;
/** Safety stop: 50 pages of 100 results per timeline. */
const MAX_PAGES = 50;

/** Every worklist row of one timeline, page by page. */
export function allRows(api: AssessmentApi, timelineId: number): Observable<readonly OvRow[]> {
  let pages = 0;
  return api.worklist(timelineId, { limit: PAGE, sort: 'code', dir: 'asc' }).pipe(
    expand((page) => (page.nextCursor && ++pages < MAX_PAGES ? api.worklist(timelineId, { limit: PAGE, sort: 'code', dir: 'asc', cursor: page.nextCursor }) : EMPTY)),
    map((page) => page.rows.map((r) => toRow(timelineId, r))),
    reduce((all, rows) => [...all, ...rows], [] as OvRow[]),
  );
}

function toRow(timelineId: number, r: WorklistRow): OvRow {
  return {
    timelineId,
    code: r.resultCode,
    ...(r.round === undefined ? {} : { round: r.round }),
    status: r.status,
    program: r.program,
    type: r.resultType,
    assessedBy: r.assessedBy.length ? reviewersLabel(r.assessedBy) : null,
    open: r.readOnlyReason === null,
  };
}

const fromTimeline = (t: Timeline): OvTimeline => ({
  id: t.id,
  name: t.name,
  kind: t.kind,
  status: t.status,
  allPrograms: t.allPrograms,
  programIds: t.programIds,
  allResultTypes: t.allResultTypes,
  resultTypeKeys: t.resultTypeKeys,
  steps: t.steps.map((s) => ({ name: s.name, audience: s.audience, round: s.round, opensAt: s.opensAt, closesAt: s.closesAt, state: s.state, position: s.position })),
  ...(t.roundTwoHasResults === undefined ? {} : { roundTwoHasResults: t.roundTwoHasResults }),
});

/**
 * A reviewer sees only their own step of each timeline (the timelines endpoint is admin-only). F-036: a Lead holds two
 * roles here (Assessor step 1, Lead step 3), so each role reads its own step from `roleSteps`; `step` (the one in force)
 * only on an older server without it.
 */
export const fromWorklistTimeline = (t: WorklistTimeline, role: ReviewRole): OvTimeline => {
  const audience = ROLE_AUDIENCE[role];
  const step = t.roleSteps ? (t.roleSteps.find((s) => s.role === role) ?? null) : t.step;
  const full = t.steps?.length
    ? [...t.steps]
        .sort((a, b) => a.position - b.position)
        .map(
          (s): OvStep => ({
            name: s.name,
            audience: s.audience,
            round: s.audience === 'assessors' || s.audience === 'programs' ? 1 : 2,
            opensAt: s.opensAt,
            closesAt: s.closesAt,
            state: s.status,
            yours: s.audience === audience,
            position: s.position,
          }),
        )
    : null;
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    status: 'live',
    allPrograms: true,
    programIds: [],
    allResultTypes: true,
    resultTypeKeys: [],
    steps: step
      ? [{ name: step.name, audience, round: audience === 'assessors' || audience === 'programs' ? 1 : 2, opensAt: step.opensAt, closesAt: step.closesAt, state: step.state, yours: true, position: step.position }]
      : [],
    ...(full ? { allSteps: full } : { onlyYourStep: true }),
  };
};

/** Admin: the active cycle's timelines that are not finished, with the rows of the live ones. */
export function loadAdmin(cycles: CyclesApi, api: AssessmentApi): Observable<OvData> {
  return cycles.list().pipe(
    switchMap((list) => {
      const cycle = list.find((c) => c.status === 'active');
      return cycle ? cycles.timelines(cycle.id) : of([] as readonly Timeline[]);
    }),
    switchMap((list) => {
      const timelines = list.filter((t) => t.status !== 'finished').map(fromTimeline);
      const live = timelines.filter((t) => t.status === 'live');
      if (!live.length) return of({ timelines, rows: [] });
      return forkJoin(live.map((t) => allRows(api, t.id))).pipe(map((rows) => ({ timelines, rows: rows.flat() })));
    }),
  );
}

/** A reviewing role: the timelines where the user holds it, with their own worklist rows. */
export function loadRole(api: AssessmentApi, role: ReviewRole): Observable<OvData> {
  return api.timelines().pipe(
    switchMap(({ timelines: list }) => {
      const timelines = list.filter((t) => t.roles.includes(role)).map((t) => fromWorklistTimeline(t, role));
      if (!timelines.length) return of({ timelines, rows: [] });
      return forkJoin(timelines.map((t) => allRows(api, t.id))).pipe(map((rows) => ({ timelines, rows: rows.flat() })));
    }),
  );
}

// ---------- Derived views (pure) ----------

const day = (moment: string) => moment.slice(0, 10);
/**
 * "28 Nov" from `2026-11-28T23:59`; the year stays when it is not this year in Rome, the QA clock ("25 Jan 2027",
 * UX-22), so a date of next year never reads as this one.
 */
export function shortDay(moment: string, today: string = todayInRome()): string {
  const text = formatDay(day(moment));
  return day(moment).slice(0, 4) === today.slice(0, 4) ? text.replace(/\s+\d{4}$/, '') : text;
}

/** Whole days from today in Rome to a moment's day (0 = today). */
export function daysUntil(moment: string, today: string = todayInRome()): number {
  const ms = Date.UTC(+day(moment).slice(0, 4), +day(moment).slice(5, 7) - 1, +day(moment).slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.round(ms / 864e5);
}

export const daysLeftText = (days: number) => (days <= 0 ? 'today' : days === 1 ? '1 day left' : `${days} days left`);

export const currentStep = (t: OvTimeline) => t.steps.find((s) => s.state === 'in_progress') ?? null;

/**
 * The steps of the whole timeline when known: a reviewer's `steps` holds only their own step, the full list is `allSteps`
 * (an older back sends none: `onlyYourStep`). Labels about the timeline must read this, never the reviewer's own step alone.
 */
const knownSteps = (t: OvTimeline) => t.allSteps ?? t.steps;

/** "Closes 23 Jul (4 days left)" · "Starts 01 Sep" · "Waiting for results to be loaded" · "Closed 30 Nov". */
export function whenText(t: OvTimeline, today?: string): string {
  if (t.status === 'waiting_for_load') return 'Waiting for results to be loaded';
  const steps = knownSteps(t);
  const now = steps.find((s) => s.state === 'in_progress');
  if (now) return `Closes ${shortDay(now.closesAt, today)} (${daysLeftText(daysUntil(now.closesAt, today))})`;
  const next = steps.find((s) => s.state === 'upcoming');
  if (next) return `Starts ${shortDay(next.opensAt, today)}`;
  const last = steps.at(-1);
  return last ? `Closed ${shortDay(last.closesAt, today)}` : 'No steps';
}

/**
 * round-two-sync-guard (RSG-R-4): the Lead step is open (server state) and Round 2 is empty. Only admin lanes carry
 * `roundTwoHasResults`; `undefined` (older server, reviewer lane) is unknown, never a warning (RSG-N-3).
 */
export const laneWarn = (t: OvTimeline): boolean =>
  t.roundTwoHasResults === false && knownSteps(t).some((s) => s.audience === 'lead_assessors' && s.state === 'in_progress');

/**
 * What the "Progress by timeline" row says when it has no progress to count. Derived from every known step, not only the open
 * one (a timeline whose steps are all closed has no open step and used to read "Not started"). `undefined` = truly not started.
 * When only the reviewer's own step is known, a closed step says "Your step closed", never "Completed" (the timeline may go on).
 */
export function laneNote(t: OvTimeline): string | undefined {
  if (t.status === 'waiting_for_load') return undefined;
  const steps = knownSteps(t);
  const name = (s: OvStep) => (s.audience ? AUDIENCE_SHORT[s.audience] : s.name);
  // The warning belongs to the Lead step: with two steps open (an early move), name the Lead one, never the first.
  const warn = laneWarn(t);
  const now = (warn && steps.find((s) => s.audience === 'lead_assessors' && s.state === 'in_progress')) || steps.find((s) => s.state === 'in_progress');
  if (now) return `${name(now)} step open${warn ? ' · nothing in Round 2 yet' : ''}`;
  if (!steps.some((s) => s.state === 'closed')) return undefined;
  const next = steps.find((s) => s.state === 'upcoming');
  if (next) return `Next: ${name(next)}`;
  return t.onlyYourStep ? 'Your step closed' : 'Completed';
}

/** Rows still in QA (Auto-validated knowledge products are not assessed). */
export const inQa = (rows: readonly OvRow[]) => rows.filter((r) => r.status !== 'auto_validated');

/**
 * Progress of a timeline's open step. Only the assessors' step can be measured with today's data (a result leaves
 * "pending" once its assessment ends); the later steps have no per-step total in the worklist, so they show none.
 */
export function stepProgress(t: OvTimeline, rows: readonly OvRow[]): { done: number; of: number; pct: number } | null {
  const now = currentStep(t);
  if (!now || now.audience !== 'assessors') return null;
  // F-056: the step measures round 1 only; a round-2 pending waits for the Lead, not for the assessors.
  const mine = inQa(rows.filter((r) => r.timelineId === t.id && roundOf(r) === 1));
  if (!mine.length) return null;
  const done = mine.filter((r) => r.status !== 'pending').length;
  return { done, of: mine.length, pct: Math.round((done / mine.length) * 100) };
}

export interface StatusBucket {
  readonly key: string;
  readonly label: string;
  readonly status: QaStatus;
  readonly n: number;
}

/** Counts by status for the hero; `pending` split by round (F-056). */
export function heroCounts(rows: readonly OvRow[]) {
  const count = (s: QaStatus) => rows.filter((r) => r.status === s).length;
  const pendingIn = (round: 1 | 2) => rows.filter((r) => r.status === 'pending' && roundOf(r) === round).length;
  return {
    pending: pendingIn(1),
    // F-056: a round-2 re-entry waiting for the lead assessor (step 3).
    leadPending: pendingIn(2),
    // F-034: finished by the assessor, step 2 not started.
    assessed: count('assessed'),
    // FR-9: a round-1 result nobody finished before the step-1 close (the Admin's worklist only).
    notFinished: count('not_finished'),
    withProgram: count('returned_to_program'),
    clarification: count('clarification_requested'),
    tpbPending: count('pending_tpb_review'),
    ppuPending: count('pending_ppu'),
    unresolved: count('unresolved'),
    qa: count('quality_assessed'),
    total: inQa(rows).length,
  };
}

/**
 * "Progress by result type" from real rows: Round 1, Round 2 and quality assessed per type, least advanced first.
 * F-056: by the row's round, not its status (a round-2 pending is Round 2), plus the round-1 results nobody signed off.
 */
export function typeRows(rows: readonly OvRow[]) {
  const by = new Map<string, { key: string; type: string; r1: number; r2: number; qa: number; r1Pending: number }>();
  for (const r of inQa(rows)) {
    const row = by.get(r.type.key) ?? { key: r.type.key, type: r.type.label, r1: 0, r2: 0, qa: 0, r1Pending: 0 };
    if (r.status === 'quality_assessed') row.qa++;
    else if (roundOf(r) === 1) row.r1++;
    else row.r2++;
    if (isRoundOnePending(r)) row.r1Pending++;
    by.set(r.type.key, row);
  }
  return [...by.values()]
    .map((c) => {
      const total = c.r1 + c.r2 + c.qa;
      return { ...c, total: fmt(total), qaText: fmt(c.qa), r1PendingText: fmt(c.r1Pending), pct: Math.round((c.qa / (total || 1)) * 100) };
    })
    .sort((a, b) => a.pct - b.pct);
}
