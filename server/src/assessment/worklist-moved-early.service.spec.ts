// @akili-spec changes/move-ahead-early (MAE-R-3, MAE-R-8; design 7.4, DD-6, DD-8, P-8)
import { describe, expect, it } from 'vitest';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import {
  defaultFakeSteps,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { WorklistService } from './worklist.service.js';

// The worklist reader of the stamp: the page rows judge by `writeDecision`
// from the facts built out of the store's record, and the page `writable` and
// the timeline option's `earlyOpen` read whether the timeline holds a stamped
// membership. The stamp is the stored `moved_early_at` of the fake row. Steps
// are the fake world's: step 1 in March, step 2 in April, step 3 (Lead) in May.

const APRIL = new Date('2026-04-10T10:00:00Z'); // step 2 open, step 3 upcoming
const JUNE = new Date('2026-06-10T10:00:00Z'); // step 3 closed
const MOVED_AT = new Date('2026-04-09T09:00:00Z');

const assignment = (roleCode: string, type: string | null): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey: type,
  programId: null,
});
const userOf = (
  id: number,
  assignments: AssignmentView[],
  programScope: number[] = [],
): AuthenticatedUser =>
  ({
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
  }) as AuthenticatedUser;
const lead = () =>
  userOf(20, [assignment('LEAD_ASSESSOR', 'policy_change')], [1]);
const assessor = () =>
  userOf(10, [assignment('ASSESSOR', 'policy_change')], [1]);

