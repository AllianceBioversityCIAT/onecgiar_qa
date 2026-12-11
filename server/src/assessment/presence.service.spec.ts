// @akili-spec changes/review-live-presence
import { describe, expect, it } from 'vitest';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import {
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  defaultFakeSteps,
  noReleaseDispatch,
} from '../../test/support/in-memory-assessment.js';
import { InMemoryPresenceStore } from '../../test/support/in-memory-presence.js';
import type { ReviewerCaller } from './acting-role.js';
import { AssessmentNotFoundError } from './assessment.errors.js';
import { AssessmentService } from './assessment.service.js';
import { PresenceService } from './presence.service.js';

// FR-1, FR-2, FR-4, NFR-1, DD-3, DD-5 (design 6, 7). The REAL `AssessmentService.resolvePresence`
// and the real `PresenceService` over the in-memory world: nothing about the writable and finished
// rule is stubbed. The fixture is one result with a round-1 membership (id 1) and a round-2 membership
// (id 2, a later round of the same result), one round-1 assessment whose status flips between
// `pending` and `quality_assessed`, and two round-1 reviewers.

const assignment = (roleCode: string): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey: roleCode === 'ADMIN' ? null : 'policy_change',
  programId: null,
});
const userOf = (id: number, roleCode: string, nickname: string) =>
  ({
    id,
    email: `user${id}@example.org`,
    firstName: 'First',
    lastName: 'Last',
    nickname,
    authSource: 'custom',
    isActive: true,
    assignments: [assignment(roleCode)],
    programScope: roleCode === 'ADMIN' ? [] : [1],
    exclusions: [],
  }) as AuthenticatedUser;
const ana = () => userOf(10, 'ASSESSOR', 'Ana');
const lia = () => userOf(20, 'LEAD_ASSESSOR', 'Lia');
const admin = (): ReviewerCaller => userOf(99, 'ADMIN', 'Ada');
const adminAsAssessor = (): ReviewerCaller => ({
  ...userOf(99, 'ADMIN', 'Ada'),
  actingRole: 'ASSESSOR',
});

const MARCH = new Date('2026-03-15T10:00:00.000Z'); // step 1 (assessors) open
const APRIL = new Date('2026-04-15T10:00:00.000Z'); // step 1 closed
const MAY = new Date('2026-05-15T10:00:00.000Z'); // step 3 (lead assessors) open

const SINCE = new Date('2026-03-15T09:00:00.000Z');
const CHANGED_AFTER = new Date('2026-03-15T09:30:00.000Z');
const CHANGED_BEFORE = new Date('2026-03-15T08:00:00.000Z');

function build(
  options: { now?: Date; status?: 'pending' | 'quality_assessed' } = {},
) {
  let now = options.now ?? MARCH;
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: defaultFakeSteps(),
  });
  world.timelineUsers.push(
    { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
    { timelineId: 1, userId: 11, roleCode: 'ASSESSOR' },
    { timelineId: 1, userId: 20, roleCode: 'LEAD_ASSESSOR' },
  );
  world.users.push(
    { id: 10, nickname: 'Ana' },
    { id: 11, nickname: 'Ben' },
    { id: 20, nickname: 'Lia' },
    { id: 99, nickname: 'Ada' },
  );
  world.memberships.push(
    {
      id: 1,
      timelineId: 1,
      resultCode: 5001,
      title: 'Result 5001',
      programId: 1,
      resultTypeKey: 'policy_change',
      round: 1,
      ended: true,
      endReason: 'returned',
    },
    {
      id: 2,
      timelineId: 1,
      resultCode: 5001,
      title: 'Result 5001',
      programId: 1,
      resultTypeKey: 'policy_change',
      round: 2,
      previousMembershipId: 1,
    },
  );
  world.assessments.push({
    id: 70,
    membershipId: 1,
    stepPosition: 1,
    status: options.status ?? 'pending',
  });
  world.reviewers.push(
    {
      assessmentId: 70,
      userId: 11,
      asAdmin: false,
      firstAt: CHANGED_BEFORE,
      lastAt: CHANGED_AFTER,
      lastChangeAt: CHANGED_AFTER,
      signedAt: null,
    },
    {
      assessmentId: 70,
      userId: 10,
      asAdmin: false,
      firstAt: CHANGED_BEFORE,
      lastAt: CHANGED_AFTER,
      lastChangeAt: CHANGED_AFTER,
      signedAt: null,
    },
  );
  const assessments = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    new AuthorizationService(),
    () => now,
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
  );
  const store = new InMemoryPresenceStore(world);
  const service = new PresenceService(assessments, store, () => now);
  return {
    world,
    store,
    service,
    setNow: (next: Date) => {
      now = next;
    },
    /** Another reviewer (user 11) already live on membership 1 at `MARCH`. */
    benIsHere: () => store.upsert(1, 11, false, MARCH),
    rowsOf: (membershipId: number) =>
      store.rows.filter((r) => r.membershipId === membershipId),
  };
}

