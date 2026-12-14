// @akili-spec changes/move-ahead-early (MAE-R-3 withdraw scenario, MAE-R-8; design 7.4, DD-5, P-12)
import { describe, expect, it } from 'vitest';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type { TimelineViewStep } from '../admin-config/timelines/timeline-view.js';
import {
  enabledReviewerRows,
  isWithdrawWindowOpen,
  ROLE_STEPS,
} from './role-steps.js';

// Step 1 1-10 Nov, step 2 11-23 Nov, step 3 (Lead) 24-27 Nov, step 4 (TPB)
// 28 Nov - 2 Dec, Rome time (UTC+1 on those days).
const minute = (value: string) => value as RomeMinute;
const steps: TimelineViewStep[] = [
  {
    position: 1,
    audience: 'assessors',
    opensAt: minute('2026-11-01T09:00'),
    closesAt: minute('2026-11-10T17:30'),
  },
  {
    position: 2,
    audience: 'programs',
    opensAt: minute('2026-11-11T09:00'),
    closesAt: minute('2026-11-23T17:30'),
  },
  {
    position: 3,
    audience: 'lead_assessors',
    opensAt: minute('2026-11-24T09:00'),
    closesAt: minute('2026-11-27T17:30'),
  },
  {
    position: 4,
    audience: 'tpb',
    opensAt: minute('2026-11-28T09:00'),
    closesAt: minute('2026-12-02T17:30'),
  },
];
const timing = (utc: string, hasLoad = true) => ({
  steps,
  now: nowInRome(new Date(utc)),
  hasLoad,
});

/** Step 2 closed at 23 Nov 17:30, step 3 opens 24 Nov 09:00 (the gap). */
const GAP_2_3 = '2026-11-23T20:00:00Z';
const GAP_2_3_NEXT_MORNING = '2026-11-24T07:00:00Z';
const IN_STEP_3 = '2026-11-25T10:00:00Z';
const GAP_3_4 = '2026-11-27T20:00:00Z';
const AFTER_STEP_4 = '2026-12-03T10:00:00Z';

describe('earlyOpen is data on the role row (DD-5)', () => {
  it('is true on LEAD_ASSESSOR and TPB only; absent elsewhere', () => {
    expect(
      ROLE_STEPS.filter((row) => row.earlyOpen === true).map((row) => row.role),
    ).toEqual(['LEAD_ASSESSOR', 'TPB']);
    expect(
      enabledReviewerRows()
        .filter((row) => row.earlyOpen === undefined)
        .map((row) => row.role),
    ).toEqual(['ASSESSOR', 'PPU']);
  });

  it('leaves every dateBound as it was (PPU alone has no date window)', () => {
    expect(
      ROLE_STEPS.filter((row) => row.dateBound === false).map(
        (row) => row.role,
      ),
    ).toEqual(['PPU']);
    expect(
      ROLE_STEPS.filter((row) => row.dateBound !== undefined).map(
        (row) => row.role,
      ),
    ).toEqual(['PPU']);
  });
});

describe('the round-2 withdraw window in the gap (MAE-R-3 Withdraw before step 3 opens)', () => {
  it('Withdraw before step 3 opens: open for a result moved early, step 2 closed and step 3 upcoming', () => {
    expect(isWithdrawWindowOpen(timing(GAP_2_3), 2, true)).toBe(true);
    expect(isWithdrawWindowOpen(timing(GAP_2_3_NEXT_MORNING), 2, true)).toBe(
      true,
    );
  });

  it('closed in the same gap for a result not moved, as today', () => {
    expect(isWithdrawWindowOpen(timing(GAP_2_3), 2)).toBe(false);
    expect(isWithdrawWindowOpen(timing(GAP_2_3), 2, false)).toBe(false);
  });

  it('a round-1 comment never gets the early window', () => {
    expect(isWithdrawWindowOpen(timing(GAP_2_3), 1, true)).toBe(false);
  });

  it('Step 3 closed: stays closed for a moved result while step 4 is upcoming (MAE-R-3, DD-7)', () => {
    expect(isWithdrawWindowOpen(timing(GAP_3_4), 2, true)).toBe(false);
    expect(isWithdrawWindowOpen(timing(GAP_3_4), 2)).toBe(false);
  });

  it('does not reopen once the TPB step has closed', () => {
    expect(isWithdrawWindowOpen(timing(AFTER_STEP_4), 2, true)).toBe(false);
  });

  it('is open in step 3 whatever the stamp (unchanged)', () => {
    expect(isWithdrawWindowOpen(timing(IN_STEP_3), 2, true)).toBe(true);
    expect(isWithdrawWindowOpen(timing(IN_STEP_3), 2)).toBe(true);
  });
});
