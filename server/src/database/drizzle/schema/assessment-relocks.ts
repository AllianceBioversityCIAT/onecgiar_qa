// @akili-spec changes/reopen-step-one
import { sql } from 'drizzle-orm';
import {
  bigint,
  datetime,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  smallint,
  tinyint,
  unique,
  varchar,
} from 'drizzle-orm/mysql-core';
import { timelineReopens } from './timeline-reopens.js';

export const relockStatuses = [
  'pending',
  'taken',
  'not_taken',
  'superseded',
] as const;
export type RelockStatus = (typeof relockStatuses)[number];

// Outbox of the re-lock request to Reporting (changes/reopen-step-one FR-5,
// FR-6, NFR-1), same shape as `assessment_releases`: one row per `sent`
// `not_qaed` release a reopen asks Reporting to lock again. The unique key
// makes a retry of the reopen insert nothing twice.
export const assessmentRelocks = mysqlTable(
  'assessment_relocks',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    reopenId: bigint('reopen_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => timelineReopens.id),
    timelineResultId: bigint('timeline_result_id', {
      mode: 'number',
      unsigned: true,
    }).notNull(),
    resultId: int('result_id', { unsigned: true }).notNull(),
    phaseYear: smallint('phase_year', { unsigned: true }).notNull(),
    status: mysqlEnum('status', relockStatuses).notNull().default('pending'),
    attempts: tinyint('attempts', { unsigned: true }).notNull().default(0),
    leaseUntil: datetime('lease_until'),
    reason: varchar('reason', { length: 32 }),
    createdAt: datetime('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    answeredAt: datetime('answered_at'),
    changesCheckedAt: datetime('changes_checked_at'),
  },
  (t) => [
    unique('uq_assessment_relocks_reopen_result').on(
      t.reopenId,
      t.timelineResultId,
    ),
    index('idx_assessment_relocks_result_status').on(
      t.timelineResultId,
      t.status,
    ),
  ],
);

export type AssessmentRelock = typeof assessmentRelocks.$inferSelect;
export type NewAssessmentRelock = typeof assessmentRelocks.$inferInsert;
