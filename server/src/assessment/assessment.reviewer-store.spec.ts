// @akili-spec changes/round-one-shared-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleAssessmentStore,
  DrizzleAssessmentWriteStore,
} from './assessment.store.js';

// The generated SQL of the reviewer upsert (T-3; design 5 and 7.10, DD-1): no
// database answers, the builder is read through `toSQL()`. `first_at` is set on
// insert only; `last_at` and `as_admin` follow every write; `signed_at` moves
// only on a sign-off, so a later plain write never clears a sign-off.

const store = new DrizzleAssessmentWriteStore(
  drizzle.mock() as unknown as DrizzleDB,
);
const AT = new Date('2026-11-13T10:00:00Z');
const write = { assessmentId: 70, userId: 10, asAdmin: false, at: AT };

describe('the reviewer upsert', () => {
  it('a plain write inserts the row and, on a duplicate, only moves last_at and as_admin', () => {
    const { sql: text, params } = store.buildUpsertReviewer(write).toSQL();
    expect(text).toContain('insert into `assessment_reviewers`');
    expect(text).toContain(
      'on duplicate key update `as_admin` = values(`as_admin`), `last_at` = values(`last_at`), `last_change_at` = values(`last_change_at`)',
    );
    // Neither `first_at` nor `signed_at` is touched on a duplicate.
    expect(text).not.toMatch(/update .*`first_at` =/);
    expect(text).not.toMatch(/update .*`signed_at` =/);
    // A real write is a change: last_change_at is set with last_at.
    expect(params).toEqual([
      70,
      10,
      false,
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      null,
    ]);
  });

  it('a sign-off also stores signed_at, moves it on a duplicate, and is never a change (FR-4)', () => {
    const { sql: text, params } = store
      .buildUpsertReviewer({ ...write, asAdmin: true, signoff: true })
      .toSQL();
    expect(text).toContain(
      'on duplicate key update `as_admin` = values(`as_admin`), `last_at` = values(`last_at`), `signed_at` = values(`signed_at`)',
    );
    // A sign-off alone is not a change: last_change_at is NULL on insert and untouched on a duplicate.
    expect(text).not.toMatch(/update .*`last_change_at` =/);
    expect(params).toEqual([
      70,
      10,
      true,
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      null,
      '2026-11-13 10:00:00.000',
    ]);
  });
});

// T-7 (design 7.10): the Admin's end after the close is neither a change nor a sign-off.
describe('the reviewer upsert of the Admin end', () => {
  it('inserts the row with last_change_at and signed_at NULL and, on a duplicate, only moves last_at and as_admin', () => {
    const { sql: text, params } = store
      .buildUpsertReviewer({ ...write, asAdmin: true, end: true })
      .toSQL();
    expect(text).toContain(
      'on duplicate key update `as_admin` = values(`as_admin`), `last_at` = values(`last_at`)',
    );
    expect(text).not.toMatch(/update .*`last_change_at` =/);
    expect(text).not.toMatch(/update .*`signed_at` =/);
    expect(params).toEqual([
      70,
      10,
      true,
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      null,
      null,
    ]);
  });

  it('keeps the unreviewed keys with one UPDATE of the membership row', () => {
    const { sql: text, params } = store
      .buildKeepUnreviewedKeys(5, ['a.b', 'c.d'])
      .toSQL();
    expect(text).toBe(
      'update `timeline_results` set `round_one_unreviewed_keys` = ? where `timeline_results`.`id` = ?',
    );

    expect(params).toEqual(['["a.b","c.d"]', 5]);
  });
});

// T-4 (FR-4, FR-5, design 7.10): the read of the reviewers of one assessment.
describe('the reviewers read', () => {
  const reads = new DrizzleAssessmentStore(
    drizzle.mock() as unknown as DrizzleDB,
  );

  it('is one statement, ordered by first action then user id, over the assessment alone', () => {
    const { sql: text, params } = reads.buildReviewersQuery(70).toSQL();
    expect(text).toContain('from `assessment_reviewers` inner join `users`');
    expect(text).toContain('where `assessment_reviewers`.`assessment_id` = ?');
    expect(text).toMatch(
      /order by `assessment_reviewers`\.`first_at` asc, `assessment_reviewers`\.`user_id` asc$/,
    );
    expect(params).toEqual([70]);
  });

  it('selects last_change_at, never last_at, for "changed later by": a sign-off moves last_at but is not a change (FR-4)', () => {
    const { sql: text } = reads.buildReviewersQuery(70).toSQL();
    const selected = text.slice(0, text.indexOf(' from '));
    expect(selected).toContain('`assessment_reviewers`.`last_change_at`');
    expect(selected).not.toContain('`assessment_reviewers`.`last_at`');
    expect(selected).toContain('`assessment_reviewers`.`signed_at`');
  });

  it('the membership read carries the unfinished flag and the sign-off test, in the same statement', () => {
    const { sql: text } = reads
      .buildMembershipQuery({
        timelineId: 7,
        resultCode: 5001,
        access: { reviewerRows: [], admin: true, disabledRoles: [] },
        round: null,
        assessmentStepPosition: 1,
        roundTwoStepPositions: [],
      })
      .toSQL();
    expect(text).toContain(
      '(`timeline_results`.`round_one_unfinished_at` IS NOT NULL)',
    );
    expect(text).toContain(
      'EXISTS (SELECT 1 FROM `assessment_reviewers` `rev_signed` WHERE `rev_signed`.`assessment_id` = `result_assessments`.`id` AND `rev_signed`.`signed_at` IS NOT NULL)',
    );
  });
});
