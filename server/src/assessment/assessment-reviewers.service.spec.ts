// @akili-spec changes/round-one-shared-assessment
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  applicableFields,
  shapeCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { TimelineLoads } from '../admin-config/timelines/timeline-loads.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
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
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import type { ReviewerCaller } from './acting-role.js';
import { AssessmentService } from './assessment.service.js';
import type { WorklistStep } from './worklist.store.js';

// The reviewer rows and the shared round-1 review (spec
// changes/round-one-shared-assessment, T-3): FR-1 (a second reviewer writes after
// a sign-off; nobody withdraws another's comment), FR-2 (Finish is a sign-off, a
// second one is not refused, signing again moves the time), FR-3 (the last core
// green does not end it) and the data of FR-4 / FR-5 (design 7.10): every round-1
// write path upserts the writer's row in its own transaction. Expected values come
// from the scenarios of requirements.md and are written out. The clock is mutable
// so a later write is later.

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
// Three core fields; the fourth Assessed field is NOT core.
const CORE = ASSESSED.slice(0, 3) as [string, string, string];
const NON_CORE = ASSESSED[3]!;

// changes/round-one-finish-all-fields: the round-1 sign-off asks for every Assessed field the page
// DRAWS. This file is about the reviewer rows, not that rule, so its catalog makes the non-core
// Assessed fields optional: over the empty snapshot below they are empty and optional, the page
// drops them (rule 2), and the sign-off asks for the three core fields alone, as it did before.
// The rule over non-core fields is pinned in assessment-ends.service.spec.ts.
const reviewCatalog: typeof catalog = {
  ...catalog,
  fields: catalog.fields.map((field) =>
    ASSESSED.includes(field.key) && !CORE.includes(field.key)
      ? { ...field, requirement: 'optional' as const, requiredWhen: undefined }
      : field,
  ),
};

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
const userOf = (id: number, roleCode = 'ASSESSOR', nickname = `User${id}`) =>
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
const assessorB = () => userOf(11, 'ASSESSOR', 'Ben');
const adminAsAssessor = (): ReviewerCaller => ({
  ...userOf(99, 'ADMIN', 'Ada'),
  actingRole: 'ASSESSOR',
});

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
const DAY_9 = new Date('2026-11-13T10:00:00Z');
const DAY_11 = new Date('2026-11-15T10:00:00Z');
const CLOSED = new Date('2026-11-21T10:00:00Z');
/** Before step 1 opens (2026-11-12T09:00). */
const BEFORE_OPEN = new Date('2026-11-10T10:00:00Z');
const RID = 'req-1';

/** The load probe of a timeline that has no load: step 1 open with it reads the timeline on hold. */
const noLoad: TimelineLoads = { withLoad: () => Promise.resolve(new Set()) };

let nextId = 1;
function setup(start: Date = DAY_9, loads?: TimelineLoads) {
  const clock = { now: start };
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: STEPS,
  });
  for (const id of [10, 11]) {
    world.timelineUsers.push({
      timelineId: 1,
      userId: id,
      roleCode: 'ASSESSOR',
    });
  }
  world.users.push(
    { id: 10, nickname: 'Ana' },
    { id: 11, nickname: 'Ben' },
    { id: 99, nickname: 'Ada' },
  );
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
  const catalogs = {
    forYear: vi.fn(() => Promise.resolve(reviewCatalog)),
  } satisfies FieldCatalogSource;
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    loads ?? new InMemoryTimelineLoads(world),
    {
      get: () => Promise.resolve({ values: {} } as ResultSnapshotRecord),
    } as unknown as SnapshotStore,
    catalogs,
    new FakeFieldConfigEffective(world),
    {
      listSciencePrograms: () => Promise.resolve([]),
      listResultTypes: () => Promise.resolve([]),
    } as unknown as CatalogService,
    new AuthorizationService(),
    () => clock.now,
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
  );
  const add = (resultCode: number): FakeMembership => {
    const membership: FakeMembership = {
      id: nextId++,
      timelineId: 1,
      resultCode,
      title: `Title ${resultCode}`,
      programId: 1,
      resultTypeKey: 'policy_change',
    };
    world.memberships.push(membership);
    return membership;
  };
  /** A pending step-1 assessment (id 1) with the given green fields. */
  const seed = (membership: FakeMembership, green: string[] = []) => {
    world.assessments.push({
      id: 1,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
    });
    for (const fieldKey of green) {
      world.validations.push({ assessmentId: 1, fieldKey, validated: true });
    }
  };
  return { world, service, add, seed, clock };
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

