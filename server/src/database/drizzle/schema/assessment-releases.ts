// @akili-spec assessment/step-1-assessment
// @akili-spec changes/reopen-step-one
import { sql } from 'drizzle-orm';
import {
  bigint,
  datetime,
  foreignKey,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  smallint,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { resultAssessments } from './result-assessments.js';
import { timelineReopens } from './timeline-reopens.js';

export const releaseOutcomes = ['qaed', 'not_qaed'] as const;
export type ReleaseOutcome = (typeof releaseOutcomes)[number];

// `cancelled` (reopen-step-one FR-4): a reopen cancelled a release that was not
// sent yet. It is never sent and it frees the live slot of its assessment.
export const releaseStatuses = [
  'pending',
  'sent',
  'refused',
  'cancelled',
] as const;
export type ReleaseStatus = (typeof releaseStatuses)[number];

// Outbox of the release notice to Reporting (step-1-assessment design 5, FR-18,
// NFR-3). One LIVE release per assessment: the unique `live_key` is NULL for a
// `cancelled` row and for a `superseded_at` row, so a reopened assessment can be
// closed again and insert a second release (reopen-step-one DD-7). The plain
// index keeps an index under the `assessment_id` FK.
export const assessmentReleases = mysqlTable(
  'assessment_releases',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    assessmentId: bigint('assessment_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => resultAssessments.id),
    timelineResultId: bigint('timeline_result_id', {
      mode: 'number',
      unsigned: true,
    }).notNull(),
    resultId: int('result_id', { unsigned: true }).notNull(),
    phaseYear: smallint('phase_year', { unsigned: true }).notNull(),
    outcome: mysqlEnum('outcome', releaseOutcomes).notNull(),
    status: mysqlEnum('status', releaseStatuses).notNull().default('pending'),
    attempts: tinyint('attempts', { unsigned: true }).notNull().default(0),
    leaseUntil: datetime('lease_until'),
    reason: varchar('reason', { length: 32 }),
    createdAt: datetime('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    sentAt: datetime('sent_at'),
    // The reopen that cancelled or superseded this release (FR-4, FR-7).
    reopenId: bigint('reopen_id', { mode: 'number', unsigned: true }),
    // Set when a reopen superseded a `sent` `not_qaed` release (FR-7).
    supersededAt: datetime('superseded_at'),
    // Stored generated: the assessment id while the release is live, else NULL.
    // MySQL allows many NULLs in a unique index but one value, which is the
    // "one live release per assessment" rule (DD-7).
    liveKey: bigint('live_key', {
      mode: 'number',
      unsigned: true,
    }).generatedAlwaysAs(
      sql`IF(\`status\` = 'cancelled' OR \`superseded_at\` IS NOT NULL, NULL, \`assessment_id\`)`,
      { mode: 'stored' },
    ),
  },
  (t) => [
    index('ix_assessment_releases_assessment').on(t.assessmentId),
    uniqueIndex('uq_assessment_releases_live').on(t.liveKey),
    foreignKey({
      name: 'fk_assessment_releases_reopen',
      columns: [t.reopenId],
      foreignColumns: [timelineReopens.id],
    }),
  ],
);

export type AssessmentRelease = typeof assessmentReleases.$inferSelect;
export type NewAssessmentRelease = typeof assessmentReleases.$inferInsert;
