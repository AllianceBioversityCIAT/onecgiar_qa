// @akili-spec changes/review-live-presence
import {
  bigint,
  boolean,
  datetime,
  index,
  int,
  mysqlTable,
  primaryKey,
} from 'drizzle-orm/mysql-core';
import { timelineResults } from './timeline-results.js';
import { users } from './users.js';

// Who has a result's review page open right now (design 5, FR-1, DD-1). One row per
// round-specific membership and user, upserted on every writable beat; two tabs of
// one user share it. No nickname is stored: the list joins `users.nickname`.
// A row is live while `seen_at` is newer than the cut-off in `presence-rules.ts`;
// a sweeper deletes rows idle for more than 10 minutes, so the table stays small.
export const reviewPresence = mysqlTable(
  'review_presence',
  {
    membershipId: bigint('membership_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => timelineResults.id),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id),
    // An Admin acting as a reviewer (shown as "Admin · <nickname>").
    asAdmin: boolean('as_admin').notNull(),
    // Kept on a live upsert; reset to now when the row had expired.
    arrivedAt: datetime('arrived_at').notNull(),
    seenAt: datetime('seen_at').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'review_presence_membership_id_user_id_pk',
      columns: [t.membershipId, t.userId],
    }),
    // For the sweeper (delete by `seen_at`).
    index('idx_review_presence_seen').on(t.seenAt),
  ],
);

export type ReviewPresence = typeof reviewPresence.$inferSelect;
export type NewReviewPresence = typeof reviewPresence.$inferInsert;
