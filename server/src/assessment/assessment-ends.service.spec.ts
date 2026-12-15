// @akili-spec assessment/step-1-assessment
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  applicableFields,
  shapeCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import type { ReviewerCaller } from './acting-role.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  noReleaseDispatch,
  InMemoryAssessmentWriteStore,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  type FakeComment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { AssessmentCoreUncommentedError } from './assessment.errors.js';
import { AssessmentService } from './assessment.service.js';
import type { AuditEventWrite } from './assessment.store.js';
import type { ReleaseDispatcher } from './release.service.js';
import {
  DrizzleAssessmentUnitOfWork,
  type AssessmentUnitOfWork,
} from './assessment.unit-of-work.js';
import type { WorklistStep } from './worklist.store.js';

// Only the deadlock test below uses it: the REAL unit of work (with its
// deadlock retry) runs over a fake database whose transaction hands the work
// the in-memory write store, so the store the real class builds from `tx` is
// the fake one. Nothing else in this file touches `DrizzleAssessmentWriteStore`.
vi.mock('./assessment.store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./assessment.store.js')>()),
  DrizzleAssessmentWriteStore: class {
    constructor(tx: { store: object }) {
      return tx.store;
    }
  },
}));

// The ends of an assessment over the fake unit of work (T-11; FR-12 is in its
// own spec). Round 1 no longer ends by itself (spec changes/round-one-shared-assessment,
// FR-2, FR-3, DD-11): a validation never ends it and Finish is a per-reviewer
// sign-off, so the round-1 ends below are the sign-off and the Admin finish after
// the step-1 close; the lock after an end (FR-16) and the audit of an end (FR-21)
// are pinned over an assessment seeded as ended. Expected values come from the
// scenarios of requirements.md and are written out. The fake has NO row lock:
// every concurrent writer reads `pending`, so only the conditional end UPDATE
// can decide who ends the assessment, which is what the race tests exercise.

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

const itemsWith = (core: readonly string[]): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: ASSESSED.includes(fieldKey)
      ? 'assessed'
      : VIEW_ONLY.includes(fieldKey)
        ? 'view_only'
        : 'hidden',
    isCore: core.includes(fieldKey),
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
const admin = () => userOf(99, 'ADMIN', 'Ada');
/** A QA Admin acting as the Assessor role (writes whatever the state of step 1). */
const adminAsAssessor = (): ReviewerCaller => ({
  ...admin(),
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
  {
    position: 3,
    name: 'Step 3',
    audience: 'lead_assessors',
    opensAt: minute('2027-02-01T00:00'),
    closesAt: minute('2027-02-28T23:59'),
  },
];
const OPEN = new Date('2026-11-13T10:00:00Z');
/** After step 1 closed (2026-11-20T17:30). */
const CLOSED = new Date('2026-11-21T10:00:00Z');

let nextId = 1;
function setup(
  now: Date = OPEN,
  core: readonly string[] = CORE,
  clockCalls: { count: number } = { count: 0 },
  unitOfWorkOver: (world: InMemoryAssessmentWorld) => AssessmentUnitOfWork = (
    world,
  ) => new InMemoryAssessmentUnitOfWork(world),
  dispatcher: ReleaseDispatcher = noReleaseDispatch,
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: STEPS,
  });
  for (const id of [10, 11, 12, 13, 14]) {
    world.timelineUsers.push({
      timelineId: 1,
      userId: id,
      roleCode: 'ASSESSOR',
    });
  }
  world.users.push(
    { id: 10, nickname: 'Ana' },
    { id: 11, nickname: 'User11' },
    { id: 99, nickname: 'Ada' },
  );
  world.fieldConfigItems['policy_change'] = itemsWith(core);
  world.versionItems[1] = { policy_change: itemsWith(core) };
  const catalogs = {
    forYear: vi.fn(() => Promise.resolve(catalog)),
  } satisfies FieldCatalogSource;
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    // A comment copies the field value from the snapshot; every field of this one is empty.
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
    () => {
      clockCalls.count += 1;
      return now;
    },
    unitOfWorkOver(world),
    dispatcher,
  );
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
      ...extra,
    };
    world.memberships.push(membership);
    return membership;
  };
  /** A pending assessment (id 1) with the given green fields and comments. */
  const seed = (
    membership: FakeMembership,
    held: { green?: string[]; comments?: Array<Partial<FakeComment>> } = {},
  ) => {
    world.assessments.push({
      id: 1,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
    });
    for (const fieldKey of held.green ?? []) {
      world.validations.push({ assessmentId: 1, fieldKey, validated: true });
    }
    for (const [index, comment] of (held.comments ?? []).entries()) {
      world.comments.push({
        id: 100 + index,
        assessmentId: 1,
        authorId: 11,
        state: 'open',
        ...comment,
      });
    }
  };
  return { world, service, add, seed, clockCalls };
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
}
async function refusal(promise: Promise<unknown>) {
  const http = (await failure(promise)) as {
    getStatus?: () => number;
    getResponse?: () => unknown;
  };
  return { status: http.getStatus?.(), body: http.getResponse?.() };
}

const check = (fieldKeys: string[], validated = true) => ({
  validated,
  fieldKeys,
});
const RID = 'req-1';
const byNumber = (x: number | null, y: number | null) => (x ?? 0) - (y ?? 0);
const END_ACTIONS = ['end_quality_assessed', 'end_returned'];
const endAudits = (world: InMemoryAssessmentWorld) =>
  world.audits.filter((a) => END_ACTIONS.includes(a.action));

