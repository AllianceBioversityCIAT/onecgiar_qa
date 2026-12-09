// @akili-spec changes/round-one-shared-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleAssessmentWriteStore } from './assessment.store.js';

// The generated SQL of the system end (T-2; DD-2): no database answers, the
// builder is read through `toSQL()`. The CHECK of migration 0019 allows an end
// with no `finished_by` only together with `ended_by_system = 1`, so the two
// must be written in the same UPDATE. A person's end is pinned in
// assessment.end-store.spec.ts and does not write the column.

const store = new DrizzleAssessmentWriteStore(
  drizzle.mock() as unknown as DrizzleDB,
);
const AT = new Date('2026-11-13T23:59:00Z');

describe('the system end UPDATE', () => {
  it('sets finished_by NULL and ended_by_system in the same statement, still guarded by status = pending', () => {
    const { sql: text, params } = store
      .buildEndAssessment({
        assessmentId: 70,
        status: 'quality_assessed',
        actorId: null,
        at: AT,
      })
      .toSQL();
    expect(text).toContain(
      '`status` = ?, `finished_at` = ?, `finished_by` = ?, `finished_as_admin` = ?, `ended_by_system` = ?',
    );
    expect(text).toContain(
      'where (`result_assessments`.`id` = ? and `result_assessments`.`status` = ?)',
    );
    expect(params).toEqual([
      'quality_assessed',
      '2026-11-13 23:59:00.000',
      null,
      false,
      true,
      70,
      'pending',
    ]);
  });
});
