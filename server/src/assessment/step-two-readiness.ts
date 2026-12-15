// @akili-spec changes/move-ahead-early-step-two
import type { CycleStatus } from '../database/drizzle/schema/cycles.js';
import { compareMinutes, type RomeMinute } from '../admin-config/rome-date.js';
import { syncWindow } from '../ingestion/load-rules.js';
import { closeOutcome, unreviewedKeys } from './assessment-rules.js';

// Pure rules of the step-1 readiness matrix (move-ahead-early-step-two design
// 7.1, MAS-R-1). Time is always passed in; nothing here reads a clock or a
// store. "Would not finish" is the step-1 close's own outcome rule
// (`unreviewedKeys` + `closeOutcome`), never a copy of it (P-6, P-7).

export type StepTwoUnavailableReason =
  'STEP_NOT_ASSESSORS' | 'NO_PROGRAMS_STEP' | 'WINDOW_CLOSED' | 'CYCLE_CLOSED';

/** What the time gate reads of a timeline step. */
export interface StepTwoStep {
  position: number;
  name: string;
  audience: string;
  opensAt: RomeMinute;
  closesAt: RomeMinute;
}

/** The programs step a move enters (design 6.1: round 1, the `programs` step). */
export interface StepTwoTarget {
  round: 1;
  stepPosition: number;
  stepName: string;
}

export interface StepTwoTimeGate {
  /** The first reason a move cannot start now; `null` = the time gate is open. */
  reason: StepTwoUnavailableReason | null;
  /** `null` when the timeline has no `programs` step. */
  target: StepTwoTarget | null;
}

/**
 * Design 7.1 step 5, in its order: the cycle, the window (the LAST step's
 * closing minute is still open), then the step in force by date must be the
 * `assessors` step and be in progress (upcoming and closed both read "not
 * assessors"), then the programs step must exist. `target` is the programs step
 * whenever it exists, also when the gate is closed for another reason.
 */
export function stepTwoTimeGate(input: {
  cycleStatus: CycleStatus;
  steps: readonly StepTwoStep[];
  now: RomeMinute;
}): StepTwoTimeGate {
  const { cycleStatus, steps, now } = input;
  const programs = steps.find((step) => step.audience === 'programs');
  const target: StepTwoTarget | null = programs
    ? { round: 1, stepPosition: programs.position, stepName: programs.name }
    : null;

  // The last step whose opening minute has passed; step 1 before any opens.
  let first: StepTwoStep | undefined;
  let inForce: StepTwoStep | undefined;
  let last: StepTwoStep | undefined;
  for (const step of steps) {
    if (first === undefined || step.position < first.position) first = step;
    if (last === undefined || step.position > last.position) last = step;
    if (
      compareMinutes(step.opensAt, now) <= 0 &&
      (inForce === undefined || step.position > inForce.position)
    ) {
      inForce = step;
    }
  }
  const current = inForce ?? first;
  // A timeline without steps is corrupt data (FR-9 of *timelines*).
  if (current === undefined || last === undefined) {
    throw new Error('A timeline has no steps');
  }

  const window = syncWindow(cycleStatus, last.closesAt, now);
  if (window === 'CYCLES_CLOSED') return { reason: 'CYCLE_CLOSED', target };
  if (window === 'LOADS_WINDOW_CLOSED') {
    return { reason: 'WINDOW_CLOSED', target };
  }

  const inProgress =
    compareMinutes(current.opensAt, now) <= 0 &&
    compareMinutes(current.closesAt, now) >= 0;
  if (current.audience !== 'assessors' || !inProgress) {
    return { reason: 'STEP_NOT_ASSESSORS', target };
  }
  if (!programs) return { reason: 'NO_PROGRAMS_STEP', target };
  return { reason: null, target };
}

/** One reviewer row of a candidate's step-1 assessment. */
export interface StepTwoReviewer {
  /** The last sign-off; `null` when the user wrote but never signed off. */
  signedAt: Date | null;
  /** The last write that is not a sign-off; `null` for a user who only signed off. */
  lastChangeAt: Date | null;
}

/** A step-1 candidate as the readiness needs it: its cell and what the outcome rule reads. */
export interface StepTwoCandidate {
  programClarisaId: number;
  resultTypeKey: string;
  /** The step-1 assessment exists (somebody opened the result). */
  opened: boolean;
  /** Every reviewer row of the assessment, an Admin acting as Assessor included. */
  reviewers: readonly StepTwoReviewer[];
  /** Field key to validated, from the assessment. */
  validations: ReadonlyMap<string, boolean>;
  /** Live (not withdrawn, not deleted) commented field keys. */
  liveCommentedKeys: readonly string[];
  /** The Assessed field keys of the version in force. */
  assessedKeys: readonly string[];
}

