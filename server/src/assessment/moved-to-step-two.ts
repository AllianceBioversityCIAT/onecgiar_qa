// @akili-spec changes/move-ahead-early-step-two (MAS-NFR-3, W-4, design 6.4)
// The mark a result moved to step 2 carries in the result detail: when it was
// moved and by which move (the move row names who). Present ONLY when the
// membership is stamped; an unstamped detail has no such key (as MAE DD-8).
import type { MembershipRecord } from './assessment.store.js';

/** `movedToStepTwo` of a result detail: the stamp's instant (ISO) and the `step_two_moves` id. */
export interface MovedToStepTwoMark {
  at: string;
  moveId: number;
}

/** The detail key for a stamped membership; `undefined` (so: spread nothing) when it is not stamped. */
export function movedToStepTwoOf(
  membership: Pick<
    MembershipRecord,
    'movedToStepTwo' | 'movedToStepTwoAt' | 'stepTwoMoveId'
  >,
): { movedToStepTwo: MovedToStepTwoMark } | undefined {
  const at = membership.movedToStepTwoAt;
  const moveId = membership.stepTwoMoveId;
  if (
    membership.movedToStepTwo !== true ||
    at === null ||
    at === undefined ||
    moveId === null ||
    moveId === undefined
  ) {
    return undefined;
  }
  return { movedToStepTwo: { at: at.toISOString(), moveId } };
}
