// @akili-spec changes/reopen-step-one
import { afterAll, describe, expect, it } from 'vitest';
import type { StoredTimelineStep } from '../admin-config/timelines/timeline-rules.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import {
  checkReopenDates,
  classifyCandidate,
  endedAfterClose,
  reopenEligibility,
  type ReopenCandidate,
} from './step-reopen-rules.js';

// Expected values come from the FR-1 and FR-3 scenarios of
// changes/reopen-step-one and design 7 (step-reopen-rules, Selection); none is
// computed by the rules. The PROCESS zone is pinned away from Rome
// (America/Bogota, UTC-5, no daylight saving), the way
// ingestion/load-runner.spec.ts pins it (P-16), at module top level so it is set
// BEFORE any Date of the rows below is built (describe bodies run while the file
// is collected, before any beforeAll). Every instant of a row is an ISO `Z`
// string, so a row means the same instant on any machine; the pin makes a rule
// that leaned on the process zone (getHours, local formatting) miss by hours.

const minute = (value: string): RomeMinute => value as RomeMinute;

// Pinned at module top level, before any describe body builds a Date.
const zone = process.env.TZ;
process.env.TZ = 'America/Bogota';
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe('the zone of this spec', () => {
  it('runs in America/Bogota, not in Rome', () => {
    // January: Bogota is UTC-5 all year, so the offset is 300 minutes west.
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
    // 17:59 Bogota is 22:59Z, which is 23:59 in Rome in November (CET, UTC+1).
    expect(new Date(2026, 10, 6, 17, 59, 0).toISOString()).toBe(
      '2026-11-06T22:59:00.000Z',
    );
  });

  it('is in force for the instants of the rows (they read as Bogota local time)', () => {
    // The closing minute of the rows is 22:59Z: 17:59 in the pinned zone, not
    // 22:59 (UTC) nor 23:59 (Rome).
    expect(new Date('2026-11-06T22:59:00Z').getHours()).toBe(17);
  });
});

// Step 1 closes 6 Nov 23:59 Rome; step 2 runs 9 to 13 Nov; step 3 16 to 20 Nov.
function steps(): StoredTimelineStep[] {
  return [
    {
      position: 1,
      name: 'Assessors',
      audience: 'assessors',
      opensAt: minute('2026-11-02T00:00'),
      closesAt: minute('2026-11-06T23:59'),
    },
    {
      position: 2,
      name: 'Programs',
      audience: 'programs',
      opensAt: minute('2026-11-09T00:00'),
      closesAt: minute('2026-11-13T23:59'),
    },
    {
      position: 3,
      name: 'Lead assessors',
      audience: 'lead_assessors',
      opensAt: minute('2026-11-16T00:00'),
      closesAt: minute('2026-11-20T23:59'),
    },
  ];
}