describe('FR-14: automatic Quality Assessed (OQ-2)', () => {
  it('round 1: the last core going green does not end a result that carries a non-core comment, and Finish then only signs off', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[0], CORE[1]],
      comments: [{ fieldKey: NON_CORE, body: 'A non-core remark' }],
    });
    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[2]]),
      RID,
    );
    expect(summary.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
    const finished = await service.finish(assessorA(), 1, 5001, RID);
    expect(finished.status).toBe('pending');
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
  });

  it('FR-3: the last core goes green in round 1: the result does not end, queues no release, and the writer is recorded', async () => {
    const { world, service, add, seed } = setup();
    const membership = add(5001, { resultId: 777, phaseYear: 2026 });
    seed(membership, { green: [CORE[0], CORE[1]] });

    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[2]]),
      RID,
    );

    // The answer lists the writer ("Assessed by", design 6) and no sign-off yet.
    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 10, nickname: 'Ana' }],
      signoffs: [],
      finishedAt: null,
    });
    expect(world.assessments[0]).toMatchObject({ status: 'pending' });
    expect(world.assessments[0]!.finishedBy ?? null).toBeNull();
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
    expect(world.audits.map((a) => a.action)).toEqual(['validate']);
    expect(world.reviewers).toEqual([
      {
        assessmentId: 1,
        userId: 10,
        asAdmin: false,
        firstAt: OPEN,
        lastAt: OPEN,
        lastChangeAt: OPEN,
        signedAt: null,
      },
    ]);
  });

  it('does not end while one core field is still grey, even when every other Assessed field is green', async () => {
    const { world, service, add } = setup();
    add(5001);
    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[0], CORE[1], ASSESSED[4]!, ASSESSED[5]!]),
      RID,
    );
    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 10, nickname: 'Ana' }],
      finishedAt: null,
    });
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
  });

  it('check all does not end it in round 1 either, even with the core fields among the fields it sets green', async () => {
    const { world, service, add } = setup();
    add(5001);
    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      { validated: true, all: true },
      RID,
    );
    expect(summary.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(world.reviewers.map((r) => r.userId)).toEqual([10]);
  });

  it('greying a field never ends it', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [...CORE] });
    // An assessment with every core green but still pending cannot exist; this pins that a grey write does not end it either.
    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[0]], false),
      RID,
    );
    expect(summary.status).toBe('pending');
    expect(world.releases).toEqual([]);
  });

  it('an assessment with no core field never ends by itself: every Assessed field green stays pending', async () => {
    const { world, service, add } = setup(OPEN, []);
    add(5001);
    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      { validated: true, all: true },
      RID,
    );
    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 10, nickname: 'Ana' }],
    });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
  });

  it('a write that changes nothing does not run the end check or write an end', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[0]] });
    await service.validate(assessorA(), 1, 5001, check([CORE[0]]), RID);
    expect(world.writeLog).not.toContain('endAssessment');
  });

  it('runs 12 statements for a round-1 validation that completes the core (4 reads, 8 in the transaction: the writer row is one, the reviewers read another)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[0], CORE[1]] });
    world.resetStatements();
    await service.validate(assessorA(), 1, 5001, check([CORE[2]]), RID);
    expect(world.statements).toBe(12);
  });

  it('writes the round-1 validation in the lock order: the timeline, the assessment row, the rows under it, then the writer', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[0], CORE[1]] });
    await service.validate(assessorA(), 1, 5001, check([CORE[2]]), RID);
    expect(world.writeLog).toEqual([
      'lockTimelineShared',
      'lockAssessment',
      'findValidations',
      'upsertValidations',
      'insertAudit',
      'upsertReviewer',
    ]);
  });

  it('rolls the whole write back when the writer row cannot be stored: no validation, no audit, no reviewer (same transaction)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[0], CORE[1]] });
    const failing = vi
      .spyOn(InMemoryAssessmentWriteStore.prototype, 'upsertReviewer')
      .mockRejectedValueOnce(new Error('boom'));
    try {
      await failure(
        service.validate(assessorA(), 1, 5001, check([CORE[2]]), RID),
      );
    } finally {
      failing.mockRestore();
    }
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.validations.map((v) => v.fieldKey).sort()).toEqual(
      [CORE[0], CORE[1]].sort(),
    );
    expect(world.audits).toEqual([]);
    expect(world.reviewers).toEqual([]);
  });

  it('two assessors setting the last core green at once: both are answered, nothing ends, and each write that changed something is recorded', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[0], CORE[1]] });
    world.holdLockUntil = 2;

    const results = await Promise.allSettled([
      service.validate(userOf(10), 1, 5001, check([CORE[2]]), 'req-a'),
      service.validate(userOf(11), 1, 5001, check([CORE[2]]), 'req-b'),
    ]);

    // No 409 ASSESSMENT_FINISHED for the second: the first does not end the result (FR-3).
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
    expect(world.assessments[0]!.status).toBe('pending');
    // No duplicate validation row: the two seeded fields and the last core once.
    expect(world.validations.map((v) => v.fieldKey).sort()).toEqual(
      [...CORE].sort(),
    );
    expect(world.validations).toHaveLength(3);
    // A reviewer row for each write that changed something, and only for those.
    const validates = world.audits.filter((a) => a.action === 'validate');
    expect(validates.length).toBeGreaterThanOrEqual(1);
    expect(world.reviewers.map((r) => r.userId).sort(byNumber)).toEqual(
      validates.map((a) => a.actorId).sort(byNumber),
    );
  });
});

describe('FR-2: Finish with no core field is a sign-off', () => {
  it('stores the sign-off, leaves the result pending, and queues no release', async () => {
    const { world, service, add } = setup(OPEN, []);
    add(5001);
    const summary = await service.finish(assessorA(), 1, 5001, RID);
    // FR-2, FR-4 (design 6): the answer lists the reviewers and the sign-off, with nobody changing it later.
    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 10, nickname: 'Ana' }],
      signoffs: [
        {
          id: 10,
          nickname: 'Ana',
          signedAt: OPEN.toISOString(),
          changedLaterBy: [],
        },
      ],
      finishedAt: null,
    });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(world.audits.map((a) => a.action)).toEqual(['signoff']);
    expect(world.reviewers).toEqual([
      {
        assessmentId: world.assessments[0]!.id,
        userId: 10,
        asAdmin: false,
        firstAt: OPEN,
        lastAt: OPEN,
        // A sign-off alone is not a change (FR-4, amended 2026-12-09).
        lastChangeAt: null,
        signedAt: OPEN,
      },
    ]);
  });
});

