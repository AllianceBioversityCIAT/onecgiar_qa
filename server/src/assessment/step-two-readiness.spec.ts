// @akili-spec changes/move-ahead-early-step-two
import { describe, expect, it } from 'vitest';
import type { RomeMinute } from '../admin-config/rome-date.js';
import {
  classifyCandidate,
  stepTwoReadiness,
  stepTwoTimeGate,
  stepTwoTotals,
  type StepTwoCandidate,
  type StepTwoStep,
} from './step-two-readiness.js';

// MAS-R-1 pure rules. Expected values are the requirement's scenarios, written
// out: Assessed is "every reviewer row signed, none changed after its Finish,
// at least one row" (DD-3, strict `>`); "would not finish" is the step-1
// close's FR-6 table.

const minute = (value: string) => value as RomeMinute;
const T = (value: string) => new Date(value);

const FINISH = T('2026-12-10T10:00:00.000Z');
const BEFORE = T('2026-12-10T09:00:00.000Z');
const AFTER = T('2026-12-10T11:00:00.000Z');
const ASSESSED_FIELDS = ['f.a', 'f.b'];

const signed = { signedAt: FINISH, lastChangeAt: BEFORE };

function candidate(over: Partial<StepTwoCandidate> = {}): StepTwoCandidate {
  return {
    programClarisaId: 3,
    resultTypeKey: 'knowledge_product',
    opened: true,
    reviewers: [signed],
    // Every Assessed field green: the close would end it Quality Assessed.
    validations: new Map(ASSESSED_FIELDS.map((key) => [key, true])),
    liveCommentedKeys: [],
    assessedKeys: ASSESSED_FIELDS,
    ...over,
  };
}

describe('classifyCandidate (MAS-R-1, DD-3)', () => {
  it('one assessor who gave Finish is Assessed: two is never required', () => {
    expect(classifyCandidate(candidate({ reviewers: [signed] }))).toBe(
      'assessed',
    );
  });

  it('two writers where only one gave Finish is not Assessed', () => {
    expect(
      classifyCandidate(
        candidate({
          reviewers: [signed, { signedAt: null, lastChangeAt: BEFORE }],
        }),
      ),
    ).toBe('not_assessed');
  });

  it('two writers who both gave Finish is Assessed', () => {
    expect(classifyCandidate(candidate({ reviewers: [signed, signed] }))).toBe(
      'assessed',
    );
  });

  it('a change after the Finish is not Assessed', () => {
    expect(
      classifyCandidate(
        candidate({ reviewers: [{ signedAt: FINISH, lastChangeAt: AFTER }] }),
      ),
    ).toBe('not_assessed');
  });

  it('a change after the Finish by the OTHER writer voids it too', () => {
    expect(
      classifyCandidate(
        candidate({
          reviewers: [signed, { signedAt: FINISH, lastChangeAt: AFTER }],
        }),
      ),
    ).toBe('not_assessed');
  });

  it('a change in the same second as the Finish is Assessed (strict >)', () => {
    expect(
      classifyCandidate(
        candidate({ reviewers: [{ signedAt: FINISH, lastChangeAt: FINISH }] }),
      ),
    ).toBe('assessed');
  });

  it('a user who only signed off (no change) is Assessed', () => {
    expect(
      classifyCandidate(
        candidate({ reviewers: [{ signedAt: FINISH, lastChangeAt: null }] }),
      ),
    ).toBe('assessed');
  });

  it('an acting Admin row that did not sign is not Assessed', () => {
    // The admin wrote as an Assessor and never gave Finish: the row counts like any other.
    expect(
      classifyCandidate(
        candidate({
          reviewers: [signed, { signedAt: null, lastChangeAt: BEFORE }],
        }),
      ),
    ).toBe('not_assessed');
  });

  it('a result nobody opened (no assessment, no row) is not Assessed', () => {
    expect(classifyCandidate(candidate({ opened: false, reviewers: [] }))).toBe(
      'not_assessed',
    );
  });

  it('an assessment with no reviewer row is not Assessed', () => {
    expect(classifyCandidate(candidate({ reviewers: [] }))).toBe(
      'not_assessed',
    );
  });

  it('an Assessed candidate with unreviewed fields and no live comment would not finish', () => {
    expect(
      classifyCandidate(candidate({ validations: new Map([['f.a', true]]) })),
    ).toBe('would_not_finish');
  });

  it('a live comment returns the result whatever is unreviewed: it would finish', () => {
    expect(
      classifyCandidate(
        candidate({
          validations: new Map(),
          liveCommentedKeys: ['f.a'],
        }),
      ),
    ).toBe('assessed');
  });

  it('a candidate not Assessed is never would-not-finish, whatever its fields', () => {
    expect(
      classifyCandidate(
        candidate({
          reviewers: [{ signedAt: null, lastChangeAt: BEFORE }],
          validations: new Map(),
        }),
      ),
    ).toBe('not_assessed');
  });
});

