// @akili-spec assessment/step-1-assessment
import { describe, expect, it } from 'vitest';
import { TimelineNotFoundError } from '../admin-config/admin-config.errors.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { viewTimeline } from '../admin-config/timelines/timeline-view.js';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { CommentDecisionKind } from '../database/drizzle/schema/comment-decisions.js';
import type { ResultAssessmentStatus } from '../database/drizzle/schema/result-assessments.js';
import { InvalidListQueryError } from '../users/users.errors.js';
import {
  defaultFakeSteps,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  type FakeAssessment,
  type FakeComment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import {
  WorklistService,
  type WorklistPage,
  type WorklistQuery,
} from './worklist.service.js';
import type {
  WorklistScope,
  WorklistSortKey,
  WorklistStep,
  WorklistStatusCount,
} from './worklist.store.js';

const MARCH = new Date('2026-03-10T10:00:00Z'); // step 1 (assessors) open
const APRIL = new Date('2026-04-10T10:00:00Z'); // step 2 (programs) open

// Names deliberately not in id order, so a sort by name differs from a sort by id.
const PROGRAMS = [
  { id: 1, code: 'SP01', name: 'Mango' },
  { id: 2, code: 'SP02', name: 'Zebra' },
  { id: 3, code: 'SP03', name: 'Apple' },
  { id: 4, code: 'SP04', name: 'Quince' },
  { id: 5, code: 'SP05', name: 'Berry' },
];
const RESULT_TYPES = [
  { key: 'policy_change', name: 'Policy change' },
  { key: 'innovation_use', name: 'Innovation use' },
];

function assignment(
  roleCode: string,
  resultTypeKey: string | null,
  extra: Partial<AssignmentView> = {},
): AssignmentView {
  return {
    roleCode,
    roleIsActive: true,
    isActive: true,
    revokedAt: null,
    resultTypeKey,
    programId: null,
    ...extra,
  };
}

function userOf(
  id: number,
  assignments: AssignmentView[],
  programScope: number[] = [],
): AuthenticatedUser {
  return {
    id,
    email: `user${id}@example.org`,
    firstName: 'First',
    lastName: 'Last',
    nickname: null,
    authSource: 'custom',
    isActive: true,
    assignments,
    programScope,
    exclusions: [],
  } as AuthenticatedUser;
}

const assessorA = () =>
  userOf(10, [assignment('ASSESSOR', 'policy_change')], [1]);
const admin = () => userOf(99, [assignment('ADMIN', null)]);

/** `counters.byStatus` with every status at 0. */
const NO_STATUS = {
  pending: 0,
  assessed: 0,
  returned_to_program: 0,
  clarification_requested: 0,
  pending_tpb_review: 0,
  pending_ppu: 0,
  unresolved: 0,
  quality_assessed: 0,
  auto_validated: 0,
  removed: 0,
  removed_not_submitted: 0,
  not_finished: 0,
};

function setup(now: Date = MARCH) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push(
    {
      id: 1,
      name: 'Official',
      kind: 'official',
      steps: defaultFakeSteps(),
    },
    {
      id: 2,
      name: 'Additional B',
      kind: 'additional',
      steps: defaultFakeSteps(),
    },
  );
  const catalog = {
    listSciencePrograms: () => Promise.resolve(PROGRAMS),
    listResultTypes: () => Promise.resolve(RESULT_TYPES),
  } as unknown as CatalogService;
  const service = new WorklistService(
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    catalog,
    new AuthorizationService(),
    () => now,
  );
  return { world, service };
}

let nextId = 1;
function membership(
  extra: Partial<FakeMembership> & Pick<FakeMembership, 'resultCode'>,
): FakeMembership {
  const id = nextId++;
  return {
    id,
    timelineId: 1,
    title: `Title ${extra.resultCode}`,
    programId: 1,
    resultTypeKey: 'policy_change',
    ...extra,
  };
}

/** One `assessment_reviewers` row (design 7.10): `signed` also sets the sign-off at the same time. */
function reviewerRow(
  assessmentId: number,
  userId: number,
  firstAt: string,
  extra: {
    signed?: boolean;
    lastChangeAt?: string | null;
    asAdmin?: boolean;
  } = {},
) {
  const first = new Date(firstAt);
  return {
    assessmentId,
    userId,
    asAdmin: extra.asAdmin ?? false,
    firstAt: first,
    lastAt: first,
    lastChangeAt:
      extra.lastChangeAt === undefined
        ? extra.signed === true
          ? null
          : first
        : extra.lastChangeAt === null
          ? null
          : new Date(extra.lastChangeAt),
    signedAt: extra.signed === true ? first : null,
  };
}

const codes = (page: { rows: Array<{ resultCode: number }> }) =>
  page.rows.map((row) => row.resultCode);

describe('FR-1: scope by role row', () => {
  it('Assessor sees only their scope, and nothing of a timeline they are not assigned to', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(
      membership({
        resultCode: 1,
        programId: 1,
        resultTypeKey: 'policy_change',
      }),
      membership({
        resultCode: 2,
        programId: 2,
        resultTypeKey: 'policy_change',
      }),
      membership({
        resultCode: 3,
        programId: 1,
        resultTypeKey: 'innovation_use',
      }),
      membership({ resultCode: 4, timelineId: 2, programId: 1 }),
    );

    expect(codes(await service.list(assessorA(), 1))).toEqual([1]);
    // Timeline 2 holds an in-scope membership, but A is not assigned to it.
    await expect(service.list(assessorA(), 2)).rejects.toBeInstanceOf(
      TimelineNotFoundError,
    );
  });

  it('drops the membership once the assignment is removed or the grant revoked', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(membership({ resultCode: 1 }));
    expect(codes(await service.list(assessorA(), 1))).toEqual([1]);

    const revoked = userOf(
      10,
      [assignment('ASSESSOR', 'policy_change', { revokedAt: new Date() })],
      [1],
    );
    expect(codes(await service.list(revoked, 1))).toEqual([]);

    world.timelineUsers[0].removed = true;
    await expect(service.list(assessorA(), 1)).rejects.toBeInstanceOf(
      TimelineNotFoundError,
    );
  });

  it('Revoked grant with a stale assignment: nothing is listed, and the answer says no role has a worklist', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(membership({ resultCode: 1 }));
    const revoked = userOf(
      10,
      [assignment('ASSESSOR', 'policy_change', { isActive: false })],
      [1],
    );

    const page = await service.list(revoked, 1);

    expect(page.rows).toEqual([]);
    expect(page.noActiveRole).toBe(true);
  });

  it('Admin sees every pending and auto-validated membership, but not not_in_qa', async () => {
    const { world, service } = setup();
    world.memberships.push(
      membership({ resultCode: 1, status: 'pending' }),
      membership({ resultCode: 2, status: 'auto_validated' }),
      membership({ resultCode: 3, status: 'not_in_qa' }),
      membership({
        resultCode: 4,
        programId: 4,
        resultTypeKey: 'innovation_use',
      }),
    );

    // F-010: with no status filter, Auto-validated is listed too.
    const page = await service.list(admin(), 1);
    expect(codes(page)).toEqual([1, 2, 4]);
    const pendingOnly = await service.list(admin(), 1, {
      statuses: ['pending'],
    });
    expect(codes(pendingOnly)).toEqual([1, 4]);

    const withAuto = await service.list(admin(), 1, {
      statuses: ['auto_validated'],
    });
    expect(codes(withAuto)).toEqual([2]);
    // Whatever the filter, not_in_qa never shows.
    const all = await service.list(admin(), 1, {
      statuses: ['pending', 'auto_validated'],
    });
    expect(codes(all)).not.toContain(3);
  });

  // Every reviewer row is enabled since P2-3917: the roleless case is an assignment with no live grant.
  it('A role with no active row (assigned PPU, no grant): empty 200 that says so, never an error and never step-1 results', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 11,
      roleCode: 'PPU',
    });
    world.memberships.push(membership({ resultCode: 1 }));
    const lead = userOf(11, []);

    const page = await service.list(lead, 1);

    expect(page.rows).toEqual([]);
    expect(page.noActiveRole).toBe(true);
    expect(page.counters).toEqual({
      pending: 0,
      finished: 0,
      total: 0,
      autoValidated: 0,
      byStatus: NO_STATUS,
      roundTwoLead: {
        validated: 0,
        escalated: 0,
        notYetAssessed: 0,
        unsent: 0,
      },
      leadComments: {
        disagreedPending: 0,
        acceptedUnchangedPending: 0,
        decided: 0,
        total: 0,
      },
    });
  });
});

