// @akili-spec changes/review-live-presence
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import {
  applicableFields,
  shapeCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import { AuthorizationService } from '../users/authorization.service.js';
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
} from '../../test/support/in-memory-assessment.js';
import { runRealLoad } from '../../test/support/real-load-writer.js';
import { AssessmentService } from './assessment.service.js';

// FR-2, DD-4, W-2: `readAt` is the clock read BEFORE the first statement of `open`,
// floored to the second, minus 2 s. The clock here advances 3 s on every store call, so a
// stamp taken after any read would be later than the one this test expects.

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
const items = (): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: 'view_only',
    isCore: false,
    isAiInput: false,
  }));

const assessor = {
  id: 10,
  email: 'user10@example.org',
  firstName: 'First',
  lastName: 'Last',
  nickname: 'Ana',
  authSource: 'custom',
  isActive: true,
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
} as AuthenticatedUser;

describe('AssessmentService.open: readAt', () => {
  it('stamps readAt before the first store call: floor(first clock read) minus 2 s, however long the reads take', async () => {
    const base = Date.parse('2026-03-15T10:00:07.800Z');
    let advanced = 0;
    const clock = () => new Date(base + advanced);

    const world = new InMemoryAssessmentWorld();
    const snapshots = new FakeSnapshotStore();
    world.timelines.push({
      id: 1,
      name: 'Official',
      kind: 'official',
      steps: defaultFakeSteps(),
    });
    world.timelineUsers.push({
      timelineId: 1,
      userId: 10,
      roleCode: 'ASSESSOR',
    });
    world.users.push({ id: 10, nickname: 'Ana' });
    world.fieldConfigItems['policy_change'] = items();
    world.versionItems[1] = { policy_change: items() };
    const real = await runRealLoad([
      { resultId: 1001, values: { 'general.title': 'T' } },
    ]);
    const written = real.memberships[0]!;
    for (const snapshot of await real.snapshots.history(written.resultCode)) {
      await snapshots.put(snapshot);
    }
    world.memberships.push({
      id: 1,
      timelineId: 1,
      resultCode: written.resultCode,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
      snapshotSk: written.snapshotSk,
    });

    // Every statement the worklist store runs moves the clock on by 3 s.
    const worklist = new InMemoryWorklistStore(world);
    const findTimelines = worklist.findTimelines.bind(worklist);
    worklist.findTimelines = (...args) => {
      advanced += 3000;
      return findTimelines(...args);
    };
    const store = new InMemoryAssessmentStore(world);
    const findMembership = store.findMembership.bind(store);
    store.findMembership = (...args) => {
      advanced += 3000;
      return findMembership(...args);
    };

    const service = new AssessmentService(
      store,
      worklist,
      new InMemoryTimelineLoads(world),
      snapshots,
      {
        forYear: vi.fn(() => Promise.resolve(catalog)),
      } satisfies FieldCatalogSource,
      new FakeFieldConfigEffective(world),
      {
        listSciencePrograms: () =>
          Promise.resolve([{ id: 1, code: 'SP01', name: 'Mango' }]),
        listResultTypes: () =>
          Promise.resolve([{ key: 'policy_change', name: 'Policy change' }]),
      } as unknown as CatalogService,
      new AuthorizationService(),
      clock,
      new InMemoryAssessmentUnitOfWork(world),
      noReleaseDispatch,
    );

    const view = await service.open(assessor, 1, written.resultCode);

    expect(advanced).toBeGreaterThan(0);
    expect(view.readAt).toBe('2026-03-15T10:00:05.000Z');
  });
});
