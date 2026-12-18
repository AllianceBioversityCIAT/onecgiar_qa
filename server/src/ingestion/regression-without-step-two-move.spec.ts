// @akili-spec changes/move-ahead-early-step-two (MAS-R-8, MAS-NFR-1; design 2, 7.5, DD-6)
import { describe, expect, it } from 'vitest';
import type { CycleStatus } from '../database/drizzle/schema/cycles.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { earlyTimeGate, type EarlyStep } from './early-readiness.js';

// The step-3 time gate with no cell chained (`byMove` absent or false) answers
// as it did before this spec. Every expected reason is written by hand from
// `earlyTimeGate` of origin/staging at 35ac639d (read with `git show`), which
// reads: the cycle first (closed -> CYCLE_CLOSED), then the window (now past
// the LAST step's closing minute -> WINDOW_CLOSED), then the step in force by
// date must be `programs` AND in progress (else STEP_NOT_PROGRAMS), then the
// Lead step must exist (else NO_LEAD_STEP). None comes from a current call.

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
const TARGET = { round: 2, stepPosition: 3, stepName: 'Step 3' };

// [label, now, reason before]
const ACTIVE_CYCLE = [
  ['before step 1 opens', '2026-11-01T09:00', 'STEP_NOT_PROGRAMS'],
  ['in step 1', '2026-11-10T09:00', 'STEP_NOT_PROGRAMS'],
  ['the last minute of step 1', '2026-11-20T17:30', 'STEP_NOT_PROGRAMS'],
  ['the gap after step 1', '2026-11-21T10:00', 'STEP_NOT_PROGRAMS'],
  ['the first minute of step 2', '2026-11-23T09:00', null],
  ['inside step 2', '2026-11-25T09:00', null],
  ['the last minute of step 2', '2026-12-04T17:30', null],
  ['one minute after step 2', '2026-12-04T17:31', 'STEP_NOT_PROGRAMS'],
  ['the gap before step 3', '2026-12-05T10:00', 'STEP_NOT_PROGRAMS'],
  // round-two-move-existing-only: the Lead step in force opens the gate.
  ['inside step 3', '2026-12-08T09:00', null],
  ['the last minute of step 3', '2026-12-18T17:30', null],
  ['one minute after the last step', '2026-12-18T17:31', 'WINDOW_CLOSED'],
] as const;

describe('earlyTimeGate with no chained cell answers as before (MAS-R-8)', () => {
  describe.each([
    ['the flag left out', undefined],
    ['byMove false', false],
  ] as const)('%s', (_flag, byMove) => {
    const gate = (
      now: string,
      cycleStatus: CycleStatus = 'active',
      from: readonly EarlyStep[] = steps,
    ) =>
      earlyTimeGate({
        cycleStatus,
        steps: from,
        now: minute(now),
        ...(byMove === undefined ? {} : { byMove }),
      });

    it.each(ACTIVE_CYCLE)(
      'active cycle, %s (%s) -> %s',
      (_label, now, reason) => {
        expect(gate(now)).toEqual({ reason, target: TARGET });
      },
    );

    it('a closed cycle is CYCLE_CLOSED at every clock, the first check', () => {
      for (const [, now] of ACTIVE_CYCLE) {
        expect(gate(now, 'closed')).toEqual({
          reason: 'CYCLE_CLOSED',
          target: TARGET,
        });
      }
    });

    it('inside step 2 with no Lead step: NO_LEAD_STEP and no target', () => {
      const noLead = steps.filter((s) => s.audience !== 'lead_assessors');
      expect(gate('2026-11-25T09:00', 'active', noLead)).toEqual({
        reason: 'NO_LEAD_STEP',
        target: null,
      });
    });

    it('in step 1 with no Lead step: still STEP_NOT_PROGRAMS, target null', () => {
      const noLead = steps.filter((s) => s.audience !== 'lead_assessors');
      expect(gate('2026-11-10T09:00', 'active', noLead)).toEqual({
        reason: 'STEP_NOT_PROGRAMS',
        target: null,
      });
    });
  });
});
