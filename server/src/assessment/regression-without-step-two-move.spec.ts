// @akili-spec changes/move-ahead-early-step-two (MAS-R-8, MAS-NFR-1; design 2, 7.3, DD-5, DD-8)
import { describe, expect, it } from 'vitest';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type {
  TimelineStepState,
  TimelineViewStep,
} from '../admin-config/timelines/timeline-view.js';
import { clarificationOpen } from './scope.js';
import { movedToStepTwoOf } from './moved-to-step-two.js';
import {
  audienceStepState,
  programsAnswerableFor,
  programsStepStarted,
  programsVisibleFor,
} from './role-steps.js';
import { commentsVisibleIn } from './sp-view/sp-thread.js';

// The regression table of MAS-R-8: with the stamp absent, every predicate of
// design 7.3 answers as it did before this spec. Every expected value below is
// written by hand from the code of origin/staging at 35ac639d (the code this
// branch would have had with no step-two work), read with
// `git show 35ac639d:server/src/...`; none comes from calling a current
// function. The pre-change rules were:
//   sp-thread.ts   commentsVisibleIn(state)  = state is 'in_progress' or 'closed'
//   role-steps.ts  programsStepStarted(t)    = the programs step is 'in_progress' or 'closed'
//   sp-response.service.ts / sp-view.service.ts / worklist.service.ts / scope.ts
//                  the answer gate          = the programs step is 'in_progress'
//   scope.ts       clarificationOpen(t, a)   = a && programs step state === 'in_progress'

type State = TimelineStepState | null;

// [state, visible before, answerable before]
const BEFORE: ReadonlyArray<readonly [State, boolean, boolean]> = [
  [null, false, false],
  ['upcoming', false, false],
  ['in_progress', true, true],
  ['closed', true, false],
];

describe('the step-2 predicates with the stamp absent equal the pre-change rule', () => {
  describe.each(BEFORE)(
    'programs step state %s',
    (state, visibleBefore, answerableBefore) => {
      it(`visible is ${visibleBefore} with no argument and with moved=false`, () => {
        expect(programsVisibleFor(state)).toBe(visibleBefore);
        expect(programsVisibleFor(state, false)).toBe(visibleBefore);
      });

      it(`commentsVisibleIn is ${visibleBefore} with no argument and with moved=false`, () => {
        expect(commentsVisibleIn(state)).toBe(visibleBefore);
        expect(commentsVisibleIn(state, false)).toBe(visibleBefore);
      });

      it(`answerable is ${answerableBefore} with no argument and with moved=false`, () => {
        expect(programsAnswerableFor(state)).toBe(answerableBefore);
        expect(programsAnswerableFor(state, false)).toBe(answerableBefore);
      });
    },
  );
});

describe('programsStepStarted, scope.clarificationOpen and the programs-step state judged on a real timeline with no stamp', () => {
  const minute = (value: string) => value as RomeMinute;
  // Step 1 2 to 20 Nov, step 2 23 Nov to 4 Dec, step 3 7 to 18 Dec 2026.
  const steps: TimelineViewStep[] = [
    {
      position: 1,
      audience: 'assessors',
      opensAt: minute('2026-11-02T09:00'),
      closesAt: minute('2026-11-20T17:30'),
    },
    {
      position: 2,
      audience: 'programs',
      opensAt: minute('2026-11-23T09:00'),
      closesAt: minute('2026-12-04T17:30'),
    },
    {
      position: 3,
      audience: 'lead_assessors',
      opensAt: minute('2026-12-07T09:00'),
      closesAt: minute('2026-12-18T17:30'),
    },
  ];
  const at = (now: string, hasLoad = true) => ({
    steps,
    now: minute(now),
    hasLoad,
  });

  // [label, now, hasLoad, programs step state, started before, clarification open before (authored)]
  it.each([
    ['before step 1', '2026-11-01T09:00', true, 'upcoming', false],
    ['in step 1', '2026-11-10T09:00', true, 'upcoming', false],
    ['the gap after step 1', '2026-11-21T10:00', true, 'upcoming', false],
    ['the first minute of step 2', '2026-11-23T09:00', true, 'in_progress', true],
    ['inside step 2', '2026-11-25T09:00', true, 'in_progress', true],
    ['the last minute of step 2', '2026-12-04T17:30', true, 'in_progress', true],
    ['after step 2', '2026-12-05T10:00', true, 'closed', true],
    ['in step 3', '2026-12-08T09:00', true, 'closed', true],
    ['on hold (no load yet) inside step 2', '2026-11-25T09:00', false, 'upcoming', false],
  ] as const)(
    '%s',
    (_label, now, hasLoad, programsState, startedBefore) => {
      const timing = at(now, hasLoad);
      expect(audienceStepState('programs', timing)).toBe(programsState);
      expect(programsStepStarted(timing)).toBe(startedBefore);
      expect(programsStepStarted(timing, false)).toBe(startedBefore);
      // Pre-change: authored && the programs step is exactly in progress.
      const openBefore = programsState === 'in_progress';
      expect(clarificationOpen(timing, true)).toBe(openBefore);
      expect(clarificationOpen(timing, true, false)).toBe(openBefore);
      expect(clarificationOpen(timing, false)).toBe(false);
      expect(clarificationOpen(timing, false, false)).toBe(false);
    },
  );

  it('a timeline with no programs step is never started and never open for a clarification', () => {
    const noPrograms = {
      steps: [steps[0]!, steps[2]!],
      now: minute('2026-12-08T09:00'),
      hasLoad: true,
    };
    expect(programsStepStarted(noPrograms)).toBe(false);
    expect(clarificationOpen(noPrograms, true)).toBe(false);
  });
});

describe('movedToStepTwoOf: an unstamped membership adds no key', () => {
  it.each([
    ['no stamp fields at all', {}],
    ['movedToStepTwo false', { movedToStepTwo: false }],
    [
      'movedToStepTwo false with the columns present',
      {
        movedToStepTwo: false,
        movedToStepTwoAt: null,
        stepTwoMoveId: null,
      },
    ],
    [
      'the flag true but no instant or move id (never emitted as a half mark)',
      { movedToStepTwo: true, movedToStepTwoAt: null, stepTwoMoveId: null },
    ],
  ])('%s -> undefined, so a spread adds nothing', (_label, membership) => {
    expect(movedToStepTwoOf(membership)).toBeUndefined();
    expect(Object.keys({ a: 1, ...movedToStepTwoOf(membership) })).toEqual([
      'a',
    ]);
  });
});
