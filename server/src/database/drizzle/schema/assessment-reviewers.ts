// @akili-spec changes/round-one-shared-assessment
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  datetime,
  index,
  int,
  mysqlTable,
  primaryKey,
} from 'drizzle-orm/mysql-core';
import { resultAssessments } from './result-assessments.js';
import { users } from './users.js';

// Who wrote on a round-1 (step 1) assessment, and who signed off (design 5 and
// 7.10, FR-2, FR-4, FR-5). One row per assessment and user, upserted in the same
// transaction as every round-1 write; the round-2 and end actions never write
// it. Migration 0019 backfills it from `assessment_audit_events`.
export const assessmentReviewers = mysqlTable(
  'assessment_reviewers',
  {
    assessmentId: bigint('assessment_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => resultAssessments.id),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id),
    // The writer acted as a QA Admin (shown as "Admin", not by name).
    asAdmin: boolean('as_admin').notNull().default(false),
    firstAt: datetime('first_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    lastAt: datetime('last_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    // The last write that is not a sign-off (validation, check-all, comment add or
    // withdraw); NULL for a user who only signed off. "Changed later by" reads it
    // (FR-4, design 7.10, amended 2026-12-09): a sign-off alone is not a change.
    lastChangeAt: datetime('last_change_at'),
    // The last sign-off; NULL when the user wrote but never signed off.
    signedAt: datetime('signed_at'),
  },
  (t) => [
    primaryKey({
      name: 'assessment_reviewers_assessment_id_user_id_pk',
      columns: [t.assessmentId, t.userId],
    }),
    // "Assessed by" is read ordered by `first_at` (design 7.10, QAS-PERF-1).
    index('idx_assessment_reviewers_assessment_first').on(
      t.assessmentId,
      t.firstAt,
    ),
  ],
);

export type AssessmentReviewer = typeof assessmentReviewers.$inferSelect;
export type NewAssessmentReviewer = typeof assessmentReviewers.$inferInsert;
