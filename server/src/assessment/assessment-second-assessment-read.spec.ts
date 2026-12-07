// @akili-spec changes/round-one-second-assessment
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import {
  applicableFields,
  shapeCatalog,
  type FieldCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { FakeSnapshotStore } from '../../test/support/fake-snapshot-store.js';
import {
  defaultFakeSteps,
  FakeFieldConfigEffective,
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  noReleaseDispatch,
  type FakeAssessment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { runRealLoad } from '../../test/support/real-load-writer.js';
import { AssessmentService } from './assessment.service.js';
import { DrizzleAssessmentStore } from './assessment.store.js';
import { resolveAccess } from './scope.js';
import { DrizzleWorklistStore } from './worklist.store.js';
import { WorklistService } from './worklist.service.js';

// T-2 (FR-2, FR-8, FR-9, DD-5): the reads carry the second-assessment state.
// The SQL of the real adapters is pinned through `toSQL()` (no database here,
// the project's store-spec approach); the view and the worklist are read
// through the in-memory world, never a stubbed store. Expected values are
// literals from the spec.

const MARCH = new Date('2026-03-10T10:00:00Z'); // step 1 open

const catalog: FieldCatalog = shapeCatalog(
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
const PROGRAMS = [{ id: 1, code: 'SP01', name: 'Mango' }];
const RESULT_TYPES = [{ key: 'policy_change', name: 'Policy change' }];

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
const assessor = (id: number) =>
  userOf(id, [assignment('ASSESSOR', 'policy_change')], [1]);
const items = (): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: 'view_only' as const,
    isCore: false,
    isAiInput: false,
  }));

let nextId = 1;
async function setup() {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: defaultFakeSteps(),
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
    { id: 11, nickname: 'Beto' },
    { id: 12, nickname: 'Zed' },
  );
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
  const snapshots = new FakeSnapshotStore();
  const catalogs = {
    forYear: () => Promise.resolve(catalog),
  } satisfies FieldCatalogSource;
  const catalogService = {
    listSciencePrograms: () => Promise.resolve(PROGRAMS),
    listResultTypes: () => Promise.resolve(RESULT_TYPES),
  } as unknown as CatalogService;
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    snapshots,
    catalogs,
    new FakeFieldConfigEffective(world),
    catalogService,
    new AuthorizationService(),
    () => MARCH,
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
  );
  const worklist = new WorklistService(
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    catalogService,
    new AuthorizationService(),
    () => MARCH,
  );
  const add = async (
    resultCode: number,
    assessment?: Partial<FakeAssessment>,
    extra: Partial<FakeMembership> = {},
  ) => {
    const id = nextId++;
    const real = await runRealLoad(
      [
        {
          resultId: resultCode - 4000,
          values: { 'general.title': `Result ${resultCode}` },
          resultTypeKey: 'policy_change',
        },
      ],
      { loadId: id },
    );
    for (const snapshot of await real.snapshots.history(
      real.memberships[0]!.resultCode,
    )) {
      await snapshots.put(snapshot);
    }
    world.memberships.push({
      id,
      timelineId: 1,
      resultCode,
      title: `Title ${resultCode}`,
      programId: 1,
      resultTypeKey: 'policy_change',
      snapshotSk: real.memberships[0]!.snapshotSk,
      ...extra,
    });
    if (assessment !== undefined) {
      world.assessments.push({
        id: 700 + id,
        membershipId: id,
        stepPosition: 1,
        status: 'pending',
        ...assessment,
      });
    }
    return id;
  };
  return { world, service, worklist, add };
}

const FIRST_END = {
  furtherAssessment: true,
  firstEndedBy: 10,
  firstEndedAt: new Date('2026-03-09T08:00:00.000Z'),
  firstEndOutcome: 'returned' as const,
};

