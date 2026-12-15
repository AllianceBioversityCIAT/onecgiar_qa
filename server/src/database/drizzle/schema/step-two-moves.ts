// @akili-spec changes/move-ahead-early-step-two
import { sql } from 'drizzle-orm';
import {
  datetime,
  index,
  int,
  json,
  mysqlTable,
  varchar,
} from 'drizzle-orm/mysql-core';
import { timelines } from './timelines.js';
import { users } from './users.js';

// One cell of an early step-two move: a program and a result type.
export interface StepTwoMoveCell {
  programId: number;
  resultTypeKey: string;
}

// What a move did to its results (design 5): returned to the program, and
// the quality-assessed ones.
export interface StepTwoMoveCounts {
  returned: number;
  qualityAssessed: number;
}

// One row per early move to step two (MAS-NFR-3). Append-only: rows are
// inserted in the move's transaction and never updated or deleted. A
// `timeline_results` membership points here through `step_two_move_id`.
export const stepTwoMoves = mysqlTable(
  'step_two_moves',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    timelineId: int('timeline_id', { unsigned: true })
      .notNull()
      .references(() => timelines.id),
    cells: json('cells').$type<StepTwoMoveCell[]>().notNull(),
    counts: json('counts').$type<StepTwoMoveCounts>().notNull(),
    movedBy: int('moved_by', { unsigned: true })
      .notNull()
      .references(() => users.id),
    movedAt: datetime('moved_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    requestId: varchar('request_id', { length: 64 }),
  },
  (t) => [
    index('idx_step_two_moves_timeline_moved').on(t.timelineId, t.movedAt),
  ],
);

export type StepTwoMove = typeof stepTwoMoves.$inferSelect;
export type NewStepTwoMove = typeof stepTwoMoves.$inferInsert;
