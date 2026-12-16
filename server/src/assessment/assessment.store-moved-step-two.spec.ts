// @akili-spec changes/move-ahead-early-step-two (MAS-NFR-3, design 6.4, 7.3)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleAssessmentStore,
  type MembershipCriteria,
} from './assessment.store.js';

// The adapter reads the stamp's instant and the move id from the real columns:
// the membership statement selects both and the record carries them ONLY when
// the membership is stamped (the key is absent otherwise). They feed the
// `movedToStepTwo` mark of the detail and the per-row readers of design 7.3.

const criteria = (): MembershipCriteria => ({
  timelineId: 7,
  resultCode: 5001,
  access: { reviewerRows: [], admin: true, disabledRoles: [] },
  round: null,
  assessmentStepPosition: 1,
  roundTwoStepPositions: [],
});
const storeOf = () =>
  new DrizzleAssessmentStore(drizzle.mock() as unknown as DrizzleDB);
const AT = new Date('2026-11-05T10:00:00Z');

describe('DrizzleAssessmentStore membership read of the step-two stamp', () => {
  it('the statement selects the flag, the instant and the move id', () => {
    const { sql: text } = storeOf().buildMembershipQuery(criteria()).toSQL();

    expect(text).toContain(
      '(`timeline_results`.`moved_to_step_two_at` IS NOT NULL)',
    );
    expect(text).toContain('`timeline_results`.`moved_to_step_two_at`,');
    expect(text).toContain('`timeline_results`.`step_two_move_id`');
  });

  const read = async (row: object) => {
    const store = storeOf();
    vi.spyOn(store, 'buildMembershipQuery').mockReturnValue([
      { membershipId: 1, endedAt: null, ...row },
    ] as unknown as ReturnType<DrizzleAssessmentStore['buildMembershipQuery']>);
    return (await store.findMembership(criteria()))!;
  };

  it('a stamped row carries the flag, the instant and the move id', async () => {
    const record = await read({
      movedToStepTwo: 1,
      movedToStepTwoAt: AT,
      stepTwoMoveId: 4,
    });

    expect(record.movedToStepTwo).toBe(true);
    expect(record.movedToStepTwoAt).toEqual(AT);
    expect(record.stepTwoMoveId).toBe(4);
  });

  it.each([
    [
      'not stamped',
      { movedToStepTwo: 0, movedToStepTwoAt: null, stepTwoMoveId: null },
    ],
    ['a select without the columns', { movedToStepTwo: 0 }],
  ])(
    '%s: the flag is false and the instant and the move id keys are absent',
    async (_name, row) => {
      const record = await read(row);

      expect(record.movedToStepTwo).toBe(false);
      expect(Object.keys(record)).not.toContain('movedToStepTwoAt');
      expect(Object.keys(record)).not.toContain('stepTwoMoveId');
    },
  );
});
