// @akili-spec changes/round-one-finish-all-fields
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

// RFA-R-3 / RFA-NFR-1 (round-one-finish-all-fields T-3): the answer of
// `AssessmentService.open` for a round-1 result is pinned BEFORE the round-1
// fields are split into a helper shared with the sign-off. The snapshot file
// beside this spec was taken on the unextracted code and is committed apart
// from the refactor; a regenerated snapshot proves nothing, so it is never
// updated to make this spec pass. The world below carries what the helper
// reads: a re-locked change (Reporting's day and current value), an empty
// optional field, the Theory of Change branch (one value absent), a field
// `visible_when` keeps and one it drops, a green, a core field, an open
// comment, a withdrawn comment and a deleted one.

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

const ASSESSED = [
  'general.title',
  'general.description', // empty optional
  'general.gender_tag',
  'general.gender_impact_areas', // visible_when: gender_tag = 3 (kept)
  'general.climate_tag',
  'general.climate_impact_areas', // visible_when: climate_tag = 3 (dropped)
  'general.lead_contact_person', // core
  'contributors.centers',
  'toc.planned_result', // ToC branch
  'toc.narrative', // ToC branch, absent from the snapshot
  'policy_change.policy_type',
];
const VIEW_ONLY = ['policy_change.usd_amount'];
const CORE = ['general.lead_contact_person'];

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

const snapshotValues = {
  'general.title': 'A policy on seeds',
  'general.description': '',
  'general.gender_tag': 3,
  'general.gender_impact_areas': [1, 2],
  'general.climate_tag': 1,
  'general.lead_contact_person': 7,
  'contributors.centers': [{ center: 4 }],
  'toc.planned_result': true,
  'policy_change.policy_type': 2,
  'policy_change.usd_amount': 100,
};

function setup(options: { relocked: boolean; assessment: boolean }) {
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
  world.users.push({ id: 10, nickname: 'Ana' }, { id: 11, nickname: 'Bea' });
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
  const details = vi.fn().mockResolvedValue({
    results: [
      {
        resultId: 5001,
        values: {
          'general.title': 'A policy on seeds, edited',
          'policy_change.policy_type': 3,
        },
      },
    ],
  });
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    {
      get: () =>
        Promise.resolve({
          values: structuredClone(snapshotValues),
        } as unknown as ResultSnapshotRecord),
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
    { details } as never,
    undefined,
    new InMemoryRelockStore(world),
  );
  const membership: FakeMembership = {
    id: 1,
    timelineId: 1,
    resultCode: 5001,
    title: 'Title 5001',
    programId: 1,
    resultTypeKey: 'policy_change',
  };
  world.memberships.push(membership);
  if (options.assessment) {
    world.assessments.push({
      id: 1000,
      membershipId: 1,
      stepPosition: 1,
      status: 'pending',
    });
    world.validations.push(
      { assessmentId: 1000, fieldKey: 'general.title', validated: true },
      { assessmentId: 1000, fieldKey: 'general.gender_tag', validated: false },
      { assessmentId: 1000, fieldKey: 'toc.planned_result', validated: true },
    );
    world.comments.push(
      {
        id: 1,
        assessmentId: 1000,
        authorId: 10,
        state: 'open',
        fieldKey: 'general.title',
        body: 'Please check the title',
        createdAt: new Date('2026-11-13T08:00:00Z'),
        valueCopy: { value: 'A policy on seeds' },
      },
      {
        id: 2,
        assessmentId: 1000,
        authorId: 11,
        state: 'withdrawn',
        fieldKey: 'general.description',
        body: 'Withdrawn comment',
        createdAt: new Date('2026-11-13T08:30:00Z'),
        withdrawnAt: new Date('2026-11-13T09:00:00Z'),
        valueCopy: { value: '' },
      },
      {
        id: 3,
        assessmentId: 1000,
        authorId: 10,
        state: 'open',
        fieldKey: 'general.climate_tag',
        body: 'Deleted comment',
        createdAt: new Date('2026-11-13T08:45:00Z'),
        deletedAt: new Date('2026-11-13T09:15:00Z'),
        deletedBy: 10,
      },
    );
  }
  if (options.relocked) {
    world.reportingChanges.push(
      {
        timelineResultId: 1,
        fieldKey: 'general.title',
        detectedAt: new Date('2026-12-14T09:30:00Z'),
      },
      {
        timelineResultId: 1,
        fieldKey: 'policy_change.policy_type',
        detectedAt: new Date('2026-12-14T09:30:00Z'),
      },
    );
    world.relocks.push({
      reopenId: 1,
      timelineResultId: 1,
      resultId: 5001,
      phaseYear: 2026,
      status: 'taken',
      reason: null,
      createdAt: new Date('2026-11-10T08:00:00Z'),
      answeredAt: null,
    });
  }
  return { service, world, details };
}

describe('open() for a round-1 result, pinned before the helper extraction', () => {
  it('answers the same view for a re-locked result with a started assessment', async () => {
    const { service, details } = setup({ relocked: true, assessment: true });

    const view = await service.open(assessor, 1, 5001);

    expect(view).toMatchSnapshot();
    // Reporting's current value is read once, by the page's own path.
    expect(details).toHaveBeenCalledTimes(1);
    // The withdrawn comment rides on its field; the deleted one does not.
    const fields = [...view.sections.flatMap((s) => s.fields), ...view.other];
    const byKey = new Map(fields.map((f) => [f.key, f]));
    expect(byKey.get('general.description')?.comments).toHaveLength(1);
    expect(byKey.has('general.climate_impact_areas')).toBe(false);
    expect(byKey.get('general.climate_tag')?.comments).toHaveLength(0);
    expect(byKey.get('general.title')?.changedInReporting).toEqual({
      detectedAt: '2026-12-14T09:30:00.000Z',
      value: 'A policy on seeds, edited',
    });
  });

  it('answers the same view for a result nobody started, with no re-lock', async () => {
    const { service, details } = setup({ relocked: false, assessment: false });

    const view = await service.open(assessor, 1, 5001);

    expect(view).toMatchSnapshot();
    expect(details).not.toHaveBeenCalled();
  });
});
