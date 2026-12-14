// @akili-spec changes/reopen-step-one
import { sql } from 'drizzle-orm';
import {
  bigint,
  datetime,
  index,
  int,
  json,
  mysqlTable,
  varchar,
} from 'drizzle-orm/mysql-core';
import { timelines } from './timelines.js';
import { users } from './users.js';

// Counts saved by the reopen itself (design 5, C-5). Counts only: never a name
// or a body (NFR-5).
export type ReopenCounts = {
  back: number;
  notFinished: number;
  cancelled: number;
  relockQueued: number;
  keptQaed: number;
  activeElsewhere: number;
};

// Counts written by the re-lock service when no `pending` re-lock is left.
export type ReopenSettledCounts = {
  relocked: number;
  notRelocked: number;
  relockSuperseded: number;
};

// One row per admin reopen of step 1 (changes/reopen-step-one FR-8): the old and
// new dates, the counts, and the settled counts once every re-lock is answered.
// Written in the reopen's transaction; only `settled_*` is updated afterwards.
export const timelineReopens = mysqlTable(
  'timeline_reopens',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    timelineId: int('timeline_id', { unsigned: true })
      .notNull()
      .references(() => timelines.id),
    actorId: int('actor_id', { unsigned: true })
      .notNull()
      .references(() => users.id),
    oldClosesAt: datetime('old_closes_at').notNull(),
    newClosesAt: datetime('new_closes_at').notNull(),
    oldStep2OpensAt: datetime('old_step2_opens_at').notNull(),
    newStep2OpensAt: datetime('new_step2_opens_at').notNull(),
    counts: json('counts').notNull().$type<ReopenCounts>(),
    settledCounts: json('settled_counts').$type<ReopenSettledCounts>(),
    settledAt: datetime('settled_at'),
    requestId: varchar('request_id', { length: 64 }),
    createdAt: datetime('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index('idx_timeline_reopens_timeline').on(t.timelineId, t.id)],
);

export type TimelineReopen = typeof timelineReopens.$inferSelect;
export type NewTimelineReopen = typeof timelineReopens.$inferInsert;