const check = (fieldKeys: string[], validated = true) => ({
  validated,
  fieldKeys,
});

describe('design 7.10: every round-1 write path records its writer in the same transaction', () => {
  it('validate creates the row: first and last time are the write, no sign-off', async () => {
    const { world, service, add } = setup();
    add(5001);
    await service.validate(assessorA(), 1, 5001, check([CORE[0]]), RID);
    expect(world.reviewers).toEqual([
      {
        assessmentId: world.assessments[0]!.id,
        userId: 10,
        asAdmin: false,
        firstAt: DAY_9,
        lastAt: DAY_9,
        // Every write but a sign-off is a change (FR-4, amended 2026-12-09).
        lastChangeAt: DAY_9,
        signedAt: null,
      },
    ]);
  });

  it('unvalidate records the writer', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), [CORE[0]]);
    await service.validate(assessorA(), 1, 5001, check([CORE[0]], false), RID);
    expect(world.reviewers.map((r) => r.userId)).toEqual([10]);
  });

  it('check all and uncheck all record the writer', async () => {
    const { world, service, add } = setup();
    add(5001);
    await service.validate(
      assessorA(),
      1,
      5001,
      { validated: true, all: true },
      RID,
    );
    expect(world.reviewers.map((r) => r.userId)).toEqual([10]);
    await service.validate(
      assessorB(),
      1,
      5001,
      { validated: false, all: true },
      'req-2',
    );
    expect(world.reviewers.map((r) => r.userId)).toEqual([10, 11]);
  });

  it('a comment records the writer', async () => {
    const { world, service, add } = setup();
    add(5001);
    await service.comment(
      assessorA(),
      1,
      5001,
      { fieldKey: CORE[0], body: 'Please fix' },
      RID,
    );
    expect(world.reviewers.map((r) => r.userId)).toEqual([10]);
    expect(world.reviewers[0]!.signedAt).toBeNull();
  });

  it('a withdraw records the author', async () => {
    const { world, service, add, seed, clock } = setup();
    seed(add(5001));
    world.comments.push({
      id: 700,
      assessmentId: 1,
      authorId: 10,
      state: 'open',
      fieldKey: CORE[0],
      body: 'Mine',
      createdAt: DAY_9,
      valueCopy: { value: 'v' },
    });
    clock.now = DAY_11;
    await service.withdraw(assessorA(), 700, RID);
    expect(world.reviewers).toEqual([
      {
        assessmentId: 1,
        userId: 10,
        asAdmin: false,
        firstAt: DAY_11,
        lastAt: DAY_11,
        lastChangeAt: DAY_11,
        signedAt: null,
      },
    ]);
  });

  it('a sign-off records the writer with signed_at', async () => {
    const { world, service, add } = setup();
    add(5001);
    await service.comment(
      assessorA(),
      1,
      5001,
      { fieldKey: CORE[0], body: 'x' },
      'req-c',
    );
    await service.comment(
      assessorA(),
      1,
      5001,
      { fieldKey: CORE[1], body: 'y' },
      'req-d',
    );
    await service.comment(
      assessorA(),
      1,
      5001,
      { fieldKey: CORE[2], body: 'z' },
      'req-e',
    );
    await service.finish(assessorA(), 1, 5001, RID);
    expect(world.reviewers).toMatchObject([{ userId: 10, signedAt: DAY_9 }]);
  });

  it('a write that changes nothing records nobody', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), [CORE[0]]);
    await service.validate(assessorA(), 1, 5001, check([CORE[0]]), RID);
    expect(world.reviewers).toEqual([]);
  });

  it('a refused write records nobody: the sign-off with a grey uncommented core field (409 ASSESSMENT_FIELDS_UNREVIEWED)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), [CORE[0]]);
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, RID)),
    ).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_FIELDS_UNREVIEWED' },
    });
    expect(world.reviewers).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('an Admin acting as Assessor is stored as_admin', async () => {
    const { world, service, add } = setup(CLOSED);
    add(5001);
    await service.validate(adminAsAssessor(), 1, 5001, check([CORE[0]]), RID);
    expect(world.reviewers).toMatchObject([{ userId: 99, asAdmin: true }]);
  });

  it('the same writer twice is one row: first_at stays, last_at moves, signed_at is kept by a plain write', async () => {
    const { world, service, add, seed, clock } = setup();
    seed(add(5001), [CORE[0], CORE[1], CORE[2]]);
    await service.finish(assessorA(), 1, 5001, 'req-f');
    clock.now = DAY_11;
    await service.validate(assessorA(), 1, 5001, check([NON_CORE]), 'req-v');
    expect(world.reviewers).toEqual([
      {
        assessmentId: 1,
        userId: 10,
        asAdmin: false,
        firstAt: DAY_9,
        lastAt: DAY_11,
        // The sign-off on day 9 did not set it; the plain write on day 11 did.
        lastChangeAt: DAY_11,
        signedAt: DAY_9,
      },
    ]);
  });
});

