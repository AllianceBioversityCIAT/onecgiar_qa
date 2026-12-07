// @akili-spec changes/round-one-second-assessment (FR-2, FR-3, FR-5, FR-6, NFR-1, NFR-2, NFR-4)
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
const leadL = () => userOf(20, 'LEAD_ASSESSOR', 'Lia');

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

function setup(clockCalls: { count: number } = { count: 0 }) {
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
      return OPEN;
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

const check = (fieldKeys: string[], validated = true) => ({
  validated,
  fieldKeys,
});
const say = (fieldKey: string, body = 'A remark') => ({ fieldKey, body });
const END_ACTIONS = ['end_quality_assessed', 'end_returned'];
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
const FIRST_END_TAKEN = {
  status: 409,
  body: { code: 'ASSESSMENT_FIRST_END_TAKEN' },
};

describe('FR-2: the first end of a marked assessment', () => {
  it('automatic first end: the last core field goes green, A is first, the status stays pending, no release, nothing visible', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true, green: [CORE[0], CORE[1]] });

    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[2]]),
      RID,
    );

    // The release outbox is read from the world first: a first end queues none.
    expect(world.releases).toEqual([]);
    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: null,
      finishedAt: null,
      furtherAssessment: true,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'quality_assessed',
    });
    expect(world.assessments[0]).toMatchObject({
      status: 'pending',
      firstEndedBy: 10,
      firstEndedAt: OPEN,
      firstEndedAsAdmin: false,
      firstEndOutcome: 'quality_assessed',
    });
    expect(world.assessments[0]!.finishedBy ?? null).toBeNull();
    // BUT it is not a final end: no release row, no end audit row, no end UPDATE.
    expect(world.releases).toEqual([]);
    expect(world.endUpdatesMatched).toBe(0);
    expect(actions(world)).toEqual(['validate', 'first_end']);
    expect(actions(world).filter((a) => END_ACTIONS.includes(a))).toEqual([]);
  });

  it('Finish as first end: first outcome returned in the answer, the program does not see A comment', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      marked: true,
      green: [CORE[0], CORE[1]],
      comments: [{ fieldKey: CORE[2], body: 'Not right', authorId: 10 }],
    });

    const summary = await service.finish(assessorA(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'pending',
      assessedBy: null,
      finishedAt: null,
      furtherAssessment: true,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'returned',
    });
    expect(world.assessments[0]).toMatchObject({
      status: 'pending',
      firstEndedBy: 10,
      firstEndOutcome: 'returned',
    });
    expect(world.comments[0]!.visibleToProgramAt ?? null).toBeNull();
    expect(world.releases).toEqual([]);
    expect(actions(world)).toEqual(['first_end']);
  });

  it('Finish as first end with every core green and no comment: first outcome quality_assessed, still pending', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true, green: [...CORE] });

    const summary = await service.finish(assessorA(), 1, 5001, RID);

    expect(summary).toMatchObject({
      status: 'pending',
      firstEndOutcome: 'quality_assessed',
    });
    expect(world.releases).toEqual([]);
  });

  it('Finish still refuses a grey core field with no comment, and records nothing', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true, green: [CORE[0], CORE[1]] });
    const before = written(world);

    expect(await refusal(service.finish(assessorA(), 1, 5001, RID))).toEqual({
      status: 409,
      body: expect.objectContaining({ code: 'ASSESSMENT_CORE_UNCOMMENTED' }),
    });
    expect(written(world)).toBe(before);
    expect(world.assessments[0]!.firstEndedBy ?? null).toBeNull();
  });

  it('an unmarked result ends exactly as before: the final end, the release queued, no first-end value, the same answer shape', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { green: [CORE[0], CORE[1]] });

    const summary = await service.validate(
      assessorA(),
      1,
      5001,
      check([CORE[2]]),
      RID,
    );

    expect(summary).toEqual({
      status: 'quality_assessed',
      assessedBy: { id: 10, nickname: 'Ana' },
      finishedAt: '2026-11-13T10:00:00.000Z',
      validations: expect.any(Array) as unknown,
    });
    expect(world.releases).toHaveLength(1);
    expect(world.releases[0]).toMatchObject({ outcome: 'qaed' });
    expect(world.assessments[0]!.firstEndedBy ?? null).toBeNull();
    expect(actions(world)).toEqual(['validate', 'end_quality_assessed']);
  });

  it('an unmarked Finish is the final end: returned, the release not_qaed, comments visible', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      green: [CORE[0], CORE[1]],
      comments: [{ fieldKey: CORE[2], authorId: 10 }],
    });

    const summary = await service.finish(assessorA(), 1, 5001, RID);

    expect(summary.status).toBe('returned');
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(world.comments[0]!.visibleToProgramAt).toEqual(OPEN);
  });

  it('reads the clock once per first end (NFR-4)', async () => {
    const clockCalls = { count: 0 };
    const { service, add, seed } = setup(clockCalls);
    seed(add(5001), { marked: true, green: [...CORE] });
    clockCalls.count = 0;

    await service.finish(assessorA(), 1, 5001, RID);

    expect(clockCalls.count).toBe(1);
  });
});

