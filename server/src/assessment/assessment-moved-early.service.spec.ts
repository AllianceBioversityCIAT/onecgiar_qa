// @akili-spec changes/move-ahead-early (MAE-R-3, MAE-R-8; design 7.4, DD-6, P-7, P-12)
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
import { FakeSnapshotStore } from '../../test/support/fake-snapshot-store.js';
import { runRealLoad } from '../../test/support/real-load-writer.js';
import {
  FakeFieldConfigEffective,
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  noReleaseDispatch,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { AssessmentService, membershipFacts } from './assessment.service.js';
import type { MembershipRecord } from './assessment.store.js';
import type { WorklistStep } from './worklist.store.js';

// The reader of the stamp on the assessment side: `membershipFacts()` builds
// the facts from the membership the store read, and every write path
// (`resolveWrite`, the withdraw window) judges by them. The stamp here is the
// stored `moved_early_at` of the fake row, never a hand-built fact. Step 2 runs
// to 31 Dec 2026, step 3 is Feb 2027 and step 4 opens 5 Mar 2027 (Rome).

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
const CORE = ASSESSED.slice(0, 4);
const items = (): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: ASSESSED.includes(fieldKey) ? 'assessed' : 'hidden',
    isCore: CORE.includes(fieldKey),
    isAiInput: false,
  }));

const assignment = (roleCode: string): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey: 'policy_change',
  programId: null,
});
const userOf = (id: number, roleCode: string): AuthenticatedUser =>
  ({
    id,
    email: `user${id}@example.org`,
    firstName: 'First',
    lastName: 'Last',
    nickname: null,
    authSource: 'custom',
    isActive: true,
    assignments: [assignment(roleCode)],
    programScope: [1],
    exclusions: [],
  }) as AuthenticatedUser;
const lead = () => userOf(20, 'LEAD_ASSESSOR');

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
    opensAt: minute('2026-12-01T00:00'),
    closesAt: minute('2026-12-31T23:59'),
  },
  {
    position: 3,
    name: 'Step 3',
    audience: 'lead_assessors',
    opensAt: minute('2027-02-01T00:00'),
    closesAt: minute('2027-02-28T23:59'),
  },
  {
    position: 4,
    name: 'Step 4',
    audience: 'tpb',
    opensAt: minute('2027-03-05T00:00'),
    closesAt: minute('2027-03-31T23:59'),
  },
];
/** Step 2 closed, step 3 not yet open: the gap. */
const GAP = new Date('2027-01-15T10:00:00Z');
const AFTER_STEP_3 = new Date('2027-03-10T10:00:00Z');
const MOVED_AT = new Date('2026-12-14T09:00:00Z');
const RID = 'req-1';

let nextId = 1;
async function setup(now: Date, movedEarlyAt: Date | null) {
  const world = new InMemoryAssessmentWorld();
  const snapshots = new FakeSnapshotStore();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: STEPS,
  });
  world.timelineUsers.push({
    timelineId: 1,
    userId: 20,
    roleCode: 'LEAD_ASSESSOR',
  });
  world.users.push({ id: 20, nickname: 'Lia' });
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
  const clock = { now };
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    snapshots,
    {
      forYear: vi.fn(() => Promise.resolve(catalog)),
    } satisfies FieldCatalogSource,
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
  const id = nextId++;
  const real = await runRealLoad(
    [{ resultId: 1001, values: {}, resultTypeKey: 'policy_change' }],
    { loadId: id },
  );
  for (const snapshot of await real.snapshots.history(5001)) {
    await snapshots.put(snapshot);
  }
  const membership: FakeMembership = {
    id,
    snapshotSk: real.memberships[0]!.snapshotSk,
    timelineId: 1,
    resultCode: 5001,
    title: 'Title 5001',
    programId: 1,
    resultTypeKey: 'policy_change',
    round: 2,
    movedEarlyAt,
  };
  world.memberships.push(membership);
  return { world, service, membership, clock };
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

describe('membershipFacts carries the stamp of the membership record (design 7.4)', () => {
  const record = (change: Partial<MembershipRecord>) =>
    ({
      resultTypeKey: 'policy_change',
      programId: 1,
      round: 2,
      status: 'pending',
      ended: false,
      endReason: null,
      leadAssessment: null,
      tpbAssessment: null,
      movedEarly: false,
      ...change,
    }) as MembershipRecord;

  it('movedEarly follows the record; false when the record carries none', () => {
    expect(membershipFacts(record({ movedEarly: true })).movedEarly).toBe(true);
    expect(membershipFacts(record({ movedEarly: false })).movedEarly).toBe(
      false,
    );
    expect(membershipFacts(record({ movedEarly: undefined })).movedEarly).toBe(
      false,
    );
  });
});

