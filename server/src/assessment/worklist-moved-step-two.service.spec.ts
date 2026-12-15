// @akili-spec changes/move-ahead-early-step-two (MAS-R-4, MAS-R-8; design 7.3, DD-5, P-12)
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

// The worklist readers of design 7.3: the per-row QA stage (`programsStepStarted`
// = the timeline flag OR the row's stamp, P-12) and the clarification window
// (`worklist.service.ts:394`, `scope.ts:353`). The stamp is the stored
// `moved_to_step_two_at` of the fake row, read by the same store port the real
// one implements; the REAL move is exercised over HTTP in
// `test/sp-moved-step-two.e2e-spec.ts`. Steps are the fake world's: step 1 in
// March, step 2 (programs) in April, step 3 in May.

const MARCH = new Date('2026-03-10T10:00:00Z'); // step 1 open, step 2 upcoming
const APRIL = new Date('2026-04-10T10:00:00Z'); // step 2 in progress
const MAY = new Date('2026-05-10T10:00:00Z'); // step 2 closed
const MOVED_AT = new Date('2026-03-09T09:00:00Z');

const assignment = (roleCode: string, type: string | null): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey: type,
  programId: null,
});
const assessor = (): AuthenticatedUser =>
  ({
    id: 10,
    email: 'user10@example.org',
    firstName: 'First',
    lastName: 'Last',
    nickname: null,
    authSource: 'custom',
    isActive: true,
    assignments: [assignment('ASSESSOR', 'policy_change')],
    programScope: [1],
    exclusions: [],
  }) as AuthenticatedUser;

function setup(now: Date) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: defaultFakeSteps(),
  });
  world.timelineUsers.push({ timelineId: 1, userId: 10, roleCode: 'ASSESSOR' });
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
/** A round-1 membership whose assessment ended `returned` (the close or a move ended it). */
function returned(
  world: InMemoryAssessmentWorld,
  resultCode: number,
  extra: Partial<FakeMembership> = {},
) {
  const id = nextId++;
  world.memberships.push({
    id,
    timelineId: 1,
    resultCode,
    title: `Title ${resultCode}`,
    programId: 1,
    resultTypeKey: 'policy_change',
    ...extra,
  });
  world.assessments.push({
    id: 100 + id,
    membershipId: id,
    stepPosition: 1,
    status: 'returned',
    finishedBy: null,
    endedBySystem: true,
  });
  return id;
}

const statuses = async (now: Date, stamped: boolean[]) => {
  const { world, service } = setup(now);
  stamped.forEach((on, index) =>
    returned(
      world,
      100 + index,
      on ? { movedToStepTwoAt: MOVED_AT, stepTwoMoveId: 1 } : {},
    ),
  );
  const page = await service.list(assessor(), 1);
  return {
    byCode: Object.fromEntries(page.rows.map((r) => [r.resultCode, r.status])),
    counters: page.counters.byStatus,
  };
};

describe('QA stage per row (P-12, MAS-R-4 QA stage)', () => {
  it('step 2 upcoming: a stamped returned result reads Returned to program, an unstamped one reads Assessed', async () => {
    const { byCode, counters } = await statuses(MARCH, [true, false]);

    expect(byCode).toEqual({ 100: 'returned_to_program', 101: 'assessed' });
    expect(counters.returned_to_program).toBe(1);
    expect(counters.assessed).toBe(1);
  });

  it('step 2 in progress: both read Returned to program (the timeline flag is on)', async () => {
    const { byCode } = await statuses(APRIL, [true, false]);

    expect(byCode).toEqual({
      100: 'returned_to_program',
      101: 'returned_to_program',
    });
  });

  it('step 2 closed: both read Returned to program', async () => {
    const { byCode } = await statuses(MAY, [true, false]);

    expect(byCode).toEqual({
      100: 'returned_to_program',
      101: 'returned_to_program',
    });
  });

  it('the status filter and the counters agree with the rows', async () => {
    const { world, service } = setup(MARCH);
    returned(world, 100, { movedToStepTwoAt: MOVED_AT, stepTwoMoveId: 1 });
    returned(world, 101);

    const asked = await service.list(assessor(), 1, {
      statuses: ['returned_to_program'],
    });

    expect(asked.rows.map((r) => r.resultCode)).toEqual([100]);
  });
});

describe('the clarification window per row (worklist.service.ts:394, scope.ts:353)', () => {
  /** An ended membership the worklist would not list, whose pending clarification the user wrote. */
  const withClarification = (
    world: InMemoryAssessmentWorld,
    resultCode: number,
    stamped: boolean,
  ) => {
    const id = nextId++;
    world.memberships.push({
      id,
      timelineId: 1,
      resultCode,
      title: `Title ${resultCode}`,
      programId: 1,
      resultTypeKey: 'policy_change',
      ended: true,
      endReason: 'timeline_closed',
      ...(stamped ? { movedToStepTwoAt: MOVED_AT, stepTwoMoveId: 1 } : {}),
    });
    world.assessments.push({
      id: 100 + id,
      membershipId: id,
      stepPosition: 1,
      status: 'returned',
    });
    world.comments.push({
      id: 900 + id,
      assessmentId: 100 + id,
      authorId: 10,
      state: 'clarification_requested',
    });
  };
  const listed = async (now: Date) => {
    const { world, service } = setup(now);
    withClarification(world, 200, true);
    withClarification(world, 201, false);
    return (await service.list(assessor(), 1)).rows.map((r) => r.resultCode);
  };

  it('step 2 upcoming: only the stamped membership stays listed for the author of its clarification', async () => {
    expect(await listed(MARCH)).toEqual([200]);
  });

  it('step 2 in progress: both stay listed (today for the unstamped one)', async () => {
    expect((await listed(APRIL)).toSorted((a, b) => a - b)).toEqual([200, 201]);
  });

  it('step 2 closed: neither (the window never reopens)', async () => {
    expect(await listed(MAY)).toEqual([]);
  });
});
