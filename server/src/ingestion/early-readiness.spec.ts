// @akili-spec changes/move-ahead-early
import type { RomeMinute } from '../admin-config/rome-date.js';
import {
  earlyReadiness,
  earlyTimeGate,
  earlyTotals,
  inLeadWindow,
  type EarlyFeedItem,
  type EarlyMembership,
  type EarlyStep,
} from './early-readiness.js';

// MAE-R-1 (readiness matrix) and design 7.1, with the expected counts written
// out as literals. Timeline 11, now = 2026-11-25 09:00 Rome, step 2 in progress.
// The programs are told apart by CLARISA id (SP02 = 2, SP03 = 3, SP09 = 9).

const NOW = '2026-11-25T09:00' as RomeMinute;
const TIMELINE = 11;
const RETURNED_AT = new Date('2026-11-24T10:00:00.000Z');
const BEFORE_RETURN = '2026-11-23T00:00:00.000Z';
const AFTER_RETURN = '2026-11-25T01:00:00.000Z';
const FAR = '2026-12-31T17:30' as RomeMinute;

let nextId = 1;

/** A round-1 membership of timeline 11 that the program got back (ended `returned`). */
function returned(
  resultCode: number,
  programClarisaId: number,
  resultTypeKey = 'policy_change',
): EarlyMembership {
  return {
    id: nextId++,
    resultCode,
    timelineId: TIMELINE,
    entryRound: 1,
    endedAt: RETURNED_AT,
    endReason: 'returned',
    programClarisaId,
    resultTypeKey,
    lastStepClosesAt: FAR,
  };
}

/** A round-1 membership still open that the step-1 close marked not finished. */
function marked(
  resultCode: number,
  programClarisaId: number,
  resultTypeKey = 'knowledge_product',
): EarlyMembership {
  return {
    id: nextId++,
    resultCode,
    timelineId: TIMELINE,
    entryRound: 1,
    endedAt: null,
    endReason: null,
    roundOneUnfinishedAt: new Date('2026-11-23T08:00:00.000Z'),
    programClarisaId,
    resultTypeKey,
    lastStepClosesAt: FAR,
  };
}

/** What the feed lists today: the result's CURRENT program and type, which can differ from round 1. */
function listed(
  resultCode: number,
  submittedAt: string | null,
  program = { clarisaId: 2, code: 'SP02' },
  resultTypeKey = 'policy_change',
): EarlyFeedItem {
  return { resultCode, submittedAt, program, resultTypeKey };
}

function readiness(
  memberships: EarlyMembership[],
  feed: EarlyFeedItem[],
  moved: Array<{ programClarisaId: number; resultTypeKey: string }> = [],
) {
  return earlyReadiness({
    timelineId: TIMELINE,
    now: NOW,
    candidateCodes: [...new Set(memberships.map((m) => m.resultCode))],
    memberships,
    feed,
    moved,
  });
}

