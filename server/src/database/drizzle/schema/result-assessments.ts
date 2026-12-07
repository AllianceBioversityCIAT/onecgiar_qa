// @akili-spec assessment/step-1-assessment
// @akili-spec escalation/round-2
// @akili-spec admin/acts-as-reviewer
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  datetime,
  int,
  mysqlEnum,
  mysqlTable,
  tinyint,
  unique,
  varchar,
} from 'drizzle-orm/mysql-core';
import { timelineResults } from './timeline-results.js';
import { users } from './users.js';

export const resultAssessmentStatuses = [
  'pending',
  'quality_assessed',
  'returned',
  // Round 2 (escalation/round-2 FR-11): a finished state, so the CHECK below holds.
  'escalated',
] as const;
export type ResultAssessmentStatus = (typeof resultAssessmentStatuses)[number];

export const firstEndOutcomes = ['quality_assessed', 'returned'] as const;
export type FirstEndOutcome = (typeof firstEndOutcomes)[number];

const firstEndedBy = sql.identifier('first_ended_by');
const firstEndedAt = sql.identifier('first_ended_at');
const firstEndOutcome = sql.identifier('first_end_outcome');
const status = sql.identifier('status');
const finishedAt = sql.identifier('finished_at');
const finishedBy = sql.identifier('finished_by');

// One assessment per membership and step (step-1-assessment design 5, FR-17).
// Finished means `finished_at` and `finished_by` are set and the status is not
// `pending`; the CHECK keeps the three in step.
export const resultAssessments = mysqlTable(
  'result_assessments',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    timelineResultId: bigint('timeline_result_id', {
      mode: 'number',
      unsigned: true,
    })
      .notNull()
      .references(() => timelineResults.id),
    stepPosition: tinyint('step_position', { unsigned: true }).notNull(),
    roleCode: varchar('role_code', { length: 32 }).notNull(),
    status: mysqlEnum('status', resultAssessmentStatuses)
      .notNull()
      .default('pending'),
    // The published field-configuration version the assessment was made under.
    fieldConfigVersion: int('field_config_version', {
      unsigned: true,
    }).notNull(),
    createdAt: datetime('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    createdBy: int('created_by', { unsigned: true })
      .notNull()
      .references(() => users.id),
    finishedAt: datetime('finished_at'),
    finishedBy: int('finished_by', { unsigned: true }).references(
      () => users.id,
    ),
    // admin/acts-as-reviewer R4: finished by a QA Admin acting as `role_code`.
    finishedAsAdmin: boolean('finished_as_admin').notNull().default(false),
    // changes/round-one-second-assessment design 5: FR-1 flag and the first-end
    // record. Unmarked rows keep the defaults (NFR-2).
    furtherAssessment: boolean('further_assessment').notNull().default(false),
    firstEndedBy: int('first_ended_by', { unsigned: true }).references(
      () => users.id,
    ),
    firstEndedAt: datetime('first_ended_at'),
    firstEndedAsAdmin: boolean('first_ended_as_admin').notNull().default(false),
    firstEndOutcome: mysqlEnum('first_end_outcome', firstEndOutcomes),
  },
  (t) => [
    unique('uq_result_assessments_membership_step').on(
      t.timelineResultId,
      t.stepPosition,
    ),
    check(
      'chk_result_assessments_finished',
      sql`(${status} = 'pending' AND ${finishedAt} IS NULL AND ${finishedBy} IS NULL) OR (${status} <> 'pending' AND ${finishedAt} IS NOT NULL AND ${finishedBy} IS NOT NULL)`,
    ),
    check(
      'chk_result_assessments_first_end',
      sql`(${firstEndedBy} IS NULL AND ${firstEndedAt} IS NULL AND ${firstEndOutcome} IS NULL) OR (${firstEndedBy} IS NOT NULL AND ${firstEndedAt} IS NOT NULL AND ${firstEndOutcome} IS NOT NULL)`,
    ),
  ],
);

export type ResultAssessment = typeof resultAssessments.$inferSelect;
export type NewResultAssessment = typeof resultAssessments.$inferInsert;
