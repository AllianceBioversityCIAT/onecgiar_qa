// @akili-spec changes/move-ahead-early
// @akili-spec changes/move-ahead-early-step-two (MAS-R-6, design 7.5)
// @akili-spec changes/round-two-core-comments-only (RCC-R-2, design 6.3)
import type { CycleStatus } from '../database/drizzle/schema/cycles.js';
import { compareMinutes, type RomeMinute } from '../admin-config/rome-date.js';
import {
  skipVerdict,
  stepInForce,
  syncWindow,
  type CycleMembership,
} from './load-rules.js';
import type { FeedListItem } from './results-feed.port.js';

// Pure rules of the early-move readiness matrix (move-ahead-early design 7.1,
// MAE-R-1). Time is always passed in; nothing here reads a clock or a store.
// Eligibility is NOT re-implemented: a candidate is judged by the load's own
// `skipVerdict` (round 2), so a cell can never read ready when the load would
// not take every one of its results (S-2, DD-3).

export type EarlyUnavailableReason =
  | 'STEP_NOT_PROGRAMS'
  | 'ROUND_ONE_OPEN'
  | 'NO_LEAD_STEP'
  | 'WINDOW_CLOSED'
  | 'CYCLE_CLOSED';

/** What the time gate reads of a timeline step. */
export interface EarlyStep {
  position: number;
  name: string;
  audience: string;
  opensAt: RomeMinute;
  closesAt: RomeMinute;
  /** The stored QA round of the step. */
  round: number;
}

/** The Lead's step an early move enters (design 6.1: round 2, the `lead_assessors` step). */
export interface EarlyTarget {
  round: 2;
  stepPosition: number;
  stepName: string;
}

export interface EarlyTimeGate {
  /** The first reason an early move cannot start now; `null` = the time gate is open. Never `ROUND_ONE_OPEN` (a count, read by the caller). */
  reason: Exclude<EarlyUnavailableReason, 'ROUND_ONE_OPEN'> | null;
  /** `null` when the timeline has no `lead_assessors` step. */
  target: EarlyTarget | null;
}

/**
 * Design 7.2 step 2, in its order: the cycle, the window (the LAST step's
 * closing minute is still open), then the step in force by date must be the
 * `programs` step and be in progress, or the `lead_assessors` step in progress
 * (round-two-move-existing-only: a catch-up of the timeline's own results), then the Lead's step must
 * exist. `target` is the Lead's step whenever it exists, also when the gate is
 * closed for another reason.
 *
 * `byMove` (move-ahead-early-step-two MAS-R-6, DD-6) is true only when the
 * caller proved that every chosen cell is in step 2 by move. It lifts the
 * programs-step check, and only inside the by-move window (`inByMoveWindow`);
 * outside it the flag changes nothing, so every other state answers as before.
 */
export function earlyTimeGate(input: {
  cycleStatus: CycleStatus;
  steps: readonly EarlyStep[];
  now: RomeMinute;
  byMove?: boolean;
}): EarlyTimeGate {
  const { cycleStatus, steps, now } = input;
  const lead = steps.find((step) => step.audience === 'lead_assessors');
  const target: EarlyTarget | null = lead
    ? { round: 2, stepPosition: lead.position, stepName: lead.name }
    : null;

  // A timeline without steps is corrupt data (FR-9 of *timelines*): `stepInForce` throws on it.
  const inForce = stepInForce(steps, now);
  const last = steps.reduce((found, step) =>
    step.position > found.position ? step : found,
  );
  const gate = syncWindow(cycleStatus, last.closesAt, now);
  if (gate === 'CYCLES_CLOSED') return { reason: 'CYCLE_CLOSED', target };
  if (gate === 'LOADS_WINDOW_CLOSED') {
    return { reason: 'WINDOW_CLOSED', target };
  }

  const inProgress = compareMinutes(inForce.closesAt, now) >= 0;
  const programsInProgress = inForce.audience === 'programs' && inProgress;
  const chained = input.byMove === true && inByMoveWindow(steps, now);
  // round-two-move-existing-only: with the Lead step in force, the same
  // existing-only move brings the timeline's own returned and carried results
  // into round 2 without a normal load (which would also take new results).
  const leadCatchUp = inLeadWindow(steps, now);
  if (!programsInProgress && !chained && !leadCatchUp) {
    return { reason: 'STEP_NOT_PROGRAMS', target };
  }
  if (!lead) return { reason: 'NO_LEAD_STEP', target };
  return { reason: null, target };
}