describe('earlyReadiness (MAE-R-1, design 7.1)', () => {
  it('a returned result the feed shows submitted again after the return is resubmitted, and a cell whose candidates are all back is ready', () => {
    const cells = readiness(
      [returned(3001, 3), returned(3002, 3)],
      [
        listed(3001, AFTER_RETURN, { clarisaId: 3, code: 'SP03' }),
        listed(3002, AFTER_RETURN, { clarisaId: 3, code: 'SP03' }),
      ],
    );

    expect(cells).toEqual([
      {
        programId: 3,
        resultTypeKey: 'policy_change',
        resubmitted: 2,
        carried: 0,
        waiting: 0,
        moved: 0,
        backCodes: [3001, 3002],
        waitingCodes: [],
        ready: true,
      },
    ]);
  });

  it('a result the step-1 close marked not finished is carried, and carried counts as back', () => {
    const cells = readiness(
      [marked(3101, 3)],
      [
        listed(
          3101,
          BEFORE_RETURN,
          { clarisaId: 3, code: 'SP03' },
          'knowledge_product',
        ),
      ],
    );

    expect(cells).toEqual([
      {
        programId: 3,
        resultTypeKey: 'knowledge_product',
        resubmitted: 0,
        carried: 1,
        waiting: 0,
        moved: 0,
        backCodes: [3101],
        waitingCodes: [],
        ready: true,
      },
    ]);
  });

  it('a returned result submitted before the return is waiting, and one waiting result keeps its cell not ready although the others are back', () => {
    // SP01-like cell: 2 back and 1 waiting. If waiting were counted as back this cell would read ready.
    const cells = readiness(
      [returned(1001, 2), returned(1002, 2), returned(1003, 2)],
      [
        listed(1001, AFTER_RETURN),
        listed(1002, AFTER_RETURN),
        listed(1003, BEFORE_RETURN),
      ],
    );

    expect(cells).toEqual([
      {
        programId: 2,
        resultTypeKey: 'policy_change',
        resubmitted: 2,
        carried: 0,
        waiting: 1,
        moved: 0,
        backCodes: [1001, 1002],
        waitingCodes: [1003],
        ready: false,
      },
    ]);
  });

  it('a result submitted in the same second as the return is waiting (the load needs a strictly later submission)', () => {
    const cells = readiness(
      [returned(1004, 2)],
      [listed(1004, '2026-11-24T10:00:00.900Z')],
    );

    expect(cells[0]).toMatchObject({
      resubmitted: 0,
      waiting: 1,
      ready: false,
    });
  });

  it('a code the feed lists twice is waiting, as the load skips it (DUPLICATE_RESULT_CODE)', () => {
    const cells = readiness(
      [returned(1005, 2), returned(1006, 2)],
      [
        listed(1005, AFTER_RETURN),
        listed(1005, AFTER_RETURN),
        listed(1006, AFTER_RETURN),
      ],
    );

    expect(cells[0]).toMatchObject({
      resubmitted: 1,
      waiting: 1,
      ready: false,
    });
  });

  it('a candidate the feed does not list is waiting', () => {
    const cells = readiness(
      [returned(1007, 2), returned(1008, 2)],
      [listed(1007, AFTER_RETURN)],
    );

    expect(cells[0]).toMatchObject({
      resubmitted: 1,
      waiting: 1,
      ready: false,
    });
  });

  it('a candidate held by another timeline of the cycle is waiting: the load would skip it', () => {
    const own = returned(1009, 2);
    const elsewhere: EarlyMembership = {
      id: nextId++,
      resultCode: 1009,
      timelineId: 99,
      entryRound: 1,
      endedAt: null,
      endReason: null,
      programClarisaId: 2,
      resultTypeKey: 'policy_change',
      lastStepClosesAt: FAR,
    };

    const cells = readiness([own, elsewhere], [listed(1009, AFTER_RETURN)]);

    expect(cells[0]).toMatchObject({
      resubmitted: 0,
      waiting: 1,
      ready: false,
    });
  });

  it('a result already moved is counted as moved in the cell of its round-1 row, and a cell with only moved results is not ready', () => {
    const cells = readiness(
      [],
      [],
      [
        { programClarisaId: 4, resultTypeKey: 'policy_change' },
        { programClarisaId: 4, resultTypeKey: 'policy_change' },
      ],
    );

    expect(cells).toEqual([
      {
        programId: 4,
        resultTypeKey: 'policy_change',
        resubmitted: 0,
        carried: 0,
        waiting: 0,
        moved: 2,
        backCodes: [],
        waitingCodes: [],
        ready: false,
      },
    ]);
  });

  it('a candidate with a round-2 row in this timeline is not a candidate any more', () => {
    const roundOne = returned(1010, 2);
    const roundTwo: EarlyMembership = {
      ...roundOne,
      id: nextId++,
      entryRound: 2,
      endedAt: null,
      endReason: null,
    };

    const cells = readiness([roundOne, roundTwo], [listed(1010, AFTER_RETURN)]);

    expect(cells).toEqual([]);
  });

  it('a carried row whose step-1 assessment ended is not carried: the membership read already dropped the mark, so the row is not a candidate', () => {
    // `findMemberships` leaves `roundOneUnfinishedAt` out when the assessment ended (P-18).
    const endedAssessment: EarlyMembership = {
      ...marked(3102, 3),
      roundOneUnfinishedAt: undefined,
    };

    const cells = readiness(
      [endedAssessment, marked(3103, 3)],
      [
        listed(
          3102,
          BEFORE_RETURN,
          { clarisaId: 3, code: 'SP03' },
          'knowledge_product',
        ),
        listed(
          3103,
          BEFORE_RETURN,
          { clarisaId: 3, code: 'SP03' },
          'knowledge_product',
        ),
      ],
    );

    expect(cells).toEqual([
      expect.objectContaining({
        programId: 3,
        carried: 1,
        waiting: 0,
        ready: true,
      }),
    ]);
  });

  it('a result whose lead program changed on resubmit stays in its round-1 cell (SP09), not in the feed program (SP02)', () => {
    // Round 1: SP09. The feed lists it under SP02 now. SP02 has one other back result.
    const cells = readiness(
      [returned(2001, 9), returned(2002, 2)],
      [
        listed(2001, AFTER_RETURN, { clarisaId: 2, code: 'SP02' }),
        listed(2002, AFTER_RETURN, { clarisaId: 2, code: 'SP02' }),
      ],
    );

    expect(cells).toEqual([
      expect.objectContaining({ programId: 2, resubmitted: 1 }),
      expect.objectContaining({ programId: 9, resubmitted: 1, ready: true }),
    ]);
  });

  it('a result whose type changed on resubmit stays in its round-1 type', () => {
    const cells = readiness(
      [returned(2003, 2, 'policy_change')],
      [
        listed(
          2003,
          AFTER_RETURN,
          { clarisaId: 2, code: 'SP02' },
          'innovation_development',
        ),
      ],
    );

    expect(cells).toEqual([
      expect.objectContaining({
        resultTypeKey: 'policy_change',
        resubmitted: 1,
      }),
    ]);
  });

  it('orders the cells by program id and then result type, and totals sum the counts', () => {
    const cells = readiness(
      [
        returned(1, 3, 'b_type'),
        returned(2, 2, 'z_type'),
        returned(3, 2, 'a_type'),
        marked(4, 9),
      ],
      [
        listed(1, AFTER_RETURN),
        listed(2, BEFORE_RETURN),
        listed(3, AFTER_RETURN),
        listed(4, BEFORE_RETURN),
      ],
      [{ programClarisaId: 3, resultTypeKey: 'b_type' }],
    );

    expect(cells.map((c) => [c.programId, c.resultTypeKey])).toEqual([
      [2, 'a_type'],
      [2, 'z_type'],
      [3, 'b_type'],
      [9, 'knowledge_product'],
    ]);
    expect(earlyTotals(cells)).toEqual({
      resubmitted: 2,
      carried: 1,
      waiting: 1,
      moved: 1,
    });
  });
});