describe('FR-2: Finish in round 1 is a sign-off', () => {
  it('A signs off: stored with the time, the result stays pending, no release, no end, no visibility', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), [CORE[0], CORE[1], CORE[2]]);
    world.comments.push({
      id: 700,
      assessmentId: 1,
      authorId: 11,
      state: 'open',
      fieldKey: NON_CORE,
    });

    const summary = await service.finish(assessorA(), 1, 5001, RID);

    expect(summary.status).toBe('pending');
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.assessments[0]!.finishedBy ?? null).toBeNull();
    expect(world.releases).toEqual([]);
    expect(world.comments[0]!.visibleToProgramAt ?? null).toBeNull();
    expect(world.reviewers).toMatchObject([{ userId: 10, signedAt: DAY_9 }]);
    expect(world.audits.map((a) => a.action)).toEqual(['signoff']);
  });

  it('refuses the sign-off while a core field is grey with no comment: 409 ASSESSMENT_FIELDS_UNREVIEWED naming the fields', async () => {
    const { world, service, add } = setup();
    add(5001);
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, RID)),
    ).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_FIELDS_UNREVIEWED', fields: [...CORE] },
    });
    expect(world.reviewers).toEqual([]);
  });

  it('Two sign-offs: B finishes after A and both are stored; no 409 ASSESSMENT_FINISHED', async () => {
    const { world, service, add, seed, clock } = setup();
    seed(add(5001), [CORE[0], CORE[1], CORE[2]]);
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_11;
    const second = await service.finish(assessorB(), 1, 5001, 'req-b');

    expect(second.status).toBe('pending');
    expect(world.reviewers).toMatchObject([
      { userId: 10, signedAt: DAY_9 },
      { userId: 11, signedAt: DAY_11 },
    ]);
    expect(world.releases).toEqual([]);
  });

  it('Signing off again: A wrote later and finishes again: the time moves and A is one row', async () => {
    const { world, service, add, seed, clock } = setup();
    seed(add(5001), [CORE[0], CORE[1], CORE[2]]);
    await service.finish(assessorA(), 1, 5001, 'req-a1');
    clock.now = DAY_11;
    await service.validate(assessorA(), 1, 5001, check([NON_CORE]), 'req-v');
    await service.finish(assessorA(), 1, 5001, 'req-a2');

    expect(world.reviewers).toMatchObject([
      { userId: 10, firstAt: DAY_9, lastAt: DAY_11, signedAt: DAY_11 },
    ]);
    expect(world.audits.map((a) => a.action)).toEqual([
      'signoff',
      'validate',
      'signoff',
    ]);
  });
});