describe('FR-3: timeline choice', () => {
  it('defaults to the official timeline and offers only the assigned ones', async () => {
    const { world, service } = setup();
    world.timelines.push({
      id: 3,
      name: 'Other C',
      kind: 'additional',
      steps: defaultFakeSteps(),
    });
    world.timelineUsers.push(
      { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
      { timelineId: 2, userId: 10, roleCode: 'ASSESSOR' },
    );
    // A loaded timeline: without a load the steps would read as on hold.
    world.memberships.push(membership({ resultCode: 1 }));

    const offered = await service.timelines(assessorA());

    expect(offered.timelines.map((t) => t.id)).toEqual([1, 2]);
    expect(offered.defaultTimelineId).toBe(1);
    expect(offered.timelines[0]).toMatchObject({
      name: 'Official',
      kind: 'official',
      roles: ['ASSESSOR'],
      step: { position: 1, state: 'in_progress' },
    });
    expect(offered.timeZone).toBe('Europe/Rome');
    // A timeline the user is not assigned to answers 404, never another timeline's data.
    await expect(service.list(assessorA(), 3)).rejects.toBeInstanceOf(
      TimelineNotFoundError,
    );
  });

  it.each(['draft', 'closed'] as const)(
    'a timeline of a %s cycle is neither offered nor readable, for an admin and for an assigned assessor',
    async (cycleStatus) => {
      const { world, service } = setup();
      world.timelines[1].cycleStatus = cycleStatus;
      world.timelineUsers.push(
        { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
        { timelineId: 2, userId: 10, roleCode: 'ASSESSOR' },
      );
      world.memberships.push(
        membership({ resultCode: 1 }),
        membership({ resultCode: 2, timelineId: 2 }),
      );

      expect(
        (await service.timelines(admin())).timelines.map((t) => t.id),
      ).toEqual([1]);
      expect(
        (await service.timelines(assessorA())).timelines.map((t) => t.id),
      ).toEqual([1]);
      await expect(service.list(admin(), 2)).rejects.toBeInstanceOf(
        TimelineNotFoundError,
      );
      await expect(service.list(assessorA(), 2)).rejects.toBeInstanceOf(
        TimelineNotFoundError,
      );
      // The active cycle's timeline still answers.
      expect(codes(await service.list(assessorA(), 1))).toEqual([1]);
    },
  );

  it('defaults to the first timeline by step-1 opening time when none is official', async () => {
    const { world, service } = setup();
    world.timelines[0].kind = 'additional';
    world.timelines[0].steps[0].opensAt = '2026-03-05T00:00' as never;
    world.timelines[1].steps[0].opensAt = '2026-03-02T00:00' as never;
    world.timelineUsers.push(
      { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
      { timelineId: 2, userId: 10, roleCode: 'ASSESSOR' },
    );

    expect((await service.timelines(assessorA())).defaultTimelineId).toBe(2);
  });

  it('offers every timeline to an admin and none, with no default, to a user with no assignment', async () => {
    const { service } = setup();
    expect((await service.timelines(admin())).timelines).toHaveLength(2);
    const nobody = await service.timelines(assessorA());
    expect(nobody.timelines).toEqual([]);
    expect(nobody.defaultTimelineId).toBeNull();
  });
});

describe('FR-3: the step of a timeline where the caller has no reviewer row (admin)', () => {
  const MAY = new Date('2026-05-10T10:00:00Z'); // timeline 2: step 3 (lead assessors) open
  const JUNE = new Date('2026-06-10T10:00:00Z'); // timeline 2: every step closed

  /** Steps that open in 2027: the official batch has not started. */
  const futureSteps = () =>
    defaultFakeSteps().map((step) => ({
      ...step,
      opensAt: step.opensAt.replace('2026', '2027') as never,
      closesAt: step.closesAt.replace('2026', '2027') as never,
    }));

  /** Official timeline 1 not started; additional timeline 2 on the default 2026 steps, with a load. */
  function liveSetup(now: Date) {
    const ctx = setup(now);
    ctx.world.timelines[0].steps = futureSteps();
    ctx.world.memberships.push(
      membership({ resultCode: 1 }),
      membership({ resultCode: 2, timelineId: 2 }),
    );
    return ctx;
  }

  const stepOf = (
    answer: Awaited<ReturnType<WorklistService['timelines']>>,
    id: number,
  ) => answer.timelines.find((t) => t.id === id)?.step;

  it('an admin reads the step in progress (the Lead step) and opens that batch, not the one that has not started', async () => {
    const { service } = liveSetup(MAY);

    const answer = await service.timelines(admin());

    expect(stepOf(answer, 2)).toMatchObject({
      position: 3,
      name: 'Step 3',
      state: 'in_progress',
    });
    expect(stepOf(answer, 1)).toMatchObject({
      position: 1,
      state: 'upcoming',
    });
    expect(answer.defaultTimelineId).toBe(2);
    expect(answer.timelines.find((t) => t.id === 2)?.roles).toEqual(['ADMIN']);
  });

  it('with no step in progress, an admin reads the upcoming reviewer step that opens soonest', async () => {
    // Timeline 2: step 1 closed, step 2 (programs: no reviewer row) open, step 3 (lead) opens on 1 May.
    const { service } = liveSetup(APRIL);

    const answer = await service.timelines(admin());

    expect(stepOf(answer, 2)).toMatchObject({
      position: 3,
      opensAt: '2026-05-01T00:00',
      state: 'upcoming',
    });
    // Both upcoming: the one that opens first wins the default.
    expect(answer.defaultTimelineId).toBe(2);
  });

  it('a timeline whose every step has closed reads closed, on its last reviewer step', async () => {
    const { world, service } = liveSetup(JUNE);
    world.timelines[0].steps = defaultFakeSteps(); // the official one has ended too

    const answer = await service.timelines(admin());

    expect(stepOf(answer, 2)).toMatchObject({ position: 3, state: 'closed' });
    expect(stepOf(answer, 1)).toMatchObject({ position: 3, state: 'closed' });
    // Nothing open or upcoming: pickDefaultTimeline falls back to the official one.
    expect(answer.defaultTimelineId).toBe(1);
  });

  it('a reviewer with its own row still reads its own step, closed or not, and the default does not move', async () => {
    const { world, service } = liveSetup(MAY);
    world.timelineUsers.push(
      { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
      { timelineId: 2, userId: 10, roleCode: 'ASSESSOR' },
    );

    const answer = await service.timelines(assessorA());

    expect(stepOf(answer, 2)).toMatchObject({ position: 1, state: 'closed' });
    expect(stepOf(answer, 1)).toMatchObject({
      position: 1,
      state: 'upcoming',
    });
    expect(answer.defaultTimelineId).toBe(1);
  });

  it('an admin who is also assessor of one timeline reads its own step there and the live step elsewhere', async () => {
    const { world, service } = liveSetup(MAY);
    const adminAssessor = userOf(
      99,
      [assignment('ADMIN', null), assignment('ASSESSOR', 'policy_change')],
      [1],
    );
    world.timelineUsers.push({
      timelineId: 2,
      userId: 99,
      roleCode: 'ASSESSOR',
    });
    world.timelines.push({
      id: 3,
      name: 'Additional C',
      kind: 'additional',
      steps: defaultFakeSteps(),
    });
    world.memberships.push(membership({ resultCode: 3, timelineId: 3 }));

    const answer = await service.timelines(adminAssessor);

    // Own ASSESSOR row on 2: its step 1, closed, exactly as before.
    expect(stepOf(answer, 2)).toMatchObject({ position: 1, state: 'closed' });
    // No reviewer row on 3: the live step.
    expect(stepOf(answer, 3)).toMatchObject({
      position: 3,
      state: 'in_progress',
    });
    expect(answer.defaultTimelineId).toBe(3);
  });
});

describe('FR-4: filters and search', () => {
  function tenPendingThreeAuto() {
    const ctx = setup();
    ctx.world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    for (let i = 1; i <= 10; i += 1) {
      ctx.world.memberships.push(membership({ resultCode: i }));
    }
    for (let i = 11; i <= 13; i += 1) {
      ctx.world.memberships.push(
        membership({ resultCode: i, status: 'auto_validated' }),
      );
    }
    return ctx;
  }

  it('F-010: lists Auto-validated by default, filters it like any status, and counts it apart whatever the filter', async () => {
    const { service } = tenPendingThreeAuto();
    const counters = {
      pending: 10,
      finished: 0,
      total: 13,
      autoValidated: 3,
      byStatus: { ...NO_STATUS, pending: 10, auto_validated: 3 },
      roundTwoLead: {
        validated: 0,
        escalated: 0,
        notYetAssessed: 0,
        unsent: 0,
      },
      leadComments: {
        disagreedPending: 0,
        acceptedUnchangedPending: 0,
        decided: 0,
        total: 0,
      },
    };

    const page = await service.list(assessorA(), 1);
    expect(page.rows).toHaveLength(13);
    expect(page.counters).toEqual(counters);

    const auto = await service.list(assessorA(), 1, {
      statuses: ['auto_validated'],
    });
    expect(auto.rows).toHaveLength(3);
    expect(auto.counters).toEqual(counters);

    const pending = await service.list(assessorA(), 1, {
      statuses: ['pending'],
    });
    expect(pending.rows).toHaveLength(10);
    expect(pending.counters).toEqual(counters);
  });

  it('searches the title case-insensitively and the result code by prefix; no match is an empty page', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(
      membership({ resultCode: 5001, title: 'Seed systems for maize' }),
      membership({ resultCode: 6002, title: 'Other' }),
    );

    expect(
      codes(await service.list(assessorA(), 1, { q: 'seed sys' })),
    ).toEqual([5001]);
    expect(codes(await service.list(assessorA(), 1, { q: '60' }))).toEqual([
      6002,
    ]);
    const none = await service.list(assessorA(), 1, { q: 'nothing like it' });
    expect(none.rows).toEqual([]);
    expect(none.nextCursor).toBeNull();
  });

  it('treats search wildcards as text', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(
      membership({ resultCode: 1, title: 'plain' }),
      membership({ resultCode: 2, title: '100% done' }),
    );
    expect(codes(await service.list(assessorA(), 1, { q: '%' }))).toEqual([2]);
  });

  it('filters by program and result type', async () => {
    const { world, service } = setup();
    const lead = userOf(10, [assignment('ASSESSOR', '*')]);
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(
      membership({
        resultCode: 1,
        programId: 1,
        resultTypeKey: 'policy_change',
      }),
      membership({
        resultCode: 2,
        programId: 2,
        resultTypeKey: 'policy_change',
      }),
      membership({
        resultCode: 3,
        programId: 2,
        resultTypeKey: 'innovation_use',
      }),
    );
    expect(codes(await service.list(lead, 1, { programIds: [2] }))).toEqual([
      2, 3,
    ]);
    expect(
      codes(
        await service.list(lead, 1, {
          programIds: [2],
          resultTypeKeys: ['innovation_use'],
        }),
      ),
    ).toEqual([3]);
  });
});

describe('FR-5: status', () => {
  it('accepts the three values this spec never produces', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(membership({ resultCode: 1 }));
    for (const status of [
      'pending_tpb_review',
      'pending_ppu',
      'unresolved',
    ] as const) {
      const page = await service.list(assessorA(), 1, { statuses: [status] });
      expect(page.rows).toEqual([]);
    }
  });
});

describe('FR-6: columns', () => {
  it('shows Updated only for a round-2 membership with changed fields, and never the keys', async () => {
    const { world, service } = setup();
    world.memberships.push(
      membership({
        resultCode: 1,
        round: 2,
        changedFields: ['general.title'],
      }),
      membership({ resultCode: 2, round: 2, changedFields: [] }),
      membership({ resultCode: 3, round: 1, changedFields: null }),
    );

    const page = await service.list(admin(), 1);

    expect(page.rows.map((row) => [row.resultCode, row.updated])).toEqual([
      [1, true],
      [2, false],
      [3, false],
    ]);
    expect(JSON.stringify(page)).not.toContain('general.title');
    expect(JSON.stringify(page)).not.toContain('changedFields');
  });

  it('Assessed by with no nickname carries no name or email', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.users.push({ id: 7, nickname: null }, { id: 8, nickname: 'Nick' });
    world.memberships.push(
      membership({ id: 71, resultCode: 1 }),
      membership({ id: 72, resultCode: 2 }),
      membership({ id: 73, resultCode: 3 }),
    );
    world.assessments.push(
      {
        id: 1,
        membershipId: 71,
        stepPosition: 1,
        status: 'quality_assessed',
        finishedBy: 7,
      },
      {
        id: 2,
        membershipId: 72,
        stepPosition: 1,
        status: 'quality_assessed',
        finishedBy: 8,
      },
    );
    // "Assessed by" reads the reviewers table (design 7.10): the rows the migration backfills for a finisher.
    world.reviewers.push(
      reviewerRow(1, 7, '2026-03-09T08:00:00Z', { signed: true }),
      reviewerRow(2, 8, '2026-03-09T08:00:00Z', { signed: true }),
    );

    const page = await service.list(admin(), 1);

    expect(page.rows.map((row) => row.assessedBy)).toEqual([
      [{ id: 7, nickname: null }],
      [{ id: 8, nickname: 'Nick' }],
      [],
    ]);
    expect(JSON.stringify(page)).not.toMatch(/example\.org|First|Last/);
  });

  it('shows the documented columns only: no Action Area, no Export', async () => {
    const { world, service } = setup();
    world.memberships.push(membership({ resultCode: 1 }));
    const [row] = (await service.list(admin(), 1)).rows;
    expect(Object.keys(row).sort()).toEqual(
      [
        'answeredBySp',
        'assessedBy',
        'canOpen',
        'comments',
        'isReplicated',
        'kp',
        'leadPending',
        'leadUnsent',
        'membershipId',
        'program',
        'readOnlyReason',
        'resultCode',
        'resultType',
        'round',
        'status',
        'title',
        'updated',
      ].sort(),
    );
    expect(row).toMatchObject({
      answeredBySp: 0,
      // F-036: the row names its round, so its link opens that round.
      round: 1,
      program: { id: 1, code: 'SP01', name: 'Mango' },
      resultType: { key: 'policy_change', label: 'Policy change' },
      status: 'pending',
    });
  });

  it('counts only non-withdrawn comments, and marks admin rows read-only and assessor rows writable', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(membership({ id: 81, resultCode: 1 }));
    world.assessments.push({
      id: 5,
      membershipId: 81,
      stepPosition: 1,
      status: 'pending',
    });
    world.comments.push(
      { assessmentId: 5, authorId: 10, state: 'open' },
      { assessmentId: 5, authorId: 10, state: 'open' },
      { assessmentId: 5, authorId: 10, state: 'withdrawn' },
    );

    const mine = await service.list(assessorA(), 1);
    expect(mine.rows[0]).toMatchObject({
      comments: 2,
      canOpen: true,
      readOnlyReason: null,
    });
    expect(mine.writable).toBe(true);
    const theirs = await service.list(admin(), 1);
    expect(theirs.rows[0].readOnlyReason).toBe('admin_read_only');
    expect(theirs.writable).toBe(false);
  });
});

