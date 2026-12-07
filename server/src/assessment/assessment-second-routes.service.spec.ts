// @akili-spec changes/round-one-second-assessment (FR-1, FR-4, FR-5, NFR-3, NFR-4)
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  applicableFields,
  shapeCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { ResultSnapshotRecord } from '../ingestion/snapshot-store.port.js';
import type { SnapshotStore } from '../ingestion/snapshot-store.port.js';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  noReleaseDispatch,
  type FakeAssessment,
  type FakeComment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { AssessmentService } from './assessment.service.js';
import type { WorklistStep } from './worklist.store.js';

// The first end of a marked round-1 assessment and the gate on the second
// review (T-3): the first end records the reviewer and the outcome and queues
// nothing; the first-end reviewer is refused every write under the lock; the
// auto-end is off in the second review; two first ends at once leave exactly
// one. Expected values come from the scenarios of requirements.md FR-2, FR-3,
// FR-5, FR-6 and are written out. The fake has NO row lock: a deferred
// interleaving (`holdLockUntil`, `beforeLockAssessment`) lets both requests
// read `pending` together, so only the code under test can decide the race.

const catalog = shapeCatalog(
  JSON.parse(
    readFileSync(
      new URL(
        '../admin-config/field-config/fixtures/reporting-qa-catalog-2026.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ),
);
const applicable = applicableFields(catalog, 'policy_change').map((f) => f.key);
const ASSESSED = applicable.slice(0, 12);
const VIEW_ONLY = applicable.slice(12, 17);
// Three core fields; the fourth Assessed field is NOT core and stays grey.
const CORE = ASSESSED.slice(0, 3) as [string, string, string];
const NON_CORE = ASSESSED[3]!;

const items = (): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: ASSESSED.includes(fieldKey)
      ? 'assessed'
      : VIEW_ONLY.includes(fieldKey)
        ? 'view_only'
        : 'hidden',
    isCore: CORE.includes(fieldKey),
    isAiInput: false,
  }));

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
const assessorA = () => userOf(10, 'ASSESSOR', 'Ana');
const assessorB = () => userOf(11, 'ASSESSOR', 'Bea');

const minute = (value: string) => value as RomeMinute;
const STEPS: WorklistStep[] = [
  {
    position: 1,
    name: 'Step 1',
    audience: 'assessors',
    opensAt: minute('2026-11-12T09:00'),
    closesAt: minute('2026-11-20T17:30'),
  },
  {
    position: 2,
    name: 'Step 2',
    audience: 'programs',
    opensAt: minute('2027-01-01T00:00'),
    closesAt: minute('2027-01-31T23:59'),
  },
];
const OPEN = new Date('2026-11-13T10:00:00Z');
const RID = 'req-1';

