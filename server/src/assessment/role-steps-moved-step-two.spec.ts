// @akili-spec changes/move-ahead-early-step-two (MAS-R-4, MAS-R-8; design 7.3, DD-5, P-22)
import { describe, expect, it } from 'vitest';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type {
  TimelineStepState,
  TimelineViewStep,
} from '../admin-config/timelines/timeline-view.js';
import {
  programsAnswerableFor,
  programsStepStarted,
  programsVisibleFor,
} from './role-steps.js';
import { commentsVisibleIn } from './sp-view/sp-thread.js';

// The two predicates of design 7.3: today's rule plus `upcoming` for a stamped
// membership, and never `closed` for answering. The grid is the whole table.

const STATES: Array<TimelineStepState | null> = [
  null,
  'upcoming',
  'in_progress',
  'closed',
];

describe('programsVisibleFor: today in_progress or closed; a stamped membership adds upcoming', () => {
  it.each([
    // [state, moved, visible]
    [null, false, false],
    ['upcoming', false, false],
    ['in_progress', false, true],
    ['closed', false, true],
    [null, true, false],
    ['upcoming', true, true],
    ['in_progress', true, true],
    ['closed', true, true],
  ] as const)('state %s, moved %s -> %s', (state, moved, visible) => {
    expect(programsVisibleFor(state, moved)).toBe(visible);
  });

  it("with the stamp absent it is today's rule exactly (MAS-R-8): the argument defaults to unmoved", () => {
    for (const state of STATES) {
      expect(programsVisibleFor(state)).toBe(
        state === 'in_progress' || state === 'closed',
      );
    }
  });
});

describe('programsAnswerableFor: today in_progress; a stamped membership adds upcoming; closed never', () => {
  it.each([
    [null, false, false],
    ['upcoming', false, false],
    ['in_progress', false, true],
    ['closed', false, false],
    [null, true, false],
    ['upcoming', true, true],
    ['in_progress', true, true],
    ['closed', true, false],
  ] as const)('state %s, moved %s -> %s', (state, moved, answerable) => {
    expect(programsAnswerableFor(state, moved)).toBe(answerable);
  });

  it("with the stamp absent it is today's rule exactly (MAS-R-8)", () => {
    for (const state of STATES) {
      expect(programsAnswerableFor(state)).toBe(state === 'in_progress');
    }
  });

  it('keeps comments visible after step 2 closes while refusing answers: the two predicates differ exactly on closed', () => {
    for (const moved of [false, true]) {
      expect(programsVisibleFor('closed', moved)).toBe(true);
      expect(programsAnswerableFor('closed', moved)).toBe(false);
    }
  });
});

describe('commentsVisibleIn is the visible predicate (P-22)', () => {
  it.each(STATES)(
    'state %s agrees with programsVisibleFor, stamped or not',
    (state) => {
      expect(commentsVisibleIn(state)).toBe(programsVisibleFor(state));
      expect(commentsVisibleIn(state, true)).toBe(
        programsVisibleFor(state, true),
      );
    },
  );
});

describe("programsStepStarted per row (P-12): the timeline flag OR the row's stamp", () => {
  const minute = (value: string) => value as RomeMinute;
  const steps: TimelineViewStep[] = [
    {
      position: 1,
      audience: 'assessors',
      opensAt: minute('2026-11-01T00:00'),
      closesAt: minute('2026-11-10T23:59'),
    },
    {
      position: 2,
      audience: 'programs',
      opensAt: minute('2026-11-15T00:00'),
      closesAt: minute('2026-11-20T23:59'),
    },
  ];
  const at = (utc: string) => ({
    steps,
    now: nowInRome(new Date(utc)),
    hasLoad: true,
  });
  const IN_STEP_1 = '2026-11-05T10:00:00Z';
  const UPCOMING = '2026-11-12T10:00:00Z';
  const IN_STEP_2 = '2026-11-16T10:00:00Z';
  const CLOSED = '2026-11-25T10:00:00Z';

  it.each([
    [IN_STEP_1, false, false],
    [UPCOMING, false, false],
    [IN_STEP_2, false, true],
    [CLOSED, false, true],
    [IN_STEP_1, true, true],
    [UPCOMING, true, true],
    [IN_STEP_2, true, true],
    [CLOSED, true, true],
  ] as const)('clock %s, stamped %s -> started %s', (utc, moved, started) => {
    expect(programsStepStarted(at(utc), moved)).toBe(started);
  });

  it('without the argument it is the timeline flag alone, as before', () => {
    expect(programsStepStarted(at(UPCOMING))).toBe(false);
    expect(programsStepStarted(at(IN_STEP_2))).toBe(true);
  });

  it('a timeline with no programs step is never started, stamped or not', () => {
    const none = {
      steps: [steps[0]!],
      now: nowInRome(new Date(CLOSED)),
      hasLoad: true,
    };
    expect(programsStepStarted(none)).toBe(false);
    expect(programsStepStarted(none, true)).toBe(false);
  });
});
