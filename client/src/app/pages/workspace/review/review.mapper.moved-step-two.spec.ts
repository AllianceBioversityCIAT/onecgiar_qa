import { withdrawOpen } from './review.mapper';

// @akili-spec changes/move-ahead-early-step-two (front contract § 6: assessor writes on a moved result are refused)
describe('withdrawOpen — a result moved to step 2 early', () => {
  const MOVED = { at: '2026-11-05T10:00:00.000Z', moveId: 1 };

  it('round 1: a comment can no longer be taken back (the server answers 409 ASSESSMENT_STEP_CLOSED)', () => {
    expect(withdrawOpen({ writable: false, readOnlyReason: 'finished', round: 1, movedToStepTwo: MOVED })).toBe(false);
    // An older server sends no round: it is round 1.
    expect(withdrawOpen({ writable: false, readOnlyReason: 'finished', movedToStepTwo: MOVED })).toBe(false);
    // Whatever `writable` says (an Admin acting as a role): the refusal is the same.
    expect(withdrawOpen({ writable: true, readOnlyReason: null, round: 1, movedToStepTwo: MOVED })).toBe(false);
  });

  it('a result that was not moved keeps the rule it had', () => {
    expect(withdrawOpen({ writable: false, readOnlyReason: 'finished', round: 1 })).toBe(true);
    expect(withdrawOpen({ writable: true, readOnlyReason: null, round: 1 })).toBe(true);
    expect(withdrawOpen({ writable: false, readOnlyReason: 'step_closed', round: 1 })).toBe(false);
  });

  it('round 2 (the Lead, after the result went on to step 3) is not touched by the mark', () => {
    expect(withdrawOpen({ writable: true, readOnlyReason: null, round: 2, movedToStepTwo: MOVED })).toBe(true);
    expect(withdrawOpen({ writable: false, readOnlyReason: 'finished', round: 2, movedToStepTwo: MOVED })).toBe(false);
  });
});