function setup(clockCalls: { count: number } = { count: 0 }, at: Date = OPEN) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: STEPS,
  });
  world.timelineUsers.push(
    { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
    { timelineId: 1, userId: 11, roleCode: 'ASSESSOR' },
    { timelineId: 1, userId: 20, roleCode: 'LEAD_ASSESSOR' },
  );
  world.users.push(
    { id: 10, nickname: 'Ana' },
    { id: 11, nickname: 'Bea' },
    { id: 20, nickname: 'Lia' },
  );
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    {
      get: () => Promise.resolve({ values: {} } as ResultSnapshotRecord),
    } as unknown as SnapshotStore,
    {
      forYear: vi.fn(() => Promise.resolve(catalog)),
    } satisfies FieldCatalogSource,
    new FakeFieldConfigEffective(world),
    {
      listSciencePrograms: () => Promise.resolve([]),
      listResultTypes: () => Promise.resolve([]),
    } as unknown as CatalogService,
    new AuthorizationService(),
    () => {
      clockCalls.count += 1;
      return at;
    },
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
  );
  let nextId = 1;
  const add = (
    resultCode: number,
    extra: Partial<FakeMembership> = {},
  ): FakeMembership => {
    const membership: FakeMembership = {
      id: nextId++,
      timelineId: 1,
      resultCode,
      title: `Title ${resultCode}`,
      programId: 1,
      resultTypeKey: 'policy_change',
      resultId: 777,
      phaseYear: 2026,
      ...extra,
    };
    world.memberships.push(membership);
    return membership;
  };
  /**
   * A pending step-1 assessment (id 1). `marked` sets the further-assessment
   * flag; `firstEnd` records a first end (still `pending`, nothing queued).
   */
  const seed = (
    membership: FakeMembership,
    held: {
      green?: string[];
      comments?: Array<Partial<FakeComment>>;
      marked?: boolean;
      firstEnd?: { by: number; outcome: 'quality_assessed' | 'returned' };
    } = {},
  ) => {
    const row: FakeAssessment = {
      id: 1,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
    };
    if (held.marked === true || held.firstEnd !== undefined) {
      row.furtherAssessment = true;
    }
    if (held.firstEnd !== undefined) {
      row.firstEndedBy = held.firstEnd.by;
      row.firstEndedAt = OPEN;
      row.firstEndedAsAdmin = false;
      row.firstEndOutcome = held.firstEnd.outcome;
    }
    world.assessments.push(row);
    for (const fieldKey of held.green ?? []) {
      world.validations.push({ assessmentId: 1, fieldKey, validated: true });
    }
    for (const [index, comment] of (held.comments ?? []).entries()) {
      world.comments.push({
        id: 100 + index,
        assessmentId: 1,
        authorId: 10,
        state: 'open',
        ...comment,
      });
    }
  };
  return { world, service, add, seed, clockCalls };
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const http = error as {
      getStatus?: () => number;
      getResponse?: () => unknown;
    };
    return { status: http.getStatus?.(), body: http.getResponse?.() };
  }
  throw new Error('expected a refusal');
}

const say = (fieldKey: string, body = 'A remark') => ({ fieldKey, body });
const actions = (world: InMemoryAssessmentWorld) =>
  world.audits.map((a) => a.action);
/** Everything a write can change, to prove a refusal wrote nothing. */
const written = (world: InMemoryAssessmentWorld) =>
  JSON.stringify([
    world.assessments,
    world.comments,
    world.commentEvents,
    world.audits,
    world.validations,
    world.releases,
  ]);
const SECOND_REVIEWER = {
  status: 409,
  body: { code: 'ASSESSMENT_SECOND_REVIEWER_REQUIRED' },
};

// The routes behind "Further assessment" (T-4): the flag toggle and Validate
// first assessment, through the service over the in-memory stores. Expected
// values come from the scenarios of requirements.md FR-1, FR-4, FR-5 and are
// written out. The role matrix and the idempotency key go through the real
// guards in test/second-assessment-routes.e2e-spec.ts.

const NO_FIRST_END = { status: 409, body: { code: 'ASSESSMENT_NO_FIRST_END' } };
const FLAG_LOCKED = { status: 409, body: { code: 'ASSESSMENT_FLAG_LOCKED' } };
const STEP_CLOSED = { status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } };
const FINISHED = { status: 409, body: { code: 'ASSESSMENT_FINISHED' } };
const FLAG_ACTIONS = ['flag_set', 'flag_clear'];
const CLOSED = new Date('2026-11-21T10:00:00Z');