describe('stepTwoReadiness (MAS-R-1 scenario: Knowledge products all Assessed)', () => {
  const notAssessed = candidate({
    programClarisaId: 3,
    resultTypeKey: 'innovation_development',
    reviewers: [{ signedAt: null, lastChangeAt: BEFORE }],
  });

  it('SP02 and SP03 Knowledge product cells are ready; SP03 Innovation development is not, with one not Assessed', () => {
    const cells = stepTwoReadiness({
      candidates: [
        candidate({ programClarisaId: 2 }),
        candidate({ programClarisaId: 2 }),
        candidate({ programClarisaId: 3 }),
        notAssessed,
        candidate({
          programClarisaId: 3,
          resultTypeKey: 'innovation_development',
        }),
      ],
      moved: [],
    });
    expect(cells).toEqual([
      {
        programId: 2,
        resultTypeKey: 'knowledge_product',
        assessed: 2,
        notAssessed: 0,
        wouldNotFinish: 0,
        moved: 0,
        ready: true,
      },
      {
        programId: 3,
        resultTypeKey: 'innovation_development',
        assessed: 1,
        notAssessed: 1,
        wouldNotFinish: 0,
        moved: 0,
        ready: false,
      },
      {
        programId: 3,
        resultTypeKey: 'knowledge_product',
        assessed: 1,
        notAssessed: 0,
        wouldNotFinish: 0,
        moved: 0,
        ready: true,
      },
    ]);
  });

  it('a cell with an Assessed candidate that would not finish is not ready and counts it', () => {
    const [cell] = stepTwoReadiness({
      candidates: [candidate(), candidate({ validations: new Map() })],
      moved: [],
    });
    expect(cell).toMatchObject({
      assessed: 1,
      wouldNotFinish: 1,
      notAssessed: 0,
      ready: false,
    });
  });

  it('counts the moved results and a cell with only moved results is not ready', () => {
    const cells = stepTwoReadiness({
      candidates: [candidate({ programClarisaId: 2 })],
      moved: [
        { programClarisaId: 2, resultTypeKey: 'knowledge_product', count: 3 },
        { programClarisaId: 5, resultTypeKey: 'policy_change', count: 4 },
      ],
    });
    expect(cells).toEqual([
      expect.objectContaining({
        programId: 2,
        assessed: 1,
        moved: 3,
        ready: true,
      }),
      expect.objectContaining({
        programId: 5,
        resultTypeKey: 'policy_change',
        assessed: 0,
        moved: 4,
        ready: false,
      }),
    ]);
  });

  it('sums the totals over the cells', () => {
    const cells = stepTwoReadiness({
      candidates: [
        candidate(),
        notAssessed,
        candidate({ validations: new Map() }),
      ],
      moved: [{ programClarisaId: 9, resultTypeKey: 'x', count: 2 }],
    });
    expect(stepTwoTotals(cells)).toEqual({
      assessed: 1,
      notAssessed: 1,
      wouldNotFinish: 1,
      moved: 2,
    });
  });

  it('no candidates and nothing moved: no cell', () => {
    expect(stepTwoReadiness({ candidates: [], moved: [] })).toEqual([]);
  });
});

describe('stepTwoTimeGate (MAS-R-1 scenario: Not in step 1)', () => {
  const steps: StepTwoStep[] = [
    {
      position: 1,
      name: 'Assessors',
      audience: 'assessors',
      opensAt: minute('2026-12-01T09:00'),
      closesAt: minute('2026-12-10T17:00'),
    },
    {
      position: 2,
      name: 'Programs',
      audience: 'programs',
      opensAt: minute('2026-12-11T09:00'),
      closesAt: minute('2026-12-15T17:00'),
    },
  ];
  const gate = (
    now: string,
    over: Partial<Parameters<typeof stepTwoTimeGate>[0]> = {},
  ) =>
    stepTwoTimeGate({
      cycleStatus: 'active',
      steps,
      now: minute(now),
      ...over,
    });
  const target = { round: 1, stepPosition: 2, stepName: 'Programs' };

  it('step 1 in progress: open, target is the programs step', () => {
    expect(gate('2026-12-05T10:00')).toEqual({ reason: null, target });
  });

  it('the closing minute of step 1 is still in progress', () => {
    expect(gate('2026-12-10T17:00').reason).toBeNull();
  });

  it('step 1 not opened yet: STEP_NOT_ASSESSORS', () => {
    expect(gate('2026-11-30T10:00')).toEqual({
      reason: 'STEP_NOT_ASSESSORS',
      target,
    });
  });

  it('step 1 closed and step 2 not open (the gap): STEP_NOT_ASSESSORS', () => {
    expect(gate('2026-12-10T18:00').reason).toBe('STEP_NOT_ASSESSORS');
  });

  it('step 2 in force: STEP_NOT_ASSESSORS', () => {
    expect(gate('2026-12-12T10:00').reason).toBe('STEP_NOT_ASSESSORS');
  });

  it('after the last step: WINDOW_CLOSED', () => {
    expect(gate('2026-12-16T10:00').reason).toBe('WINDOW_CLOSED');
  });

  it('a closed cycle wins over everything: CYCLE_CLOSED', () => {
    expect(gate('2026-12-05T10:00', { cycleStatus: 'closed' }).reason).toBe(
      'CYCLE_CLOSED',
    );
  });

  it('no programs step: NO_PROGRAMS_STEP, target null', () => {
    expect(gate('2026-12-05T10:00', { steps: [steps[0]!] })).toEqual({
      reason: 'NO_PROGRAMS_STEP',
      target: null,
    });
  });
});