describe('FR-15: Finish assessment, Returned to program (OQ-9)', () => {
  it('FR-2: a grey and commented core field signs off: stays pending, queues no release, makes no comment visible', async () => {
    const { world, service, add, seed } = setup();
    const membership = add(5001, { resultId: 888, phaseYear: 2026 });
    seed(membership, {
      green: [CORE[1], CORE[2]],
      comments: [
        { fieldKey: CORE[0], body: 'The title is vague' },
        { fieldKey: NON_CORE, body: 'A non-core remark' },
        { fieldKey: NON_CORE, body: 'Withdrawn', state: 'withdrawn' },
      ],
    });
    // Until then the status was pending.
    expect(world.assessments[0]!.status).toBe('pending');

    const summary = await service.finish(assessorA(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: [{ id: 10, nickname: 'Ana' }],
      signoffs: [{ id: 10, signedAt: OPEN.toISOString(), changedLaterBy: [] }],
      finishedAt: null,
    });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.assessments[0]!.finishedBy ?? null).toBeNull();
    expect(world.assessments[0]!.finishedAt ?? null).toBeNull();
    expect(world.releases).toEqual([]);
    expect(world.comments.map((c) => c.visibleToProgramAt ?? null)).toEqual([
      null,
      null,
      null,
    ]);
    expect(world.audits).toEqual([
      {
        assessmentId: 1,
        actorId: 10,
        action: 'signoff',
        fieldKeys: null,
        commentId: null,
        requestId: RID,
        at: OPEN,
      },
    ]);
    expect(world.reviewers).toMatchObject([
      { assessmentId: 1, userId: 10, signedAt: OPEN },
    ]);
    expect(summary.validations.map((v) => v.fieldKey).sort()).toEqual(
      [CORE[1], CORE[2]].sort(),
    );
  });

  it('refuses 409 ASSESSMENT_CORE_UNCOMMENTED naming the grey core fields with no comment, and stores nothing', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[2]],
      comments: [{ fieldKey: CORE[0], body: 'Commented' }],
    });

    const error = await failure(service.finish(assessorA(), 1, 5001, RID));

    expect(error).toBeInstanceOf(AssessmentCoreUncommentedError);
    expect((error as AssessmentCoreUncommentedError).fields).toEqual([CORE[1]]);
    expect(
      (error as AssessmentCoreUncommentedError).getResponse(),
    ).toMatchObject({ code: 'ASSESSMENT_CORE_UNCOMMENTED' });
    expect((error as AssessmentCoreUncommentedError).getStatus()).toBe(409);
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
    expect(world.comments[0]!.visibleToProgramAt ?? null).toBeNull();
  });

  it('a withdrawn comment does not count: the field is named again', async () => {
    const { service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[1], CORE[2]],
      comments: [{ fieldKey: CORE[0], state: 'withdrawn' }],
    });
    const error = await failure(service.finish(assessorA(), 1, 5001, RID));
    expect((error as AssessmentCoreUncommentedError).fields).toEqual([CORE[0]]);
  });

  it('names every uncommented grey core field, in the order of the configuration', async () => {
    const { service, add } = setup();
    add(5001);
    const error = await failure(service.finish(assessorA(), 1, 5001, RID));
    expect((error as AssessmentCoreUncommentedError).fields).toEqual([...CORE]);
  });

  it('a Finish refused for its core fields leaves no assessment row behind when none existed', async () => {
    const { world, service, add } = setup();
    add(5001);
    await failure(service.finish(assessorA(), 1, 5001, RID));
    expect(world.assessments).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('runs 12 statements for a sign-off (4 reads, 8 in the transaction: the reviewers read answers with them)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[1], CORE[2]],
      comments: [{ fieldKey: CORE[0] }],
    });
    world.resetStatements();
    await service.finish(assessorA(), 1, 5001, RID);
    expect(world.statements).toBe(12);
  });

  it('takes the locks in the order of design 5 and writes the sign-off under them', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[1], CORE[2]],
      comments: [{ fieldKey: CORE[0] }],
    });
    await service.finish(assessorA(), 1, 5001, RID);
    expect(world.writeLog).toEqual([
      'lockTimelineShared',
      'lockAssessment',
      'findValidations',
      'findCommentedFieldKeys',
      'upsertReviewer',
      'insertAudit',
    ]);
  });

  it('reads the clock once per request', async () => {
    const calls = { count: 0 };
    const { service, add } = setup(OPEN, [], calls);
    add(5001);
    await service.finish(assessorA(), 1, 5001, RID);
    expect(calls.count).toBe(1);
  });
});