describe('earlyReadiness with allowWaiting (round-two-move-existing-only)', () => {
  it('a cell with something back is ready even while other results wait; one with nothing back is not', () => {
    const memberships = [
      returned(4001, 3),
      returned(4002, 3),
      returned(4003, 9),
    ];
    const feed = [
      listed(4001, AFTER_RETURN, { clarisaId: 3, code: 'SP03' }),
      listed(4002, BEFORE_RETURN, { clarisaId: 3, code: 'SP03' }),
      listed(4003, BEFORE_RETURN, { clarisaId: 9, code: 'SP09' }),
    ];
    const cells = earlyReadiness({
      timelineId: TIMELINE,
      now: NOW,
      candidateCodes: [4001, 4002, 4003],
      memberships,
      feed,
      moved: [],
      allowWaiting: true,
    });

    expect(cells).toEqual([
      {
        programId: 3,
        resultTypeKey: 'policy_change',
        resubmitted: 1,
        carried: 0,
        waiting: 1,
        moved: 0,
        backCodes: [4001],
        waitingCodes: [4002],
        ready: true,
      },
      {
        programId: 9,
        resultTypeKey: 'policy_change',
        resubmitted: 0,
        carried: 0,
        waiting: 1,
        moved: 0,
        backCodes: [],
        waitingCodes: [4003],
        ready: false,
      },
    ]);
    // Without the flag the same SP03 cell is held by its waiting result.
    expect(readiness(memberships, feed)[0].ready).toBe(false);
  });
});