describe('FR-7: sort, paging, counters', () => {
  const programNameDesc = ['Zebra', 'Quince', 'Mango', 'Berry', 'Apple'];

  function manyRows(count: number) {
    const ctx = setup();
    ctx.world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    ctx.world.users.push(
      { id: 7, nickname: 'Zed' },
      { id: 8, nickname: 'Amy' },
    );
    for (let i = 0; i < count; i += 1) {
      const id = 1000 + i;
      ctx.world.memberships.push(
        membership({
          id,
          // Codes interleave the programs, so a program sort is not a code sort.
          resultCode: 5000 + ((i * 7) % count),
          programId: (i % 5) + 1,
          resultTypeKey: i % 2 === 0 ? 'policy_change' : 'innovation_use',
          title: `T${(i * 13) % count}`,
        }),
      );
      if (i % 3 === 0) {
        ctx.world.assessments.push({
          id,
          membershipId: id,
          stepPosition: 1,
          status: i % 6 === 0 ? 'quality_assessed' : 'pending',
          finishedBy: i % 6 === 0 ? (i % 4 === 0 ? 7 : 8) : null,
        });
        for (let c = 0; c < i % 4; c += 1) {
          ctx.world.comments.push({
            assessmentId: id,
            authorId: 10,
            state: 'open',
          });
        }
      }
    }
    return ctx;
  }

  const assessorAll = () => userOf(10, [assignment('ASSESSOR', '*')]);

  async function pageAll(service: WorklistService, query: WorklistQuery) {
    const seen: number[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 50; guard += 1) {
      const page = await service.list(assessorAll(), 1, { ...query, cursor });
      seen.push(...codes(page));
      if (page.nextCursor === null) return seen;
      cursor = page.nextCursor;
    }
    throw new Error('paging did not end');
  }

  it('Sort by Science Program descending: 120 rows over 5 programs, every row once, in program-name order then code order', async () => {
    const { world, service } = manyRows(120);
    expect(world.memberships).toHaveLength(120);
    expect(new Set(world.memberships.map((m) => m.programId)).size).toBe(5);

    const seen = await pageAll(service, { sort: 'program', dir: 'desc' });

    const nameOf = (programId: number) =>
      PROGRAMS.find((p) => p.id === programId)!.name;
    const expected = [...world.memberships]
      .sort(
        (a, b) =>
          programNameDesc.indexOf(nameOf(a.programId)) -
            programNameDesc.indexOf(nameOf(b.programId)) ||
          a.resultCode - b.resultCode,
      )
      .map((m) => m.resultCode);
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
    expect(seen).toEqual(expected);
  });

  it('answers the first page of 25 by default and 100 at most', async () => {
    const { service } = manyRows(120);
    const first = await service.list(assessorAll(), 1);
    expect(first.rows).toHaveLength(25);
    expect(first.nextCursor).not.toBeNull();
    expect(
      (await service.list(assessorAll(), 1, { limit: 100 })).rows,
    ).toHaveLength(100);
  });

  it.each<[WorklistSortKey, 'asc' | 'desc']>([
    ['code', 'asc'],
    ['code', 'desc'],
    ['title', 'asc'],
    ['title', 'desc'],
    ['program', 'asc'],
    ['resultType', 'desc'],
    ['comments', 'desc'],
    ['answered', 'asc'],
    ['leadPending', 'asc'],
    ['leadPending', 'desc'],
    ['assessedBy', 'asc'],
    ['assessedBy', 'desc'],
    ['status', 'asc'],
    ['status', 'desc'],
  ])('pages every row exactly once when sorted by %s %s', async (sort, dir) => {
    const { service } = manyRows(120);
    const seen = await pageAll(service, { sort, dir, limit: 25 });
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
  });

  it('keeps the counters on the whole scope whatever the other filters say', async () => {
    const { world, service } = manyRows(120);
    const plain = await service.list(assessorAll(), 1);
    expect(plain.counters.total).toBe(120);
    expect(plain.counters.finished).toBeGreaterThan(0);
    const filtered = await service.list(assessorAll(), 1, {
      programIds: [1],
      q: 'T1',
      statuses: ['pending'],
    });
    expect(filtered.rows.length).toBeLessThan(120);
    expect(filtered.counters).toEqual(plain.counters);
    expect(
      world.assessments.filter((a) => a.status === 'quality_assessed').length,
    ).toBe(plain.counters.finished);
  });

  it('answers a page with a fixed number of statements, the same at 30 and at 1,000 rows (NFR-1)', async () => {
    const small = manyRows(30);
    small.world.resetStatements();
    // limit 100: the 30-row world answers 30 rows and the 1,000-row world 100, so a cost per row shows.
    await small.service.list(assessorAll(), 1, { limit: 100 });
    const atThirty = small.world.statements;

    const large = manyRows(1000);
    large.world.resetStatements();
    await large.service.list(assessorAll(), 1, { limit: 100 });
    const atThousand = large.world.statements;

    // The 1,000-row page asked for the maximum page too.
    large.world.resetStatements();
    await large.service.list(assessorAll(), 1, {
      limit: 100,
      sort: 'comments',
    });
    const biggestPage = large.world.statements;

    expect(atThirty).toBeLessThanOrEqual(8);
    expect(atThousand).toBe(atThirty);
    expect(biggestPage).toBe(atThirty);
  });

  describe('Bad cursor', () => {
    async function rejects(query: WorklistQuery, field = 'cursor') {
      const { service } = manyRows(60);
      let error: unknown;
      try {
        await service.list(assessorAll(), 1, query);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(InvalidListQueryError);
      expect((error as InvalidListQueryError).getResponse()).toMatchObject({
        code: 'VALIDATION_FAILED',
        fields: [{ field }],
      });
    }

    const forge = (payload: unknown) =>
      Buffer.from(JSON.stringify(payload)).toString('base64url');

    it('rejects a tampered value, a cursor from another sort or direction, and malformed text', async () => {
      const { service } = manyRows(60);
      const page = await service.list(assessorAll(), 1, {
        sort: 'program',
        limit: 10,
      });
      const good = page.nextCursor!;
      expect(good).toBeTruthy();

      await rejects({ sort: 'code', cursor: good });
      await rejects({ sort: 'program', dir: 'desc', cursor: good });
      await rejects({ sort: 'program', cursor: `${good}!` });
      await rejects({ cursor: 'not a cursor' });
      await rejects({ cursor: forge([1, 2]) });
      await rejects({
        cursor: forge({ s: 'code', d: 'asc', v: 'abc', c: 1, i: 1 }),
      });
      await rejects({
        cursor: forge({ s: 'code', d: 'asc', v: 5, c: 'x', i: 1 }),
      });
      await rejects({ cursor: forge({ s: 'code', d: 'asc', v: 5, c: 1 }) });
      await rejects({
        cursor: forge({ s: 'nope', d: 'asc', v: 5, c: 1, i: 1 }),
      });
      await rejects({
        sort: 'title',
        cursor: forge({ s: 'title', d: 'asc', v: 7, c: 1, i: 1 }),
      });
    });

    it('accepts a cursor the service itself issued, for the same sort and direction', async () => {
      const { service } = manyRows(60);
      const first = await service.list(assessorAll(), 1, {
        sort: 'program',
        dir: 'desc',
        limit: 10,
      });
      const second = await service.list(assessorAll(), 1, {
        sort: 'program',
        dir: 'desc',
        limit: 10,
        cursor: first.nextCursor!,
      });
      expect(codes(second)).not.toEqual(codes(first));
    });

    it('rejects a limit outside 1 to 100', async () => {
      await rejects({ limit: 0 }, 'limit');
      await rejects({ limit: 101 }, 'limit');
    });
  });
});

describe('paging a result code held in two rounds (admin reads both)', () => {
  it('lists each membership once even when the page boundary falls between them', async () => {
    const { world, service } = setup();
    world.memberships.push(
      membership({
        id: 501,
        resultCode: 7,
        round: 1,
        ended: true,
        endReason: 'returned',
      }),
      membership({ id: 502, resultCode: 7, round: 2 }),
      membership({ id: 503, resultCode: 8, round: 1 }),
    );
    const seen: number[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 5; guard += 1) {
      const page = await service.list(admin(), 1, { limit: 1, cursor });
      seen.push(...page.rows.map((row) => row.membershipId));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual([501, 502, 503]);
  });
});

describe('F-034: Assessed until step 2 starts', () => {
  /** One round-1 membership whose assessor finished with comments (`returned`), read by the ADMIN at `now`. */
  const finishedWithComments = (now: Date) => {
    const { world, service } = setup(now);
    world.memberships.push(membership({ id: 95, resultCode: 7 }));
    world.users.push({ id: 10, nickname: 'Ann' });
    world.assessments.push({
      id: 95,
      membershipId: 95,
      stepPosition: 1,
      status: 'returned',
      finishedBy: 10,
    });
    world.reviewers.push(
      reviewerRow(95, 10, '2026-03-09T08:00:00Z', { signed: true }),
    );
    return service;
  };

  it('step 1 open: the row reads Assessed, names who assessed it, and counts as finished', async () => {
    const service = finishedWithComments(MARCH);
    const page = await service.list(admin(), 1);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      status: 'assessed',
      assessedBy: [{ id: 10, nickname: 'Ann' }],
    });
    expect(page.counters).toMatchObject({ pending: 0, finished: 1 });
    expect(page.counters.byStatus).toEqual({ ...NO_STATUS, assessed: 1 });
    expect(
      codes(await service.list(admin(), 1, { statuses: ['assessed'] })),
    ).toEqual([7]);
    expect(
      codes(
        await service.list(admin(), 1, { statuses: ['returned_to_program'] }),
      ),
    ).toEqual([]);
  });

  it('step 2 started: the same row reads Returned to program', async () => {
    const page = await finishedWithComments(APRIL).list(admin(), 1);
    expect(page.rows[0]).toMatchObject({ status: 'returned_to_program' });
    expect(page.counters.byStatus).toEqual({
      ...NO_STATUS,
      returned_to_program: 1,
    });
  });
});

describe('FR-19: clarification predicate', () => {
  it('lists a membership whose clarification_requested comment the user wrote, as clarification_requested and read-only', async () => {
    const { world, service } = setup(APRIL);
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(membership({ id: 91, resultCode: 1 }));
    world.assessments.push({
      id: 9,
      membershipId: 91,
      stepPosition: 1,
      status: 'returned',
      finishedBy: 10,
    });
    world.users.push({ id: 10, nickname: 'Ann' });
    world.comments.push({
      assessmentId: 9,
      authorId: 10,
      state: 'clarification_requested',
    });

    const page = await service.list(assessorA(), 1);

    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      status: 'clarification_requested',
      readOnlyReason: 'step_closed',
    });
    expect(page.writable).toBe(false);
    expect(page.counters.finished).toBe(1);
  });

  it('keeps an ended membership listed during step 2 only for the author of the clarification', async () => {
    const { world, service } = setup(APRIL);
    world.timelineUsers.push(
      { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
      { timelineId: 1, userId: 12, roleCode: 'ASSESSOR' },
    );
    world.memberships.push(
      membership({
        id: 92,
        resultCode: 1,
        ended: true,
        endReason: 'timeline_closed',
      }),
    );
    world.assessments.push({
      id: 10,
      membershipId: 92,
      stepPosition: 1,
      status: 'returned',
    });
    world.comments.push({
      assessmentId: 10,
      authorId: 10,
      state: 'clarification_requested',
    });
    const other = userOf(12, [assignment('ASSESSOR', 'policy_change')], [1]);

    expect(codes(await service.list(assessorA(), 1))).toEqual([1]);
    expect(codes(await service.list(other, 1))).toEqual([]);
    // Outside step 2 the ended membership drops out again.
    const march = setup(MARCH);
    march.world.timelines = world.timelines;
    march.world.timelineUsers = world.timelineUsers;
    march.world.memberships = world.memberships;
    march.world.assessments = world.assessments;
    march.world.comments = world.comments;
    expect(codes(await march.service.list(assessorA(), 1))).toEqual([]);
  });
});

// @akili-spec changes/worklist-assessor-filter (WAF-R-1, WAF-R-2)
describe('assessor filter and assessors option (changes/worklist-assessor-filter)', () => {
  const assigned = (world: ReturnType<typeof setup>['world']) =>
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });

  it('passes the ids deduplicated into the page filters', async () => {
    const { world, service } = setup();
    assigned(world);
    const seen: number[][] = [];
    const store = (service as unknown as { store: InMemoryWorklistStore })
      .store;
    const findPage = store.findPage.bind(store);
    store.findPage = (criteria) => {
      seen.push([...criteria.filters.assessorIds]);
      return findPage(criteria);
    };
    await service.list(assessorA(), 1, { assessorIds: [7, 9, 7] });
    await service.list(assessorA(), 1);
    expect(seen).toEqual([[7, 9], []]);
  });

  it('options return the assessors sorted by nickname (case-insensitive, none last), then id', async () => {
    const { world, service } = setup();
    assigned(world);
    world.users.push(
      { id: 21, nickname: 'zoe' },
      { id: 22, nickname: 'Amy' },
      { id: 23, nickname: null },
      { id: 20, nickname: null },
      { id: 24, nickname: 'amy' },
    );
    const m = membership({ resultCode: 1 });
    world.memberships.push(m);
    world.assessments.push({
      id: 900,
      membershipId: m.id,
      stepPosition: 1,
      status: 'pending',
    });
    world.reviewers.push(
      reviewerRow(900, 21, '2026-03-10T10:01:00Z'),
      reviewerRow(900, 22, '2026-03-10T10:02:00Z'),
      reviewerRow(900, 23, '2026-03-10T10:03:00Z'),
      reviewerRow(900, 20, '2026-03-10T10:04:00Z'),
      reviewerRow(900, 24, '2026-03-10T10:05:00Z'),
    );
    const options = await service.options(assessorA(), 1);
    expect(options.assessors).toEqual([
      { id: 22, nickname: 'Amy' },
      { id: 24, nickname: 'amy' },
      { id: 21, nickname: 'zoe' },
      { id: 20, nickname: null },
      { id: 23, nickname: null },
    ]);
  });

  it('a caller with no enabled role gets no assessors and no statement is read', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({ timelineId: 1, userId: 10, roleCode: 'PPU' });
    const before = world.statements;
    const options = await service.options(userOf(10, []), 1);
    expect(options.assessors).toEqual([]);
    // The timeline lookup only: findAssessors is not called.
    expect(world.statements - before).toBe(1);
  });
});