describe('FR-16: locked after the end, and who may finish', () => {
  it('409 ASSESSMENT_FINISHED on a finish after the end, and nothing more is written', async () => {
    const { world, service, add, seed } = setup(OPEN, []);
    seed(add(5001));
    // The result ended (the step-1 close or an Admin end): a sign-off no longer applies.
    Object.assign(world.assessments[0]!, {
      status: 'returned',
      finishedBy: 10,
      finishedAt: OPEN,
    });

    expect(
      await refusal(service.finish(userOf(11), 1, 5001, 'req-2')),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
    expect(world.releases).toEqual([]);
    expect(world.audits).toEqual([]);
    expect(world.reviewers).toEqual([]);
    expect(world.writeLog).toEqual([]);
  });

  it('409 ASSESSMENT_FINISHED on a finish of a membership that already ended', async () => {
    const { service, add, seed } = setup(OPEN, []);
    seed(add(5001, { ended: true, endReason: 'released_qaed' }));
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, RID)),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
  });

  it('409 ASSESSMENT_FINISHED when the membership ended after the first read but before the lock', async () => {
    const { world, service, add, seed } = setup(OPEN, []);
    const membership = add(5001);
    seed(membership);
    world.beforeLockAssessment = () => {
      membership.ended = true;
    };
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, RID)),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
  });

  it('409 ASSESSMENT_STEP_CLOSED when the step is not open, whatever the state', async () => {
    const { world, service, add } = setup(new Date('2026-11-21T10:00:00Z'), []);
    add(5001);
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, RID)),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.assessments).toEqual([]);
  });

  it('403 ASSESSMENT_READ_ONLY for an ADMIN with no reviewer row', async () => {
    const { world, service, add } = setup(OPEN, []);
    add(5001);
    expect(await refusal(service.finish(admin(), 1, 5001, RID))).toMatchObject({
      status: 403,
      body: { code: 'ASSESSMENT_READ_ONLY' },
    });
    expect(world.assessments).toEqual([]);
  });

  it('the same 404 for a result that does not exist and one outside the caller scope', async () => {
    const { service, add } = setup(OPEN, []);
    add(5001, { programId: 2 });
    const missing = await refusal(service.finish(assessorA(), 1, 9999, RID));
    const outside = await refusal(service.finish(assessorA(), 1, 5001, RID));
    expect(missing).toMatchObject({
      status: 404,
      body: { code: 'ASSESSMENT_NOT_FOUND' },
    });
    expect(outside).toEqual(missing);
  });

  it('a step moved to another position by a timeline edit between the read and the lock refuses with ASSESSMENT_STEP_CLOSED', async () => {
    const { world, service, add } = setup(OPEN, []);
    add(5001);
    world.beforeLockTimeline = () => {
      world.timelines[0]!.steps = [
        { ...STEPS[1]!, position: 1, opensAt: STEPS[1]!.opensAt },
        { ...STEPS[0]!, position: 2 },
        STEPS[2]!,
      ];
    };
    expect(
      await refusal(service.finish(assessorA(), 1, 5001, RID)),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.assessments).toEqual([]);
    expect(world.releases).toEqual([]);
  });
});

describe('FR-1, FR-2: several assessors share one result in round 1', () => {
  const finishers = () => [10, 11, 12, 13, 14].map((id) => userOf(id));

  it('five concurrent sign-offs: all five are stored, nobody gets 409, nothing ends and no release is queued', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[1], CORE[2]],
      comments: [{ fieldKey: CORE[0], body: 'Please fix the title' }],
    });
    // Every transaction reaches the row lock before any of them continues.
    world.holdLockUntil = 5;

    const results = await Promise.allSettled(
      finishers().map((user) =>
        service.finish(user, 1, 5001, `req-${user.id}`),
      ),
    );

    // The sign-offs really interleaved: all five locks were taken.
    expect(world.writeLog.filter((w) => w === 'lockAssessment')).toHaveLength(
      5,
    );
    expect(results.map((r) => r.status)).toEqual(Array(5).fill('fulfilled'));
    // The database was never asked to end it.
    expect(world.endUpdatesMatched).toBe(0);
    expect(world.writeLog).not.toContain('endAssessment');
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.reviewers.map((r) => r.userId).sort(byNumber)).toEqual([
      10, 11, 12, 13, 14,
    ]);
    expect(
      world.reviewers.every((r) => r.signedAt?.getTime() === OPEN.getTime()),
    ).toBe(true);
    expect(world.audits.map((a) => a.action)).toEqual(Array(5).fill('signoff'));
  });

  it('five concurrent sign-offs of an assessment with no core field: still five sign-offs and no end', async () => {
    const { world, service, add, seed } = setup(OPEN, []);
    seed(add(5001));
    world.holdLockUntil = 5;
    const results = await Promise.allSettled(
      finishers().map((user) =>
        service.finish(user, 1, 5001, `req-${user.id}`),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(5).fill('fulfilled'));
    expect(world.reviewers).toHaveLength(5);
    expect(world.releases).toEqual([]);
    expect(endAudits(world)).toEqual([]);
  });

  it('a validation and a comment are accepted after another reviewer signed off (FR-1)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[1], CORE[2]],
      comments: [{ fieldKey: CORE[0] }],
    });

    await service.validate(userOf(11), 1, 5001, check([NON_CORE]), 'req-v1');
    await service.finish(assessorA(), 1, 5001, 'req-f');
    await service.validate(
      userOf(12),
      1,
      5001,
      check([ASSESSED[5]!]),
      'req-v2',
    );
    await service.comment(
      userOf(12),
      1,
      5001,
      { fieldKey: CORE[0], body: 'After the sign-off' },
      'req-c',
    );

    const kept = world.validations.map((v) => v.fieldKey).sort();
    expect(kept).toEqual([CORE[1], CORE[2], NON_CORE, ASSESSED[5]!].sort());
    expect(world.audits.map((a) => a.requestId)).toEqual([
      'req-v1',
      'req-f',
      'req-v2',
      'req-c',
    ]);
    expect(world.assessments[0]!.status).toBe('pending');
  });

  it('a validation in flight while a sign-off commits is written, not refused (FR-1)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[1], CORE[2]],
      comments: [{ fieldKey: CORE[0] }],
    });
    // The validation read `pending` and is on its way to the row lock; behind the lock the sign-off commits in full.
    let signing: Promise<unknown> | null = null;
    world.beforeLockAssessment = async () => {
      world.beforeLockAssessment = null;
      signing = service.finish(assessorA(), 1, 5001, 'req-f');
      await signing;
    };

    const summary = await service.validate(
      userOf(12),
      1,
      5001,
      check([NON_CORE]),
      'req-v',
    );

    expect(signing).not.toBeNull();
    expect(summary.status).toBe('pending');
    expect(world.validations.map((v) => v.fieldKey).sort()).toEqual(
      [CORE[1], CORE[2], NON_CORE].sort(),
    );
    expect(world.audits.map((a) => a.requestId)).toEqual(['req-f', 'req-v']);
    expect(world.endUpdatesMatched).toBe(0);
  });

  it('a validation in flight while the result ends is refused under the lock: 409 ASSESSMENT_FINISHED, nothing written from it', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[1], CORE[2]] });
    // The result ends (the step-1 close or an Admin end) between the first read and the row lock.
    world.beforeLockAssessment = () => {
      world.beforeLockAssessment = null;
      Object.assign(world.assessments[0]!, {
        status: 'returned',
        finishedBy: 99,
        finishedAt: OPEN,
      });
    };

    expect(
      await refusal(
        service.validate(userOf(12), 1, 5001, check([NON_CORE]), 'req-v'),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
    expect(world.validations.map((v) => v.fieldKey).sort()).toEqual(
      [CORE[1], CORE[2]].sort(),
    );
    expect(world.audits).toEqual([]);
    expect(world.reviewers).toEqual([]);
  });

  it('a comment is refused once the result ended, and the sign-off sees one written before it', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[1], CORE[2]] });
    await service.comment(
      userOf(11),
      1,
      5001,
      { fieldKey: CORE[0], body: 'Before the finish' },
      'req-c1',
    );
    // The core field has a comment, so the sign-off is allowed.
    await service.finish(assessorA(), 1, 5001, 'req-f');
    expect(world.assessments[0]!.status).toBe('pending');
    Object.assign(world.assessments[0]!, {
      status: 'returned',
      finishedBy: 99,
      finishedAt: OPEN,
    });
    expect(
      await refusal(
        service.comment(
          userOf(12),
          1,
          5001,
          { fieldKey: CORE[0], body: 'After' },
          'req-c2',
        ),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
  });
});