/**
 * The by-move window (design 7.5, N-1): the step in force by date is the
 * `assessors` step, in progress or closed with the `programs` step still
 * upcoming (the step in force is the last one whose opening minute has passed,
 * so an assessors step in force means no later step has opened). In every other
 * state (step 2 in progress by date, step 3 or later in force) the early gate
 * answers exactly as before.
 */
export function inByMoveWindow(
  steps: readonly EarlyStep[],
  now: RomeMinute,
): boolean {
  return stepInForce(steps, now).audience === 'assessors';
}

/**
 * round-two-move-existing-only: the step in force by date is the
 * `lead_assessors` step and its closing minute is still open. There a move is a
 * catch-up, not an early move: a cell is ready with whatever is back, and the
 * results still waiting for their program are simply not taken.
 */
export function inLeadWindow(
  steps: readonly EarlyStep[],
  now: RomeMinute,
): boolean {
  const inForce = stepInForce(steps, now);
  return (
    inForce.audience === 'lead_assessors' &&
    compareMinutes(inForce.closesAt, now) >= 0
  );
}

/** A round-1 membership count of one cell, as the store reads it: how many under assessment, how many of them carry the move stamp. */
export interface RoundOneCellStamps {
  programClarisaId: number;
  resultTypeKey: string;
  /** Round-1 memberships of the cell that are neither auto-validated nor not-in-QA. */
  total: number;
  /** Of those, the ones stamped `moved_to_step_two_at`. */
  stamped: number;
}

/**
 * Design 7.5: the cells in step 2 by move: at least one membership stamped and
 * EVERY under-assessment round-1 membership of the cell stamped. A cell that
 * mixes moved and close-ended (or still open) results is not, and waits for
 * step 2 to start by date. `ended_at` is never read (P-23).
 */
export function cellsInStepTwoByMove(
  cells: readonly RoundOneCellStamps[],
): EarlyMovedCell[] {
  return cells
    .filter((cell) => cell.stamped > 0 && cell.stamped === cell.total)
    .map(({ programClarisaId, resultTypeKey }) => ({
      programClarisaId,
      resultTypeKey,
    }));
}

/** A membership as the readiness needs it: the skip rules' fields and the cell it belongs to. */
export interface EarlyMembership extends CycleMembership {
  resultCode: number;
  programClarisaId: number;
  resultTypeKey: string;
}

/**
 * A feed item as listed. Only `resultCode` and `submittedAt` are read: the
 * item's program and type are the result's CURRENT ones, and a cell is always
 * the round-1 membership's (DD-2), so they must never decide it.
 */
export type EarlyFeedItem = Pick<
  FeedListItem,
  'resultCode' | 'submittedAt' | 'program' | 'resultTypeKey'
>;

/** The cell of one membership moved early, read by its previous membership (DD-2). */
export interface EarlyMovedCell {
  programClarisaId: number;
  resultTypeKey: string;
}

export interface EarlyCellCounts {
  programId: number;
  resultTypeKey: string;
  /** Only in the by-move window, and only when true: the cell is in step 2 by move (MAS-R-6). */
  inStepTwo?: true;
  /** Returned candidates the feed shows submitted again after the return. */
  resubmitted: number;
  /** Candidates the step-1 close marked not finished, carried to the Lead. */
  carried: number;
  /** Candidates the load would not take: not submitted again, listed twice, not listed, or held elsewhere. */
  waiting: number;
  /** Round-2 memberships an early move already created. */
  moved: number;
  /** RCC-R-2: the codes counted in `resubmitted` and `carried`, ascending. */
  backCodes: number[];
  /** RCC-R-2: the codes counted in `waiting`, ascending. */
  waitingCodes: number[];
  /** `waiting == 0` (any `waiting` in the Lead window, `allowWaiting`) and `resubmitted + carried > 0`. A cell with only `moved` is not ready. */
  ready: boolean;
}

export interface EarlyReadinessInput {
  timelineId: number;
  now: RomeMinute;
  /** The scoped candidate-code read (design 7.1 step 1): it picks codes and decides nothing. */
  candidateCodes: readonly number[];
  /**
   * The load's own membership read of those codes (`findMemberships`), which has
   * already dropped the not-finished mark when the step-1 assessment ended (P-18).
   */
  memberships: readonly EarlyMembership[];
  /** Every item of the timeline's scope in the feed, one read. */
  feed: readonly EarlyFeedItem[];
  /** Round-2 memberships stamped as moved early, one entry each. */
  moved: readonly EarlyMovedCell[];
  /**
   * round-two-move-existing-only: true in the Lead window (`inLeadWindow`). A
   * cell is then ready when something is back, whatever still waits.
   */
  allowWaiting?: boolean;
}

const cellKey = (programId: number, resultTypeKey: string) =>
  `${programId}\u0000${resultTypeKey}`;