describe('FR-2, FR-3 (design 7.1): an Admin acting as Assessor signs off in every step-1 state but closed', () => {
  // Every core field green and one open non-core comment: the result a round-1 end would
  // send back (OQ-2), so an end shows as a release row and a comment made visible. The
  // Admin writes whatever the state of step 1 (acts-as-reviewer R2), so only the state
  // decides between the sign-off and the end.
  const endable = (start: Date, loads?: TimelineLoads) => {
    const ctx = setup(start, loads);
    ctx.seed(ctx.add(5001), [...CORE]);
    ctx.world.comments.push({
      id: 700,
      assessmentId: 1,
      authorId: 11,
      state: 'open',
      fieldKey: NON_CORE,
    });
    return ctx;
  };

  it('the timeline is on hold during step 1: a sign-off, the result stays pending, no release, no comment visible', async () => {
    const { world, service } = endable(DAY_9, noLoad);
    // The state is a hold, not step 1 in progress: the plain Assessor is refused there.
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, 'req-a')),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });

    const summary = await service.finish(adminAsAssessor(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 99, nickname: 'Ada', admin: true }],
      finishedAt: null,
    });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.assessments[0]!.finishedBy ?? null).toBeNull();
    expect(world.releases).toEqual([]);
    expect(world.comments[0]!.visibleToProgramAt ?? null).toBeNull();
    expect(world.audits.map((a) => a.action)).toEqual(['signoff']);
    expect(world.reviewers).toMatchObject([
      { userId: 99, asAdmin: true, signedAt: DAY_9 },
    ]);
  });

  it('step 1 is upcoming on a loaded batch: a sign-off, the result stays pending, no release, no comment visible', async () => {
    const { world, service } = endable(BEFORE_OPEN);
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, 'req-a')),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });

    const summary = await service.finish(adminAsAssessor(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 99, nickname: 'Ada', admin: true }],
      finishedAt: null,
    });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.assessments[0]!.finishedBy ?? null).toBeNull();
    expect(world.releases).toEqual([]);
    expect(world.comments[0]!.visibleToProgramAt ?? null).toBeNull();
    expect(world.audits.map((a) => a.action)).toEqual(['signoff']);
    expect(world.reviewers).toMatchObject([
      { userId: 99, asAdmin: true, signedAt: BEFORE_OPEN },
    ]);
  });

  it('step 1 is closed: the Admin finish still ends the result (the end T-7 rewrites), with its release and the comment visible', async () => {
    const { world, service } = endable(CLOSED);

    const summary = await service.finish(adminAsAssessor(), 1, 5001, RID);

    expect(summary.status).toBe('returned');
    expect(world.assessments[0]!.status).toBe('returned');
    expect(world.releases).toHaveLength(1);
    expect(world.comments[0]!.visibleToProgramAt ?? null).not.toBeNull();
    expect(world.audits.map((a) => a.action)).toEqual(['end_returned']);
  });
});