function setup(now: Date = APRIL) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push(
    { id: 1, name: 'Official', kind: 'official', steps: defaultFakeSteps() },
    {
      id: 2,
      name: 'Additional',
      kind: 'additional',
      steps: defaultFakeSteps(),
    },
  );
  world.timelineUsers.push(
    { timelineId: 1, userId: 20, roleCode: 'LEAD_ASSESSOR' },
    { timelineId: 2, userId: 20, roleCode: 'LEAD_ASSESSOR' },
    { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
  );
  const catalog = {
    listSciencePrograms: () =>
      Promise.resolve([{ id: 1, code: 'SP01', name: 'Mango' }]),
    listResultTypes: () =>
      Promise.resolve([{ key: 'policy_change', name: 'Policy change' }]),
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
const round2 = (
  resultCode: number,
  extra: Partial<FakeMembership> = {},
): FakeMembership => ({
  id: nextId++,
  timelineId: 1,
  resultCode,
  title: `Title ${resultCode}`,
  programId: 1,
  resultTypeKey: 'policy_change',
  round: 2,
  ...extra,
});

describe('MAE-R-3: the worklist rows of a Lead on moved results', () => {
  it('a stamped round-2 row is writable while step 3 is upcoming; the unstamped one reads step_upcoming', async () => {
    const { world, service } = setup();
    world.memberships.push(
      round2(10179, { movedEarlyAt: MOVED_AT }),
      round2(10180),
    );
    const page = await service.list(lead(), 1);
    expect(
      Object.fromEntries(
        page.rows.map((row) => [row.resultCode, row.readOnlyReason]),
      ),
    ).toEqual({ 10179: null, 10180: 'step_upcoming' });
  });

  it('Step 3 closed: the stamped row reads step_closed', async () => {
    const { world, service } = setup(JUNE);
    world.memberships.push(round2(10179, { movedEarlyAt: MOVED_AT }));
    const page = await service.list(lead(), 1);
    expect(page.rows.map((row) => row.readOnlyReason)).toEqual(['step_closed']);
  });
});

describe('the page `writable` (design 7.4)', () => {
  it('is true for a Lead whose step is upcoming when the timeline holds a stamped membership', async () => {
    const { world, service } = setup();
    world.memberships.push(
      round2(10179, { movedEarlyAt: MOVED_AT }),
      round2(10180),
    );
    expect((await service.list(lead(), 1)).writable).toBe(true);
  });

  it('is false for the same Lead when no membership of the timeline is stamped (today)', async () => {
    const { world, service } = setup();
    world.memberships.push(round2(10180));
    expect((await service.list(lead(), 1)).writable).toBe(false);
  });

  it('is false once the Lead step has closed, stamped or not', async () => {
    const { world, service } = setup(JUNE);
    world.memberships.push(round2(10179, { movedEarlyAt: MOVED_AT }));
    expect((await service.list(lead(), 1)).writable).toBe(false);
  });

  it('a stamp on another timeline does not open this one', async () => {
    const { world, service } = setup();
    world.memberships.push(
      round2(10179, { timelineId: 2, movedEarlyAt: MOVED_AT }),
      round2(10180),
    );
    expect((await service.list(lead(), 1)).writable).toBe(false);
    expect((await service.list(lead(), 2)).writable).toBe(true);
  });

  it('an Assessor (no earlyOpen role) keeps today: step 1 closed, so read only', async () => {
    const { world, service } = setup();
    world.memberships.push(
      round2(10179, { movedEarlyAt: MOVED_AT }),
      round2(10181, { round: 1 }),
    );
    expect((await service.list(assessor(), 1)).writable).toBe(false);
  });
});

describe('the timeline option `earlyOpen` (DD-8)', () => {
  it('appears as true only on a timeline with a moved-early membership, so the front can explain it', async () => {
    const { world, service } = setup();
    world.memberships.push(
      round2(10179, { movedEarlyAt: MOVED_AT }),
      round2(10180, { timelineId: 2 }),
    );
    const { timelines } = await service.timelines(lead());
    const moved = timelines.find((t) => t.id === 1)!;
    const plain = timelines.find((t) => t.id === 2)!;
    expect(moved.earlyOpen).toBe(true);
    // DD-8: the key is absent, not false, so today's answer stays byte-identical.
    expect(plain).not.toHaveProperty('earlyOpen');
    expect(Object.keys(plain)).toEqual([
      'id',
      'name',
      'kind',
      'roles',
      'step',
      'roleSteps',
      'steps',
      'roundTwoHasResults',
    ]);
    expect(moved).toEqual({
      id: 1,
      name: 'Official',
      kind: 'official',
      // F-036: a Lead also holds the round-1 Assessor row.
      roles: ['ASSESSOR', 'LEAD_ASSESSOR'],
      step: {
        position: 3,
        name: 'Step 3',
        opensAt: '2026-05-01T00:00',
        closesAt: '2026-05-31T23:59',
        state: 'upcoming',
      },
      roleSteps: [
        {
          role: 'ASSESSOR',
          position: 1,
          name: 'Step 1',
          opensAt: '2026-03-01T00:00',
          closesAt: '2026-03-31T23:59',
          state: 'closed',
        },
        {
          role: 'LEAD_ASSESSOR',
          position: 3,
          name: 'Step 3',
          opensAt: '2026-05-01T00:00',
          closesAt: '2026-05-31T23:59',
          state: 'upcoming',
        },
      ],
      steps: [
        {
          position: 1,
          name: 'Step 1',
          audience: 'assessors',
          opensAt: '2026-03-01T00:00',
          closesAt: '2026-03-31T23:59',
          status: 'closed',
        },
        {
          position: 2,
          name: 'Step 2',
          audience: 'programs',
          opensAt: '2026-04-01T00:00',
          closesAt: '2026-04-30T23:59',
          status: 'in_progress',
        },
        {
          position: 3,
          name: 'Step 3',
          audience: 'lead_assessors',
          opensAt: '2026-05-01T00:00',
          closesAt: '2026-05-31T23:59',
          status: 'upcoming',
        },
      ],
      earlyOpen: true,
      roundTwoHasResults: true,
    });
  });

  it('no membership moved anywhere: no timeline carries the key', async () => {
    const { world, service } = setup();
    world.memberships.push(round2(10180));
    const { timelines } = await service.timelines(lead());
    expect(timelines.some((t) => 'earlyOpen' in t)).toBe(false);
  });
});