describe('the view of a first-ended result (FR-2, FR-8, FR-9)', () => {
  it('the first-end reviewer reads it read only with awaiting_second_reviewer, and nothing to do', async () => {
    const { service, add } = await setup();
    await add(5001, FIRST_END);

    const view = await service.open(assessor(10), 1, 5001);

    expect(view.writable).toBe(false);
    expect(view.readOnlyReason).toBe('awaiting_second_reviewer');
    expect(view.header).toMatchObject({
      furtherAssessment: true,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'returned',
      canValidateFirst: false,
      canSetFlag: false,
    });
    // The final finisher stays empty and the status stays pending (DD-2, DD-5).
    expect(view.assessment).toMatchObject({
      status: 'pending',
      assessedBy: null,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'returned',
    });
  });

  it('another assessor may validate the first assessment and writes as a second reviewer', async () => {
    const { service, add } = await setup();
    await add(5001, FIRST_END);

    const view = await service.open(assessor(11), 1, 5001);

    expect(view.writable).toBe(true);
    expect(view.readOnlyReason).toBeNull();
    expect(view.header).toMatchObject({
      furtherAssessment: true,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      firstEndOutcome: 'returned',
      canValidateFirst: true,
      canSetFlag: false,
    });
  });

  it('a marked result with no first end: the reviewer may still set the flag, nothing waits', async () => {
    const { service, add } = await setup();
    await add(5001, { furtherAssessment: true });

    const view = await service.open(assessor(10), 1, 5001);

    expect(view.header).toMatchObject({
      furtherAssessment: true,
      firstAssessedBy: null,
      firstEndOutcome: null,
      canValidateFirst: false,
      canSetFlag: true,
    });
    expect(view.readOnlyReason).toBeNull();
  });

  it('an unmarked result answers as before: no flag, no first end, the summary carries no new member', async () => {
    const { service, add } = await setup();
    await add(5001, { status: 'quality_assessed', finishedBy: 11 });

    const view = await service.open(assessor(10), 1, 5001);

    expect(view.header.furtherAssessment).toBe(false);
    expect(view.header.firstAssessedBy).toBeNull();
    expect(view.readOnlyReason).toBe('finished');
    expect(Object.keys(view.assessment!).sort()).toEqual([
      'assessedBy',
      'finishedAt',
      'status',
    ]);
  });

  it('after the final end the first-end reviewer is no longer waiting, and both names read', async () => {
    const { service, add } = await setup();
    await add(5001, {
      ...FIRST_END,
      status: 'returned',
      finishedBy: 11,
      finishedAt: new Date('2026-03-09T09:00:00.000Z'),
    });

    const view = await service.open(assessor(10), 1, 5001);

    expect(view.readOnlyReason).toBe('finished');
    expect(view.header.canValidateFirst).toBe(false);
    expect(view.assessment).toMatchObject({
      assessedBy: { id: 11, nickname: 'Beto' },
      firstAssessedBy: { id: 10, nickname: 'Ana' },
    });
  });

  it('never leaks a name or an email beyond the nickname', async () => {
    const { service, add } = await setup();
    await add(5001, FIRST_END);
    const view = await service.open(assessor(11), 1, 5001);
    expect(JSON.stringify(view)).not.toMatch(/example\.org|user1[01]@/);
  });
});

