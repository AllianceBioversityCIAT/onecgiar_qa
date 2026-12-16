// @akili-spec changes/move-ahead-early-step-two (MAS-NFR-3, W-4; design 6.4)
import { describe, expect, it } from 'vitest';
import { movedToStepTwoOf } from './moved-to-step-two.js';

// The detail key exists ONLY for a stamped membership: when and by which move.
const AT = new Date('2026-11-05T10:00:00Z');

describe('movedToStepTwoOf', () => {
  it('a stamped membership gives the instant (ISO) and the move id', () => {
    expect(
      movedToStepTwoOf({
        movedToStepTwo: true,
        movedToStepTwoAt: AT,
        stepTwoMoveId: 9,
      }),
    ).toEqual({
      movedToStepTwo: { at: '2026-11-05T10:00:00.000Z', moveId: 9 },
    });
  });

  it.each([
    ['nothing set', {}],
    ['flag false', { movedToStepTwo: false }],
    [
      'flag false with leftovers',
      { movedToStepTwo: false, movedToStepTwoAt: AT, stepTwoMoveId: 9 },
    ],
    [
      'flag true without the instant',
      { movedToStepTwo: true, stepTwoMoveId: 9 },
    ],
    [
      'flag true without the move',
      { movedToStepTwo: true, movedToStepTwoAt: AT },
    ],
    [
      'nulls',
      { movedToStepTwo: true, movedToStepTwoAt: null, stepTwoMoveId: null },
    ],
  ])(
    'an unstamped membership (%s) gives nothing, so the key is absent from the detail',
    (_name, membership) => {
      const detail = { round: 1, ...movedToStepTwoOf(membership) };

      expect(movedToStepTwoOf(membership)).toBeUndefined();
      expect(Object.keys(detail)).toEqual(['round']);
    },
  );
});