/**
 * The ONE definition of an early candidate (design 7.1 step 2), read by the
 * readiness matrix and by the early run so they can never disagree (S-2, DD-4):
 * the round-1 membership of the timeline that was returned, or is still open
 * with the step-1 close's not-finished mark, and has no round-2 row here.
 * `rows` are the cycle's memberships of ONE result code (the load's own
 * `findMemberships`, which has dropped the mark once the step-1 assessment
 * ended, P-18). Its program and type are the candidate's cell (DD-2).
 */
export function earlyCandidateRoundOne<M extends EarlyMembership>(
  timelineId: number,
  rows: readonly M[],
): M | undefined {
  const here = rows.filter((row) => row.timelineId === timelineId);
  const roundOne = here.find((row) => row.entryRound === 1);
  if (!roundOne) return undefined;
  // Already in round 2 here (moved early or loaded): not a candidate any more.
  if (here.some((row) => row.entryRound === 2)) return undefined;
  const returned =
    roundOne.endReason === 'returned' && roundOne.endedAt !== null;
  // The mark is already gone from the row when the step-1 assessment ended.
  const marked =
    roundOne.endedAt === null && roundOne.roundOneUnfinishedAt != null;
  return returned || marked ? roundOne : undefined;
}

/**
 * Design 7.1: the candidates of each cell, how many are back, how many wait and
 * how many were moved. A result belongs to the cell of its ROUND-1 membership
 * here (DD-2), never to the feed's current program or type: the program may
 * change them when it resubmits.
 */
export function earlyReadiness(input: EarlyReadinessInput): EarlyCellCounts[] {
  const { timelineId, now } = input;

  const holders = new Map<number, EarlyMembership[]>();
  for (const row of input.memberships) {
    holders.set(row.resultCode, [...(holders.get(row.resultCode) ?? []), row]);
  }
  const listed = new Map<
    number,
    { count: number; submittedAt: string | null }
  >();
  for (const item of input.feed) {
    const known = listed.get(item.resultCode);
    listed.set(item.resultCode, {
      count: (known?.count ?? 0) + 1,
      submittedAt: known ? known.submittedAt : item.submittedAt,
    });
  }

  const cells = new Map<string, EarlyCellCounts>();
  const cellOf = (programId: number, resultTypeKey: string) => {
    const key = cellKey(programId, resultTypeKey);
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        programId,
        resultTypeKey,
        resubmitted: 0,
        carried: 0,
        waiting: 0,
        moved: 0,
        backCodes: [],
        waitingCodes: [],
        ready: false,
      };
      cells.set(key, cell);
    }
    return cell;
  };

  for (const code of new Set(input.candidateCodes)) {
    const rows = holders.get(code) ?? [];
    const roundOne = earlyCandidateRoundOne(timelineId, rows);
    if (!roundOne) continue;

    const cell = cellOf(roundOne.programClarisaId, roundOne.resultTypeKey);
    const item = listed.get(code);
    if (item === undefined) {
      cell.waiting++;
      cell.waitingCodes.push(code);
      continue;
    }
    const verdict = skipVerdict({
      round: 2,
      timelineId,
      now,
      submittedAt: item.submittedAt,
      memberships: rows,
      duplicated: item.count > 1,
    });
    if (!('reason' in verdict) && verdict.kind === 'resubmitted') {
      cell.resubmitted++;
      cell.backCodes.push(code);
    } else if (!('reason' in verdict) && verdict.kind === 'carried') {
      cell.carried++;
      cell.backCodes.push(code);
    } else {
      cell.waiting++;
      cell.waitingCodes.push(code);
    }
  }

  for (const move of input.moved) {
    cellOf(move.programClarisaId, move.resultTypeKey).moved++;
  }

  for (const cell of cells.values()) {
    cell.backCodes.sort((a, b) => a - b);
    cell.waitingCodes.sort((a, b) => a - b);
    cell.ready =
      (input.allowWaiting === true || cell.waiting === 0) &&
      cell.resubmitted + cell.carried > 0;
  }
  return [...cells.values()].sort(
    (a, b) =>
      a.programId - b.programId ||
      a.resultTypeKey.localeCompare(b.resultTypeKey),
  );
}

/** The same counts summed over the cells (design 6.1 `totals`). */
export function earlyTotals(cells: readonly EarlyCellCounts[]) {
  const totals = { resubmitted: 0, carried: 0, waiting: 0, moved: 0 };
  for (const cell of cells) {
    totals.resubmitted += cell.resubmitted;
    totals.carried += cell.carried;
    totals.waiting += cell.waiting;
    totals.moved += cell.moved;
  }
  return totals;
}
