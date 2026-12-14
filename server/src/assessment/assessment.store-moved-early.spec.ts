// @akili-spec changes/move-ahead-early (design 7.4, DD-6)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleAssessmentStore,
  type MembershipCriteria,
} from './assessment.store.js';

// The adapter reads the stamp from the real column: the statement selects
// `moved_early_at IS NOT NULL` and the record carries it as `movedEarly`. The
// fake in `test/support` mirrors this; this spec is what keeps the real
// adapter from leaving the column unread.

const criteria = (): MembershipCriteria => ({
  timelineId: 7,
  resultCode: 5001,
  access: { reviewerRows: [], admin: true, disabledRoles: [] },
  round: null,
  assessmentStepPosition: 1,
  roundTwoStepPositions: [3, 4],
});

describe('DrizzleAssessmentStore membership read of the moved-early stamp', () => {
  it('the membership statement selects moved_early_at as a boolean', () => {
    const store = new DrizzleAssessmentStore(
      drizzle.mock() as unknown as DrizzleDB,
    );
    const { sql: text } = store.buildMembershipQuery(criteria()).toSQL();
    expect(text).toContain('(`timeline_results`.`moved_early_at` IS NOT NULL)');
  });

  it.each([
    [1, true],
    [0, false],
    [undefined, false],
  ])(
    'a row with movedEarly %s maps to record.movedEarly %s',
    async (raw, expected) => {
      const store = new DrizzleAssessmentStore(
        drizzle.mock() as unknown as DrizzleDB,
      );
      vi.spyOn(store, 'buildMembershipQuery').mockReturnValue([
        { membershipId: 1, endedAt: null, movedEarly: raw },
      ] as unknown as ReturnType<
        DrizzleAssessmentStore['buildMembershipQuery']
      >);
      const record = await store.findMembership(criteria());
      expect(record?.movedEarly).toBe(expected);
    },
  );
});