describe('options (FR-4: filter options inside the scope)', () => {
  const excluding = (
    user: AuthenticatedUser,
    programIds: number[],
  ): AuthenticatedUser =>
    ({
      ...user,
      exclusions: programIds.map((programId) => ({
        programId,
        status: 'active',
      })),
    }) as unknown as AuthenticatedUser;
  const assigned = (world: ReturnType<typeof setup>['world'], userId = 10) =>
    world.timelineUsers.push({
      timelineId: 1,
      userId,
      roleCode: 'ASSESSOR',
    });
  const programIds = (options: { programs: Array<{ id: number }> }) =>
    options.programs.map((program) => program.id);

  it('lists the programs and result types of the caller scope, and every status', async () => {
    const { world, service } = setup();
    assigned(world);
    const options = await service.options(assessorA(), 1);
    expect(options.programs).toEqual([{ id: 1, code: 'SP01', name: 'Mango' }]);
    expect(options.resultTypes).toEqual([
      { key: 'policy_change', label: 'Policy change' },
    ]);
    expect(options.statuses).toHaveLength(12);
    expect(options.statuses[0]).toEqual({ key: 'pending', label: 'Pending' });
  });

  it('program scope "all" with active exclusions: the excluded programs are absent', async () => {
    const { world, service } = setup();
    assigned(world);
    const user = excluding(
      userOf(10, [assignment('ASSESSOR', 'policy_change')], []),
      [2, 4],
    );
    expect(programIds(await service.options(user, 1))).toEqual([1, 3, 5]);
  });

  it('program scope as a list with an exclusion: the excluded one is absent', async () => {
    const { world, service } = setup();
    assigned(world);
    const user = excluding(
      userOf(10, [assignment('ASSESSOR', 'policy_change')], [1, 2, 3]),
      [2],
    );
    expect(programIds(await service.options(user, 1))).toEqual([1, 3]);
  });

  it('a revoked grant (no live reviewer row): empty lists', async () => {
    const { world, service } = setup();
    assigned(world);
    const user = userOf(
      10,
      [assignment('ASSESSOR', 'policy_change', { revokedAt: new Date() })],
      [1],
    );
    expect(await service.options(user, 1)).toEqual({
      programs: [],
      resultTypes: [],
      statuses: [],
      kpTypes: [],
      assessors: [],
    });
  });

  it('an assigned caller with no enabled role: empty lists', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'PPU',
    });
    // Assigned, no live grant (no reviewer row is disabled since P2-3917).
    const user = userOf(10, []);
    expect(await service.options(user, 1)).toEqual({
      programs: [],
      resultTypes: [],
      statuses: [],
      kpTypes: [],
      assessors: [],
    });
  });

  it('a removed assignment, or a timeline of a cycle that is not active: TimelineNotFoundError', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
      removed: true,
    });
    await expect(service.options(assessorA(), 1)).rejects.toThrow(
      TimelineNotFoundError,
    );
    world.timelines.push({
      id: 3,
      name: 'Draft',
      kind: 'official',
      cycleStatus: 'draft',
      steps: defaultFakeSteps(),
    });
    world.timelineUsers.push({
      timelineId: 3,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    await expect(service.options(assessorA(), 3)).rejects.toThrow(
      TimelineNotFoundError,
    );
    await expect(service.options(admin(), 3)).rejects.toThrow(
      TimelineNotFoundError,
    );
  });

  it('an ADMIN gets every program and result type', async () => {
    const { service } = setup();
    const options = await service.options(admin(), 1);
    expect(programIds(options)).toEqual([1, 2, 3, 4, 5]);
    expect(options.resultTypes.map((type) => type.key)).toEqual([
      'policy_change',
      'innovation_use',
    ]);
  });
});

// FR-1, FR-14, FR-16 (P2-3912): the Lead row is enabled and the status reads the membership's current step (DD-3).
describe('Round 2: the Lead worklist and the current step', () => {
  const lead = () =>
    userOf(11, [assignment('LEAD_ASSESSOR', 'innovation_development')], [1]);
  const round2 = (
    resultCode: number,
    extra: Partial<FakeMembership> = {},
  ): FakeMembership =>
    membership({
      resultCode,
      round: 2,
      resultTypeKey: 'innovation_development',
      ...extra,
    });

  function leadWorld() {
    const built = setup();
    built.world.timelineUsers.push({
      timelineId: 1,
      userId: 11,
      roleCode: 'LEAD_ASSESSOR',
    });
    return built;
  }

  it('lists the memberships of the Lead scope as Pending (round 2, and round 1 as its step-1 work, F-036), and nothing else', async () => {
    const { world, service } = leadWorld();
    world.memberships.push(
      round2(1),
      round2(2, { round: 1 }),
      round2(3, { resultTypeKey: 'policy_change' }),
      round2(4, { programId: 2 }),
    );
    const page = await service.list(lead(), 1);
    expect(codes(page)).toEqual([1, 2]);
    expect(page.rows[0]!.status).toBe('pending');
    expect(page.noActiveRole).toBe(false);
  });

  it('F-036: a Lead assigned as Lead only is offered the timeline as ASSESSOR and LEAD_ASSESSOR, at step 1 while it runs (not "opens" step 3)', async () => {
    const { world, service } = leadWorld();
    world.memberships.push(round2(1, { round: 1 }));
    const offered = await service.timelines(lead());
    expect(offered.timelines.map((t) => t.id)).toEqual([1]);
    expect(offered.timelines[0]).toMatchObject({
      roles: ['ASSESSOR', 'LEAD_ASSESSOR'],
      step: { position: 1, state: 'in_progress' },
      roleSteps: [
        { role: 'ASSESSOR', position: 1, state: 'in_progress' },
        { role: 'LEAD_ASSESSOR', position: 3, state: 'upcoming' },
      ],
    });
    // Its step-1 row is writable (the F-036 lock-out was readOnlyReason step_upcoming).
    const page = await service.list(lead(), 1);
    expect(page.rows.map((row) => row.readOnlyReason)).toEqual([null]);
  });

  it('F-036: once step 1 closed, the option step of a Lead is its own step 3', async () => {
    const { world, service } = (() => {
      const built = setup(new Date('2026-05-10T10:00:00Z'));
      built.world.timelineUsers.push({
        timelineId: 1,
        userId: 11,
        roleCode: 'LEAD_ASSESSOR',
      });
      return built;
    })();
    world.memberships.push(round2(1));
    const [option] = (await service.timelines(lead())).timelines;
    expect(option.step).toMatchObject({ position: 3, state: 'in_progress' });
  });

  it('a pure Assessor keeps one role and its own step (no roleSteps change)', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(membership({ resultCode: 1 }));
    const [option] = (await service.timelines(assessorA())).timelines;
    expect(option.roles).toEqual(['ASSESSOR']);
    expect(option.roleSteps).toEqual([
      expect.objectContaining({ role: 'ASSESSOR', position: 1 }),
    ]);
  });

  // changes/round-two-sync-guard (RSG-R-5, DD-3): the whole timeline, not the caller scope.
  it('roundTwoHasResults is false while the timeline holds round 1 only', async () => {
    const { world, service } = leadWorld();
    world.memberships.push(round2(1, { round: 1 }));
    const [option] = (await service.timelines(lead())).timelines;
    expect(option.roundTwoHasResults).toBe(false);
  });

  it('roundTwoHasResults is true once any round-2 membership exists, whatever its state', async () => {
    const { world, service } = leadWorld();
    world.memberships.push(
      round2(1, { round: 1 }),
      round2(2, { ended: true, endReason: 'released_qaed' }),
    );
    const [option] = (await service.timelines(lead())).timelines;
    expect(option.roundTwoHasResults).toBe(true);
  });

  it('roundTwoHasResults counts a round-2 row outside the Lead scope (another type holds round 2)', async () => {
    const { world, service } = leadWorld();
    world.memberships.push(
      round2(1, { round: 1 }),
      round2(5, { resultTypeKey: 'policy_change' }),
    );
    // The Lead scope (innovation_development) lists no round-2 row, yet the timeline has one.
    const page = await service.list(lead(), 1);
    expect(page.rows.filter((row) => row.resultCode === 5)).toEqual([]);
    const [option] = (await service.timelines(lead())).timelines;
    expect(option.roundTwoHasResults).toBe(true);
  });

  it('roundTwoHasResults adds no statement to the timelines call', async () => {
    const { world, service } = leadWorld();
    world.memberships.push(round2(1));
    const before = world.statements;
    await service.timelines(lead());
    const withField = world.statements - before;
    world.memberships.length = 0;
    const base = world.statements;
    await service.timelines(lead());
    expect(withField).toBe(world.statements - base);
  });

  it('a Lead of another timeline sees none of it (assignment gates the timeline)', async () => {
    const { world, service } = setup();
    world.memberships.push(round2(1));
    await expect(service.list(lead(), 1)).rejects.toThrow(
      TimelineNotFoundError,
    );
  });

  it('an ASSESSOR of the same scope does not list a round-2 membership (FR-1)', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.memberships.push(round2(1));
    const assessor = userOf(
      10,
      [assignment('ASSESSOR', 'innovation_development')],
      [1],
    );
    expect(codes(await service.list(assessor, 1))).toEqual([]);
  });

  it('ADMIN filters pending_tpb_review on the step-3 assessment of a round-2 membership, and counts it', async () => {
    const { world, service } = setup();
    const escalated = round2(1);
    const untouched = round2(2);
    const roundOne = membership({
      resultCode: 3,
      resultTypeKey: 'innovation_development',
    });
    world.memberships.push(escalated, untouched, roundOne);
    world.assessments.push(
      {
        id: 1,
        membershipId: escalated.id,
        stepPosition: 3,
        status: 'escalated',
      },
      { id: 2, membershipId: roundOne.id, stepPosition: 1, status: 'returned' },
    );
    const filtered = await service.list(admin(), 1, {
      statuses: ['pending_tpb_review'],
    });
    expect(codes(filtered)).toEqual([1]);
    expect(filtered.rows[0]!.status).toBe('pending_tpb_review');
    const all = await service.list(admin(), 1);
    expect(
      Object.fromEntries(all.rows.map((row) => [row.resultCode, row.status])),
    ).toEqual({
      1: 'pending_tpb_review',
      2: 'pending',
      // F-034: the clock is in step 1, so the round-1 return is not with the program yet.
      3: 'assessed',
    });
    expect(all.counters.total).toBe(3);
    // FR-14: the Lead's review has ended, so the escalated row is finished, not pending.
    // Rows: 1 escalated, 2 pending, 3 assessed.
    expect(all.counters).toEqual({
      pending: 1,
      finished: 2,
      total: 3,
      autoValidated: 0,
      byStatus: {
        ...NO_STATUS,
        pending: 1,
        pending_tpb_review: 1,
        assessed: 1,
      },
      roundTwoLead: {
        validated: 0,
        escalated: 1,
        notYetAssessed: 1,
        unsent: 0,
      },
      leadComments: {
        disagreedPending: 0,
        acceptedUnchangedPending: 0,
        decided: 0,
        total: 0,
      },
    });
  });

  it('the Lead sees the same status as ADMIN for an escalated membership (one status for every role)', async () => {
    const { world, service } = leadWorld();
    const escalated = round2(1);
    world.memberships.push(escalated);
    world.assessments.push({
      id: 1,
      membershipId: escalated.id,
      stepPosition: 3,
      status: 'escalated',
    });
    const page = await service.list(lead(), 1);
    expect(page.rows.map((row) => row.status)).toEqual(['pending_tpb_review']);
  });
});

