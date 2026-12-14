// @akili-spec changes/review-live-presence
import {
  liveCutoff,
  type PresenceRow,
} from '../../src/assessment/presence-rules.js';
import type { PresenceStore } from '../../src/assessment/presence.store.js';
import type { InMemoryAssessmentWorld } from './in-memory-assessment.js';

interface FakePresence {
  membershipId: number;
  userId: number;
  asAdmin: boolean;
  arrivedAt: Date;
  seenAt: Date;
}

/**
 * `review_presence` over the in-memory assessment world: one statement per
 * method (counted in `world.statements`, as the Drizzle adapter issues one),
 * the same upsert rule (a live row keeps `arrived_at`, an expired one arrives
 * again) and the same join to the CURRENT nickname.
 */
export class InMemoryPresenceStore implements PresenceStore {
  readonly rows: FakePresence[] = [];

  constructor(private readonly world: InMemoryAssessmentWorld) {}

  upsert(
    membershipId: number,
    userId: number,
    asAdmin: boolean,
    now: Date,
  ): Promise<void> {
    this.world.statements += 1;
    const held = this.rows.find(
      (r) => r.membershipId === membershipId && r.userId === userId,
    );
    if (held === undefined) {
      this.rows.push({
        membershipId,
        userId,
        asAdmin,
        arrivedAt: now,
        seenAt: now,
      });
    } else {
      if (held.seenAt.getTime() <= liveCutoff(now).getTime()) {
        held.arrivedAt = now;
      }
      held.seenAt = now;
      held.asAdmin = asAdmin;
    }
    return Promise.resolve();
  }

  drop(membershipId: number, userId: number): Promise<void> {
    this.world.statements += 1;
    const at = this.rows.findIndex(
      (r) => r.membershipId === membershipId && r.userId === userId,
    );
    if (at >= 0) this.rows.splice(at, 1);
    return Promise.resolve();
  }

  live(membershipId: number, cutoff: Date): Promise<PresenceRow[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.rows
        .filter(
          (r) =>
            r.membershipId === membershipId &&
            r.seenAt.getTime() > cutoff.getTime(),
        )
        .map((r) => ({
          id: r.userId,
          nickname:
            this.world.users.find((u) => u.id === r.userId)?.nickname ?? null,
          asAdmin: r.asAdmin,
          arrivedAt: r.arrivedAt,
        })),
    );
  }

  deleteIdle(before: Date): Promise<number> {
    this.world.statements += 1;
    const kept = this.rows.filter(
      (r) => r.seenAt.getTime() >= before.getTime(),
    );
    const removed = this.rows.length - kept.length;
    this.rows.splice(0, this.rows.length, ...kept);
    return Promise.resolve(removed);
  }
}
