import { EarlyCellRef, EarlyTarget } from './loads.models';

/**
 * Early move of step-1 results to step 2 (assessors → programs), as the QA server sends it (ADMIN only).
 * Contract: `docs/specs/changes/move-ahead-early-step-two/front-contract.md` (source of truth
 * `server/src/assessment/models/step-two-readiness.model.ts` and `step-two-move.model.ts`). Copied by hand: keep it in sync.
 * A move to step 2 is not a load: it is synchronous (200, one transaction) and has its own history.
 */

/** Why a move to step 2 cannot start now (`available: false`); the matrix still comes for reading. */
export type StepTwoUnavailableReason = 'STEP_NOT_ASSESSORS' | 'NO_PROGRAMS_STEP' | 'WINDOW_CLOSED' | 'CYCLE_CLOSED';

/**
 * Counts of one cell (or the totals). `assessed`, `wouldNotFinish` and `notAssessed` are DISJOINT and sum to the open
 * candidates: never add `wouldNotFinish` on top of `assessed` (§ 1). `moved` counts apart (they are not candidates).
 */
export interface StepTwoCounts {
  /** Every assessor who wrote on the result gave Finish, nothing changed after it, and the step-1 close would end it. */
  readonly assessed: number;
  /** The rest: no Finish by someone who wrote on it, changed after a Finish, or never opened. */
  readonly notAssessed: number;
  /** Assessed, but the close would mark it not finished (unreviewed fields, no live comment). Reported apart. */
  readonly wouldNotFinish: number;
  /** Results an earlier move already took to step 2. */
  readonly moved: number;
}

export interface StepTwoReadinessCell extends EarlyCellRef, StepTwoCounts {
  /** May be `null` when the catalog does not know the program. */
  readonly programCode: string | null;
  /** `notAssessed == 0 && wouldNotFinish == 0 && assessed > 0`. A cell with only `moved` is not ready. */
  readonly ready: boolean;
}

/** `GET /timelines/:id/step-two-moves/readiness` (ADMIN). Every state answers 200; no Reporting read, so no 503. */
export interface StepTwoReadiness {
  readonly available: boolean;
  /** Only when not available. The list may grow: an unknown reason shows as plain text, never an error. */
  readonly reason?: StepTwoUnavailableReason | (string & {});
  /** The programs step the moved results enter (`round: 1`); `null` with `NO_PROGRAMS_STEP`. */
  readonly target: EarlyTarget | null;
  readonly cells: readonly StepTwoReadinessCell[];
  readonly totals: StepTwoCounts;
}

export interface StepTwoMoveCounts {
  /** Ended with a live comment: they go to the program. */
  readonly returned: number;
  /** Ended with nothing to fix. */
  readonly qualityAssessed: number;
}

/** `POST /timelines/:id/step-two-moves`: 200, the move is done (`returned + qualityAssessed` results moved). */
export interface StepTwoMoveResult {
  readonly id: number;
  readonly counts: StepTwoMoveCounts;
  readonly cells: readonly EarlyCellRef[];
}

/** `GET /timelines/:id/step-two-moves` row (newest first). */
export interface StepTwoMoveItem extends StepTwoMoveResult {
  readonly movedAt: string;
  readonly movedBy: { readonly id: number; readonly nickname: string | null };
}

/**
 * On the result detail of the SP, the assessor and the admin, only when the result was moved to step 2 early (§ 6);
 * the key is absent otherwise.
 */
export interface MovedToStepTwo {
  readonly at: string;
  readonly moveId: number;
}

/** Error codes of the step-two move the screen branches on (shared ones in `error-codes.ts`). */
export const STEP_TWO_ERROR = {
  /** 409: a chosen cell is not ready, has no candidate, is out of scope, or stopped being ready. Re-read the matrix. */
  CELLS_NOT_READY: 'EARLY_CELLS_NOT_READY',
  /** 409: step 1 is not in progress. */
  STEP_NOT_ASSESSORS: 'EARLY_STEP_NOT_ASSESSORS',
  /** 409: the timeline has no programs step. */
  NO_PROGRAMS_STEP: 'EARLY_NO_PROGRAMS_STEP',
  WINDOW_CLOSED: 'LOADS_WINDOW_CLOSED',
  CYCLES_CLOSED: 'CYCLES_CLOSED',
  TIMELINES_NOT_FOUND: 'TIMELINES_NOT_FOUND',
  /** 409: the same key is still being processed; retry later with the SAME key. */
  IDEMPOTENCY_IN_PROGRESS: 'IDEMPOTENCY_IN_PROGRESS',
  /** 422: the key was used for another body; start again with a new key. */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
} as const;
