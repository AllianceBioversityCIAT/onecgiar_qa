// @akili-spec changes/reopen-step-one
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  applicableFields,
  shapeCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import { AuthorizationService } from '../users/authorization.service.js';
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
import { InMemoryRelockStore } from '../../test/support/in-memory-relock.js';
import { AssessmentService } from './assessment.service.js';

// FR-6 *Program edited before the re-lock* (reopen-step-one T-10; design 7
// *Review page view for a re-locked round-1 result*): the round-1 view of a
// result whose re-lock was `taken` carries `changedInReporting` on the fields the
// re-lock outbox recorded, with Reporting's current value. Every case goes
// through `AssessmentService.open`; nothing injects the tag into the view.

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
const KEY = applicable[0]!;
const OTHER_KEY = applicable[1]!;
const items = (): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: 'assessed',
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
const DETECTED = new Date('2026-12-14T09:30:00Z');

function setup(feed?: { details: ReturnType<typeof vi.fn> }) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: [
      {
        position: 1,
        name: 'Step 1',
        audience: 'assessors',
        opensAt: '2026-11-12T09:00' as RomeMinute,
        closesAt: '2026-11-20T17:30' as RomeMinute,
      },
    ],
  });
  world.timelineUsers.push({ timelineId: 1, userId: 10, roleCode: 'ASSESSOR' });
  world.users.push({ id: 10, nickname: 'Ana' });
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
  const warn = vi.fn();
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    {
      get: () => Promise.resolve({ values: {} } as ResultSnapshotRecord),
    } as unknown as SnapshotStore,
    { forYear: () => Promise.resolve(catalog) } satisfies FieldCatalogSource,
    new FakeFieldConfigEffective(world),
    {
      listSciencePrograms: () => Promise.resolve([]),
      listResultTypes: () => Promise.resolve([]),
    } as unknown as CatalogService,
    new AuthorizationService(),
    () => new Date('2026-11-13T10:00:00Z'),
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
    feed as never,
    undefined,
    new InMemoryRelockStore(world),
  );
  (service as unknown as { logger: { warn: unknown } }).logger.warn = warn;
  const membership: FakeMembership = {
    id: 1,
    timelineId: 1,
    resultCode: 5001,
    title: 'Title 5001',
    programId: 1,
    resultTypeKey: 'policy_change',
  };
  world.memberships.push(membership);
  world.reportingChanges.push(
    { timelineResultId: 1, fieldKey: KEY, detectedAt: DETECTED },
    { timelineResultId: 1, fieldKey: OTHER_KEY, detectedAt: DETECTED },
  );
  const relock = (status: 'pending' | 'taken' | 'not_taken') =>
    world.relocks.push({
      reopenId: 1,
      timelineResultId: 1,
      resultId: 5001,
      phaseYear: 2026,
      status,
      reason: null,
      createdAt: new Date('2026-11-10T08:00:00Z'),
      answeredAt: null,
    });
  const tags = async () => {
    const view = await service.open(assessor, 1, 5001);
    return Object.fromEntries(
      [...view.sections.flatMap((s) => s.fields), ...view.other].map((f) => [
        f.key,
        f.changedInReporting,
      ]),
    );
  };
  return { relock, tags, warn };
}

describe('a round-1 result re-locked in Reporting (FR-6)', () => {
  it('shows the changed fields with the day and Reporting current value, read once for the changed keys', async () => {
    const details = vi.fn().mockResolvedValue({
      results: [
        { resultId: 5001, values: { [KEY]: 'New title', [OTHER_KEY]: 'Two' } },
      ],
    });
    const { relock, tags } = setup({ details });
    relock('taken');

    const shown = await tags();

    expect(shown[KEY]).toEqual({
      detectedAt: '2026-12-14T09:30:00.000Z',
      value: 'New title',
    });
    expect(shown[OTHER_KEY]).toEqual({
      detectedAt: '2026-12-14T09:30:00.000Z',
      value: 'Two',
    });
    expect(details).toHaveBeenCalledTimes(1);
    expect(details).toHaveBeenCalledWith({
      phaseYear: 2026,
      resultIds: [5001],
      fieldKeys: [KEY, OTHER_KEY].sort(),
    });
  });

  it('keeps the tag without a value when Reporting is down, and the view still answers', async () => {
    const details = vi.fn().mockRejectedValue(new Error('down'));
    const { relock, tags, warn } = setup({ details });
    relock('taken');

    const shown = await tags();

    expect(shown[KEY]).toEqual({ detectedAt: '2026-12-14T09:30:00.000Z' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toBe(
      'round_one_relock_values_failed membership=1 Error',
    );
  });

  it.each(['pending', 'not_taken', 'none'] as const)(
    'a result with %s re-lock shows no tag and asks Reporting nothing',
    async (status) => {
      const details = vi.fn();
      const { relock, tags } = setup({ details });
      if (status !== 'none') relock(status);

      const shown = await tags();

      expect(Object.values(shown).filter((t) => t !== undefined)).toEqual([]);
      expect(details).not.toHaveBeenCalled();
    },
  );
});