describe('earlyTimeGate (design 7.2 step 2, MAE-R-1 reasons)', () => {
  const step = (
    position: number,
    audience: string,
    opensAt: string,
    closesAt: string,
  ): EarlyStep => ({
    position,
    name: `Step ${position}`,
    audience,
    opensAt: opensAt as RomeMinute,
    closesAt: closesAt as RomeMinute,
    round: position >= 3 ? 2 : 1,
  });
  const steps = [
    step(1, 'assessors', '2026-11-02T09:00', '2026-11-20T17:30'),
    step(2, 'programs', '2026-11-23T09:00', '2026-12-04T17:30'),
    step(3, 'lead_assessors', '2026-12-07T09:00', '2026-12-18T17:30'),
  ];
  const gate = (
    now: string,
    over: Partial<Parameters<typeof earlyTimeGate>[0]> = {},
  ) =>
    earlyTimeGate({
      cycleStatus: 'active',
      steps,
      now: now as RomeMinute,
      ...over,
    });

  it('is open while the programs step is in progress, with the Lead step as target', () => {
    expect(gate('2026-11-25T09:00')).toEqual({
      reason: null,
      target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
    });
    // The closing minute of step 2 is still open.
    expect(gate('2026-12-04T17:30').reason).toBeNull();
  });

  it.each([
    ['step 1 in force', '2026-11-10T09:00'],
    ['before step 1 opens', '2026-10-01T09:00'],
    ['between step 2 and step 3', '2026-12-05T09:00'],
  ])('STEP_NOT_PROGRAMS: %s', (_label, now) => {
    expect(gate(now).reason).toBe('STEP_NOT_PROGRAMS');
  });

  it('round-two-move-existing-only: is open while the Lead step is in force, up to its closing minute', () => {
    expect(gate('2026-12-08T09:00')).toEqual({
      reason: null,
      target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
    });
    expect(gate('2026-12-18T17:30').reason).toBeNull();
  });

  it('round-two-move-existing-only: STEP_NOT_PROGRAMS once the Lead step closed and a later step is in force', () => {
    const withTpb = [
      ...steps.map((s) =>
        s.position === 3
          ? { ...s, closesAt: '2026-12-10T17:30' as RomeMinute }
          : s,
      ),
      step(4, 'tpb', '2026-12-11T09:00', '2026-12-18T17:30'),
    ];

    expect(gate('2026-12-11T09:00', { steps: withTpb }).reason).toBe(
      'STEP_NOT_PROGRAMS',
    );
    expect(inLeadWindow(withTpb, '2026-12-10T17:30' as RomeMinute)).toBe(true);
    expect(inLeadWindow(withTpb, '2026-12-11T09:00' as RomeMinute)).toBe(false);
  });

  it('WINDOW_CLOSED after the closing minute of the last step, CYCLE_CLOSED first when the cycle is closed', () => {
    expect(gate('2026-12-18T17:31').reason).toBe('WINDOW_CLOSED');
    expect(gate('2026-12-18T17:31', { cycleStatus: 'closed' }).reason).toBe(
      'CYCLE_CLOSED',
    );
    expect(gate('2026-11-25T09:00', { cycleStatus: 'closed' }).reason).toBe(
      'CYCLE_CLOSED',
    );
  });

  it('NO_LEAD_STEP with a null target when the timeline has no lead_assessors step', () => {
    const noLead = steps.filter((s) => s.audience !== 'lead_assessors');

    expect(gate('2026-11-25T09:00', { steps: noLead })).toEqual({
      reason: 'NO_LEAD_STEP',
      target: null,
    });
  });
});

// @akili-spec changes/round-two-core-comments-only (RCC-R-2, design 6.3)
describe('earlyReadiness codes per cell (RCC-R-2)', () => {
  it('names the back and the waiting codes of a cell, sorted ascending, matching its counts', () => {
    const sp3 = { clarisaId: 3, code: 'SP03' };
    const cells = readiness(
      // Declared out of order on purpose: 3009 (back), 3001 (back), 3005 (waiting).
      [returned(3009, 3), returned(3001, 3), returned(3005, 3)],
      [
        listed(3009, AFTER_RETURN, sp3),
        listed(3001, AFTER_RETURN, sp3),
        listed(3005, BEFORE_RETURN, sp3),
      ],
    );

    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({
      resubmitted: 2,
      waiting: 1,
      backCodes: [3001, 3009],
      waitingCodes: [3005],
    });
  });

  it('counts a carried result as back, and a result not listed as waiting', () => {
    const cells = readiness(
      [marked(3101, 3, 'policy_change'), returned(3102, 3)],
      [listed(3101, BEFORE_RETURN, { clarisaId: 3, code: 'SP03' })],
    );

    expect(cells[0]).toMatchObject({
      carried: 1,
      waiting: 1,
      backCodes: [3101],
      waitingCodes: [3102],
    });
  });
});