describe('FR-1: shared review during step 1', () => {
  it('B comments after A signed off: saved with B as author, R stays open', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), [CORE[0], CORE[1], CORE[2]]);
    await service.finish(assessorA(), 1, 5001, 'req-a');

    const comment = await service.comment(
      assessorB(),
      1,
      5001,
      { fieldKey: NON_CORE, body: 'A remark after the sign-off' },
      'req-c',
    );

    expect(comment.author).toEqual({ id: 11, nickname: 'Ben' });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.reviewers.map((r) => r.userId)).toEqual([10, 11]);
  });

  it('B comments after A signed off, once step 1 closed: refused with ASSESSMENT_STEP_CLOSED', async () => {
    const { world, service, add, seed, clock } = setup();
    seed(add(5001), [CORE[0], CORE[1], CORE[2]]);
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = CLOSED; // step 1 closes

    expect(
      await refusal(
        service.comment(
          assessorB(),
          1,
          5001,
          { fieldKey: NON_CORE, body: 'Too late' },
          'req-c',
        ),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.comments).toEqual([]);
    expect(world.reviewers.map((r) => r.userId)).toEqual([10]);
  });

  it("B cannot withdraw A's comment: refused as not the author, A's comment is unchanged, B is not recorded", async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001));
    world.comments.push({
      id: 700,
      assessmentId: 1,
      authorId: 10,
      state: 'open',
      fieldKey: CORE[0],
      body: 'A wrote this',
      createdAt: DAY_9,
      valueCopy: { value: 'v' },
    });

    expect(
      await refusal(service.withdraw(assessorB(), 700, RID)),
    ).toMatchObject({
      status: 403,
      body: { code: 'ASSESSMENT_NOT_COMMENT_AUTHOR' },
    });
    expect(world.comments[0]).toMatchObject({ id: 700, state: 'open' });
    expect(world.reviewers).toEqual([]);
  });
});