describe('FR-1: mark and unmark Further assessment', () => {
  it('marks a result: the flag is on, the row is created, one flag_set audit row names A', async () => {
    const { world, service, add } = setup();
    add(5001);

    const summary = await service.setFlag(assessorA(), 1, 5001, true, RID);

    expect(summary).toEqual({
      status: 'pending',
      assessedBy: null,
      finishedAt: null,
      furtherAssessment: true,
    });
    expect(world.assessments).toHaveLength(1);
    expect(world.assessments[0]).toMatchObject({
      status: 'pending',
      furtherAssessment: true,
    });
    expect(world.audits).toHaveLength(1);
    expect(world.audits[0]).toMatchObject({
      action: 'flag_set',
      actorId: 10,
      assessmentId: world.assessments[0]!.id,
    });
  });

  it('setting the value it already has succeeds, changes nothing and writes no audit row', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true });
    const before = written(world);

    const summary = await service.setFlag(assessorA(), 1, 5001, true, RID);

    expect(summary).toMatchObject({
      status: 'pending',
      furtherAssessment: true,
    });
    expect(written(world)).toBe(before);
    expect(actions(world).filter((a) => FLAG_ACTIONS.includes(a))).toEqual([]);
  });

  it('clearing a mark turns it off with one flag_clear audit row', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true });

    const summary = await service.setFlag(assessorA(), 1, 5001, false, RID);

    expect(summary).toMatchObject({ furtherAssessment: false });
    expect(world.assessments[0]!.furtherAssessment).toBe(false);
    expect(actions(world)).toEqual(['flag_clear']);
  });

  it('clearing a flag that was never set creates no row and no audit row', async () => {
    const { world, service, add } = setup();
    add(5001);

    const summary = await service.setFlag(assessorA(), 1, 5001, false, RID);

    expect(summary).toMatchObject({ furtherAssessment: false });
    expect(world.assessments).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('after a first end every caller gets FLAG_LOCKED: the first-end reviewer, another assessor, and nothing is written', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { firstEnd: { by: 10, outcome: 'quality_assessed' } });
    const before = written(world);

    // Check 1(a) would say SECOND_REVIEWER_REQUIRED to A; the lock check comes first (NEW-3).
    expect(
      await refusal(service.setFlag(assessorA(), 1, 5001, false, RID)),
    ).toMatchObject(FLAG_LOCKED);
    expect(
      await refusal(service.setFlag(assessorB(), 1, 5001, false, RID)),
    ).toMatchObject(FLAG_LOCKED);
    expect(
      await refusal(service.setFlag(assessorB(), 1, 5001, true, RID)),
    ).toMatchObject(FLAG_LOCKED);
    expect(written(world)).toBe(before);
  });

  it('is refused like any write once the assessment ended (409 ASSESSMENT_FINISHED), and writes nothing', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true });
    world.assessments[0]!.status = 'returned';
    const before = written(world);

    expect(
      await refusal(service.setFlag(assessorA(), 1, 5001, false, RID)),
    ).toMatchObject(FINISHED);
    expect(written(world)).toBe(before);
  });

  it('is refused when step 1 is closed (409 ASSESSMENT_STEP_CLOSED), and writes nothing', async () => {
    const { world, service, add } = setup({ count: 0 }, CLOSED);
    add(5001);

    expect(
      await refusal(service.setFlag(assessorA(), 1, 5001, true, RID)),
    ).toMatchObject(STEP_CLOSED);
    expect(world.assessments).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('reads the clock once per request (NFR-4)', async () => {
    const clockCalls = { count: 0 };
    const { service, add } = setup(clockCalls);
    add(5001);

    await service.setFlag(assessorA(), 1, 5001, true, RID);

    expect(clockCalls.count).toBe(1);
  });
});