/** A cell of the matrix that already holds results moved by an earlier move. */
export interface StepTwoMovedCell {
  programClarisaId: number;
  resultTypeKey: string;
  count: number;
}

export type StepTwoClass = 'assessed' | 'not_assessed' | 'would_not_finish';

/**
 * Design 7.1 step 2 (DD-3). Assessed: the assessment has at least one reviewer
 * row and EVERY row (an Admin acting as Assessor included) has `signed_at` set
 * and no change later than it. A change in the same second as the Finish is not
 * later (strict `>`, the rule "changed later by" uses, P-20). A result nobody
 * opened has no row: not Assessed. An Assessed candidate the close would not
 * finish (the shared outcome, P-6) is `would_not_finish`.
 */
export function classifyCandidate(candidate: StepTwoCandidate): StepTwoClass {
  const { reviewers } = candidate;
  const signedByAll =
    candidate.opened &&
    reviewers.length > 0 &&
    reviewers.every(
      (row) =>
        row.signedAt !== null &&
        !(row.lastChangeAt !== null && row.lastChangeAt > row.signedAt),
    );
  if (!signedByAll) return 'not_assessed';
  const unreviewed = unreviewedKeys(
    candidate.assessedKeys,
    candidate.validations,
    candidate.liveCommentedKeys,
  );
  const outcome = closeOutcome(
    candidate.liveCommentedKeys.length > 0,
    unreviewed,
    candidate.opened,
  );
  return outcome === 'not_finished' ? 'would_not_finish' : 'assessed';
}

export interface StepTwoCellCounts {
  programId: number;
  resultTypeKey: string;
  /** Candidates every reviewer signed, with nothing changed later, that the close would finish. */
  assessed: number;
  /** Candidates not Assessed. */
  notAssessed: number;
  /** Assessed candidates the close would not finish (disjoint from `assessed`). */
  wouldNotFinish: number;
  /** Round-1 results of the cell an earlier move already ended. */
  moved: number;
  /** `notAssessed == 0 && wouldNotFinish == 0 && assessed > 0`. A cell with only `moved` is not ready. */
  ready: boolean;
}

const cellKey = (programId: number, resultTypeKey: string) =>
  `${programId}\u0000${resultTypeKey}`;

/** Design 7.1: the counts of each cell, ordered by program id then result type. */
export function stepTwoReadiness(input: {
  candidates: readonly StepTwoCandidate[];
  moved: readonly StepTwoMovedCell[];
}): StepTwoCellCounts[] {
  const cells = new Map<string, StepTwoCellCounts>();
  const cellOf = (programId: number, resultTypeKey: string) => {
    const key = cellKey(programId, resultTypeKey);
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        programId,
        resultTypeKey,
        assessed: 0,
        notAssessed: 0,
        wouldNotFinish: 0,
        moved: 0,
        ready: false,
      };
      cells.set(key, cell);
    }
    return cell;
  };

  for (const candidate of input.candidates) {
    const cell = cellOf(candidate.programClarisaId, candidate.resultTypeKey);
    const verdict = classifyCandidate(candidate);
    if (verdict === 'assessed') cell.assessed++;
    else if (verdict === 'would_not_finish') cell.wouldNotFinish++;
    else cell.notAssessed++;
  }
  for (const move of input.moved) {
    cellOf(move.programClarisaId, move.resultTypeKey).moved += move.count;
  }
  for (const cell of cells.values()) {
    cell.ready =
      cell.notAssessed === 0 && cell.wouldNotFinish === 0 && cell.assessed > 0;
  }
  return [...cells.values()].sort(
    (a, b) =>
      a.programId - b.programId ||
      a.resultTypeKey.localeCompare(b.resultTypeKey),
  );
}

/** The same counts summed over the cells (design 6.1 `totals`). */
export function stepTwoTotals(cells: readonly StepTwoCellCounts[]) {
  const totals = { assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 0 };
  for (const cell of cells) {
    totals.assessed += cell.assessed;
    totals.notAssessed += cell.notAssessed;
    totals.wouldNotFinish += cell.wouldNotFinish;
    totals.moved += cell.moved;
  }
  return totals;
}