// T-4 (FR-4, FR-5, design 6 and 7.10): what the view serves from those rows.
describe('"Assessed by", sign-offs and "changed later by" in the view (T-4)', () => {
  const DAY_12 = new Date('2026-11-16T10:00:00Z');
  const A = { id: 10, nickname: 'Ana' };
  const B = { id: 11, nickname: 'Ben' };

  /** A pending round-1 assessment with every core field green, so a Finish signs off. */
  function signedReady() {
    const ctx = setup();
    ctx.seed(ctx.add(5001), [...CORE]);
    return ctx;
  }
  const viewOf = async (
    service: AssessmentService,
    caller: ReviewerCaller | AuthenticatedUser,
  ) => (await service.open(caller as ReviewerCaller, 1, 5001)).assessment!;

  it("B changes after A's sign-off: the view says A finished and B changed it later (FR-4)", async () => {
    const { service, clock } = signedReady();
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_11;
    await service.validate(assessorB(), 1, 5001, check([NON_CORE]), 'req-b');

    const view = await viewOf(service, assessorB());
    expect(view.assessedBy).toEqual([A, B]);
    expect(view.signoffs).toEqual([
      {
        ...A,
        signedAt: DAY_9.toISOString(),
        changedLaterBy: [B],
      },
    ]);
  });

  it('a write by A after A\'s own sign-off does not add "changed later by A"', async () => {
    const { service, clock } = signedReady();
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_11;
    await service.validate(assessorA(), 1, 5001, check([NON_CORE]), 'req-a2');

    const view = await viewOf(service, assessorA());
    expect(view.signoffs).toEqual([
      { ...A, signedAt: DAY_9.toISOString(), changedLaterBy: [] },
    ]);
  });

  it("a bare sign-off by B after A's sign-off does not add B, while B's later validation does", async () => {
    const { world, service, clock } = signedReady();
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_11;
    await service.finish(assessorB(), 1, 5001, 'req-b');

    // B only signed: last_at moved, last_change_at did not (it is NULL).
    const rowB = world.reviewers.find((r) => r.userId === 11)!;
    expect(rowB.lastAt).toEqual(DAY_11);
    expect(rowB.lastChangeAt).toBeNull();
    const bare = await viewOf(service, assessorB());
    expect(bare.signoffs).toEqual([
      { ...A, signedAt: DAY_9.toISOString(), changedLaterBy: [] },
      { ...B, signedAt: DAY_11.toISOString(), changedLaterBy: [] },
    ]);

    clock.now = DAY_12;
    await service.validate(assessorB(), 1, 5001, check([NON_CORE]), 'req-b2');
    const after = await viewOf(service, assessorB());
    expect(after.signoffs).toEqual([
      { ...A, signedAt: DAY_9.toISOString(), changedLaterBy: [B] },
      // B's own validation is after B's sign-off too, but a signer never lists itself.
      { ...B, signedAt: DAY_11.toISOString(), changedLaterBy: [] },
    ]);
  });

  it("B comments after A signed off: last_change_at is after A's signed_at and B is listed (FR-4)", async () => {
    const { world, service, clock } = signedReady();
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_11;
    await service.comment(
      assessorB(),
      1,
      5001,
      { fieldKey: NON_CORE, body: 'Later remark' },
      'req-c',
    );

    const rowA = world.reviewers.find((r) => r.userId === 10)!;
    const rowB = world.reviewers.find((r) => r.userId === 11)!;
    expect(rowB.lastChangeAt!.getTime()).toBeGreaterThan(
      rowA.signedAt!.getTime(),
    );
    const view = await viewOf(service, assessorA());
    expect(view.signoffs![0]!.changedLaterBy).toEqual([B]);
  });

  it('a withdraw is a change too', async () => {
    const { world, service, clock } = signedReady();
    world.comments.push({
      id: 700,
      assessmentId: 1,
      authorId: 11,
      state: 'open',
      fieldKey: NON_CORE,
      body: 'Ben wrote this',
      createdAt: BEFORE_OPEN,
      valueCopy: { value: 'v' },
    });
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_11;
    await service.withdraw(assessorB(), 700, 'req-w');
    const view = await viewOf(service, assessorA());
    expect(view.signoffs![0]!.changedLaterBy).toEqual([B]);
  });

  it('nobody signed off: no sign-off is listed, but the writers are (FR-4, FR-5)', async () => {
    const { service, clock } = signedReady();
    clock.now = DAY_11;
    await service.validate(assessorB(), 1, 5001, check([NON_CORE]), 'req-b');
    const view = await viewOf(service, assessorB());
    expect(view.signoffs).toEqual([]);
    expect(view.assessedBy).toEqual([B]);
  });

  it('signing again moves the sign-off time and A stays one entry (FR-2)', async () => {
    const { service, clock } = signedReady();
    await service.finish(assessorA(), 1, 5001, 'req-a1');
    clock.now = DAY_12;
    await service.finish(assessorA(), 1, 5001, 'req-a2');
    const view = await viewOf(service, assessorA());
    expect(view.assessedBy).toEqual([A]);
    expect(view.signoffs).toEqual([
      { ...A, signedAt: DAY_12.toISOString(), changedLaterBy: [] },
    ]);
  });

  it('lists the reviewers in order of first action, not of the last or of the sign-off (FR-5)', async () => {
    const { service, clock } = signedReady();
    // B acts first, A second and signs off, B signs off later.
    await service.validate(assessorB(), 1, 5001, check([NON_CORE]), 'req-b1');
    clock.now = DAY_11;
    await service.finish(assessorA(), 1, 5001, 'req-a');
    clock.now = DAY_12;
    await service.finish(assessorB(), 1, 5001, 'req-b2');
    const view = await viewOf(service, assessorA());
    expect(view.assessedBy).toEqual([B, A]);
    // Sign-offs are listed oldest first.
    expect(view.signoffs!.map((x) => x.id)).toEqual([10, 11]);
  });

  it('an Admin acting as a reviewer is listed as Admin', async () => {
    const { service } = signedReady();
    await service.validate(
      adminAsAssessor(),
      1,
      5001,
      check([NON_CORE]),
      'req-x',
    );
    const view = await viewOf(service, adminAsAssessor());
    expect(view.assessedBy).toEqual([{ id: 99, nickname: 'Ada', admin: true }]);
  });

  it('the sign-off answer carries the same lists, and the header reads Assessed (FR-2)', async () => {
    const { service, clock } = signedReady();
    clock.now = DAY_11;
    const answer = await service.finish(assessorA(), 1, 5001, 'req-a');
    expect(answer.assessedBy).toEqual([A]);
    expect(answer.signoffs).toEqual([
      { ...A, signedAt: DAY_11.toISOString(), changedLaterBy: [] },
    ]);
    const open = await service.open(assessorA(), 1, 5001);
    // Assessed after a sign-off, with the assessment still pending (FR-2).
    expect(open.header.status).toBe('assessed');
    expect(open.assessment!.status).toBe('pending');
  });
});