describe('FR-4, FR-5: validate the first assessment', () => {
  it('agree: A first end quality_assessed, B validates: quality_assessed, Assessed by A then B, one qaed release, audits validate_first and end_quality_assessed', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });

    const summary = await service.validateFirst(assessorB(), 1, 5001, RID);

    expect(summary).toEqual({
      status: 'quality_assessed',
      assessedBy: { id: 11, nickname: 'Bea' },
      finishedAt: '2026-11-13T10:00:00.000Z',
      furtherAssessment: true,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'quality_assessed',
    });
    expect(world.assessments[0]).toMatchObject({
      status: 'quality_assessed',
      finishedBy: 11,
      firstEndedBy: 10,
    });
    expect(world.releases).toHaveLength(1);
    expect(world.releases[0]).toMatchObject({ outcome: 'qaed' });
    expect(world.audits.map((a) => [a.action, a.actorId])).toEqual([
      ['validate_first', 11],
      ['end_quality_assessed', 11],
    ]);
  });

  it('the outcome follows the current state: first outcome returned, B validates: returned, one not_qaed release, A comment becomes visible', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'returned' },
      green: [CORE[1], CORE[2]],
      comments: [
        { id: 100, fieldKey: CORE[0], authorId: 10, body: 'A says no' },
      ],
    });
    expect(world.comments[0]!.visibleToProgramAt ?? null).toBeNull();

    const summary = await service.validateFirst(assessorB(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'returned',
      assessedBy: { id: 11 },
      firstAssessedBy: { id: 10 },
      firstEndOutcome: 'returned',
    });
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(world.comments[0]!.visibleToProgramAt).toEqual(OPEN);
    expect(actions(world)).toEqual(['validate_first', 'end_returned']);
  });

  it('it is not offered to the first-end reviewer: 409 SECOND_REVIEWER_REQUIRED, nothing written', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });
    const before = written(world);

    expect(
      await refusal(service.validateFirst(assessorA(), 1, 5001, RID)),
    ).toMatchObject(SECOND_REVIEWER);
    expect(written(world)).toBe(before);
    expect(world.releases).toEqual([]);
  });

  it('it is not offered before a first end: 409 NO_FIRST_END, with no row left behind', async () => {
    const empty = setup();
    empty.add(5001);
    expect(
      await refusal(empty.service.validateFirst(assessorB(), 1, 5001, RID)),
    ).toMatchObject(NO_FIRST_END);
    expect(empty.world.assessments).toEqual([]);

    const marked = setup();
    marked.seed(marked.add(5001), { marked: true, green: [...CORE] });
    const before = written(marked.world);
    expect(
      await refusal(marked.service.validateFirst(assessorB(), 1, 5001, RID)),
    ).toMatchObject(NO_FIRST_END);
    expect(written(marked.world)).toBe(before);
  });

  it('an uncommented grey core field is 409 CORE_UNCOMMENTED naming it, and nothing is written', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [CORE[0], CORE[1]],
    });
    const before = written(world);

    expect(
      await refusal(service.validateFirst(assessorB(), 1, 5001, RID)),
    ).toEqual({
      status: 409,
      body: expect.objectContaining({ code: 'ASSESSMENT_CORE_UNCOMMENTED' }),
    });
    expect(written(world)).toBe(before);
  });

  it('is refused once the assessment ended (FINISHED) and when step 1 is closed (STEP_CLOSED)', async () => {
    const ended = setup();
    ended.seed(ended.add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });
    ended.world.assessments[0]!.status = 'quality_assessed';
    expect(
      await refusal(ended.service.validateFirst(assessorB(), 1, 5001, RID)),
    ).toMatchObject(FINISHED);

    const closed = setup({ count: 0 }, CLOSED);
    closed.seed(closed.add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });
    expect(
      await refusal(closed.service.validateFirst(assessorB(), 1, 5001, RID)),
    ).toMatchObject(STEP_CLOSED);
  });

  it('reads the clock once per request (NFR-4)', async () => {
    const clockCalls = { count: 0 };
    const { service, add, seed } = setup(clockCalls);
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });
    clockCalls.count = 0;

    await service.validateFirst(assessorB(), 1, 5001, RID);

    expect(clockCalls.count).toBe(1);
  });

  it('FR-5: A first end quality_assessed, B comments on a non-core field and finishes: returned, Assessed by A then B, not_qaed once, B comment visible', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });

    await service.comment(assessorB(), 1, 5001, say(NON_CORE, 'B remark'), RID);
    const summary = await service.finish(assessorB(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'returned',
      assessedBy: { id: 11, nickname: 'Bea' },
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'quality_assessed',
    });
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    const bComment = world.comments.find((c) => c.authorId === 11)!;
    expect(bComment.visibleToProgramAt).toEqual(OPEN);
  });
});

describe('FR-7: release with one assessment, called without the route guard', () => {
  it('an ASSESSOR with reviewer rows on the timeline is 403 AUTH_PERMISSION_DENIED, and nothing is written', async () => {
    const { world, service, add, seed } = setup(undefined, CLOSED);
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });
    const before = written(world);

    expect(
      await refusal(service.releaseSingle(assessorB(), 1, 5001, RID)),
    ).toMatchObject({
      status: 403,
      body: { code: 'AUTH_PERMISSION_DENIED' },
    });
    expect(written(world)).toBe(before);
    expect(world.audits).toEqual([]);
    expect(world.releases).toEqual([]);
  });
});
