// @akili-spec changes/round-one-shared-assessment
import { sql } from 'drizzle-orm';
import {
  bigint,
  datetime,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  tinyint,
  unique,
} from 'drizzle-orm/mysql-core';
import { timelines } from './timelines.js';

export const timelineStepJobKinds = ['reminder', 'close'] as const;
export type TimelineStepJobKind = (typeof timelineStepJobKinds)[number];

// The run-once marker of a step job (design 5, FR-7 close, FR-13 reminder). The
// UNIQUE key lets a second run find the row and do nothing, so a restart or a
// second instance never closes a step or sends a reminder twice.
export const timelineStepJobs = mysqlTable(
  'timeline_step_jobs',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    timelineId: int('timeline_id', { unsigned: true })
      .notNull()
      .references(() => timelines.id),
    stepPosition: tinyint('step_position', { unsigned: true }).notNull(),
    job: mysqlEnum('job', timelineStepJobKinds).notNull(),
    doneAt: datetime('done_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    // What the run did (counts only, never a name or a body: NFR-5).
    counts: json('counts').notNull().$type<Record<string, number>>(),
  },
  (t) => [
    unique('uq_timeline_step_jobs_step_job').on(
      t.timelineId,
      t.stepPosition,
      t.job,
    ),
  ],
);

export type TimelineStepJob = typeof timelineStepJobs.$inferSelect;
export type NewTimelineStepJob = typeof timelineStepJobs.$inferInsert;