describe('the worklist of a first-ended result (FR-8, FR-9, P-17)', () => {
  it('a seeded first-ended row reads back firstAssessedBy and awaitingSecond: true', async () => {
    const { worklist, add } = await setup();
    await add(1, FIRST_END);
    await add(2, { furtherAssessment: true });
    await add(3);

    const page = await worklist.list(assessor(11), 1);
    const byCode = new Map(page.rows.map((row) => [row.resultCode, row]));

    expect(byCode.get(1)).toMatchObject({
      furtherAssessment: true,
      firstAssessedBy: { id: 10, nickname: 'Ana' },
      awaitingSecond: true,
      assessedBy: null,
      status: 'pending',
    });
    expect(byCode.get(2)).toMatchObject({
      furtherAssessment: true,
      firstAssessedBy: null,
      awaitingSecond: false,
    });
    expect(byCode.get(3)).toMatchObject({
      furtherAssessment: false,
      firstAssessedBy: null,
      awaitingSecond: false,
    });
  });

  it('a final end clears awaitingSecond', async () => {
    const { worklist, add } = await setup();
    await add(1, { ...FIRST_END, status: 'quality_assessed', finishedBy: 11 });
    const [row] = (await worklist.list(assessor(10), 1)).rows;
    expect(row).toMatchObject({
      awaitingSecond: false,
      assessedBy: { id: 11, nickname: 'Beto' },
      firstAssessedBy: { id: 10, nickname: 'Ana' },
    });
  });

  it('sorting by assessedBy still orders by the final finisher, not by the first-end reviewer', async () => {
    const { worklist, add } = await setup();
    // Final finishers Beto and Zed; first-end reviewers in the opposite order.
    await add(1, {
      ...FIRST_END,
      firstEndedBy: 12,
      status: 'quality_assessed',
      finishedBy: 11,
    });
    await add(2, {
      ...FIRST_END,
      firstEndedBy: 10,
      status: 'quality_assessed',
      finishedBy: 12,
    });
    const page = await worklist.list(assessor(10), 1, {
      sort: 'assessedBy',
      dir: 'asc',
    } as never);
    expect(page.rows.map((row) => row.resultCode)).toEqual([1, 2]);
  });
});

describe('the SQL of the real adapters carries the new columns (S-1, P-13)', () => {
  const db = drizzle.mock() as unknown as DrizzleDB;
  const access = resolveAccess(
    {
      assignments: [
        {
          roleCode: 'ASSESSOR',
          roleIsActive: true,
          isActive: true,
          revokedAt: null,
          resultTypeKey: 'policy_change',
          programId: null,
        },
      ],
      programScope: [1],
      exclusions: [],
    },
    ['ASSESSOR'],
    false,
  );

  it('the membership statement selects the five columns and joins users a second time for the first-end nickname', () => {
    const { sql: text } = new DrizzleAssessmentStore(db)
      .buildMembershipQuery({
        timelineId: 7,
        resultCode: 5001,
        access,
        round: null,
        assessmentStepPosition: 1,
        roundTwoStepPositions: [],
      })
      .toSQL();
    for (const column of [
      '`result_assessments`.`further_assessment`',
      '`result_assessments`.`first_ended_by`',
      '`result_assessments`.`first_ended_as_admin`',
      '`result_assessments`.`first_end_outcome`',
    ]) {
      expect(text).toContain(column);
    }
    expect(text).toContain(
      'left join `users` `first_end_user` on `first_end_user`.`id` = `result_assessments`.`first_ended_by`',
    );
    expect(text).toContain('`first_end_user`.`nickname`');
  });

  it('the worklist page statement joins the first-end reviewer and still sorts assessedBy by the final finisher', () => {
    const store = new DrizzleWorklistStore(db);
    const { sql: text } = store
      .buildPageQuery({
        timelineId: 7,
        userId: 10,
        access,
        assessmentStepPosition: 1,
        roundTwoStepPositions: [],
        clarificationWindowOpen: false,
        hideAutoValidated: true,
        filters: { statuses: [], programIds: [], resultTypeKeys: [], q: null },
        sort: {
          key: 'assessedBy',
          dir: 'asc',
          programOrder: [],
          resultTypeOrder: [],
        },
        after: null,
        take: 26,
      })
      .toSQL();
    expect(text).toContain(
      'left join `users` `first_end_user` on `first_end_user`.`id` = `result_assessments`.`first_ended_by`',
    );
    expect(text).toContain('`first_end_user`.`nickname`');
    expect(text).toContain("order by COALESCE(`users`.`nickname`, '')");
  });
});