describe('MAE-R-3: the Lead writes on a result moved early while step 3 is upcoming', () => {
  it('Same day: a validation on a core field of a stamped membership is stored', async () => {
    const { world, service } = await setup(GAP, MOVED_AT);
    await service.validate(
      lead(),
      1,
      5001,
      { validated: true, fieldKeys: [CORE[0]!] },
      RID,
    );
    expect(world.validations).toEqual([
      { assessmentId: 1000, fieldKey: CORE[0], validated: true },
    ]);
  });

  it('A result not moved: the same write is refused ASSESSMENT_STEP_CLOSED and nothing is stored', async () => {
    const { world, service } = await setup(GAP, null);
    expect(
      await refusal(
        service.validate(
          lead(),
          1,
          5001,
          { validated: true, fieldKeys: [CORE[0]!] },
          RID,
        ),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.validations).toEqual([]);
    expect(world.assessments).toEqual([]);
  });

  it('Step 3 closed: a result moved early is refused ASSESSMENT_STEP_CLOSED, like any round-2 result', async () => {
    const { world, service } = await setup(AFTER_STEP_3, MOVED_AT);
    // Step 4 (TPB) is in progress, step 3 is closed: the Lead's window is over.
    expect(
      await refusal(
        service.validate(
          lead(),
          1,
          5001,
          { validated: true, fieldKeys: [CORE[0]!] },
          RID,
        ),
      ),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.validations).toEqual([]);
  });

  it('Withdraw before step 3 opens: the Lead withdraws its comment on a moved result in the gap', async () => {
    const { world, service } = await setup(GAP, MOVED_AT);
    const comment = await service.comment(
      lead(),
      1,
      5001,
      { fieldKey: CORE[0]!, body: 'Please fix the date' },
      RID,
    );
    const withdrawn = await service.withdraw(lead(), comment.id, 'req-2');
    expect(withdrawn.state).toBe('withdrawn');
    expect(world.comments[0]).toMatchObject({ state: 'withdrawn' });
  });

  it('the withdraw window reads the stored stamp: without it the same gap refuses with ASSESSMENT_STEP_CLOSED', async () => {
    const { world, service, membership } = await setup(GAP, MOVED_AT);
    const comment = await service.comment(
      lead(),
      1,
      5001,
      { fieldKey: CORE[0]!, body: 'Please fix the date' },
      RID,
    );
    membership.movedEarlyAt = null;
    expect(
      await refusal(service.withdraw(lead(), comment.id, 'req-2')),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.comments[0]).toMatchObject({ state: 'open' });
  });

  it('Step 3 closed, step 4 upcoming: the Lead withdraw on a moved result is refused ASSESSMENT_STEP_CLOSED and the comment stays open', async () => {
    const { world, service, clock } = await setup(GAP, MOVED_AT);
    const comment = await service.comment(
      lead(),
      1,
      5001,
      { fieldKey: CORE[0]!, body: 'Please fix the date' },
      RID,
    );
    clock.now = new Date('2027-03-02T10:00:00Z'); // step 3 closed, step 4 opens on 5 Mar
    expect(
      await refusal(service.withdraw(lead(), comment.id, 'req-2')),
    ).toMatchObject({ status: 409, body: { code: 'ASSESSMENT_STEP_CLOSED' } });
    expect(world.comments[0]).toMatchObject({ state: 'open' });
  });

  it('the view of a stamped membership is writable in the gap; unstamped it is read only with step_upcoming', async () => {
    const stamped = await setup(GAP, MOVED_AT);
    const plain = await setup(GAP, null);
    const viewOf = async (s: typeof stamped) =>
      (await s.service.open(lead(), 1, 5001)) as unknown as {
        writable: boolean;
        readOnlyReason: string | null;
      };
    expect(await viewOf(stamped)).toMatchObject({ writable: true });
    expect(await viewOf(plain)).toMatchObject({
      writable: false,
      readOnlyReason: 'step_upcoming',
    });
  });
});