describe('FR-3: the first-end reviewer is refused every write; the second reviewer works', () => {
  /** R after A's first end (outcome returned), A's comment 100 on core field F, B's comment 101. */
  const afterFirstEnd = () => {
    const ctx = setup();
    ctx.seed(ctx.add(5001), {
      firstEnd: { by: 10, outcome: 'returned' },
      green: [CORE[0], CORE[1]],
      comments: [
        { id: 100, fieldKey: CORE[2], authorId: 10, body: 'A says no' },
        { id: 101, fieldKey: NON_CORE, authorId: 11, body: 'B remark' },
      ],
    });
    return ctx;
  };

  it('A cannot validate, un-validate, comment, finish or withdraw: 409 ASSESSMENT_SECOND_REVIEWER_REQUIRED and nothing changes', async () => {
    const { world, service } = afterFirstEnd();
    const before = written(world);

    for (const attempt of [
      () => service.validate(assessorA(), 1, 5001, check([NON_CORE]), RID),
      () =>
        service.validate(assessorA(), 1, 5001, check([CORE[0]], false), RID),
      () => service.comment(assessorA(), 1, 5001, say(NON_CORE), RID),
      () => service.finish(assessorA(), 1, 5001, RID),
      () => service.withdraw(assessorA(), 100, RID),
    ]) {
      expect(await refusal(attempt())).toMatchObject(SECOND_REVIEWER);
    }
    expect(written(world)).toBe(before);
  });

  it('a Lead who made the first end cannot delete a comment either', async () => {
    const ctx = setup();
    ctx.seed(ctx.add(5001), {
      firstEnd: { by: 20, outcome: 'returned' },
      green: [CORE[0], CORE[1]],
      comments: [{ id: 101, fieldKey: NON_CORE, authorId: 11 }],
    });
    const before = written(ctx.world);

    expect(
      await refusal(ctx.service.deleteComment(leadL(), 101, RID)),
    ).toMatchObject(SECOND_REVIEWER);
    expect(written(ctx.world)).toBe(before);
  });

  it('W-1: A withdrawing the only comment on a core field before the final end is refused, the comment stays open', async () => {
    const { world, service } = afterFirstEnd();

    expect(
      await refusal(service.withdraw(assessorA(), 100, RID)),
    ).toMatchObject(SECOND_REVIEWER);
    expect(world.comments.find((c) => c.id === 100)!.state).toBe('open');
  });

  it('after the final end A withdraws again as step-1 OQ-8 says', async () => {
    const { world, service } = afterFirstEnd();
    const final = await service.finish(assessorB(), 1, 5001, RID);
    expect(final.status).toBe('returned');

    const withdrawn = await service.withdraw(assessorA(), 100, RID);

    expect(withdrawn.state).toBe('withdrawn');
    expect(world.comments.find((c) => c.id === 100)!.state).toBe('withdrawn');
  });

  it('B comments on a field: saved, authored by B, the assessment stays pending with no release', async () => {
    const { world, service } = afterFirstEnd();

    const created = await service.comment(
      assessorB(),
      1,
      5001,
      say(CORE[0], 'B disagrees'),
      RID,
    );

    expect(created.author).toMatchObject({ id: 11 });
    const saved = world.comments.find((c) => c.body === 'B disagrees');
    expect(saved).toMatchObject({ authorId: 11, state: 'open' });
    expect(world.assessments[0]!.status).toBe('pending');
    expect(world.releases).toEqual([]);
  });

  it('B cannot withdraw A comment: 403 ASSESSMENT_NOT_COMMENT_AUTHOR', async () => {
    const { world, service } = afterFirstEnd();

    expect(
      await refusal(service.withdraw(assessorB(), 100, RID)),
    ).toMatchObject({
      status: 403,
      body: { code: 'ASSESSMENT_NOT_COMMENT_AUTHOR' },
    });
    expect(world.comments.find((c) => c.id === 100)!.state).toBe('open');
  });

  it('B turns a green core field grey: F is grey, the assessment stays pending', async () => {
    const { world, service } = afterFirstEnd();

    const summary = await service.validate(
      assessorB(),
      1,
      5001,
      check([CORE[0]], false),
      RID,
    );

    expect(summary.status).toBe('pending');
    expect(
      world.validations.find((v) => v.fieldKey === CORE[0])!.validated,
    ).toBe(false);
  });
});