describe('counters.byStatus (round-2 contract adjustments)', () => {
  /** The store's grouped count, as the SQL answers it; `null` is a membership with no QA status. */
  function withGroups(groups: WorklistStatusCount[]) {
    const ctx = setup();
    const store = new InMemoryWorklistStore(ctx.world);
    const asked: WorklistScope[] = [];
    store.countByStatus = (scope) => {
      asked.push(scope);
      return Promise.resolve(groups);
    };
    const catalog = {
      listSciencePrograms: () => Promise.resolve(PROGRAMS),
      listResultTypes: () => Promise.resolve(RESULT_TYPES),
    } as unknown as CatalogService;
    const service = new WorklistService(
      store,
      new InMemoryTimelineLoads(ctx.world),
      catalog,
      new AuthorizationService(),
      () => MARCH,
    );
    return { service, asked };
  }

  it('counts every status of the scope, round-2 statuses and Auto-validated included, 0 for the absent ones', async () => {
    const { service } = withGroups([
      { status: 'pending', count: 4 },
      { status: 'pending_tpb_review', count: 2 },
      { status: 'pending_ppu', count: 1 },
      { status: 'unresolved', count: 3 },
      { status: 'auto_validated', count: 5 },
      { status: null, count: 1 },
    ]);

    const page = await service.list(admin(), 1);

    expect(page.counters.byStatus).toEqual({
      pending: 4,
      assessed: 0,
      returned_to_program: 0,
      clarification_requested: 0,
      pending_tpb_review: 2,
      pending_ppu: 1,
      unresolved: 3,
      quality_assessed: 0,
      auto_validated: 5,
      removed: 0,
      removed_not_submitted: 0,
      not_finished: 0,
    });
    // The other members do not change: a status-less membership still counts in `total` only.
    expect(page.counters).toMatchObject({ total: 16, autoValidated: 5 });
  });

  // @akili-spec escalation/round-2-live-result-list (D-2): the removed statuses fold into finished.
  it('folds removed and removed_not_submitted into finished, and counts them in the total', async () => {
    const { service } = withGroups([
      { status: 'pending', count: 4 },
      { status: 'removed', count: 2 },
      { status: 'removed_not_submitted', count: 1 },
    ]);

    const page = await service.list(admin(), 1);

    expect(page.counters).toMatchObject({ pending: 4, finished: 3, total: 7 });
    expect(page.counters.byStatus).toMatchObject({
      removed: 2,
      removed_not_submitted: 1,
    });
  });

  it('ignores the filters, like the totals: a status filter still counts every status', async () => {
    const { service, asked } = withGroups([
      { status: 'pending', count: 4 },
      { status: 'auto_validated', count: 2 },
    ]);

    const page = await service.list(admin(), 1, {
      statuses: ['pending_ppu'],
      programIds: [1],
      q: 'nothing',
    });

    expect(page.counters.byStatus).toEqual({
      ...NO_STATUS,
      pending: 4,
      auto_validated: 2,
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ hideAutoValidated: false });
    expect(asked[0]).not.toHaveProperty('filters');
  });
});

// @akili-spec changes/round-one-shared-assessment (FR-2, FR-4, FR-5, FR-9, design 6, 7.6, 7.10)
describe('round 1 shared assessment: "Assessed by", sign-offs and the new statuses', () => {
  const D9 = '2026-03-09T08:00:00Z';
  const D10 = '2026-03-10T08:00:00Z';
  const D11 = '2026-03-11T08:00:00Z';

  /** Two round-1 results read by the ADMIN: the reviewers differ by result so a sort by first reviewer cannot pass by accident. */
  function twoReviewerWorld() {
    const ctx = setup();
    const { world } = ctx;
    world.users.push(
      { id: 21, nickname: 'Zed' },
      { id: 22, nickname: 'Abe' },
      { id: 23, nickname: 'Mia' },
    );
    world.memberships.push(
      membership({ id: 501, resultCode: 1 }),
      membership({ id: 502, resultCode: 2 }),
    );
    world.assessments.push(
      { id: 601, membershipId: 501, stepPosition: 1, status: 'pending' },
      { id: 602, membershipId: 502, stepPosition: 1, status: 'pending' },
    );
    world.reviewers.push(
      // Result 1: Zed acted first, Abe second. By first action Zed leads; by name Abe would.
      reviewerRow(601, 22, D10),
      reviewerRow(601, 21, D9),
      // Result 2: Mia alone.
      reviewerRow(602, 23, D9),
    );
    return ctx;
  }

  it('lists every reviewer of a result in order of first action (FR-5)', async () => {
    const { service } = twoReviewerWorld();
    const page = await service.list(admin(), 1, { sort: 'code', dir: 'asc' });
    expect(page.rows.map((r) => r.assessedBy)).toEqual([
      [
        { id: 21, nickname: 'Zed' },
        { id: 22, nickname: 'Abe' },
      ],
      [{ id: 23, nickname: 'Mia' }],
    ]);
  });

  it('sorts "Assessed by" by the FIRST reviewer of each result, in both directions', async () => {
    const { service } = twoReviewerWorld();
    // First reviewers: result 1 Zed, result 2 Mia. By any other reviewer, result 1 (Abe) would lead.
    expect(
      codes(await service.list(admin(), 1, { sort: 'assessedBy', dir: 'asc' })),
    ).toEqual([2, 1]);
    expect(
      codes(
        await service.list(admin(), 1, { sort: 'assessedBy', dir: 'desc' }),
      ),
    ).toEqual([1, 2]);
  });

  it('marks a QA Admin who acted as a reviewer with admin: true (FR-5)', async () => {
    const { world, service } = setup();
    world.users.push({ id: 99, nickname: 'Ada' });
    world.memberships.push(membership({ id: 503, resultCode: 3 }));
    world.assessments.push({
      id: 603,
      membershipId: 503,
      stepPosition: 1,
      status: 'pending',
    });
    world.reviewers.push(reviewerRow(603, 99, D9, { asAdmin: true }));
    const page = await service.list(admin(), 1);
    expect(page.rows[0]!.assessedBy).toEqual([
      { id: 99, nickname: 'Ada', admin: true },
    ]);
  });

  it('a round-2 row lists its finisher, as before', async () => {
    const { world, service } = setup();
    world.users.push({ id: 20, nickname: 'Lea' });
    world.memberships.push(membership({ id: 504, resultCode: 4, round: 2 }));
    world.assessments.push({
      id: 604,
      membershipId: 504,
      stepPosition: 3,
      status: 'quality_assessed',
      finishedBy: 20,
    });
    const page = await service.list(admin(), 1);
    expect(page.rows[0]!.assessedBy).toEqual([{ id: 20, nickname: 'Lea' }]);
  });

  describe('counters: the sign-off Assessed is not finished, not_finished is the Admin pending (design 7.6, P-22)', () => {
    function mixedWorld() {
      const ctx = setup();
      const { world } = ctx;
      world.users.push({ id: 21, nickname: 'Zed' });
      world.memberships.push(
        membership({ id: 511, resultCode: 11 }), // signed off, assessment pending
        membership({ id: 512, resultCode: 12 }), // returned (F-034), step 1 open
        membership({ id: 513, resultCode: 13 }), // plain pending
        membership({
          id: 514,
          resultCode: 14,
          roundOneUnfinishedAt: new Date(D11),
        }),
        membership({
          id: 515,
          resultCode: 15,
          roundOneUnfinishedAt: new Date(D11),
        }),
      );
      world.assessments.push(
        { id: 611, membershipId: 511, stepPosition: 1, status: 'pending' },
        {
          id: 612,
          membershipId: 512,
          stepPosition: 1,
          status: 'returned',
          finishedBy: 21,
        },
        // 515: signed off AND not finished ("Finish anyway"): not_finished wins.
        { id: 615, membershipId: 515, stepPosition: 1, status: 'pending' },
      );
      world.reviewers.push(
        reviewerRow(611, 21, D9, { signed: true }),
        reviewerRow(612, 21, D9, { signed: true }),
        reviewerRow(615, 21, D9, { signed: true }),
      );
      return ctx;
    }

    it('reads each status, and the Admin counts the sign-off and not_finished as pending, the F-034 Assessed as finished', async () => {
      const { service } = mixedWorld();
      const page = await service.list(admin(), 1, { sort: 'code', dir: 'asc' });
      expect(page.rows.map((r) => [r.resultCode, r.status])).toEqual([
        [11, 'assessed'],
        [12, 'assessed'],
        [13, 'pending'],
        [14, 'not_finished'],
        [15, 'not_finished'],
      ]);
      expect(page.counters).toMatchObject({
        // 11 (sign-off), 13 (pending), 14 and 15 (not_finished, the Admin's pending).
        pending: 4,
        // 12 only: FINISHED_STATUSES keeps the F-034 Assessed and drops the sign-off one.
        finished: 1,
        total: 5,
      });
      expect(page.counters.byStatus).toEqual({
        ...NO_STATUS,
        pending: 1,
        assessed: 2,
        not_finished: 2,
      });
    });

    it('an assessor counts the sign-off as pending work and does not count not_finished as pending', async () => {
      const { world, service } = mixedWorld();
      world.timelineUsers.push({
        timelineId: 1,
        userId: 10,
        roleCode: 'ASSESSOR',
      });
      const page = await service.list(assessorA(), 1);
      expect(page.counters).toMatchObject({
        pending: 2,
        finished: 1,
        total: 5,
      });
    });

    it('filters by not_finished and offers it among the statuses (FR-9)', async () => {
      const { service } = mixedWorld();
      expect(
        codes(await service.list(admin(), 1, { statuses: ['not_finished'] })),
      ).toEqual([14, 15]);
      expect(
        (await service.options(admin(), 1)).statuses.map((s) => s.key),
      ).toContain('not_finished');
    });

    it('the Overview count is the byStatus count: three not-finished results read 3 (FR-9)', async () => {
      const { world, service } = setup();
      for (const [id, code] of [
        [521, 21],
        [522, 22],
        [523, 23],
      ] as const) {
        world.memberships.push(
          membership({
            id,
            resultCode: code,
            roundOneUnfinishedAt: new Date(D11),
          }),
        );
      }
      const page = await service.list(admin(), 1);
      expect(page.counters.byStatus.not_finished).toBe(3);
    });
  });
});

