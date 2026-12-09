// @akili-spec changes/round-one-shared-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleAssessmentWriteStore } from './assessment.store.js';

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
      'on duplicate key update `as_admin` = values(`as_admin`), `last_at` = values(`last_at`)',
    );
    // Neither `first_at` nor `signed_at` is touched on a duplicate.
    expect(text).not.toMatch(/update .*`first_at` =/);
    expect(text).not.toMatch(/update .*`signed_at` =/);
    expect(params).toEqual([
      70,
      10,
      false,
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      null,
    ]);
  });

  it('a sign-off also stores signed_at, and moves it on a duplicate', () => {
    const { sql: text, params } = store
      .buildUpsertReviewer({ ...write, asAdmin: true, signoff: true })
      .toSQL();
    expect(text).toContain(
      'on duplicate key update `as_admin` = values(`as_admin`), `last_at` = values(`last_at`), `signed_at` = values(`signed_at`)',
    );
    expect(params).toEqual([
      70,
      10,
      true,
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
    ]);
  });
});
