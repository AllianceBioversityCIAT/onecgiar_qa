// @akili-spec changes/review-live-presence
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { reviewPresence } from '../database/drizzle/schema/review-presence.js';
import { users } from '../database/drizzle/schema/users.js';
import { liveCutoff, type PresenceRow } from './presence-rules.js';

// Port of the review presence (design 5, 7; DD-1, FR-1, FR-4, NFR-1, NFR-2).
// Every method is ONE statement. Time is a parameter: the store never reads the clock.

export const PRESENCE_STORE = Symbol('PRESENCE_STORE');

export interface PresenceStore {
  /**
   * ONE `INSERT ... ON DUPLICATE KEY UPDATE`: a new row arrives at `now`; an
   * existing row keeps `arrived_at` while it is live (`seen_at` after the live
   * cut-off of `now`), else it arrives again at `now`. `seen_at` is always `now`.
   */
  upsert(
    membershipId: number,
    userId: number,
    asAdmin: boolean,
    now: Date,
  ): Promise<void>;
  /** One statement: removes the row (a leave, or a user who turned read-only). */
  drop(membershipId: number, userId: number): Promise<void>;
  /** One statement: the rows seen after `cutoff`, with the CURRENT nickname (no email, no name). */
  live(membershipId: number, cutoff: Date): Promise<PresenceRow[]>;
  /** One statement: deletes the rows last seen before `before`; answers how many. */
  deleteIdle(before: Date): Promise<number>;
}

type PresenceDb = Pick<DrizzleDB, 'select' | 'insert' | 'delete'>;

const p = reviewPresence;

/** Drizzle adapter of `PresenceStore`. The `build*` methods are public so a spec can read each statement's SQL. */
@Injectable()
export class DrizzlePresenceStore implements PresenceStore {
  constructor(@Inject(DRIZZLE) private readonly db: PresenceDb) {}

  buildUpsert(
    membershipId: number,
    userId: number,
    asAdmin: boolean,
    now: Date,
  ) {
    const cutoff = liveCutoff(now);
    return this.db
      .insert(p)
      .values({ membershipId, userId, asAdmin, arrivedAt: now, seenAt: now })
      .onDuplicateKeyUpdate({
        // MySQL evaluates the assignments left to right: `arrived_at` reads the OLD `seen_at`, so it comes first.
        set: {
          arrivedAt: sql`if(${p.seenAt} > ${sql.param(cutoff, p.seenAt)}, ${p.arrivedAt}, ${sql.param(now, p.arrivedAt)})`,
          seenAt: now,
          asAdmin,
        },
      });
  }

  buildDrop(membershipId: number, userId: number) {
    return this.db
      .delete(p)
      .where(and(eq(p.membershipId, membershipId), eq(p.userId, userId)));
  }

  buildLive(membershipId: number, cutoff: Date) {
    return this.db
      .select({
        id: p.userId,
        nickname: users.nickname,
        asAdmin: p.asAdmin,
        arrivedAt: p.arrivedAt,
      })
      .from(p)
      .innerJoin(users, eq(users.id, p.userId))
      .where(and(eq(p.membershipId, membershipId), gt(p.seenAt, cutoff)));
  }

  buildDeleteIdle(before: Date) {
    return this.db.delete(p).where(lt(p.seenAt, before));
  }

  async upsert(
    membershipId: number,
    userId: number,
    asAdmin: boolean,
    now: Date,
  ): Promise<void> {
    await this.buildUpsert(membershipId, userId, asAdmin, now);
  }

  async drop(membershipId: number, userId: number): Promise<void> {
    await this.buildDrop(membershipId, userId);
  }

  async live(membershipId: number, cutoff: Date): Promise<PresenceRow[]> {
    return await this.buildLive(membershipId, cutoff);
  }

  async deleteIdle(before: Date): Promise<number> {
    const [header] = await this.buildDeleteIdle(before);
    return header.affectedRows;
  }
}