// changes/worklist-kp-type-melia (KPM-R-3..R-6, KPM-NFR-1, KPM-NFR-2)
describe('KP type and MELIA on the worklist', () => {
  const kpUser = () => userOf(10, [assignment('ASSESSOR', '*')]);
  const kp = (
    resultCode: number,
    extra: Partial<FakeMembership> = {},
  ): FakeMembership =>
    membership({
      resultCode,
      resultTypeKey: 'knowledge_product',
      kpType: 'Journal Article',
      kpTypeKey: 'journal_article',
      kpIsMelia: false,
      kpGroup: 'review',
      ...extra,
    });

  function kpWorld(memberships: FakeMembership[]) {
    const ctx = setup();
    ctx.world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    ctx.world.memberships.push(...memberships);
    return ctx;
  }

  describe('KPM-R-3: the kp object on a row', () => {
    it('a KP row carries its stored facts; unknown KP and non-KP rows read as specified; every other field is as before', async () => {
      const { service } = kpWorld([
        kp(1, { kpIsMelia: true }),
        kp(2, {
          kpType: null,
          kpTypeKey: null,
          kpIsMelia: null,
          kpGroup: null,
        }),
        membership({ resultCode: 3 }),
      ]);
      const page = await service.list(kpUser(), 1);
      const byCode = (code: number) =>
        page.rows.find((row) => row.resultCode === code)!;
      expect(byCode(1).kp).toEqual({
        type: 'Journal Article',
        typeKey: 'journal_article',
        isMelia: true,
        group: 'review',
      });
      expect(byCode(2).kp).toEqual({
        type: null,
        typeKey: null,
        isMelia: null,
        group: null,
      });
      expect(byCode(3).kp).toBeNull();
      expect(Object.keys(byCode(3))).toContain('kp');
      expect(byCode(3)).toMatchObject({
        resultCode: 3,
        resultType: { key: 'policy_change', label: 'Policy change' },
        status: 'pending',
        canOpen: true,
      });
    });
  });

  describe('KPM-R-4 and KPM-R-5: filters', () => {
    const mixed = () =>
      kpWorld([
        kp(1, { kpIsMelia: true }),
        kp(2, {
          kpType: 'Working Paper',
          kpTypeKey: 'working_paper',
          kpIsMelia: false,
        }),
        kp(3, {
          kpType: 'Working Paper',
          kpTypeKey: 'working_paper',
          kpIsMelia: true,
          programId: 2,
        }),
        kp(4, {
          kpType: null,
          kpTypeKey: null,
          kpIsMelia: null,
          kpGroup: null,
        }),
        membership({ resultCode: 5 }),
      ]);

    it('kpType keeps only KP rows of those keys: one key, two keys, repeated keys; non-KP and unknown are never listed', async () => {
      const { service } = mixed();
      expect(
        codes(
          await service.list(kpUser(), 1, { kpTypeKeys: ['journal_article'] }),
        ),
      ).toEqual([1]);
      expect(
        codes(
          await service.list(kpUser(), 1, {
            kpTypeKeys: ['journal_article', 'working_paper', 'journal_article'],
          }),
        ),
      ).toEqual([1, 2, 3]);
      expect(
        codes(await service.list(kpUser(), 1, { kpTypeKeys: ['nothing'] })),
      ).toEqual([]);
    });

    it('melia lists only KP rows whose flag is true; false, null and non-KP are out', async () => {
      const { service } = mixed();
      expect(codes(await service.list(kpUser(), 1, { melia: true }))).toEqual([
        1, 3,
      ]);
      expect(codes(await service.list(kpUser(), 1, { melia: false }))).toEqual([
        1, 2, 3, 4, 5,
      ]);
    });

    it('combines with each other and with programId (AND)', async () => {
      const { service } = mixed();
      expect(
        codes(
          await service.list(kpUser(), 1, {
            kpTypeKeys: ['working_paper'],
            melia: true,
          }),
        ),
      ).toEqual([3]);
      expect(
        codes(
          await service.list(kpUser(), 1, {
            kpTypeKeys: ['working_paper'],
            programIds: [2],
          }),
        ),
      ).toEqual([3]);
    });

    it('pages with a cursor under the filter, every row once', async () => {
      const { service } = kpWorld(
        Array.from({ length: 7 }, (_, i) => kp(i + 1)),
      );
      const seen: number[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await service.list(kpUser(), 1, {
          kpTypeKeys: ['journal_article'],
          limit: 3,
          cursor,
        });
        seen.push(...codes(page));
        if (page.nextCursor === null) break;
        cursor = page.nextCursor;
      }
      expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it('the counters are the same with and without the filters (KPM-R-5)', async () => {
      const { service } = mixed();
      const plain = await service.list(kpUser(), 1);
      const filtered = await service.list(kpUser(), 1, {
        kpTypeKeys: ['journal_article'],
        melia: true,
      });
      expect(filtered.counters).toEqual(plain.counters);
      expect(filtered.counters.total).toBe(5);
    });
  });

  describe('KPM-R-6: options kpTypes', () => {
    const spelled = (
      from: number,
      count: number,
      type: string,
      key = 'journal_article',
    ) =>
      Array.from({ length: count }, (_, i) =>
        kp(from + i, { kpType: type, kpTypeKey: key }),
      );

    it('the label is the most frequent stored spelling and the list is sorted by label', async () => {
      const { service } = kpWorld([
        ...spelled(1, 3, 'Journal Article'),
        ...spelled(10, 1, 'Journal article'),
        ...spelled(20, 2, 'Working Paper', 'working_paper'),
        ...spelled(30, 1, 'Book', 'book'),
      ]);
      const options = await service.options(kpUser(), 1);
      expect(options.kpTypes).toEqual([
        { key: 'book', label: 'Book' },
        { key: 'journal_article', label: 'Journal Article' },
        { key: 'working_paper', label: 'Working Paper' },
      ]);
    });

    it('a tie goes to the first spelling by character code, not by locale', async () => {
      const { service } = kpWorld([
        ...spelled(1, 2, 'Journal article'),
        ...spelled(10, 2, 'Journal Article'),
      ]);
      const options = await service.options(kpUser(), 1);
      expect(options.kpTypes).toEqual([
        { key: 'journal_article', label: 'Journal Article' },
      ]);
    });

    it('leaves out a KP the caller does not list, and a KP without a type', async () => {
      const { service } = kpWorld([
        ...spelled(1, 1, 'Journal Article'),
        kp(5, { kpType: 'Book', kpTypeKey: 'book', programId: 2 }),
        kp(6, { kpType: null, kpTypeKey: null }),
        membership({ resultCode: 7 }),
      ]);
      const scoped = userOf(
        10,
        [assignment('ASSESSOR', 'knowledge_product')],
        [1],
      );
      expect((await service.options(scoped, 1)).kpTypes).toEqual([
        { key: 'journal_article', label: 'Journal Article' },
      ]);
    });

    it('no enabled role: kpTypes is empty', async () => {
      const { world, service } = kpWorld([kp(1)]);
      world.timelineUsers.length = 0;
      world.timelineUsers.push({
        timelineId: 1,
        userId: 10,
        roleCode: 'PPU',
      });
      expect((await service.options(userOf(10, []), 1)).kpTypes).toEqual([]);
    });

    it('programs, resultTypes and statuses are what they were', async () => {
      const { service } = kpWorld([kp(1)]);
      const options = await service.options(kpUser(), 1);
      expect(options.programs.map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
      expect(options.resultTypes.map((t) => t.key)).toEqual([
        'policy_change',
        'innovation_use',
      ]);
      expect(options.statuses).toHaveLength(12);
    });

    it('options is four statements: the timelines, the KP types and the two assessor reads (KPM-NFR-2, WAF-NFR-2)', async () => {
      const { world, service } = kpWorld([...spelled(1, 3, 'Journal Article')]);
      world.resetStatements();
      await service.options(kpUser(), 1);
      expect(world.statements).toBe(4);
    });

    it('the page keeps its four statements with both filters on (KPM-NFR-1)', async () => {
      const { world, service } = kpWorld([kp(1, { kpIsMelia: true })]);
      world.resetStatements();
      await service.list(kpUser(), 1, {
        kpTypeKeys: ['journal_article'],
        melia: true,
      });
      expect(world.statements).toBe(4);
    });
  });
});

// @akili-spec changes/lead-round-two-counts (RTL-R-1, RTL-R-3, DD-3, DD-4)
describe('counters.roundTwoLead', () => {
  /** The store's grouped count, with the Lead buckets the SQL sums per group. */
  function withGroups(groups: WorklistStatusCount[], roles?: 'TPB' | 'PPU') {
    const ctx = setup();
    const store = new InMemoryWorklistStore(ctx.world);
    const asked: WorklistScope[] = [];
    store.countByStatus = (scope) => {
      asked.push(scope);
      return Promise.resolve(groups);
    };
    const catalog = {
      listSciencePrograms: () => Promise.resolve(PROGRAMS),
      listResultTypes: () => Promise.resolve(RESULT_TYPES),
    } as unknown as CatalogService;
    const service = new WorklistService(
      store,
      new InMemoryTimelineLoads(ctx.world),
      catalog,
      new AuthorizationService(),
      () => MARCH,
    );
    if (roles !== undefined) {
      ctx.world.timelineUsers.push({
        timelineId: 1,
        userId: 12,
        roleCode: roles,
      });
    }
    return { service, asked };
  }

  const GROUPS: WorklistStatusCount[] = [
    { status: 'pending', count: 4, leadNotYet: 3 },
    {
      status: 'pending_tpb_review',
      count: 2,
      leadEscalated: 2,
    },
    {
      status: 'quality_assessed',
      count: 3,
      leadValidated: 2,
      leadEscalated: 1,
    },
    { status: 'pending_ppu', count: 1, leadEscalated: 1 },
    { status: 'auto_validated', count: 5 },
  ];

  it('sums each bucket over every group, an absent field reading 0', async () => {
    const { service } = withGroups(GROUPS);
    const page = await service.list(admin(), 1);
    expect(page.counters.roundTwoLead).toEqual({
      validated: 2,
      escalated: 4,
      notYetAssessed: 3,
      unsent: 0,
    });
  });

  it('is the block of every caller kind, TPB-only and PPU-only included', async () => {
    const tpb = withGroups(GROUPS, 'TPB');
    const tpbPage = await tpb.service.list(
      userOf(12, [assignment('TPB', null)]),
      1,
    );
    expect(tpbPage.counters.roundTwoLead).toEqual({
      validated: 2,
      escalated: 4,
      notYetAssessed: 3,
      unsent: 0,
    });
    const ppu = withGroups(GROUPS, 'PPU');
    const ppuPage = await ppu.service.list(
      userOf(12, [assignment('PPU', null)]),
      1,
    );
    expect(ppuPage.counters.roundTwoLead).toEqual({
      validated: 2,
      escalated: 4,
      notYetAssessed: 3,
      unsent: 0,
    });
  });

  it('answers zeros when there is no round-2 membership at all', async () => {
    const { service } = withGroups([{ status: 'pending', count: 4 }]);
    const page = await service.list(admin(), 1);
    expect(page.counters.roundTwoLead).toEqual({
      validated: 0,
      escalated: 0,
      notYetAssessed: 0,
      unsent: 0,
    });
  });

  it('the no-active-role answer carries zeros', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({ timelineId: 1, userId: 11, roleCode: 'PPU' });
    const page = await service.list(userOf(11, []), 1);
    expect(page.noActiveRole).toBe(true);
    expect(page.counters.roundTwoLead).toEqual({
      validated: 0,
      escalated: 0,
      notYetAssessed: 0,
      unsent: 0,
    });
  });

  it('ignores the filters: the same block, from the one unfiltered read', async () => {
    const { service, asked } = withGroups(GROUPS);
    const page = await service.list(admin(), 1, {
      statuses: ['pending_ppu'],
      programIds: [1],
      q: 'nothing',
    });
    expect(page.counters.roundTwoLead).toEqual({
      validated: 2,
      escalated: 4,
      notYetAssessed: 3,
      unsent: 0,
    });
    expect(asked).toHaveLength(1);
  });
});

// @akili-spec changes/worklist-timeline-steps
describe('F-096 steps', () => {
  const MAY = new Date('2026-05-10T10:00:00Z'); // inside step 3 (Rome 12:00)
  const ROME_MAY = '2026-05-10T12:00';

  /** Five steps: with MAY, two closed, one in progress, two upcoming. */
  const fiveSteps = () => {
    const step = (
      position: number,
      audience: WorklistStep['audience'],
      opensAt: string,
      closesAt: string,
    ): WorklistStep => ({
      position,
      name: `Stored name ${position}`,
      audience,
      opensAt: opensAt as RomeMinute,
      closesAt: closesAt as RomeMinute,
    });
    return [
      step(1, 'assessors', '2026-03-01T00:00', '2026-03-31T23:59'),
      step(2, 'programs', '2026-04-01T00:00', '2026-04-30T23:59'),
      step(3, 'lead_assessors', '2026-05-01T00:00', '2026-05-31T23:59'),
      step(4, 'tpb', '2026-06-01T00:00', '2026-06-30T23:59'),
      step(5, 'ppu', '2026-07-01T00:00', '2026-07-31T23:59'),
    ];
  };

  function loadedSetup(now: Date = MAY) {
    const ctx = setup(now);
    ctx.world.timelines[0].steps = fiveSteps();
    ctx.world.memberships.push(membership({ resultCode: 1 }));
    return ctx;
  }

  const optionOf = (
    answer: Awaited<ReturnType<WorklistService['timelines']>>,
  ) => answer.timelines.find((t) => t.id === 1)!;

  it('a 5-step timeline with a load inside step 3 returns all steps in order with their states', async () => {
    const { service } = loadedSetup();

    const { steps } = optionOf(await service.timelines(admin()));

    expect(steps).toEqual([
      {
        position: 1,
        name: 'Stored name 1',
        audience: 'assessors',
        opensAt: '2026-03-01T00:00',
        closesAt: '2026-03-31T23:59',
        status: 'closed',
      },
      {
        position: 2,
        name: 'Stored name 2',
        audience: 'programs',
        opensAt: '2026-04-01T00:00',
        closesAt: '2026-04-30T23:59',
        status: 'closed',
      },
      {
        position: 3,
        name: 'Stored name 3',
        audience: 'lead_assessors',
        opensAt: '2026-05-01T00:00',
        closesAt: '2026-05-31T23:59',
        status: 'in_progress',
      },
      {
        position: 4,
        name: 'Stored name 4',
        audience: 'tpb',
        opensAt: '2026-06-01T00:00',
        closesAt: '2026-06-30T23:59',
        status: 'upcoming',
      },
      {
        position: 5,
        name: 'Stored name 5',
        audience: 'ppu',
        opensAt: '2026-07-01T00:00',
        closesAt: '2026-07-31T23:59',
        status: 'upcoming',
      },
    ]);
  });

  it('each status equals the timeline view state of the same steps, minute and load', async () => {
    const { service } = loadedSetup();
    const view = viewTimeline({
      steps: fiveSteps(),
      assignedRoles: [],
      now: ROME_MAY as RomeMinute,
      hasLoad: true,
    });

    const { steps } = optionOf(await service.timelines(admin()));

    expect(steps.map((s) => s.status)).toEqual(
      steps.map((s) => view.stepStates[s.position]),
    );
    expect(new Set(steps.map((s) => s.status)).size).toBe(3);
  });

  it('a timeline on hold (step 1 opened, no load) reads every step upcoming', async () => {
    const { world, service } = setup(MAY);
    world.timelines[0].steps = fiveSteps();

    const { steps } = optionOf(await service.timelines(admin()));

    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.status)).toEqual(Array(5).fill('upcoming'));
  });

  it('an Assessor, a Lead and an Admin with no reviewer role get equal steps', async () => {
    const { world, service } = loadedSetup();
    world.timelineUsers.push(
      { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
      { timelineId: 1, userId: 11, roleCode: 'LEAD_ASSESSOR' },
    );
    const lead = userOf(
      11,
      [assignment('LEAD_ASSESSOR', 'innovation_development')],
      [1],
    );

    const forAdmin = optionOf(await service.timelines(admin())).steps;
    const forAssessor = optionOf(await service.timelines(assessorA())).steps;
    const forLead = optionOf(await service.timelines(lead)).steps;

    expect(forAdmin).toHaveLength(5);
    expect(forAssessor).toEqual(forAdmin);
    expect(forLead).toEqual(forAdmin);
  });

  it('every step carries exactly the six keys and no role or person field', async () => {
    const { world, service } = loadedSetup();
    // A stored step with extra columns: none of them may reach the response.
    world.timelines[0].steps = fiveSteps().map(
      (step) =>
        ({ ...step, round: 1, assigneeEmail: 'x@example.org' }) as never,
    );

    const { steps } = optionOf(await service.timelines(admin()));

    for (const step of steps) {
      expect(Object.keys(step).sort()).toEqual([
        'audience',
        'closesAt',
        'name',
        'opensAt',
        'position',
        'status',
      ]);
    }
  });

  it('a timeline with no steps keeps the key as an empty list', async () => {
    const { world, service } = setup(MAY);
    world.timelines[0].steps = [];

    const option = optionOf(await service.timelines(admin()));

    expect(Object.hasOwn(option, 'steps')).toBe(true);
    expect(option.steps).toEqual([]);
  });
});

// @akili-spec changes/lead-round-two-worklist-counts (LWC-R-1, LWC-R-2, LWC-R-8, LWC-NFR-1, LWC-NFR-3)
// The row block and the counters block of the Lead's round-2 comment counts. The
// world is the in-memory fake: it carries a TS twin of the counting rule of
// design 2 (`InMemoryWorklistStore.leadCounts`). These cases prove the SERVICE
// (mapping, summing, the total, zeros) and the case table of design 2.1 against
// that twin. That the twin equals the SQL is NOT shown here: it rests on the
// SQL pins of `worklist.store-lead-pending.spec.ts` and on the qatest walk (T-7).
describe('Lead comment counts (changes/lead-round-two-worklist-counts)', () => {
  const MAY = new Date('2026-05-10T10:00:00Z'); // step 3 (lead assessors) in progress
  const JUNE = new Date('2026-06-10T10:00:00Z'); // step 3 closed by date
  const TYPE = 'innovation_development';
  const lead = () => userOf(11, [assignment('LEAD_ASSESSOR', TYPE)], [1, 2]);
  const configItem = (
    fieldKey: string,
    isCore: boolean,
    visibility: ConfigItem['visibility'] = 'assessed',
  ): ConfigItem => ({
    resultTypeKey: TYPE,
    fieldKey,
    visibility,
    isCore,
    isAiInput: false,
  });
  const NO_PENDING = { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 };
  const ZERO_COUNTERS = {
    disagreedPending: 0,
    acceptedUnchangedPending: 0,
    decided: 0,
    total: 0,
  };

  /**
   * One round-2 result (membership 600, code 1) that follows a round-1 result
   * (membership 500, code 2, assessment 5000). Fields: `core` and `core2` are
   * core assessed, `side` is assessed but not core, `view` is view-only.
   */
  function leadWorld(now: Date = MAY) {
    const ctx = setup(now);
    const { world } = ctx;
    world.timelineUsers.push({
      timelineId: 1,
      userId: 11,
      roleCode: 'LEAD_ASSESSOR',
    });
    const items = [
      configItem('core', true),
      configItem('core2', true),
      configItem('side', false),
      configItem('view', true, 'view_only'),
    ];
    // No Lead row yet: the cycle's latest version. With one: the version it pinned (default number 1).
    world.latestVersionItems[TYPE] = items;
    world.versionItems[1] = { [TYPE]: items };
    world.memberships.push(
      membership({
        id: 500,
        resultCode: 2,
        round: 1,
        resultTypeKey: TYPE,
        ended: true,
        endReason: 'released_qaed',
      }),
      membership({
        id: 600,
        resultCode: 1,
        round: 2,
        resultTypeKey: TYPE,
        previousMembershipId: 500,
      }),
    );
    world.assessments.push({
      id: 5000,
      membershipId: 500,
      stepPosition: 1,
      status: 'quality_assessed',
    });
    let nextComment = 1;
    /** A step-1 comment of the previous membership, as the program reads it. */
    const comment = (
      fieldKey: string,
      state: FakeComment['state'],
      extra: Partial<FakeComment> = {},
    ) => {
      const id = nextComment++;
      world.comments.push({
        id,
        assessmentId: 5000,
        authorId: 10,
        state,
        fieldKey,
        ...extra,
      });
      return id;
    };
    const decide = (commentId: number, decision: CommentDecisionKind) =>
      world.commentDecisions.push({
        commentId,
        roleCode: 'LEAD_ASSESSOR',
        decision,
        body: null,
      });
    /** The Lead's own step-3 assessment of membership 600. */
    const leadRow = (
      status: ResultAssessmentStatus,
      extra: Partial<FakeAssessment> = {},
    ) => {
      world.assessments.push({
        id: 6000,
        membershipId: 600,
        stepPosition: 3,
        status,
        ...extra,
      });
    };
    const membership600 = () => world.memberships.find((m) => m.id === 600)!;
    const read = (
      user: AuthenticatedUser = lead(),
      query: WorklistQuery = {},
    ) => ctx.service.list(user, 1, query);
    const rowOf = (page: WorklistPage, code = 1) =>
      page.rows.find((r) => r.resultCode === code)!;
    return { ...ctx, comment, decide, leadRow, membership600, read, rowOf };
  }

  // The 29 rows of design 2.1, in order; each `it` below is named `row N: ...`.

  it('row 1: core, program disagreed, no decision, step open: disagreed pending +1', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('core', 'disagreed');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual({ ...NO_PENDING, disagreed: 1 });
    expect(page.counters.leadComments).toEqual({
      disagreedPending: 1,
      acceptedUnchangedPending: 0,
      decided: 0,
      total: 1,
    });
  });

  it('row 2: core, disagreed, Agree chosen: decided +1, nothing pending', async () => {
    const { comment, decide, read, rowOf } = leadWorld();
    decide(comment('core', 'disagreed'), 'agree_program');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      decided: 1,
      total: 1,
    });
  });

  it('row 3: core, disagreed, Escalate chosen: decided +1', async () => {
    const { comment, decide, read, rowOf } = leadWorld();
    decide(comment('core', 'disagreed'), 'escalate');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments.decided).toBe(1);
  });

  it('row 4: core, clarification_requested, no decision: disagreed pending +1 (Q-2)', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('core', 'clarification_requested');
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      disagreed: 1,
    });
  });

  it('row 5: core, open (never answered, or clarification answered), no decision: disagreed pending +1 (Q-5)', async () => {
    const { world, comment, read, rowOf } = leadWorld();
    comment('core', 'open');
    // A clarification request the assessor answered reads `open` too (programStateSql).
    const answered = comment('core2', 'clarification_requested');
    world.spResponses.push({
      id: 3001,
      commentId: answered,
      kind: 'request_clarification',
      body: null,
      responderName: 'P',
      responderEmail: 'p@example.org',
      programId: 1,
      createdAt: MAY,
    });
    world.clarificationAnswers.push({
      id: 4001,
      commentId: answered,
      responseId: 3001,
      body: 'answer',
      createdAt: MAY,
      authorId: 10,
    });
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      disagreed: 2,
    });
  });

  it('row 6: core, Accept, unchanged, no decision, field not approved: accepted unchanged pending +1', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('core', 'accepted');
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      acceptedUnchanged: 1,
    });
  });

  it('row 7: core, Accept with comment, unchanged, no decision: accepted unchanged pending +1', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('core', 'accepted_with_comment');
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      acceptedUnchanged: 1,
    });
  });

  it('row 8: core, Accept, unchanged, Escalate or Not implemented chosen: decided +1 each', async () => {
    const { comment, decide, read, rowOf } = leadWorld();
    decide(comment('core', 'accepted'), 'escalate');
    decide(comment('core2', 'accepted'), 'not_implemented');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      decided: 2,
      total: 2,
    });
  });

  it('row 9: core, Accept, unchanged, field approved by the Lead, no option: decided +1 (Q-1)', async () => {
    const { world, comment, leadRow, read, rowOf } = leadWorld();
    comment('core', 'accepted');
    leadRow('pending');
    world.validations.push({
      assessmentId: 6000,
      fieldKey: 'core',
      validated: true,
    });
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      decided: 1,
      total: 1,
    });
  });

  it('row 10: core, Accept, field changed, no decision: accepted changed +1, not in scope', async () => {
    const { membership600, comment, read, rowOf } = leadWorld();
    membership600().changedFields = ['core'];
    comment('core', 'accepted');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual({
      ...NO_PENDING,
      acceptedChanged: 1,
    });
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 11: core, Accept, field changed, decision chosen: not counted', async () => {
    const { membership600, comment, decide, read, rowOf } = leadWorld();
    membership600().changedFields = ['core'];
    decide(comment('core', 'accepted'), 'escalate');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 12: non-core assessed, Disagree, scope core: not counted', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('side', 'disagreed');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 13: non-core assessed, Disagree, scope all (previous ended not_finished): disagreed pending +1 (S-2)', async () => {
    const { world, comment, read, rowOf } = leadWorld();
    world.memberships.find((m) => m.id === 500)!.endReason = 'not_finished';
    comment('side', 'disagreed');
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      disagreed: 1,
    });
  });

  it('row 14: non-core assessed, Accept, unchanged, scope all: not counted (core only)', async () => {
    const { world, comment, read, rowOf } = leadWorld();
    world.memberships.find((m) => m.id === 500)!.endReason = 'not_finished';
    comment('side', 'accepted');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 15: withdrawn or deleted comment: not counted', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('core', 'disagreed', { withdrawnAt: MAY });
    comment('core2', 'disagreed', { deletedAt: MAY, deletedBy: 11 });
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it("row 16: the Lead's own round-2 comment: not counted (another assessment)", async () => {
    const { world, leadRow, read, rowOf } = leadWorld();
    leadRow('pending');
    world.comments.push({
      id: 90,
      assessmentId: 6000,
      authorId: 11,
      state: 'open',
      fieldKey: 'core',
    });
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 17: Lead finished, comments now escalated / lead_sided_program / not_implemented: 0 pending, counted decided by program state (S-1, Q-6)', async () => {
    const { world, comment, leadRow, read, rowOf } = leadWorld();
    const response = (
      commentId: number,
      id: number,
      kind: 'disagree' | 'accept',
    ) =>
      world.spResponses.push({
        id,
        commentId,
        kind,
        body: null,
        responderName: 'P',
        responderEmail: 'p@example.org',
        programId: 1,
        createdAt: MAY,
      });
    // The review states are read back through the program's latest response.
    response(comment('core', 'escalated'), 3101, 'disagree');
    response(comment('core2', 'lead_sided_program'), 3102, 'disagree');
    // `side` is non-core: an accepted comment there is out of scope; a core one is in.
    response(comment('side', 'not_implemented'), 3103, 'accept');
    response(comment('core2', 'not_implemented'), 3104, 'accept');
    leadRow('quality_assessed');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    // core disagreed, core2 disagreed, core2 accepted unchanged = 3; `side` accepted is not in scope.
    expect(page.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      decided: 3,
      total: 3,
    });
    for (const status of ['escalated', 'returned'] as const) {
      world.assessments.find((a) => a.id === 6000)!.status = status;
      const again = await read();
      expect(rowOf(again).leadPending).toEqual(NO_PENDING);
      expect(again.counters.leadComments.decided).toBe(3);
    }
  });

  it('row 18: step 3 upcoming by date, not moved early: 0 pending, untouched comments not in the total (RA-1)', async () => {
    const { comment, read, rowOf } = leadWorld(MARCH);
    comment('core', 'disagreed');
    comment('core2', 'accepted');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 19: step 3 upcoming, moved early: counted', async () => {
    const { membership600, comment, read, rowOf } = leadWorld(MARCH);
    membership600().movedEarlyAt = MARCH;
    comment('core', 'disagreed');
    comment('core2', 'accepted');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual({
      ...NO_PENDING,
      disagreed: 1,
      acceptedUnchanged: 1,
    });
    expect(page.counters.leadComments.total).toBe(2);
  });

  it('row 20: step 3 closed by date: 0 pending, untouched comments not in the total; a decided one stays decided (RA-1)', async () => {
    const { comment, decide, read, rowOf } = leadWorld(JUNE);
    comment('core', 'disagreed');
    decide(comment('core2', 'disagreed'), 'agree_program');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      decided: 1,
      total: 1,
    });
  });

  it('row 21: Auto-validated membership: 0 pending, not in the total', async () => {
    const { membership600, comment, read, rowOf } = leadWorld();
    membership600().status = 'auto_validated';
    comment('core', 'disagreed');
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 22: timeline with no Lead step: 0 (a null step state reads "not possible", RB-3)', async () => {
    const { world, comment, read, rowOf } = leadWorld();
    world.timelines[0]!.steps = defaultFakeSteps().filter(
      (step) => step.audience !== 'lead_assessors',
    );
    comment('core', 'disagreed');
    const page = await read(admin());
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 23: round-1 row: zeros, and its comments count nowhere', async () => {
    const { world, read, rowOf } = leadWorld();
    world.comments.push({
      id: 80,
      assessmentId: 5000,
      authorId: 10,
      state: 'disagreed',
      fieldKey: 'core',
    });
    world.memberships.find((m) => m.id === 600)!.round = 1;
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(rowOf(page, 2).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 24: previous membership has no step-1 assessment: 0', async () => {
    const { world, comment, read, rowOf } = leadWorld();
    comment('core', 'disagreed');
    world.assessments.splice(
      world.assessments.findIndex((a) => a.id === 5000),
      1,
    );
    const page = await read();
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('row 25: previous membership on another timeline: the thread of that assessment, joined on previous_membership_id (P-12)', async () => {
    const { world, comment, read, rowOf } = leadWorld();
    world.memberships.find((m) => m.id === 500)!.timelineId = 2;
    comment('core', 'disagreed');
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      disagreed: 1,
    });
  });

  it("row 26: core flag changed after round 1: the Lead row's pinned version wins, else the cycle's latest (P-4)", async () => {
    const { world, comment, leadRow, read, rowOf } = leadWorld();
    comment('core', 'disagreed');
    // The cycle's latest version says `core` is NOT core any more; no Lead row yet: latest is read.
    world.latestVersionItems[TYPE] = [configItem('core', false)];
    expect(rowOf(await read()).leadPending).toEqual(NO_PENDING);
    // The Lead row pinned a version where `core` is core: the pinned version wins over the latest.
    world.versionItems[7] = { [TYPE]: [configItem('core', true)] };
    leadRow('pending', { fieldConfigVersion: 7, fieldConfigVersionId: 7 });
    expect(rowOf(await read()).leadPending).toEqual({
      ...NO_PENDING,
      disagreed: 1,
    });
    // And the reverse: pinned says non-core, the latest says core.
    world.versionItems[7] = { [TYPE]: [configItem('core', false)] };
    world.latestVersionItems[TYPE] = [configItem('core', true)];
    expect(rowOf(await read()).leadPending).toEqual(NO_PENDING);
  });

  // Row 27 (a field assessed + core in the config but absent from the catalog or
  // not applicable to the type) is the accepted gap of design 2.1: it is not
  // checkable in SQL, the page drops it and the SQL counts it. Nothing in this
  // fake models the catalog, so no case here can show it.
  it.todo(
    'row 27: field assessed+core in config but absent from the catalog: accepted gap (SQL/catalog only; the qatest walk looks for it)',
  );

  it('row 28: an Admin with no acting role reads the Lead numbers (parity is with the Lead page, W-1, Q-3)', async () => {
    const { comment, read, rowOf } = leadWorld();
    comment('core', 'disagreed');
    const page = await read(admin());
    expect(rowOf(page).leadPending).toEqual({ ...NO_PENDING, disagreed: 1 });
    expect(page.counters.leadComments.disagreedPending).toBe(1);
  });

  it("row 29: an Admin acting as Lead on a closed step: 0 pending, the worklist follows the real Lead's window (recorded difference)", async () => {
    const { comment, read, rowOf } = leadWorld(JUNE);
    comment('core', 'disagreed');
    const page = await read(admin());
    expect(rowOf(page).leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  // LWC-R-2 and LWC-NFR-3 scenarios.

  it('counters: the Progress scenario; with a filter on they keep the unfiltered numbers, and total = disagreed pending + accepted unchanged pending + decided', async () => {
    const { world, comment, decide, read } = leadWorld();
    // Result 1: 2 disagreed pending, 1 accepted unchanged pending, 1 decided.
    comment('core', 'disagreed');
    comment('core', 'disagreed');
    comment('core2', 'accepted');
    decide(comment('core2', 'disagreed'), 'agree_program');
    // A second round-2 result in another program, so a filter can leave it out.
    world.memberships.push(
      membership({
        id: 601,
        resultCode: 3,
        round: 2,
        resultTypeKey: TYPE,
        programId: 2,
        previousMembershipId: 500,
      }),
    );
    const whole = (await read()).counters.leadComments;
    expect(whole).toEqual({
      // both results follow membership 500: the same thread counted once per result
      disagreedPending: 4,
      acceptedUnchangedPending: 2,
      decided: 2,
      total: 8,
    });
    expect(whole.total).toBe(
      whole.disagreedPending + whole.acceptedUnchangedPending + whole.decided,
    );
    for (const query of [
      { programIds: [1] },
      { statuses: ['pending' as const] },
      { q: 'no match at all' },
      { limit: 1 },
    ]) {
      expect((await read(lead(), query)).counters.leadComments).toEqual(whole);
    }
  });

  it('counters: no round-2 row in scope: every counter is 0, and every row carries the zero block', async () => {
    const { world, read } = leadWorld();
    world.memberships.length = 0;
    world.memberships.push(
      membership({ id: 700, resultCode: 9, round: 1, resultTypeKey: TYPE }),
    );
    const page = await read();
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]!.leadPending).toEqual(NO_PENDING);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('counters: the no-active-role answer carries the zero block', async () => {
    const { world, service } = setup();
    world.timelineUsers.push({ timelineId: 1, userId: 11, roleCode: 'PPU' });
    const page = await service.list(userOf(11, []), 1);
    expect(page.noActiveRole).toBe(true);
    expect(page.counters.leadComments).toEqual(ZERO_COUNTERS);
  });

  it('counters: every caller kind gets the block (a TPB-only caller included)', async () => {
    const { world, comment, service } = leadWorld();
    comment('core', 'disagreed');
    world.timelineUsers.push({ timelineId: 1, userId: 12, roleCode: 'TPB' });
    world.assessments.push({
      id: 6000,
      membershipId: 600,
      stepPosition: 3,
      status: 'escalated',
    });
    const page = await service.list(userOf(12, [assignment('TPB', null)]), 1);
    // The Lead escalated, so the TPB scope holds membership 600; the Lead's end counts its comment as decided.
    expect(page.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      decided: 1,
      total: 1,
    });
  });

  it('reads the new numbers with the same statements as before: the page costs the same at 30 and at 1,000 round-2 rows (NFR-1)', async () => {
    const build = (count: number) => {
      const ctx = leadWorld();
      ctx.world.memberships.length = 0;
      for (let i = 0; i < count; i += 1) {
        const id = 1000 + i;
        ctx.world.memberships.push(
          membership({
            id: id * 2,
            resultCode: 100000 + i * 2,
            round: 1,
            resultTypeKey: TYPE,
            ended: true,
            endReason: 'released_qaed',
          }),
          membership({
            id: id * 2 + 1,
            resultCode: 100000 + i * 2 + 1,
            round: 2,
            resultTypeKey: TYPE,
            previousMembershipId: id * 2,
          }),
        );
        ctx.world.assessments.push({
          id,
          membershipId: id * 2,
          stepPosition: 1,
          status: 'quality_assessed',
        });
        ctx.world.comments.push({
          id: 50000 + i,
          assessmentId: id,
          authorId: 10,
          state: i % 2 === 0 ? 'disagreed' : 'accepted',
          fieldKey: 'core',
        });
      }
      return ctx;
    };
    const small = build(30);
    small.world.resetStatements();
    const smallPage = await small.read(lead(), { limit: 100 });
    const atThirty = small.world.statements;

    const large = build(1000);
    large.world.resetStatements();
    const largePage = await large.read(lead(), { limit: 100 });
    const atThousand = large.world.statements;

    // The numbers are read, not zero: half the results hold a disagreed and half an accepted comment.
    expect(smallPage.counters.leadComments).toEqual({
      ...ZERO_COUNTERS,
      disagreedPending: 15,
      acceptedUnchangedPending: 15,
      total: 30,
    });
    expect(largePage.counters.leadComments.total).toBe(1000);
    expect(
      largePage.rows
        .filter((r) => r.round === 2)
        .every(
          (r) =>
            r.leadPending.disagreed + r.leadPending.acceptedUnchanged === 1,
        ),
    ).toBe(true);
    expect(atThousand).toBe(atThirty);
    // The baseline of the page before these numbers existed: the timeline, the load check, the page, the counters. Not one more.
    expect(atThirty).toBe(4);
  });

  // LWC-R-3 and LWC-R-4: the filter and the sort by pending.
  describe('filter and sort by pending (LWC-R-3, LWC-R-4)', () => {
    /**
     * 10332: 2 disagreed + 1 accepted unchanged pending; 8634: 3 accepted unchanged;
     * 10214: 0 pending; code 2 is a ROUND-1 row (membership 500) that also counts 0.
     */
    function pendingWorld() {
      const ctx = leadWorld();
      const { world, comment } = ctx;
      world.memberships.splice(
        world.memberships.findIndex((m) => m.id === 600),
        1,
      );
      const chain = (code: number, previous: number, assessment: number) => {
        world.memberships.push(
          membership({
            id: code,
            resultCode: code,
            round: 2,
            resultTypeKey: TYPE,
            previousMembershipId: previous,
            programId: code === 8634 ? 2 : 1,
          }),
        );
        world.assessments.push({
          id: assessment,
          membershipId: previous,
          stepPosition: 1,
          status: 'quality_assessed',
        });
      };
      for (const [code, prev, assessment] of [
        [10332, 90332, 5332],
        [8634, 90634, 5634],
        [10214, 90214, 5214],
      ] as const) {
        world.memberships.push(
          membership({
            id: prev,
            resultCode: code,
            round: 1,
            resultTypeKey: TYPE,
            ended: true,
            endReason: 'timeline_closed',
          }),
        );
        chain(code, prev, assessment);
      }
      const on = (assessmentId: number) => ({ assessmentId });
      comment('core', 'disagreed', on(5332));
      comment('core', 'disagreed', on(5332));
      comment('core2', 'accepted', on(5332));
      for (let i = 0; i < 3; i += 1) comment('core2', 'accepted', on(5634));
      const codesOf = (page: WorklistPage) =>
        page.rows.map((r) => r.resultCode);
      return { ...ctx, codesOf };
    }

    it('lists only the rows that carry the chosen kind; none lists the round-2 rows with 0 pending and NEVER a round-1 row', async () => {
      const { read, codesOf } = pendingWorld();
      const all = await read(lead(), { sort: 'code' });
      // The fixture holds a round-1 row (code 2) and it counts 0 pending too.
      expect(all.rows.find((r) => r.resultCode === 2)!.round).toBe(1);

      expect(
        codesOf(await read(lead(), { leadPending: ['disagreed'] })),
      ).toEqual([10332]);
      expect(
        codesOf(await read(lead(), { leadPending: ['accepted_unchanged'] })),
      ).toEqual([8634, 10332]);
      expect(codesOf(await read(lead(), { leadPending: ['none'] }))).toEqual([
        10214,
      ]);
      expect(
        codesOf(await read(lead(), { leadPending: ['disagreed', 'none'] })),
      ).toEqual([10214, 10332]);
    });

    it('combines with the other filters with AND', async () => {
      const { read, codesOf } = pendingWorld();
      const page = await read(lead(), {
        leadPending: ['accepted_unchanged'],
        programIds: [2],
      });
      expect(codesOf(page)).toEqual([8634]);
    });

    it('sorts by disagreed + accepted unchanged pending; a tie breaks by code ascending', async () => {
      const { read, codesOf } = pendingWorld();
      expect(
        codesOf(await read(lead(), { sort: 'leadPending', dir: 'desc' })),
      ).toEqual([8634, 10332, 2, 10214]);
      expect(
        codesOf(await read(lead(), { sort: 'leadPending', dir: 'asc' })),
      ).toEqual([2, 10214, 8634, 10332]);
    });

    it('the keyset page after a tie continues with the next row, in both directions', async () => {
      const { read, codesOf } = pendingWorld();
      for (const [dir, expected] of [
        ['desc', [8634, 10332, 2, 10214]],
        ['asc', [2, 10214, 8634, 10332]],
      ] as const) {
        const seen: number[] = [];
        let cursor: string | undefined;
        for (let guard = 0; guard < 10; guard += 1) {
          const page = await read(lead(), {
            sort: 'leadPending',
            dir,
            limit: 1,
            cursor,
          });
          seen.push(...codesOf(page));
          if (page.nextCursor === null) break;
          cursor = page.nextCursor;
        }
        expect(seen).toEqual(expected);
      }
    });
  });
});
