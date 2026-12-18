// @akili-spec changes/move-ahead-early-step-two
import type { RomeMinute } from '../admin-config/rome-date.js';
import {
  cellsInStepTwoByMove,
  earlyTimeGate,
  inByMoveWindow,
  type EarlyStep,
} from './early-readiness.js';

// MAS-R-6, design 7.5, DD-6, P-17: the pure rules of the chain to step 3.
// Timeline: step 1 (assessors) 2 to 20 Nov, step 2 (programs) 23 Nov to 4 Dec,
// step 3 (lead_assessors) 7 to 18 Dec 2026. Expected values are literals.

const minute = (value: string) => value as RomeMinute;
const steps: EarlyStep[] = [
  {
    position: 1,
    name: 'Step 1',
    audience: 'assessors',
    opensAt: minute('2026-11-02T09:00'),
    closesAt: minute('2026-11-20T17:30'),
    round: 1,
  },
  {
    position: 2,
    name: 'Step 2',
    audience: 'programs',
    opensAt: minute('2026-11-23T09:00'),
    closesAt: minute('2026-12-04T17:30'),
    round: 1,
  },
  {
    position: 3,
    name: 'Step 3',
    audience: 'lead_assessors',
    opensAt: minute('2026-12-07T09:00'),
    closesAt: minute('2026-12-18T17:30'),
    round: 2,
  },
];

const IN_STEP_1 = minute('2026-11-10T09:00');
const IN_GAP = minute('2026-11-21T10:00');
const IN_STEP_2 = minute('2026-11-25T09:00');
const AFTER_STEP_2 = minute('2026-12-05T10:00');
const IN_STEP_3 = minute('2026-12-08T09:00');

const gate = (now: RomeMinute, byMove?: boolean) =>
  earlyTimeGate({
    cycleStatus: 'active',
    steps,
    now,
    ...(byMove === undefined ? {} : { byMove }),
  });

describe('inByMoveWindow (design 7.5, N-1)', () => {
  it.each([
    ['step 1 in progress', IN_STEP_1, true],
    ['step 1 closed, step 2 still upcoming (the gap)', IN_GAP, true],
    ['step 2 in progress by date', IN_STEP_2, false],
    ['step 2 closed, step 3 not open yet', AFTER_STEP_2, false],
    ['step 3 in force', IN_STEP_3, false],
  ])('%s: %s', (_label, now, expected) => {
    expect(inByMoveWindow(steps, now)).toBe(expected);
  });
});

describe('earlyTimeGate with byMove (MAS-R-6)', () => {
  it("without the flag the answers are today's: step 1, the gap, step 2 after it and step 3", () => {
    expect(gate(IN_STEP_1).reason).toBe('STEP_NOT_PROGRAMS');
    expect(gate(IN_GAP).reason).toBe('STEP_NOT_PROGRAMS');
    expect(gate(IN_STEP_2).reason).toBeNull();
    expect(gate(AFTER_STEP_2).reason).toBe('STEP_NOT_PROGRAMS');
    // round-two-move-existing-only: the Lead step in force is open (catch-up move).
    expect(gate(IN_STEP_3).reason).toBeNull();
  });

  it('byMove opens the gate in step 1 and in the gap, with the Lead step as target', () => {
    for (const now of [IN_STEP_1, IN_GAP]) {
      expect(gate(now, true)).toEqual({
        reason: null,
        target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
      });
    }
  });

  it('byMove changes nothing outside the window: step 3 in force and the stretch after step 2 are still refused, step 2 by date is still open', () => {
    expect(gate(IN_STEP_3, true).reason).toBeNull();
    expect(gate(AFTER_STEP_2, true).reason).toBe('STEP_NOT_PROGRAMS');
    expect(gate(IN_STEP_2, true)).toEqual(gate(IN_STEP_2));
    expect(gate(IN_STEP_2, false)).toEqual(gate(IN_STEP_2));
  });

  it('byMove does not lift the other reasons: no Lead step, a closed window, a closed cycle', () => {
    const withoutLead = steps.slice(0, 2);
    expect(
      earlyTimeGate({
        cycleStatus: 'active',
        steps: withoutLead,
        now: IN_STEP_1,
        byMove: true,
      }).reason,
    ).toBe('NO_LEAD_STEP');
    expect(
      earlyTimeGate({
        cycleStatus: 'active',
        steps,
        now: minute('2026-12-19T09:00'),
        byMove: true,
      }).reason,
    ).toBe('WINDOW_CLOSED');
    expect(
      earlyTimeGate({
        cycleStatus: 'closed',
        steps,
        now: IN_STEP_1,
        byMove: true,
      }).reason,
    ).toBe('CYCLE_CLOSED');
  });
});

describe('cellsInStepTwoByMove (design 7.5)', () => {
  const cell = (
    programClarisaId: number,
    total: number,
    stamped: number,
    resultTypeKey = 'policy_change',
  ) => ({ programClarisaId, resultTypeKey, total, stamped });

  it('a cell is in step 2 by move when it has a stamped membership and every one is stamped', () => {
    expect(cellsInStepTwoByMove([cell(3, 2, 2), cell(9, 1, 1)])).toEqual([
      { programClarisaId: 3, resultTypeKey: 'policy_change' },
      { programClarisaId: 9, resultTypeKey: 'policy_change' },
    ]);
  });

  it('a cell with no stamp (never moved) is not', () => {
    expect(cellsInStepTwoByMove([cell(3, 4, 0)])).toEqual([]);
  });

  it('a cell that mixes moved and not-moved (close-ended or still open) results is not', () => {
    expect(cellsInStepTwoByMove([cell(3, 3, 2)])).toEqual([]);
  });

  it('judges each cell on its own: the same program with another type does not borrow the answer', () => {
    expect(
      cellsInStepTwoByMove([cell(3, 1, 1), cell(3, 2, 1, 'knowledge_product')]),
    ).toEqual([{ programClarisaId: 3, resultTypeKey: 'policy_change' }]);
  });
});