describe('PresenceService.beat', () => {
  describe('FR-1: who appears', () => {
    it('upserts a caller who may write and has not finished, and answers the others without the caller', async () => {
      const f = build();
      await f.benIsHere();

      const answer = await f.service.beat(ana(), 1, 5001, 1, undefined);

      expect(f.rowsOf(1).map((r) => r.userId)).toEqual([11, 10]);
      expect(answer.present).toEqual([{ id: 11, nickname: 'Ben' }]);
      expect(JSON.stringify(answer)).not.toContain('example.org');
    });

    it('lists an Admin acting as a reviewer with the Admin mark, to the others', async () => {
      const f = build();

      await f.service.beat(adminAsAssessor(), 1, 5001, 1, undefined);
      const seenByAna = await f.service.beat(ana(), 1, 5001, 1, undefined);

      expect(seenByAna.present).toEqual([
        { id: 99, nickname: 'Ada', admin: true },
      ]);
    });

    it('drops a read-only Admin (no Act-as) and still answers the list of the others', async () => {
      const f = build();
      await f.benIsHere();

      const answer = await f.service.beat(admin(), 1, 5001, 1, undefined);

      expect(f.rowsOf(1).map((r) => r.userId)).toEqual([11]);
      expect(answer.present).toEqual([{ id: 11, nickname: 'Ben' }]);
    });

    it('removes the row of a caller who turns Act-as to Read only', async () => {
      const f = build();
      await f.service.beat(adminAsAssessor(), 1, 5001, 1, undefined);
      expect(f.rowsOf(1).map((r) => r.userId)).toEqual([99]);

      await f.service.beat(admin(), 1, 5001, 1, undefined);

      expect(f.rowsOf(1)).toEqual([]);
    });

    it('drops the caller whose own review is finished, and keeps one who has not finished', async () => {
      const finished = build({ status: 'quality_assessed' });
      await finished.benIsHere();
      const answer = await finished.service.beat(ana(), 1, 5001, 1, undefined);
      expect(finished.rowsOf(1).map((r) => r.userId)).toEqual([11]);
      // A finished reader MAY still see the others.
      expect(answer.present).toEqual([{ id: 11, nickname: 'Ben' }]);

      const pending = build({ status: 'pending' });
      await pending.service.beat(ana(), 1, 5001, 1, undefined);
      expect(pending.rowsOf(1).map((r) => r.userId)).toEqual([10]);
    });

    it('drops a caller whose step is closed', async () => {
      const f = build({ now: APRIL });
      await f.store.upsert(1, 10, false, new Date('2026-03-31T10:00:00.000Z'));

      await f.service.beat(ana(), 1, 5001, 1, undefined);

      expect(f.rowsOf(1)).toEqual([]);
    });

    it('keeps a live row alive across beats: arrived_at stays, seen_at moves', async () => {
      const f = build();
      await f.service.beat(ana(), 1, 5001, 1, undefined);
      f.setNow(new Date(MARCH.getTime() + 20_000));

      await f.service.beat(ana(), 1, 5001, 1, undefined);

      const [row] = f.rowsOf(1);
      expect(row?.arrivedAt).toEqual(MARCH);
      expect(row?.seenAt).toEqual(new Date(MARCH.getTime() + 20_000));
    });

    it('does not list a row older than 45 seconds', async () => {
      const f = build();
      await f.store.upsert(1, 11, false, new Date(MARCH.getTime() - 46_000));

      const answer = await f.service.beat(ana(), 1, 5001, 1, undefined);

      expect(answer.present).toEqual([]);
    });
  });

  describe('FR-1: different rounds', () => {
    it('keys the membership of the round the page shows, not the latest: an Admin acting as Assessor on round 1 of a result that has a round 2', async () => {
      const f = build();

      await f.service.beat(adminAsAssessor(), 1, 5001, 1, undefined);

      expect(f.rowsOf(1).map((r) => r.userId)).toEqual([99]);
      expect(f.rowsOf(2)).toEqual([]);
    });

    it('is read-only on the other round: the same Admin asking for round 2 is dropped', async () => {
      const f = build();
      await f.service.beat(adminAsAssessor(), 1, 5001, 1, undefined);

      await f.service.beat(adminAsAssessor(), 1, 5001, 2, undefined);

      expect(f.rowsOf(1).map((r) => r.userId)).toEqual([99]);
      expect(f.rowsOf(2)).toEqual([]);
    });

    it('does not show a reviewer of round 1 to the Lead of round 2', async () => {
      const f = build({ now: MAY });
      await f.store.upsert(1, 11, false, MAY);

      const answer = await f.service.beat(lia(), 1, 5001, 2, undefined);

      expect(answer.present).toEqual([]);
      expect(f.rowsOf(2).map((r) => r.userId)).toEqual([20]);
    });
  });

  describe('FR-2: changes by the others', () => {
    it('lists, in round 1 with `since`, the other reviewers who changed at or after it, never the caller', async () => {
      const f = build();

      const answer = await f.service.beat(ana(), 1, 5001, 1, SINCE);

      expect(answer.changes).toEqual([
        {
          author: { id: 11, nickname: 'Ben' },
          at: CHANGED_AFTER.toISOString(),
        },
      ]);
    });

    it('lists nothing without `since`', async () => {
      const f = build();

      const answer = await f.service.beat(ana(), 1, 5001, 1, undefined);

      expect(answer.changes).toEqual([]);
    });

    it('lists nothing for a change before `since`', async () => {
      const f = build();

      const answer = await f.service.beat(
        ana(),
        1,
        5001,
        1,
        new Date(CHANGED_AFTER.getTime() + 1),
      );

      expect(answer.changes).toEqual([]);
    });

    it('lists nothing in round 2, whatever `since`', async () => {
      const f = build({ now: MAY });

      const answer = await f.service.beat(lia(), 1, 5001, 2, SINCE);

      expect(answer.changes).toEqual([]);
    });

    it('still lists the changes to a reader who may not write (a finished review)', async () => {
      const f = build({ status: 'quality_assessed' });

      const answer = await f.service.beat(ana(), 1, 5001, 1, SINCE);

      expect(answer.changes.map((c) => c.author.id)).toEqual([11]);
    });
  });

  describe('scope', () => {
    it('is the same AssessmentNotFoundError for a result outside the scope and one that does not exist, and writes nothing', async () => {
      const f = build();
      const outside = userOf(12, 'ASSESSOR', 'Eve');

      await expect(
        f.service.beat(outside, 1, 5001, 1, undefined),
      ).rejects.toBeInstanceOf(AssessmentNotFoundError);
      await expect(
        f.service.beat(ana(), 1, 999999, 1, undefined),
      ).rejects.toBeInstanceOf(AssessmentNotFoundError);
      expect(f.store.rows).toEqual([]);
    });
  });

  describe('NFR-1: a bounded number of statements', () => {
    it.each(['pending', 'quality_assessed'] as const)(
      'runs 6 statements in round 1 with an assessment row (%s): timelines, membership, load probe, reviewers, upsert or drop, live list',
      async (status) => {
        const f = build({ status });
        f.world.resetStatements();

        await f.service.beat(ana(), 1, 5001, 1, SINCE);

        expect(f.world.statements).toBeLessThanOrEqual(6);
        expect(f.world.statements).toBe(6);
      },
    );

    it('runs 5 statements in round 2: no reviewers read', async () => {
      const f = build({ now: MAY });
      f.world.resetStatements();

      await f.service.beat(lia(), 1, 5001, 2, SINCE);

      expect(f.world.statements).toBe(5);
    });
  });
});

describe('PresenceService.leave', () => {
  it('removes the caller row, and is a no-op when there is none', async () => {
    const f = build();
    await f.service.beat(ana(), 1, 5001, 1, undefined);
    await f.benIsHere();

    await f.service.leave(ana(), 1, 5001, 1);
    await f.service.leave(ana(), 1, 5001, 1);

    expect(f.rowsOf(1).map((r) => r.userId)).toEqual([11]);
  });

  it('is the same 404 outside the scope', async () => {
    const f = build();

    await expect(
      f.service.leave(userOf(12, 'ASSESSOR', 'Eve'), 1, 5001, 1),
    ).rejects.toBeInstanceOf(AssessmentNotFoundError);
  });
});