describe('the pinned version under the lock (T-10 pointer 3)', () => {
  /** v1 hides `ASSESSED[0]`; the timeline resolves to v2, which assesses it. */
  function raceSetup() {
    const ctx = setup();
    const v1 = itemsWith(CORE).map((item) =>
      item.fieldKey === ASSESSED[0]
        ? { ...item, visibility: 'hidden' as const }
        : item,
    );
    ctx.world.versionItems[1] = { policy_change: v1 };
    ctx.world.effectiveVersions = [2];
    const membership = ctx.add(5001);
    // Another first writer commits version 1 between this request's reads and its lock.
    ctx.world.beforeLockTimeline = () => {
      ctx.world.beforeLockTimeline = null;
      ctx.world.assessments.push({
        id: 500,
        membershipId: membership.id,
        stepPosition: 1,
        status: 'pending',
        fieldConfigVersion: 1,
        roleCode: 'ASSESSOR',
        createdBy: 11,
      });
    };
    return ctx;
  }

  it('validate: keys judged against another version than the row pinned are judged again against the pinned one, and refused', async () => {
    const { world, service } = raceSetup();
    expect(
      await refusal(
        service.validate(assessorA(), 1, 5001, check([ASSESSED[0]!]), RID),
      ),
    ).toMatchObject({
      status: 400,
      body: { code: 'VALIDATION_FAILED' },
    });
    expect(world.validations).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('validate: a key valid in both versions is written against the pinned row, which keeps its version', async () => {
    const { world, service } = raceSetup();
    await service.validate(assessorA(), 1, 5001, check([ASSESSED[5]!]), RID);
    expect(world.assessments).toHaveLength(1);
    expect(world.assessments[0]).toMatchObject({
      id: 500,
      fieldConfigVersion: 1,
    });
    expect(world.validations).toEqual([
      { assessmentId: 500, fieldKey: ASSESSED[5], validated: true },
    ]);
  });

  it('a second mismatch after the one retry is a typed 503 SERVICE_UNAVAILABLE, not a 500, and leaves nothing written', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001));
    for (const version of [2, 3]) {
      world.versionItems[version] = { policy_change: itemsWith(CORE) };
    }
    // The pin moves under every lock, so the request never settles on the version it judged by.
    world.beforeLockAssessment = () => {
      world.assessments[0]!.fieldConfigVersion! += 1;
    };
    expect(
      await refusal(
        service.validate(assessorA(), 1, 5001, check([NON_CORE]), RID),
      ),
    ).toMatchObject({ status: 503, body: { code: 'SERVICE_UNAVAILABLE' } });
    // One retry, no more: the lock was reached twice.
    expect(world.writeLog.filter((w) => w === 'lockAssessment')).toHaveLength(
      2,
    );
    expect(world.validations).toEqual([]);
    expect(world.audits).toEqual([]);
  });

  it('comment: a field assessed in the request version but not in the pinned one is refused', async () => {
    const { world, service } = raceSetup();
    expect(
      await refusal(
        service.comment(
          assessorA(),
          1,
          5001,
          { fieldKey: ASSESSED[0]!, body: 'A comment' },
          RID,
        ),
      ),
    ).toMatchObject({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    expect(world.comments).toEqual([]);
  });

  it('finish: the core fields are those of the pinned version, not the one the request read', async () => {
    const { world, service } = raceSetup();
    // v1 has ASSESSED[0] hidden, so it is not a core field of the pinned assessment: only CORE[1], CORE[2] are.
    const error = await failure(service.finish(assessorA(), 1, 5001, RID));
    expect((error as AssessmentCoreUncommentedError).fields).toEqual([
      CORE[1],
      CORE[2],
    ]);
    expect(world.assessments[0]!.status).toBe('pending');
  });
});

describe('the end of a re-judged write (T-10 pointer 4)', () => {
  it('validate: a membership that ended between the first read and the lock refuses with ASSESSMENT_FINISHED', async () => {
    const { world, service, add, seed } = setup();
    const membership = add(5001);
    seed(membership);
    world.beforeLockAssessment = () => {
      membership.ended = true;
    };
    expect(
      await refusal(
        service.validate(assessorA(), 1, 5001, check([CORE[0]]), RID),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
    expect(world.validations).toEqual([]);
  });

  it('comment: a membership that ended between the first read and the lock refuses with ASSESSMENT_FINISHED', async () => {
    const { world, service, add, seed } = setup();
    const membership = add(5001);
    seed(membership);
    world.beforeLockAssessment = () => {
      membership.ended = true;
    };
    expect(
      await refusal(
        service.comment(
          assessorA(),
          1,
          5001,
          { fieldKey: CORE[0], body: 'A comment' },
          RID,
        ),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_FINISHED' } });
    expect(world.comments).toEqual([]);
  });

  it('validate and comment: the step position judged under the share lock must be the one judged first', async () => {
    const { world, service, add } = setup();
    add(5001);
    const moved = () => {
      world.timelines[0]!.steps = [
        { ...STEPS[1]!, position: 1 },
        { ...STEPS[0]!, position: 2 },
        STEPS[2]!,
      ];
    };
    world.beforeLockTimeline = moved;
    expect(
      await refusal(
        service.validate(assessorA(), 1, 5001, check([CORE[0]]), RID),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    world.timelines[0]!.steps = STEPS;
    world.beforeLockTimeline = moved;
    expect(
      await refusal(
        service.comment(
          assessorA(),
          1,
          5001,
          { fieldKey: CORE[0], body: 'A comment' },
          RID,
        ),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.assessments).toEqual([]);
  });
});

/** An in-memory write store whose first audit row is followed by a deadlock (1213), as when a concurrent end takes the locks in the other order. */
class DeadlockAfterAuditStore extends InMemoryAssessmentWriteStore {
  constructor(
    world: InMemoryAssessmentWorld,
    undo: Array<() => void>,
    private readonly trip: { thrown: number },
  ) {
    super(world, undo);
  }

  override async insertAudit(event: AuditEventWrite): Promise<void> {
    await super.insertAudit(event);
    if (this.trip.thrown === 0) {
      this.trip.thrown += 1;
      throw Object.assign(new Error('Deadlock found when trying to get lock'), {
        code: 'ER_LOCK_DEADLOCK',
        errno: 1213,
      });
    }
  }
}

describe('a deadlock in the middle of a real validation (T-11, design 5)', () => {
  it('reruns the transaction: one clock read, one audit row and one set of validation rows after the retry', async () => {
    const clockCalls = { count: 0 };
    const trip = { thrown: 0 };
    const { world, service, add } = setup(
      OPEN,
      CORE,
      clockCalls,
      (over) =>
        new DrizzleAssessmentUnitOfWork(
          {
            // The driver rolls the victim back whole, then rethrows.
            transaction: async (
              callback: (tx: { store: object }) => Promise<unknown>,
            ) => {
              const undo: Array<() => void> = [];
              try {
                return await callback({
                  store: new DeadlockAfterAuditStore(over, undo, trip),
                });
              } catch (error) {
                for (const revert of undo.reverse()) revert();
                throw error;
              }
            },
          } as unknown as DrizzleDB,
          () => OPEN,
        ),
    );
    add(5001);

    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[0], NON_CORE]),
      RID,
    );

    expect(trip.thrown).toBe(1);
    expect(summary.status).toBe('pending');
    // The clock is read once, outside the retry: both runs write the same instant.
    expect(clockCalls.count).toBe(1);
    expect(world.writeLog.filter((w) => w === 'insertAudit')).toHaveLength(2);
    expect(world.audits).toEqual([
      {
        assessmentId: world.assessments[0]!.id,
        actorId: 10,
        action: 'validate',
        fieldKeys: [CORE[0], NON_CORE],
        commentId: null,
        requestId: RID,
        at: OPEN,
      },
    ]);
    expect(world.assessments).toHaveLength(1);
    expect(world.validations).toEqual([
      {
        assessmentId: world.assessments[0]!.id,
        fieldKey: CORE[0],
        validated: true,
      },
      {
        assessmentId: world.assessments[0]!.id,
        fieldKey: NON_CORE,
        validated: true,
      },
    ]);
  });
});

describe('FR-18: the release is dispatched after the end commits (DD-5, NFR-6)', () => {
  // Round 1 ends only through an Admin after the step-1 close, so these tests run as the
  // Admin acting as Assessor over a closed step: one core field green, the two grey ones
  // commented, which ends it `returned` (OQ-9).
  const GREY_COMMENTED = {
    green: [CORE[0]],
    comments: [{ fieldKey: CORE[1] }, { fieldKey: CORE[2] }],
  };
  const counting = () => {
    const dispatch = vi.fn(() =>
      Promise.resolve({ attempted: 0, sent: 0, refused: 0, stillPending: 0 }),
    );
    return { dispatch, dispatcher: { dispatch } satisfies ReleaseDispatcher };
  };

  it('a finish that ends dispatches once, after the transaction committed', async () => {
    const { dispatch, dispatcher } = counting();
    const { world, service, add, seed } = setup(
      CLOSED,
      CORE,
      { count: 0 },
      (w) => new InMemoryAssessmentUnitOfWork(w),
      dispatcher,
    );
    seed(add(5001), GREY_COMMENTED);
    dispatch.mockImplementation(() => {
      // The release row is committed when the dispatch starts.
      expect(world.releases).toHaveLength(1);
      return Promise.resolve({
        attempted: 1,
        sent: 1,
        refused: 0,
        stillPending: 0,
      });
    });

    await service.finish(adminAsAssessor(), 1, 5001, RID);

    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('a validation that completes the core, a sign-off and a refused finish dispatch nothing in round 1', async () => {
    const { dispatch, dispatcher } = counting();
    const { service, add, seed } = setup(
      OPEN,
      CORE,
      { count: 0 },
      (w) => new InMemoryAssessmentUnitOfWork(w),
      dispatcher,
    );
    seed(add(5001), { green: [CORE[0], CORE[1]] });

    await service.validate(assessorA(), 1, 5001, check([NON_CORE]), RID);
    await service.validate(assessorA(), 1, 5001, check([CORE[2]]), RID);
    expect(dispatch).not.toHaveBeenCalled();

    // Every core field is green: the sign-off ends nothing, so it dispatches nothing either.
    await service.finish(assessorA(), 1, 5001, RID);
    expect(dispatch).not.toHaveBeenCalled();

    // A grey core field with no comment refuses the finish: nothing is dispatched.
    await service.validate(assessorA(), 1, 5001, check([CORE[0]], false), RID);
    await failure(service.finish(assessorA(), 1, 5001, RID));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('answers the end before the feed resolves: a dispatch that never settles does not hold the request (NFR-6)', async () => {
    const dispatch = vi.fn(() => new Promise<never>(() => undefined));
    const { world, service, add, seed } = setup(
      CLOSED,
      CORE,
      { count: 0 },
      (w) => new InMemoryAssessmentUnitOfWork(w),
      { dispatch },
    );
    seed(add(5001), GREY_COMMENTED);

    const answered = await Promise.race([
      service.finish(adminAsAssessor(), 1, 5001, RID),
      new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 200)),
    ]);

    expect(answered).toMatchObject({ status: 'returned' });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(world.releases).toHaveLength(1);
  });

  it('a dispatch that rejects is caught and logged: the end is still answered, and nothing is unhandled', async () => {
    const dispatch = vi.fn(() => Promise.reject(new Error('boom')));
    const { service, add, seed } = setup(
      CLOSED,
      CORE,
      { count: 0 },
      (w) => new InMemoryAssessmentUnitOfWork(w),
      { dispatch },
    );
    seed(add(5001), GREY_COMMENTED);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    const summary = await service.finish(adminAsAssessor(), 1, 5001, RID);
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off('unhandledRejection', unhandled);

    expect(summary.status).toBe('returned');
    expect(unhandled).not.toHaveBeenCalled();
  });
});

// T-7 (changes/round-one-shared-assessment; FR-9, FR-10, NFR-7; design 7.1, 7.5,
// 7.10): the Admin's Finish after the step-1 close reads the FR-6 table, and
// "Release as is" ends a not-finished result Quality Assessed. Expected values
// come from the FR-10 scenarios, written out.
describe('T-7: the Admin finish after the close and "Release as is"', () => {
  const UNFINISHED_AT = new Date('2026-11-20T16:31:00Z');
  const unfinished = (code = 5001): Partial<FakeMembership> => ({
    resultId: 800 + (code % 100),
    phaseYear: 2026,
    roundOneUnfinishedAt: UNFINISHED_AT,
    roundOneUnreviewedKeys: [...ASSESSED],
  });
  const untouched = (world: InMemoryAssessmentWorld) => ({
    assessments: world.assessments.length,
    releases: world.releases.length,
    audits: world.audits.length,
    reviewers: world.reviewers.length,
  });

  describe('Finish after the close (design 7.1, FR-10a)', () => {
    it('with no live comment and a grey uncommented field: 409 ASSESSMENT_FIELDS_UNREVIEWED naming the fields, nothing written', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      const membership = add(5001, unfinished());
      seed(membership, { green: ASSESSED.slice(0, 10) });
      const before = untouched(world);

      const refused = await refusal(
        service.finish(adminAsAssessor(), 1, 5001, RID),
      );

      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({
        code: 'ASSESSMENT_FIELDS_UNREVIEWED',
        fields: [ASSESSED[10], ASSESSED[11]],
      });
      expect(untouched(world)).toEqual(before);
      expect(world.assessments[0]!.status).toBe('pending');
      expect(membership.roundOneUnreviewedKeys).toEqual([...ASSESSED]);
    });

    it('with a live comment: ends returned, records the Admin as a reviewer without a change, keeps the gaps and lists the reviewers', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      const membership = add(5001, unfinished());
      seed(membership, {
        green: ASSESSED.slice(0, 10),
        comments: [{ fieldKey: ASSESSED[11], authorId: 11 }],
      });
      // Ana (11) wrote and signed off during step 1; the Admin has no row yet.
      const signedAt = new Date('2026-11-14T10:00:00Z');
      world.reviewers.push({
        assessmentId: 1,
        userId: 11,
        asAdmin: false,
        firstAt: new Date('2026-11-13T10:00:00Z'),
        lastAt: signedAt,
        lastChangeAt: new Date('2026-11-13T10:00:00Z'),
        signedAt,
      });

      const summary = await service.finish(adminAsAssessor(), 1, 5001, RID);

      expect(summary).toMatchObject({
        status: 'returned',
        finishedAt: CLOSED.toISOString(),
        assessedBy: [
          { id: 11, nickname: 'User11' },
          { id: 99, nickname: 'Ada', admin: true },
        ],
        signoffs: [
          {
            id: 11,
            signedAt: signedAt.toISOString(),
            changedLaterBy: [],
          },
        ],
      });
      expect(world.assessments[0]).toMatchObject({
        status: 'returned',
        finishedBy: 99,
        finishedAsAdmin: true,
      });
      expect(world.releases).toMatchObject([{ outcome: 'not_qaed' }]);
      // The end is neither a change nor a sign-off: last_change_at and signed_at stay NULL.
      expect(world.reviewers.find((r) => r.userId === 99)).toEqual({
        assessmentId: 1,
        userId: 99,
        asAdmin: true,
        firstAt: CLOSED,
        lastAt: CLOSED,
        lastChangeAt: null,
        signedAt: null,
      });
      // FR-12: the gaps are kept with the end, recomputed at it (ASSESSED[10] is grey, ASSESSED[11] commented).
      expect(membership.roundOneUnreviewedKeys).toEqual([ASSESSED[10]]);
      expect(endAudits(world).map((a) => [a.action, a.actorId])).toEqual([
        ['end_returned', 99],
      ]);
    });

    it('with every Assessed field green and no comment: ends quality_assessed and queues a qaed release', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      seed(add(5001, unfinished()), { green: ASSESSED });

      const summary = await service.finish(adminAsAssessor(), 1, 5001, RID);

      expect(summary.status).toBe('quality_assessed');
      expect(world.releases).toMatchObject([{ outcome: 'qaed' }]);
      expect(world.memberships[0]!.roundOneUnreviewedKeys).toEqual([]);
    });

    it('a result nobody opened is never finished: 409 naming every Assessed field, and the row this request created is rolled back', async () => {
      const { world, service, add } = setup(CLOSED);
      add(5001, unfinished());

      const refused = await refusal(
        service.finish(adminAsAssessor(), 1, 5001, RID),
      );

      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({
        code: 'ASSESSMENT_FIELDS_UNREVIEWED',
        fields: [...ASSESSED],
      });
      expect(world.assessments).toEqual([]);
      expect(world.releases).toEqual([]);
    });
  });

  describe('Release as is (design 7.5, judgment S-6, S-8)', () => {
    it('a service call by an ASSESSOR is 403 before anything is read or written (the check lives in the service, NFR-7)', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      seed(add(5001, unfinished()), { green: [CORE[0]] });
      const before = untouched(world);
      world.writeLog.length = 0;

      const refused = await refusal(
        service.releaseAsIs(assessorA(), 1, 5001, RID),
      );

      expect(refused).toEqual({
        status: 403,
        body: expect.objectContaining({ code: 'AUTH_PERMISSION_DENIED' }),
      });
      expect(untouched(world)).toEqual(before);
      expect(world.writeLog).toEqual([]);
      expect(world.assessments[0]!.status).toBe('pending');
    });

    it('ends a result with unreviewed fields quality_assessed by the Admin, queues one qaed release and writes the release_as_is audit row alone', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      const membership = add(5001, unfinished());
      seed(membership, { green: [CORE[0]] });

      const summary = await service.releaseAsIs(admin(), 1, 5001, RID);

      expect(summary).toMatchObject({
        status: 'quality_assessed',
        finishedAt: CLOSED.toISOString(),
        assessedBy: [{ id: 99, nickname: 'Ada', admin: true }],
        signoffs: [],
      });
      expect(world.assessments[0]).toMatchObject({
        status: 'quality_assessed',
        finishedBy: 99,
        finishedAsAdmin: true,
      });
      expect(world.releases).toMatchObject([{ outcome: 'qaed' }]);
      expect(world.audits.map((a) => [a.action, a.actorId])).toEqual([
        ['release_as_is', 99],
      ]);
      // The list the close kept is not recomputed (FR-12).
      expect(membership.roundOneUnreviewedKeys).toEqual([...ASSESSED]);
      expect(world.reviewers).toMatchObject([
        { userId: 99, asAdmin: true, lastChangeAt: null, signedAt: null },
      ]);
    });

    it('a result nobody opened gets its row here: step 1, the current version pinned, created by the Admin, ended as the Admin', async () => {
      const { world, service, add } = setup(CLOSED);
      add(5001, unfinished());

      const summary = await service.releaseAsIs(admin(), 1, 5001, RID);

      expect(summary.status).toBe('quality_assessed');
      expect(world.assessments).toMatchObject([
        {
          membershipId: world.memberships[0]!.id,
          stepPosition: 1,
          roleCode: 'ASSESSOR',
          fieldConfigVersion: 1,
          createdBy: 99,
          status: 'quality_assessed',
          finishedBy: 99,
          finishedAsAdmin: true,
        },
      ]);
      expect(world.audits.map((a) => a.action)).toEqual(['release_as_is']);
      expect(world.releases).toMatchObject([{ outcome: 'qaed' }]);
    });

    it('a result that is not "not finished in round 1" is 409 ASSESSMENT_NOT_UNFINISHED, nothing written', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      seed(add(5001), { green: [CORE[0]] });
      const before = untouched(world);

      const refused = await refusal(service.releaseAsIs(admin(), 1, 5001, RID));

      expect(refused).toEqual({
        status: 409,
        body: expect.objectContaining({ code: 'ASSESSMENT_NOT_UNFINISHED' }),
      });
      expect(untouched(world)).toEqual(before);
    });

    it('a round-1 membership that has ended (carried into round 2) is 409 ASSESSMENT_NOT_UNFINISHED and is not released twice', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      const carried = add(5001, {
        ...unfinished(),
        ended: true,
        endReason: 'not_finished',
      });
      seed(carried, { green: [CORE[0]] });
      add(5001, { round: 2, previousMembershipId: carried.id });
      const before = untouched(world);

      const refused = await refusal(service.releaseAsIs(admin(), 1, 5001, RID));

      expect(refused).toEqual({
        status: 409,
        body: expect.objectContaining({ code: 'ASSESSMENT_NOT_UNFINISHED' }),
      });
      expect(untouched(world)).toEqual(before);
      expect(world.assessments[0]!.status).toBe('pending');
    });

    it('a release after the Admin finish already ended it is 409 ASSESSMENT_NOT_UNFINISHED: one release row', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      seed(add(5001, unfinished()), { green: ASSESSED });
      await service.finish(adminAsAssessor(), 1, 5001, RID);

      const refused = await refusal(service.releaseAsIs(admin(), 1, 5001, RID));

      expect(refused).toEqual({
        status: 409,
        body: expect.objectContaining({ code: 'ASSESSMENT_NOT_UNFINISHED' }),
      });
      expect(world.releases).toHaveLength(1);
    });

    // @akili-spec changes/reopen-step-one
    it('a reopen that clears the not-finished mark between the read and the lock is 409 ASSESSMENT_NOT_UNFINISHED: nothing ended, no release', async () => {
      const { world, service, add, seed } = setup(CLOSED);
      const membership = add(5001, unfinished());
      seed(membership, { green: [CORE[0]] });
      const before = untouched(world);
      // The read saw the mark; the reopen commits before the assessment lock is taken and clears it.
      world.beforeLockAssessment = () => {
        world.beforeLockAssessment = null;
        membership.roundOneUnfinishedAt = null;
      };

      const refused = await refusal(service.releaseAsIs(admin(), 1, 5001, RID));

      expect(refused).toEqual({
        status: 409,
        body: expect.objectContaining({ code: 'ASSESSMENT_NOT_UNFINISHED' }),
      });
      expect(untouched(world)).toEqual(before);
      expect(world.assessments[0]!.status).toBe('pending');
      expect(world.releases).toEqual([]);
    });

    it('a result outside the timeline is the same 404 as anywhere', async () => {
      const { service, add } = setup(CLOSED);
      add(5001, unfinished());

      const refused = await refusal(service.releaseAsIs(admin(), 1, 9999, RID));

      expect(refused.status).toBe(404);
    });
  });
});