describe('FR-5: no silent end in the second review', () => {
  it('B validates the last grey core field after A first end: still pending, no release, no end row', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [CORE[0], CORE[1]],
    });

    const summary = await service.validate(
      assessorB(),
      1,
      5001,
      check([CORE[2]]),
      RID,
    );

    expect(summary.status).toBe('pending');
    expect(world.releases).toEqual([]);
    expect(world.endUpdatesMatched).toBe(0);
    expect(actions(world)).toEqual(['validate']);
  });

  it('B validates a non-core field with every core green: still pending, only B Finish ends it', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
    });

    const summary = await service.validate(
      assessorB(),
      1,
      5001,
      check([NON_CORE]),
      RID,
    );
    expect(summary.status).toBe('pending');
    expect(world.releases).toEqual([]);

    const final = await service.finish(assessorB(), 1, 5001, RID);
    expect(final).toMatchObject({
      status: 'quality_assessed',
      assessedBy: { id: 11, nickname: 'Bea' },
    });
    expect(world.releases.map((r) => r.outcome)).toEqual(['qaed']);
  });

  it('B comments on a non-core field and finishes: the final end returned, one not_qaed release, A and B comments visible', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      firstEnd: { by: 10, outcome: 'quality_assessed' },
      green: [...CORE],
      comments: [{ id: 100, fieldKey: NON_CORE, authorId: 10, body: 'A note' }],
    });
    await service.comment(
      assessorB(),
      1,
      5001,
      say(ASSESSED[4]!, 'B note'),
      RID,
    );

    const final = await service.finish(assessorB(), 1, 5001, RID);

    expect(final).toMatchObject({
      status: 'returned',
      assessedBy: { id: 11, nickname: 'Bea' },
    });
    expect(world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    expect(world.comments.map((c) => c.visibleToProgramAt)).toEqual([
      OPEN,
      OPEN,
    ]);
    expect(actions(world).filter((a) => END_ACTIONS.includes(a))).toEqual([
      'end_returned',
    ]);
  });
});

describe('FR-6: two first ends at once', () => {
  it('both read pending before either commits: one first end, the other 409 ASSESSMENT_FIRST_END_TAKEN, one first_end row, no release', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      marked: true,
      green: [CORE[0], CORE[1]],
      comments: [{ fieldKey: CORE[2], authorId: 12 }],
    });
    // Both finishes reach the row lock together: neither has committed.
    world.holdLockUntil = 2;

    const results = await Promise.allSettled([
      service.finish(assessorA(), 1, 5001, 'req-a'),
      service.finish(assessorB(), 1, 5001, 'req-b'),
    ]);

    // Overlap proof: both locked the row before the first recorded an end.
    const firstRecord = world.writeLog.indexOf('recordFirstEnd');
    expect(
      world.writeLog
        .slice(0, firstRecord)
        .filter((c) => c === 'lockAssessment'),
    ).toHaveLength(2);
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      await refusal(
        Promise.reject((rejected[0] as PromiseRejectedResult).reason),
      ),
    ).toMatchObject(FIRST_END_TAKEN);
    expect(actions(world).filter((a) => a === 'first_end')).toHaveLength(1);
    expect(world.releases).toEqual([]);
    expect([10, 11]).toContain(world.assessments[0]!.firstEndedBy);
    expect(world.assessments[0]!.status).toBe('pending');
  });

  it('the loser may then act as second reviewer', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), {
      marked: true,
      green: [...CORE],
    });
    world.holdLockUntil = 2;
    const results = await Promise.allSettled([
      service.finish(assessorA(), 1, 5001, 'req-a'),
      service.finish(assessorB(), 1, 5001, 'req-b'),
    ]);
    const loser = results[0]!.status === 'rejected' ? assessorA() : assessorB();

    const created = await service.comment(loser, 1, 5001, say(NON_CORE), RID);

    expect(created.author).toMatchObject({ id: loser.id });
  });

  it('another first end committed between the first read and the lock: B Finish is 409 ASSESSMENT_FIRST_END_TAKEN (check 1b)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true, green: [...CORE] });
    let injected = false;
    world.beforeLockAssessment = async () => {
      if (injected) return;
      injected = true;
      // A whole second request (A's Finish) commits before B's row lock.
      await service.finish(assessorA(), 1, 5001, 'req-a');
    };

    expect(
      await refusal(service.finish(assessorB(), 1, 5001, 'req-b')),
    ).toMatchObject(FIRST_END_TAKEN);
    expect(world.assessments[0]!.firstEndedBy).toBe(10);
    expect(actions(world).filter((a) => a === 'first_end')).toHaveLength(1);
    expect(world.releases).toEqual([]);
  });

  it('a validation the rules would end, after A auto first end committed meanwhile: 409 ASSESSMENT_FIRST_END_TAKEN and B change rolled back (check 1b)', async () => {
    const { world, service, add, seed } = setup();
    seed(add(5001), { marked: true, green: [CORE[0], CORE[1]] });
    let injected = false;
    world.beforeLockAssessment = async () => {
      if (injected) return;
      injected = true;
      // A greens the last core field: the automatic first end commits before B's row lock.
      await service.validate(assessorA(), 1, 5001, check([CORE[2]]), 'req-a');
    };

    expect(
      await refusal(
        service.validate(assessorB(), 1, 5001, check([NON_CORE]), 'req-b'),
      ),
    ).toMatchObject(FIRST_END_TAKEN);
    expect(world.assessments[0]!.firstEndedBy).toBe(10);
    expect(world.validations.map((v) => v.fieldKey)).not.toContain(NON_CORE);
    expect(world.releases).toEqual([]);
  });
});