describe('reopenEligibility (FR-1)', () => {
  const NOW_AFTER_CLOSE = minute('2026-11-07T09:00');

  it('is eligible: step 1 closed, step 2 upcoming, no program response, no round 2', () => {
    expect(
      reopenEligibility(steps(), NOW_AFTER_CLOSE, true, false, false),
    ).toStrictEqual({ eligible: true });
  });

  it('is eligible with step 2 in progress and no program response (T-12, option A)', () => {
    // Real dates through viewTimeline: step 2 opened at 00:00 on 7 Nov, now is 09:00.
    const rows = steps();
    rows[1] = { ...rows[1]!, opensAt: minute('2026-11-07T00:00') };
    expect(
      reopenEligibility(rows, NOW_AFTER_CLOSE, true, false, false),
    ).toStrictEqual({ eligible: true });
  });

  it('refuses a step 2 in progress once a program responded (REOPEN_PROGRAMS_RESPONDED)', () => {
    const rows = steps();
    rows[1] = { ...rows[1]!, opensAt: minute('2026-11-07T00:00') };
    expect(
      reopenEligibility(rows, NOW_AFTER_CLOSE, true, false, true),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_PROGRAMS_RESPONDED' });
  });

  it('refuses a step 2 still upcoming once a program responded: judged whatever step 2 reads', () => {
    expect(
      reopenEligibility(steps(), NOW_AFTER_CLOSE, true, false, true),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_PROGRAMS_RESPONDED' });
  });

  it('refuses a closed step 2 as REOPEN_STEP_TWO_STARTED, before the program-response check', () => {
    const rows = steps();
    rows[1] = {
      ...rows[1]!,
      opensAt: minute('2026-11-03T00:00'),
      closesAt: minute('2026-11-06T23:59'),
    };
    expect(
      reopenEligibility(rows, NOW_AFTER_CLOSE, true, false, true),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_STEP_TWO_STARTED' });
  });

  it('refuses a step 2 in progress when step 3 has also started (any step past step 2 not upcoming)', () => {
    const rows = steps();
    rows[1] = { ...rows[1]!, opensAt: minute('2026-11-07T00:00') };
    rows[2] = { ...rows[2]!, opensAt: minute('2026-11-07T05:00') };
    expect(
      reopenEligibility(rows, NOW_AFTER_CLOSE, true, false, false),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_STEP_TWO_STARTED' });
  });

  it('refuses when a step past step 2 has started although step 2 is upcoming', () => {
    const odd = steps();
    odd[2] = { ...odd[2]!, opensAt: minute('2026-11-05T00:00') };
    expect(
      reopenEligibility(odd, NOW_AFTER_CLOSE, true, false, false),
    ).toStrictEqual({
      eligible: false,
      code: 'REOPEN_STEP_TWO_STARTED',
    });
  });

  it('names the program response before round 2 when both hold', () => {
    expect(
      reopenEligibility(steps(), NOW_AFTER_CLOSE, true, true, true),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_PROGRAMS_RESPONDED' });
  });

  it('keeps REOPEN_ROUND_TWO_STARTED for round 2 with no program response', () => {
    expect(
      reopenEligibility(steps(), NOW_AFTER_CLOSE, true, true, false),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_ROUND_TWO_STARTED' });
  });

  it('refuses a step 1 in its closing minute (a step is open through :59)', () => {
    expect(
      reopenEligibility(
        steps(),
        minute('2026-11-06T23:59'),
        true,
        false,
        false,
      ),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_NOT_CLOSED' });
  });

  it('refuses a step 1 on hold (opened, no load): it reads upcoming', () => {
    expect(
      reopenEligibility(steps(), NOW_AFTER_CLOSE, false, false, false),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_NOT_CLOSED' });
  });

  it('step 2 in its opening minute is in progress: eligible with no program response (T-12; it refused before)', () => {
    expect(
      reopenEligibility(
        steps(),
        minute('2026-11-09T00:00'),
        true,
        false,
        false,
      ),
    ).toStrictEqual({ eligible: true });
  });

  it('step 2 stays open through :59 of its closing minute, and refuses from the next minute (REOPEN_STEP_TWO_STARTED)', () => {
    expect(
      reopenEligibility(
        steps(),
        minute('2026-11-13T23:59'),
        true,
        false,
        false,
      ),
    ).toStrictEqual({ eligible: true });
    expect(
      reopenEligibility(
        steps(),
        minute('2026-11-14T00:00'),
        true,
        false,
        false,
      ),
    ).toStrictEqual({ eligible: false, code: 'REOPEN_STEP_TWO_STARTED' });
  });

  // Every step-1 state x step-2 state x program-response x round-2 state. Order
  // of refusal: step 1 not closed, then step 2 closed (a later step started),
  // then a program responded, then round 2 started. Step 2 in progress with no
  // program response is eligible (T-12, option A).
  const step1Nows = {
    closed: minute('2026-11-07T09:00'),
    in_progress: minute('2026-11-04T10:00'),
    upcoming: minute('2026-11-01T10:00'),
  } as const;
  const step2Shapes = {
    upcoming: { opensAt: '2026-11-09T00:00', closesAt: '2026-11-13T23:59' },
    in_progress: { opensAt: '2026-11-03T00:00', closesAt: '2026-11-13T23:59' },
    closed: { opensAt: '2026-10-20T00:00', closesAt: '2026-11-05T23:59' },
  } as const;
  const matrix: {
    s1: keyof typeof step1Nows;
    s2: keyof typeof step2Shapes;
    pr: boolean;
    r2: boolean;
    want: string;
  }[] = [];
  for (const s1 of ['closed', 'in_progress', 'upcoming'] as const) {
    for (const s2 of ['upcoming', 'in_progress', 'closed'] as const) {
      for (const pr of [false, true]) {
        for (const r2 of [false, true]) {
          const want =
            s1 !== 'closed'
              ? 'REOPEN_NOT_CLOSED'
              : s2 === 'closed'
                ? 'REOPEN_STEP_TWO_STARTED'
                : pr
                  ? 'REOPEN_PROGRAMS_RESPONDED'
                  : r2
                    ? 'REOPEN_ROUND_TWO_STARTED'
                    : 'ELIGIBLE';
          matrix.push({ s1, s2, pr, r2, want });
        }
      }
    }
  }
  it.each(matrix)(
    'step 1 $s1 / step 2 $s2 / program responded=$pr / round 2 started=$r2 -> $want',
    ({ s1, s2, pr, r2, want }) => {
      const rows = steps();
      rows[1] = {
        ...rows[1]!,
        opensAt: minute(step2Shapes[s2].opensAt),
        closesAt: minute(step2Shapes[s2].closesAt),
      };
      const got = reopenEligibility(rows, step1Nows[s1], true, r2, pr);
      expect(got).toStrictEqual(
        want === 'ELIGIBLE'
          ? { eligible: true }
          : { eligible: false, code: want },
      );
    },
  );
});

describe('checkReopenDates (FR-1, P-2)', () => {
  const NOW = minute('2026-11-07T09:00');

  it('accepts a close in the future and a later step 2 opening', () => {
    expect(
      checkReopenDates({
        steps: steps(),
        closesAt: '2026-11-10T23:59',
        stepTwoOpensAt: '2026-11-11T00:00',
        now: NOW,
      }),
    ).toStrictEqual([]);
  });

  it('accepts a close in the future when step 2 does not move', () => {
    expect(
      checkReopenDates({
        steps: steps(),
        closesAt: '2026-11-08T23:59',
        now: NOW,
      }),
    ).toStrictEqual([]);
  });

  it('accepts a close in the current minute (the step is open through :59)', () => {
    expect(
      checkReopenDates({
        steps: steps(),
        closesAt: '2026-11-07T09:00',
        now: NOW,
      }),
    ).toStrictEqual([]);
  });

  it('refuses a new close one minute before now with BEFORE_TODAY', () => {
    expect(
      checkReopenDates({
        steps: steps(),
        closesAt: '2026-11-07T08:59',
        now: NOW,
      }),
    ).toStrictEqual([{ field: 'steps[0].closesAt', code: 'BEFORE_TODAY' }]);
  });

  it('refuses a close at or past step 2 opening when step 2 does not move', () => {
    expect(
      checkReopenDates({
        steps: steps(),
        closesAt: '2026-11-09T00:00',
        now: NOW,
      }),
    ).toStrictEqual([
      { field: 'steps[1].opensAt', code: 'OVERLAPS_PREVIOUS_STEP' },
    ]);
  });

  it('refuses a step 2 that opens after it closes', () => {
    expect(
      checkReopenDates({
        steps: steps(),
        closesAt: '2026-11-13T23:59',
        stepTwoOpensAt: '2026-11-14T00:00',
        now: NOW,
      }),
    ).toStrictEqual([
      { field: 'steps[1].closesAt', code: 'CLOSES_BEFORE_OPENS' },
    ]);
  });

  it('refuses a new close in the daylight-saving hour that does not exist', () => {
    // 28 Mar 2027 02:30 is skipped in Rome. Later steps are moved past it so
    // the only problem is the moment itself.
    const later = steps().map((s, i) => ({
      ...s,
      opensAt: minute(`2027-03-${29 + i}T00:00`),
      closesAt: minute(`2027-03-${29 + i}T23:59`),
    }));
    expect(
      checkReopenDates({
        steps: later,
        closesAt: '2027-03-28T02:30',
        now: NOW,
      }),
    ).toStrictEqual([{ field: 'steps[0].closesAt', code: 'DST_HOUR' }]);
  });
});

describe('endedAfterClose (C-6, P-16)', () => {
  // Step 1 closed at 06 Nov 23:59 Rome (CET = UTC+1 = 6 h ahead of Bogota).
  const CLOSE = minute('2026-11-06T23:59');
  const rows: { name: string; at: Date; after: boolean }[] = [
    {
      name: 'in the closing minute, first second (23:59:00 Rome)',
      at: new Date('2026-11-06T22:59:00Z'),
      after: false,
    },
    {
      name: 'in the closing minute, last second (23:59:59 Rome)',
      at: new Date('2026-11-06T22:59:59Z'),
      after: false,
    },
    {
      name: 'one minute later (00:00 Rome, 7 Nov)',
      at: new Date('2026-11-06T23:00:00Z'),
      after: true,
    },
    {
      name: 'one minute earlier (23:58 Rome)',
      at: new Date('2026-11-06T22:58:00Z'),
      after: false,
    },
    {
      name: 'days later',
      at: new Date('2026-11-09T13:00:00Z'),
      after: true,
    },
  ];
  it.each(rows)('$name -> $after', ({ at, after }) => {
    expect(endedAfterClose(at, CLOSE)).toBe(after);
  });
});

describe('classifyCandidate (FR-3, DD-3, DD-11)', () => {
  const CLOSE = minute('2026-11-06T23:59');
  const base: ReopenCandidate = {
    roundOneUnfinishedAt: null,
    status: null,
    finishedAt: null,
    endedBySystem: false,
    finishedAsAdmin: false,
    qaedReleaseSent: false,
    movedToStepTwoAt: null,
  };
  const movedAt = new Date('2026-11-03T10:00:00Z');
  const inClosingMinute = new Date('2026-11-06T22:59:30Z');
  const oneMinuteLater = new Date('2026-11-06T23:00:00Z');
  const beforeClose = new Date('2026-11-05T14:00:00Z');

  const table: {
    name: string;
    row: Partial<ReopenCandidate>;
    want: string;
  }[] = [
    {
      name: 'a not-finished mark goes back',
      row: { roundOneUnfinishedAt: new Date('2026-11-06T23:00:05Z') },
      want: 'back',
    },
    {
      name: 'a system end goes back',
      row: {
        status: 'returned',
        finishedAt: new Date('2026-11-06T23:00:05Z'),
        endedBySystem: true,
      },
      want: 'back',
    },
    {
      name: 'an Admin end in the closing minute is excluded',
      row: {
        status: 'returned',
        finishedAt: inClosingMinute,
        finishedAsAdmin: true,
      },
      want: 'excluded',
    },
    {
      name: 'an Admin end one minute later goes back',
      row: {
        status: 'returned',
        finishedAt: oneMinuteLater,
        finishedAsAdmin: true,
      },
      want: 'back',
    },
    {
      name: 'an end with no flags before the close is excluded',
      row: { status: 'returned', finishedAt: beforeClose },
      want: 'excluded',
    },
    {
      name: 'an end with no flags after the close is excluded (neither Admin nor system)',
      row: { status: 'returned', finishedAt: oneMinuteLater },
      want: 'excluded',
    },
    {
      name: 'no assessment and no mark (released at load) is excluded',
      row: {},
      want: 'excluded',
    },
    {
      name: 'a system-ended qaed with the release sent is kept',
      row: {
        status: 'quality_assessed',
        finishedAt: oneMinuteLater,
        endedBySystem: true,
        qaedReleaseSent: true,
      },
      want: 'keptQaed',
    },
    {
      name: 'a system-ended qaed with the release unsent goes back',
      row: {
        status: 'quality_assessed',
        finishedAt: oneMinuteLater,
        endedBySystem: true,
        qaedReleaseSent: false,
      },
      want: 'back',
    },
    {
      name: 'an Admin qaed after the close with the release sent is kept',
      row: {
        status: 'quality_assessed',
        finishedAt: oneMinuteLater,
        finishedAsAdmin: true,
        qaedReleaseSent: true,
      },
      want: 'keptQaed',
    },
    {
      name: 'a returned end whose release was sent still goes back (only qaed is kept)',
      row: {
        status: 'returned',
        finishedAt: oneMinuteLater,
        endedBySystem: true,
        qaedReleaseSent: true,
      },
      want: 'back',
    },
    {
      name: 'a qaed end by a person before the close is excluded, not kept',
      row: {
        status: 'quality_assessed',
        finishedAt: beforeClose,
        qaedReleaseSent: true,
      },
      want: 'excluded',
    },
    // @akili-spec changes/reopen-step-one P-24
    {
      name: 'a system-ended returned membership moved early to step 2 is excluded (P-24)',
      row: {
        status: 'returned',
        finishedAt: movedAt,
        endedBySystem: true,
        movedToStepTwoAt: movedAt,
      },
      want: 'excluded',
    },
    {
      name: 'a system-ended qaed with an unsent release moved early to step 2 is excluded (P-24)',
      row: {
        status: 'quality_assessed',
        finishedAt: movedAt,
        endedBySystem: true,
        qaedReleaseSent: false,
        movedToStepTwoAt: movedAt,
      },
      want: 'excluded',
    },
    {
      name: 'a system-ended returned membership not moved early still goes back (P-24 control)',
      row: { status: 'returned', finishedAt: movedAt, endedBySystem: true },
      want: 'back',
    },
    {
      name: 'a system-ended qaed with an unsent release not moved early still goes back (P-24 control)',
      row: {
        status: 'quality_assessed',
        finishedAt: movedAt,
        endedBySystem: true,
        qaedReleaseSent: false,
      },
      want: 'back',
    },
  ];
  it.each(table)('$name -> $want', ({ row, want }) => {
    expect(classifyCandidate({ ...base, ...row }, CLOSE)).toBe(want);
  });
});
