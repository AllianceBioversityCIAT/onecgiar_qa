// @akili-spec assessment/step-1-assessment
import { readFileSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { FieldConfigCatalogMissingError } from '../admin-config/admin-config.errors.js';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import {
  applicableFields,
  shapeCatalog,
  type FieldCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { FieldVisibility } from '../admin-config/field-config/field-config-rules.js';
import { AuthorizationService } from '../users/authorization.service.js';
import type { AssignmentView } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import { UpstreamUnavailableError } from '../users/catalogs/catalogs.errors.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { FakeSnapshotStore } from '../../test/support/fake-snapshot-store.js';
import {
  defaultFakeSteps,
  FakeFieldConfigEffective,
  InMemoryAssessmentStore,
  InMemoryAssessmentUnitOfWork,
  noReleaseDispatch,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { runRealLoad } from '../../test/support/real-load-writer.js';
import type { FeedLabels } from '../ingestion/results-feed.port.js';
import {
  AssessmentNoFieldConfigError,
  AssessmentNotFoundError,
} from './assessment.errors.js';
import type { ReviewerCaller } from './acting-role.js';
import { AssessmentService } from './assessment.service.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { RoleCode } from '../users/permissions.js';

// The read use case over the in-memory world (T-9): the 404 that never tells
// "outside your scope" from "does not exist", the 409 and 503 before any
// structure, the snapshot read through the real writer's key, the hidden fields
// that never leave the service, and the statement budget (NFR-2). Expected
// values are written out; the catalog is the real 2026 fixture.

const MARCH = new Date('2026-03-10T10:00:00Z'); // step 1 (assessors) open
const APRIL = new Date('2026-04-10T10:00:00Z'); // step 1 closed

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

const PROGRAMS = [
  { id: 1, code: 'SP01', name: 'Mango' },
  { id: 2, code: 'SP02', name: 'Zebra' },
];
const RESULT_TYPES = [{ key: 'policy_change', name: 'Policy change' }];

const assignment = (
  roleCode: string,
  resultTypeKey: string | null,
): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey,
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
const assessorA = () =>
  userOf(10, [assignment('ASSESSOR', 'policy_change')], [1]);
const admin = () => userOf(99, [assignment('ADMIN', null)]);

function items(
  overrides: Record<string, FieldVisibility | { core: true }> = {},
  fallback: FieldVisibility = 'view_only',
): ConfigItem[] {
  return applicable.map((fieldKey) => {
    const o = overrides[fieldKey];
    const visibility: FieldVisibility =
      o === undefined ? fallback : typeof o === 'string' ? o : 'assessed';
    return {
      resultTypeKey: 'policy_change',
      fieldKey,
      visibility,
      isCore: typeof o === 'object',
      isAiInput: false,
    };
  });
}

let nextId = 1;
function setup(
  now: Date = MARCH,
  snapshots: FakeSnapshotStore = new FakeSnapshotStore(),
  reportingResultUrl?: string,
  reportingIpsrResultUrl?: string,
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: defaultFakeSteps(),
  });
  world.timelineUsers.push({ timelineId: 1, userId: 10, roleCode: 'ASSESSOR' });
  world.users.push({ id: 10, nickname: 'Ana' }, { id: 99, nickname: 'Ada' });
  world.fieldConfigItems['policy_change'] = items();
  // The version an assessment pinned is a different read: version 1 holds the same items by default.
  world.versionItems[1] = { policy_change: items() };
  const catalogs = {
    forYear: vi.fn(() => Promise.resolve(catalog)),
  } satisfies FieldCatalogSource;
  const service = new AssessmentService(
    new InMemoryAssessmentStore(world),
    new InMemoryWorklistStore(world),
    new InMemoryTimelineLoads(world),
    snapshots,
    catalogs,
    new FakeFieldConfigEffective(world),
    {
      listSciencePrograms: () => Promise.resolve(PROGRAMS),
      listResultTypes: () => Promise.resolve(RESULT_TYPES),
    } as unknown as CatalogService,
    new AuthorizationService(),
    () => now,
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
    undefined,
    reportingResultUrl === undefined
      ? undefined
      : { apiKey: undefined, reportingResultUrl, reportingIpsrResultUrl },
  );
  /**
   * A membership in timeline 1 whose snapshot was written by the REAL
   * LoadRunner (one run per result, a load id of its own): the `snapshot_sk`
   * kept on the membership is the runner's key, never a hand-built one.
   */
  const add = async (
    resultCode: number,
    values: Record<string, unknown> = {
      'general.title': `Result ${resultCode}`,
    },
    extra: Partial<FakeMembership> = {},
    labels?: FeedLabels,
  ) => {
    const id = nextId++;
    const real = await runRealLoad(
      [
        {
          resultId: resultCode - 4000,
          values,
          resultTypeKey: extra.resultTypeKey ?? 'policy_change',
          ...(labels === undefined ? {} : { labels }),
        },
      ],
      { loadId: id },
    );
    const written = real.memberships[0]!;
    for (const snapshot of await real.snapshots.history(written.resultCode)) {
      await snapshots.put(snapshot);
    }
    const membership: FakeMembership = {
      id,
      timelineId: 1,
      resultCode,
      title: `Title ${resultCode}`,
      programId: 1,
      resultTypeKey: 'policy_change',
      snapshotSk: written.snapshotSk,
      ...extra,
    };
    world.memberships.push(membership);
    return membership;
  };
  return { world, service, snapshots, catalogs, add };
}

const fieldOf = (
  view: { sections: Array<{ fields: Array<{ key: string }> }> },
  key: string,
) => view.sections.flatMap((s) => s.fields).find((f) => f.key === key);

/** What the filter and the interceptor would send: status and body of an HTTP exception. */
async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const http = error as {
      getStatus?: () => number;
      getResponse?: () => unknown;
    };
    return JSON.stringify({
      name: (error as Error).constructor.name,
      status: http.getStatus?.(),
      body: http.getResponse?.(),
    });
  }
  throw new Error('expected a refusal');
}

describe('FR-8: the view of an assessment', () => {
  it('returns the header, the sections in catalog order and the writable flag for an in-scope result', async () => {
    const { service, add } = setup();
    await add(5001, { 'general.title': 'A title' });

    const view = await service.open(assessorA(), 1, 5001);

    expect(view.header).toEqual({
      resultCode: 5001,
      title: 'Title 5001',
      program: { id: 1, code: 'SP01', name: 'Mango' },
      resultType: { key: 'policy_change', label: 'Policy change' },
      timeline: { id: 1, name: 'Official' },
      step: { position: 1, name: 'Step 1' },
      status: 'pending',
      reviewerRole: 'ASSESSOR',
      reportingUrl: null,
      canDeleteComments: false,
    });
    expect(view.sections.map((s) => s.key)).toEqual([
      'general_information',
      'theory_of_change',
      'contributors_partners',
      'geographic_location',
      'policy_change_info',
      'evidence',
    ]);
    expect(fieldOf(view, 'general.title')).toMatchObject({
      value: 'A title',
      notApplicable: false,
    });
    expect(view.writable).toBe(true);
    expect(view.readOnlyReason).toBeNull();
    expect(view.assessment).toBeNull();
  });

  // @akili-spec changes/review-open-in-reporting (FR-2)
  it('fills header.reportingUrl from the configured template', async () => {
    const { service, add } = setup(
      MARCH,
      new FakeSnapshotStore(),
      'https://reporting.example.org/result/{resultCode}/general-information',
    );
    await add(5001);

    const view = await service.open(assessorA(), 1, 5001);

    expect(view.header.reportingUrl).toBe(
      'https://reporting.example.org/result/5001/general-information',
    );
  });

  // @akili-spec changes/cycle-reporting-phase (FR-3)
  it('adds the phase of the membership cycle to header.reportingUrl, and nothing when the cycle has none', async () => {
    const template =
      'https://reporting.example.org/result/{resultCode}/general-information';
    const withPhase = setup(MARCH, new FakeSnapshotStore(), template);
    withPhase.world.timelines[0]!.reportingPhaseId = 36;
    await withPhase.add(5001);
    const without = setup(MARCH, new FakeSnapshotStore(), template);
    await without.add(5001);

    expect(
      (await withPhase.service.open(assessorA(), 1, 5001)).header.reportingUrl,
    ).toBe(
      'https://reporting.example.org/result/5001/general-information?phase=36',
    );
    expect(
      (await without.service.open(assessorA(), 1, 5001)).header.reportingUrl,
    ).toBe('https://reporting.example.org/result/5001/general-information');
  });

  // @akili-spec bugfix/open-in-reporting-ipsr (FR-1)
  it('opens an innovation package on the IPSR link with the IPSR phase, not the result-detail link', async () => {
    const { service, world, add } = setup(
      MARCH,
      new FakeSnapshotStore(),
      'https://reporting.cgiar.org/result/result-detail/{resultCode}/general-information',
      'https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information',
    );
    // The in-memory store reads the phases from the membership's timeline.
    Object.assign(world.timelines[0]!, {
      reportingPhaseId: 8,
      reportingIpsrPhaseId: 9,
    });
    world.fieldConfigItems['innovation_package'] = [];
    world.versionItems[1] = { ...world.versionItems[1], innovation_package: [] };
    await add(28866, undefined, { resultTypeKey: 'innovation_package' });

    const view = await service.open(
      userOf(10, [assignment('ASSESSOR', 'innovation_package')], [1]),
      1,
      28866,
    );

    expect(view.header.reportingUrl).toBe(
      'https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9',
    );
  });

  it('falls back to the snapshot title when the membership has none yet', async () => {
    const { service, add } = setup();
    await add(5001, { 'general.title': 'From the snapshot' }, { title: null });
    expect((await service.open(assessorA(), 1, 5001)).header.title).toBe(
      'From the snapshot',
    );
  });

  it('shows the labels Reporting sent, keyed by control list, to the fields that name that list, and null to the others', async () => {
    const { service, add } = setup();
    // The shape of FR-20: `{ control list: { id: label } }`. `general.primary_program` has `control_list: "initiatives"`.
    await add(
      5001,
      { 'general.primary_program': 1, 'general.title': 'T' },
      {},
      {
        initiatives: { '1': 'SP01 Mango' },
        centers: { '9': 'CIAT' },
      },
    );
    const view = await service.open(assessorA(), 1, 5001);
    expect(fieldOf(view, 'general.primary_program')).toMatchObject({
      labels: { initiatives: { '1': 'SP01 Mango' } },
    });
    expect(fieldOf(view, 'general.title')).toMatchObject({ labels: null });
  });

  it('lists the snapshot keys the catalog lacks under other, and a missing key reads Not applicable', async () => {
    const { service, add } = setup();
    await add(5001, { 'legacy.field': 'x' });
    const view = await service.open(assessorA(), 1, 5001);
    expect(view.other.map((f) => f.key)).toEqual(['legacy.field']);
    expect(fieldOf(view, 'general.title')).toMatchObject({
      notApplicable: true,
      value: null,
    });
  });

  it('carries the validations, the comments, the end and who ended it of an existing assessment', async () => {
    const { world, service, add } = setup();
    // The assessment pinned version 1: that is the configuration the view follows.
    world.versionItems[1] = {
      policy_change: items({ 'general.title': { core: true } }),
    };
    const membership = await add(5001, { 'general.title': 'Old title' });
    world.assessments.push({
      id: 70,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'returned',
      finishedBy: 10,
      finishedAt: new Date('2026-03-09T08:00:00.000Z'),
    });
    // The reviewers table is what "Assessed by" reads (design 7.10): the row the migration backfills for a finisher.
    world.reviewers.push({
      assessmentId: 70,
      userId: 10,
      asAdmin: false,
      firstAt: new Date('2026-03-09T08:00:00.000Z'),
      lastAt: new Date('2026-03-09T08:00:00.000Z'),
      lastChangeAt: new Date('2026-03-09T08:00:00.000Z'),
      signedAt: new Date('2026-03-09T08:00:00.000Z'),
    });
    world.validations.push({
      assessmentId: 70,
      fieldKey: 'general.title',
      validated: true,
    });
    world.comments.push({
      id: 3,
      assessmentId: 70,
      authorId: 10,
      state: 'open',
      fieldKey: 'general.title',
      body: 'Please check',
      valueCopy: { value: 'Old title' },
    });

    const view = await service.open(assessorA(), 1, 5001);

    expect(fieldOf(view, 'general.title')).toMatchObject({
      mode: 'assessed',
      core: true,
      validated: true,
      comments: [
        {
          id: 3,
          author: { id: 10, nickname: 'Ana' },
          body: 'Please check',
          state: 'open',
          valueCopy: { value: 'Old title' },
        },
      ],
    });
    expect(view.assessment).toEqual({
      status: 'returned',
      assessedBy: [{ id: 10, nickname: 'Ana' }],
      signoffs: [
        {
          id: 10,
          nickname: 'Ana',
          signedAt: '2026-03-09T08:00:00.000Z',
          changedLaterBy: [],
        },
      ],
      finishedAt: '2026-03-09T08:00:00.000Z',
    });
    // F-034: step 1 is open, the program does not see the comments yet.
    expect(view.header.status).toBe('assessed');
    // FR-16: an ended assessment accepts no write.
    expect(view.writable).toBe(false);
    expect(view.readOnlyReason).toBe('finished');
  });

  // @akili-spec escalation/round-2-live-result-list (LRL-R-6): one status source for the row and the header.
  it.each([
    ['removed', 'removed'],
    ['not_submitted', 'removed_not_submitted'],
    [null, 'returned_to_program'],
  ] as const)(
    'a returned, not resubmitted membership with Reporting state %s reads %s in its header',
    async (reportingState, expected) => {
      const { world, service, add } = setup();
      const membership = await add(
        5001,
        { 'general.title': 'Old title' },
        { endReason: 'returned', reportingState },
      );
      world.assessments.push({
        id: 71,
        membershipId: membership.id,
        stepPosition: 1,
        status: 'returned',
        finishedBy: 10,
        finishedAt: new Date('2026-03-09T08:00:00.000Z'),
      });

      const view = await service.open(assessorA(), 1, 5001);

      expect(view.header.status).toBe(expected);
    },
  );

  it('F-034: a returned assessment reads Returned to program in its header once step 2 has started', async () => {
    const { world, service, add } = setup(APRIL);
    const membership = await add(5001, { 'general.title': 'Old title' });
    world.assessments.push({
      id: 72,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'returned',
      finishedBy: 10,
      finishedAt: new Date('2026-03-09T08:00:00.000Z'),
    });

    const view = await service.open(assessorA(), 1, 5001);

    expect(view.header.status).toBe('returned_to_program');
  });

  it('is read only outside the step window, with the reason, and still opens', async () => {
    const { service, add } = setup(APRIL);
    await add(5001);
    const view = await service.open(assessorA(), 1, 5001);
    expect(view.writable).toBe(false);
    expect(view.readOnlyReason).toBe('step_closed');
    expect(view.sections.length).toBeGreaterThan(0);
  });

  it('an ADMIN reads it read only, and the round asked for picks the membership (the latest by default)', async () => {
    const { service, add } = setup();
    await add(5001, { 'general.title': 'Round one' }, { round: 1 });
    await add(5001, { 'general.title': 'Round two' }, { round: 2 });

    const latest = await service.open(admin(), 1, 5001);
    expect(fieldOf(latest, 'general.title')).toMatchObject({
      value: 'Round two',
    });
    expect(latest.writable).toBe(false);
    expect(latest.readOnlyReason).toBe('admin_read_only');

    const first = await service.open(admin(), 1, 5001, 1);
    expect(fieldOf(first, 'general.title')).toMatchObject({
      value: 'Round one',
    });
  });

  // @akili-spec escalation/round-2-live-result-list (LRL-R-4): the view says which membership it replaced.
  it('previousMembershipId: the round-1 predecessor of a round-2 membership; null on round 1 and on a new round 2', async () => {
    const { service, add } = setup();
    const roundOne = await add(5001, { 'general.title': 'Round one' }, { round: 1 });
    const roundTwo = await add(5001, { 'general.title': 'Round two' }, { round: 2, previousMembershipId: roundOne.id });
    await add(5002, { 'general.title': 'New round two' }, { round: 2, previousMembershipId: null });

    const latest = await service.open(admin(), 1, 5001);
    expect(latest.previousMembershipId).toBe(roundOne.id);
    expect(roundTwo.previousMembershipId).toBe(roundOne.id);
    const first = await service.open(admin(), 1, 5001, 1);
    expect(first.previousMembershipId).toBeNull();
    const fresh = await service.open(admin(), 1, 5002);
    expect(fresh.previousMembershipId).toBeNull();
  });

  // @akili-spec escalation/round-2-live-result-list (LRL-R-4): a new membership's stored previous is the cycle's latest
  // of the code (load-rules DD-6, the snapshot comparison), on ANOTHER timeline. It is no earlier round of this one:
  // the view names it nowhere, else the Admin's switch offers a `?round=1` this timeline answers with a 404.
  it('previousMembershipId: null when the stored previous is a membership of another timeline (round 1, and a new round 2)', async () => {
    const { service, add } = setup();
    const elsewhere = await add(5003, { 'general.title': 'Other timeline' }, { timelineId: 2, round: 1, ended: true, endReason: 'timeline_closed' });
    await add(5003, { 'general.title': 'Round one here' }, { round: 1, previousMembershipId: elsewhere.id });
    const otherRoundTwo = await add(5004, { 'general.title': 'Other timeline, round two' }, { timelineId: 2, round: 2, ended: true, endReason: 'timeline_closed' });
    await add(5004, { 'general.title': 'New round two here' }, { round: 2, previousMembershipId: otherRoundTwo.id });
    const otherRoundOne = await add(5005, { 'general.title': 'Other timeline, round one' }, { timelineId: 2, round: 1, ended: true, endReason: 'timeline_closed' });
    await add(5005, { 'general.title': 'New round two here' }, { round: 2, previousMembershipId: otherRoundOne.id });

    expect((await service.open(admin(), 1, 5003)).previousMembershipId).toBeNull();
    expect((await service.open(admin(), 1, 5004)).previousMembershipId).toBeNull();
    expect((await service.open(admin(), 1, 5005)).previousMembershipId).toBeNull();
  });

  it('ignores `round` for a reviewer: their own row decides', async () => {
    const { service, add } = setup();
    await add(5001, { 'general.title': 'Round one' }, { round: 1 });
    await add(5001, { 'general.title': 'Round two' }, { round: 2 });
    const view = await service.open(assessorA(), 1, 5001, 2);
    expect(fieldOf(view, 'general.title')).toMatchObject({
      value: 'Round one',
    });
  });
});

describe('FR-9: hidden fields never leave the service', () => {
  it('drops a Hidden field and its value, and shows a Hidden toc.entries read only with all 3 contributions', async () => {
    const { world, service, add } = setup();
    world.fieldConfigItems['policy_change'] = items({
      'toc.entries': 'hidden',
      'general.description': 'hidden',
    });
    const entries = [{ id: 1 }, { id: 2 }, { id: 3 }];
    await add(5001, {
      'toc.entries': entries,
      'general.description': 'SECRET-HIDDEN-VALUE',
      'general.title': 'T',
    });

    const view = await service.open(assessorA(), 1, 5001);

    expect(fieldOf(view, 'toc.entries')).toMatchObject({
      mode: 'view',
      value: entries,
    });
    expect(fieldOf(view, 'general.description')).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('SECRET-HIDDEN-VALUE');
  });
});

describe('F-005: Hidden / View only moves of the latest version reach a kept version', () => {
  it('drops a field the latest version made Hidden from a result whose assessment pinned it View only (regression)', async () => {
    const { world, service, add } = setup();
    // Version 1, pinned by the assessment: the field is View only.
    world.versionItems[1] = {
      policy_change: items({ 'general.title': { core: true } }),
    };
    // The latest version, published after the timeline started: Hidden.
    world.latestVersionItems['policy_change'] = items({
      'general.title': { core: true },
      'general.description': 'hidden',
    });
    const membership = await add(5001, {
      'general.title': 'T',
      'general.description': 'HIDDEN-SINCE-V2',
    });
    world.assessments.push({
      id: 70,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'returned',
      finishedBy: 10,
      finishedAt: new Date('2026-03-09T08:00:00.000Z'),
    });

    const view = await service.open(assessorA(), 1, 5001);

    expect(fieldOf(view, 'general.description')).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('HIDDEN-SINCE-V2');
    // The Assessed core field stays as pinned.
    expect(fieldOf(view, 'general.title')).toMatchObject({
      mode: 'assessed',
      core: true,
    });
  });

  it('never makes a field Assessed for a result whose assessment pinned it View only', async () => {
    const { world, service, add } = setup();
    world.versionItems[1] = {
      policy_change: items({ 'general.title': 'view_only' }),
    };
    world.latestVersionItems['policy_change'] = items({
      'general.title': { core: true },
    });
    const membership = await add(5001, { 'general.title': 'T' });
    world.assessments.push({
      id: 70,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
    });

    const view = await service.open(assessorA(), 1, 5001);

    expect(fieldOf(view, 'general.title')).toMatchObject({
      mode: 'view',
      core: false,
    });
  });
});

describe('F-012: a result nobody started reads the cycle LATEST version', () => {
  it('shows Assessed and core a field only the latest version made Assessed, and View only one it made View only', async () => {
    const { world, service, add } = setup();
    // What the started timeline keeps.
    world.fieldConfigItems['policy_change'] = items({
      'general.description': 'hidden',
      'general.title': 'view_only',
    });
    // The latest version, published after the timeline started.
    world.latestVersionItems['policy_change'] = items({
      'general.description': 'view_only',
      'general.title': { core: true },
    });
    await add(5001, { 'general.title': 'T', 'general.description': 'D' });

    const view = await service.open(assessorA(), 1, 5001);

    expect(fieldOf(view, 'general.title')).toMatchObject({
      mode: 'assessed',
      core: true,
    });
    expect(fieldOf(view, 'general.description')).toMatchObject({
      mode: 'view',
      value: 'D',
    });
  });
});

describe('FR-1: out of scope is the same 404 as a missing code', () => {
  it('answers a byte-equal refusal for every way of not seeing a result', async () => {
    const { world, service, add } = setup();
    await add(5001); // in scope
    await add(5002, undefined, { programId: 2 }); // outside the grant's program
    await add(5003, undefined, { resultTypeKey: 'innovation_use' });
    await add(5004, undefined, { status: 'not_in_qa' });
    await add(5005, undefined, { round: 2 });
    world.timelines.push({
      id: 2,
      name: 'Other',
      kind: 'additional',
      steps: defaultFakeSteps(),
    });
    world.memberships.push({
      id: 900,
      timelineId: 2,
      resultCode: 5006,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
    });

    const missing = await refusal(service.open(assessorA(), 1, 999999));
    expect(JSON.parse(missing)).toMatchObject({
      name: 'AssessmentNotFoundError',
      status: 404,
      body: { code: 'ASSESSMENT_NOT_FOUND' },
    });
    for (const attempt of [
      service.open(assessorA(), 1, 5002), // program outside the scope
      service.open(assessorA(), 1, 5003), // result type outside the grant
      service.open(assessorA(), 1, 5004), // not in QA
      service.open(assessorA(), 1, 5005), // a round the row does not work on
      service.open(assessorA(), 2, 5006), // a timeline they are not assigned to
      service.open(assessorA(), 77, 5001), // a timeline that does not exist
      service.open(userOf(11, []), 1, 5001), // no role at all
      service.open(admin(), 1, 5004), // an admin does not see not_in_qa either
    ]) {
      expect(await refusal(attempt)).toBe(missing);
    }
  });

  it('is never a 403', async () => {
    const { service, add } = setup();
    await add(5002, undefined, { programId: 2 });
    await expect(service.open(assessorA(), 1, 5002)).rejects.toBeInstanceOf(
      AssessmentNotFoundError,
    );
  });

  it('judges a revoked grant out of scope', async () => {
    const { service, add } = setup();
    await add(5001);
    const revoked = userOf(
      10,
      [{ ...assignment('ASSESSOR', 'policy_change'), isActive: false }],
      [1],
    );
    await expect(service.open(revoked, 1, 5001)).rejects.toBeInstanceOf(
      AssessmentNotFoundError,
    );
  });
});

describe('FR-8: no structure is guessed', () => {
  it('answers ASSESSMENT_NO_FIELD_CONFIG (409) when the timeline resolves to no version', async () => {
    const { world, service, add } = setup();
    await add(5001);
    world.noFieldConfigVersion = true;
    const error = await service.open(assessorA(), 1, 5001).catch((e) => e);
    expect(error).toBeInstanceOf(AssessmentNoFieldConfigError);
    expect((error as AssessmentNoFieldConfigError).getStatus()).toBe(409);
    expect((error as AssessmentNoFieldConfigError).getResponse()).toMatchObject(
      { code: 'ASSESSMENT_NO_FIELD_CONFIG' },
    );
  });

  it('answers 503 SERVICE_UNAVAILABLE when the catalog cannot be read', async () => {
    const { service, catalogs, add } = setup();
    await add(5001);
    catalogs.forYear.mockRejectedValueOnce(new UpstreamUnavailableError());
    const error = await service.open(assessorA(), 1, 5001).catch((e) => e);
    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect((error as UpstreamUnavailableError).getStatus()).toBe(503);
    expect((error as UpstreamUnavailableError).getResponse()).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('answers the 409 of no configuration when Reporting has no catalog for the year', async () => {
    const { service, catalogs, add } = setup();
    await add(5001);
    catalogs.forYear.mockRejectedValueOnce(
      new FieldConfigCatalogMissingError(2026),
    );
    await expect(service.open(assessorA(), 1, 5001)).rejects.toBeInstanceOf(
      AssessmentNoFieldConfigError,
    );
  });

  it('asks the catalog of the cycle year of the membership', async () => {
    const { world, service, catalogs, add } = setup();
    world.timelines[0]!.cycleYear = 2027;
    await add(5001);
    await service.open(assessorA(), 1, 5001);
    expect(catalogs.forYear).toHaveBeenCalledWith(2027);
  });
});

describe('DD-7: the snapshot is read through the real writer key (KZ-ingestion--timeline-sync-1)', () => {
  it('opens a membership whose snapshot_sk is the one the real LoadRunner wrote', async () => {
    const real = await runRealLoad([
      {
        resultId: 1001,
        values: { 'general.title': 'Written by the runner' },
        // Reporting's shape: by control list. The runner stores it beside the snapshot.
        labels: { initiatives: { '3': 'SP03 Apple' } },
      },
    ]);
    const written = real.memberships[0]!;
    // The runner's key, as stored: with the prefix. A fixture without it is the disqualified blindness.
    expect(written.snapshotSk.startsWith('SNAP#')).toBe(true);
    // The bare column value is not a key of the store: only the stripped one is.
    expect(
      await real.snapshots.get(written.resultCode, written.snapshotSk),
    ).toBeNull();

    // The service reads the store the runner wrote to.
    const { world, service } = setup(MARCH, real.snapshots);
    world.memberships.push({
      id: 500,
      timelineId: 1,
      resultCode: written.resultCode,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
      snapshotSk: written.snapshotSk,
    });

    const view = await service.open(assessorA(), 1, written.resultCode);

    expect(fieldOf(view, 'general.title')).toMatchObject({
      value: 'Written by the runner',
      notApplicable: false,
    });
    expect(view.header.title).toBe('Written by the runner');
  });

  it('carries the labels the real runner stored, for the fields that name their list', async () => {
    const real = await runRealLoad([
      {
        resultId: 1002,
        values: { 'general.primary_program': 3, 'general.title': 'T' },
        labels: { initiatives: { '3': 'SP03 Apple' }, centers: { '1': 'X' } },
      },
    ]);
    const written = real.memberships[0]!;
    const { world, service } = setup(MARCH, real.snapshots);
    world.memberships.push({
      id: 501,
      timelineId: 1,
      resultCode: written.resultCode,
      title: null,
      programId: 1,
      resultTypeKey: 'policy_change',
      snapshotSk: written.snapshotSk,
    });

    const view = await service.open(assessorA(), 1, written.resultCode);

    expect(fieldOf(view, 'general.primary_program')).toMatchObject({
      value: 3,
      labels: { initiatives: { '3': 'SP03 Apple' } },
    });
    expect(fieldOf(view, 'general.title')).toMatchObject({ labels: null });
  });
});

// F-064: an updated round-2 field carries the value of the previous load.
describe('F-064: the previous value of an updated round-2 field', () => {
  const twoRounds = async (
    s: ReturnType<typeof setup>,
    over: { changedFields?: string[] | null; firstSk?: string } = {},
  ) => {
    const first = await s.add(
      5001,
      { 'general.title': 'First title', 'general.description': 'Same' },
      {
        round: 1,
        ended: true,
        endReason: 'returned',
        ...(over.firstSk === undefined ? {} : { snapshotSk: over.firstSk }),
      },
    );
    await s.add(
      5001,
      { 'general.title': 'Second title', 'general.description': 'Same' },
      {
        round: 2,
        previousMembershipId: first.id,
        changedFields:
          over.changedFields === undefined
            ? ['general.title']
            : over.changedFields,
      },
    );
    return first;
  };

  it('gives the updated field `previous` from the earlier snapshot, and `value` from the current one', async () => {
    const s = setup();
    await twoRounds(s);

    const view = await s.service.open(admin(), 1, 5001);

    expect(fieldOf(view, 'general.title')).toMatchObject({
      value: 'Second title',
      updated: true,
      previous: { value: 'First title', labels: null, notApplicable: false },
    });
    expect(
      Object.hasOwn(fieldOf(view, 'general.description')!, 'previous'),
    ).toBe(false);
  });

  it('reads the earlier snapshot in one more GetItem, and none on a new round-2 membership', async () => {
    const s = setup();
    await twoRounds(s);
    const get = vi.spyOn(s.snapshots, 'get');
    await s.service.open(admin(), 1, 5001);
    expect(get).toHaveBeenCalledTimes(2);

    const fresh = setup();
    await fresh.add(
      5002,
      { 'general.title': 'New' },
      { round: 2, previousMembershipId: null },
    );
    const freshGet = vi.spyOn(fresh.snapshots, 'get');
    const view = await fresh.service.open(admin(), 1, 5002);
    expect(freshGet).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(view)).not.toContain('"previous"');
  });

  it('reads nothing more when no field changed (changed_fields NULL or empty)', async () => {
    const s = setup();
    await twoRounds(s, { changedFields: [] });
    const get = vi.spyOn(s.snapshots, 'get');
    await s.service.open(admin(), 1, 5001);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('BUT round 1 never carries it', async () => {
    const s = setup();
    await twoRounds(s);
    const view = await s.service.open(admin(), 1, 5001, 1);
    expect(JSON.stringify(view)).not.toContain('"previous"');
  });

  it('a missing earlier snapshot leaves the view whole, with no `previous`, and one warn line with ids only', async () => {
    const s = setup();
    await twoRounds(s, { firstSk: 'SNAP#nowhere' });
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    try {
      const view = await s.service.open(admin(), 1, 5001);
      expect(fieldOf(view, 'general.title')).toMatchObject({
        value: 'Second title',
        updated: true,
      });
      expect(Object.hasOwn(fieldOf(view, 'general.title')!, 'previous')).toBe(
        false,
      );
      const lines = warn.mock.calls.map((c) => String(c[0]));
      const line = lines.find((l) =>
        l.startsWith('assessment_previous_snapshot_missing'),
      );
      expect(line).toMatch(
        /^assessment_previous_snapshot_missing membership=\d+$/,
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('a failing earlier read never breaks the view', async () => {
    const s = setup();
    const first = await twoRounds(s);
    const real = s.snapshots.get.bind(s.snapshots);
    let refused = 0;
    vi.spyOn(s.snapshots, 'get').mockImplementation((code, sk) => {
      if (`SNAP#${sk}` !== first.snapshotSk) return real(code, sk);
      refused++;
      return Promise.reject(new Error('dynamo down'));
    });
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    try {
      const view = await s.service.open(admin(), 1, 5001);
      expect(refused).toBe(1);
      expect(fieldOf(view, 'general.title')).toMatchObject({
        value: 'Second title',
      });
      expect(JSON.stringify(view)).not.toContain('"previous"');
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(
          /^assessment_previous_snapshot_missing membership=\d+$/,
        ),
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe('NFR-2: a bounded number of statements', () => {
  it('reads 8 statements with no assessment row and 9 with one, whatever the number of fields and comments', async () => {
    const { world, service, add } = setup();
    const membership = await add(5001);

    world.resetStatements();
    await service.open(assessorA(), 1, 5001);
    // timelines, load probe, membership, then `effectiveFor`: the 3 of
    // `listTimelineStarts`, `listVersions` and `listVersionItems` (production);
    // `currentFor` is the latest version already: no overlay read (F-012).
    expect(world.statements).toBe(8);

    world.assessments.push({
      id: 70,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
    });
    for (let i = 0; i < 60; i++) {
      world.comments.push({ assessmentId: 70, authorId: 10, state: 'open' });
      world.validations.push({
        assessmentId: 70,
        fieldKey: `f${i}`,
        validated: true,
      });
    }
    world.resetStatements();
    await service.open(assessorA(), 1, 5001);
    // timelines, load probe, membership, the items of the PINNED version in one
    // statement (design 7.4), the latest version's items in two (F-005), then
    // the validations and the comments, and (round 1, design 7.10) the reviewers: one
    // statement for any number of them.
    expect(world.statements).toBe(9);
  });

  it('reads the configuration the assessment pinned, not the one the timeline resolves to now', async () => {
    const { world, service, add } = setup();
    const membership = await add(5001, {
      'general.description': 'A description',
      'general.title': 'T',
    });
    // Today `general.description` is shown; version 1 (pinned) hid it.
    world.fieldConfigItems['policy_change'] = items();
    world.versionItems[1] = {
      policy_change: items({ 'general.description': 'hidden' }),
    };
    world.assessments.push({
      id: 70,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
    });

    const pinned = await service.open(assessorA(), 1, 5001);
    expect(fieldOf(pinned, 'general.description')).toBeUndefined();
    expect(fieldOf(pinned, 'general.title')).toBeDefined();

    // With no assessment row the timeline's resolved version is the one.
    world.assessments.length = 0;
    const resolved = await service.open(assessorA(), 1, 5001);
    expect(fieldOf(resolved, 'general.description')).toMatchObject({
      value: 'A description',
    });
  });
});

describe('FR-8: a pinned version that has no row', () => {
  it('answers the 409 of no configuration rather than guess a structure, and reads no other version', async () => {
    const { world, service, add } = setup();
    const membership = await add(5001);
    world.assessments.push({
      id: 70,
      membershipId: membership.id,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersionId: null,
    });
    await expect(service.open(assessorA(), 1, 5001)).rejects.toBeInstanceOf(
      AssessmentNoFieldConfigError,
    );
  });
});

describe('FR-1: a timeline that vanishes inside the configuration read', () => {
  it('answers the same 404 ASSESSMENT_NOT_FOUND as every other way of not seeing the result', async () => {
    const { world, service, add } = setup();
    await add(5001);
    const missing = await refusal(service.open(assessorA(), 1, 999999));
    world.effectiveTimelineGone = true;
    expect(await refusal(service.open(assessorA(), 1, 5001))).toBe(missing);
  });
});

// @akili-spec bugfix/lead-round-one-delete (FR-3, DD-5): the flag against the route. Each row opens
// the view and calls the delete on the SAME fixture, so a flag that says `true` where the route
// refuses for a reason that does not depend on the comment (the "BUT" clause) turns a row red.
describe('FR-3: header.canDeleteComments agrees with the delete route', () => {
  const ASSESSED_KEY = applicable[1]!;
  const MAY = new Date('2026-05-10T10:00:00Z'); // step 3 (lead assessors) open
  const JUNE = new Date('2026-06-10T10:00:00Z'); // step 4 (tpb) open
  const JULY = new Date('2026-07-10T10:00:00Z'); // step 5 (ppu) open
  const lead = () =>
    userOf(20, [assignment('LEAD_ASSESSOR', 'policy_change')], [1]);
  const plain = () =>
    userOf(11, [assignment('ASSESSOR', 'policy_change')], [1]);
  const tpbUser = () => userOf(12, [assignment('TPB', 'policy_change')], [1]);
  const ppuUser = () => userOf(13, [assignment('PPU', 'policy_change')], [1]);
  const acting = (): ReviewerCaller => ({
    ...admin(),
    actingRole: RoleCode.ASSESSOR,
  });

  type Fixture = {
    now?: Date;
    /** Round 1 only: the held assessment (`none` = not created yet) and an ended membership. */
    held?: 'pending' | 'quality_assessed' | 'none';
    ended?: boolean;
    /** Round 2: who reads (the Lead's review pending, the TPB's, the PPU's). */
    roundTwo?: 'lead' | 'tpb' | 'ppu';
  };
  async function build(o: Fixture = {}) {
    const s = setup(o.now ?? MARCH);
    const { world } = s;
    const config = items({
      [applicable[0]!]: { core: true },
      [ASSESSED_KEY]: 'assessed',
    });
    world.fieldConfigItems['policy_change'] = config;
    world.versionItems[1] = { policy_change: config };
    world.timelines[0]!.steps.push(
      {
        position: 4,
        name: 'Step 4',
        audience: 'tpb',
        opensAt: '2026-06-01T00:00' as RomeMinute,
        closesAt: '2026-06-30T23:59' as RomeMinute,
      },
      {
        position: 5,
        name: 'Step 5',
        audience: 'ppu',
        opensAt: '2026-07-01T00:00' as RomeMinute,
        closesAt: '2026-07-31T23:59' as RomeMinute,
      },
    );
    world.timelineUsers.push(
      { timelineId: 1, userId: 11, roleCode: 'ASSESSOR' },
      { timelineId: 1, userId: 20, roleCode: 'LEAD_ASSESSOR' },
      { timelineId: 1, userId: 12, roleCode: 'TPB' },
      { timelineId: 1, userId: 13, roleCode: 'PPU' },
    );
    world.users.push(
      { id: 11, nickname: 'Eli' },
      { id: 12, nickname: 'Tom' },
      { id: 13, nickname: 'Pia' },
      { id: 20, nickname: 'Lia' },
    );
    const roundTwo = o.roundTwo !== undefined;
    const first = await s.add(5001, undefined, {
      round: 1,
      ...(roundTwo ? { ended: true, endReason: 'returned' as const } : {}),
      ...(o.ended === true
        ? { ended: true, endReason: 'returned' as const }
        : {}),
    });
    const held = roundTwo ? 'returned' : (o.held ?? 'pending');
    if (held !== 'none') {
      world.assessments.push({
        id: 1,
        membershipId: first.id,
        stepPosition: 1,
        status: held === 'returned' ? 'returned' : held,
      });
      world.comments.push({
        id: 100,
        assessmentId: 1,
        authorId: 10,
        state: 'open',
        fieldKey: ASSESSED_KEY,
        body: 'Round-1 comment',
      });
    }
    if (roundTwo) {
      const second = await s.add(5001, undefined, {
        round: 2,
        previousMembershipId: first.id,
      });
      if (o.roundTwo !== 'lead') {
        world.assessments.push({
          id: 2,
          membershipId: second.id,
          stepPosition: 3,
          status: 'escalated',
        });
      }
      if (o.roundTwo === 'ppu') {
        world.assessments.push({
          id: 3,
          membershipId: second.id,
          stepPosition: 4,
          status: 'escalated',
        });
      }
    }
    const view = async (user: ReviewerCaller) =>
      (await s.service.open(user, 1, 5001)).header.canDeleteComments;
    const remove = (user: ReviewerCaller) =>
      s.service.deleteComment(user, 100, 'req-1');
    return { ...s, view, remove };
  }
  /** What the route answered, as `status CODE`; `200` when it deleted. */
  const answer = async (promise: Promise<unknown>) => {
    try {
      await promise;
      return '200';
    } catch (error) {
      const http = error as {
        getStatus?: () => number;
        getResponse?: () => { code?: string };
      };
      return `${http.getStatus?.()} ${http.getResponse?.()?.code ?? ''}`.trim();
    }
  };

  const rows: Array<[string, Fixture, () => ReviewerCaller, boolean, string]> =
    [
      ['1 Lead of the type, round 1, pending', {}, lead, true, '200'],
      ['2 plain Assessor', {}, plain, false, '404 ASSESSMENT_NOT_FOUND'],
      [
        '3 Lead, round-1 assessment finished',
        { held: 'quality_assessed' },
        lead,
        false,
        '409 ASSESSMENT_FINISHED',
      ],
      [
        '4 Lead, membership ended (returned), step 1 open',
        { ended: true },
        lead,
        false,
        '409 ASSESSMENT_FINISHED',
      ],
      [
        '5 Lead, step 1 closed',
        { now: APRIL },
        lead,
        false,
        '409 ASSESSMENT_STEP_CLOSED',
      ],
      [
        '6 Lead, round 2, Lead review pending',
        { roundTwo: 'lead', now: MAY },
        lead,
        true,
        '200',
      ],
      [
        '7a TPB, round 2',
        { roundTwo: 'tpb', now: JUNE },
        tpbUser,
        false,
        '403 ASSESSMENT_READ_ONLY',
      ],
      [
        '7b PPU, round 2',
        { roundTwo: 'ppu', now: JULY },
        ppuUser,
        false,
        '403 ASSESSMENT_READ_ONLY',
      ],
      [
        '8a Admin without the header',
        {},
        admin,
        false,
        '403 ASSESSMENT_READ_ONLY',
      ],
      ['8b Admin acting ASSESSOR, round 1', {}, acting, true, '200'],
      [
        '9 Lead, round 1, no assessment yet (no comment to delete)',
        { held: 'none' },
        lead,
        true,
        '404 ASSESSMENT_NOT_FOUND',
      ],
    ];
  it.each(rows)('%s', async (_name, fixture, caller, flag, route) => {
    const f = await build(fixture);
    expect(await f.view(caller())).toBe(flag);
    expect(await answer(f.remove(caller()))).toBe(route);
  });

  // @akili-spec bugfix/round-2-review-labels (FR-5, DD-2): the header shows the TPB/PPU reader's own
  // step. The TPB fixture holds ONLY the step-3 assessment (no step-4 row), so DD-3's current step is
  // 3 and only the role branch can make the TPB read 4. The PPU fixture holds the step-3 and step-4
  // rows (the PPU is in scope only then): DD-3 says 4, the PPU's own step is 5.
  describe('FR-5: header.step follows the TPB/PPU reader before its first write', () => {
    const actingAs = (role: RoleCode): ReviewerCaller => ({
      ...admin(),
      actingRole: role,
    });
    const asTpb = () => actingAs(RoleCode.TPB);
    const asPpu = () => actingAs(RoleCode.PPU);
    const stepRows: Array<
      [string, 'tpb' | 'ppu', Date, () => ReviewerCaller, number]
    > = [
      ['TPB reads step 4', 'tpb', JUNE, tpbUser, 4],
      ['PPU reads step 5', 'ppu', JULY, ppuUser, 5],
      ['Lead stays on step 3', 'tpb', JUNE, lead, 3],
      ['Admin without an acting role stays on step 3', 'tpb', JUNE, admin, 3],
      ['Admin acting as TPB reads step 4', 'tpb', JUNE, asTpb, 4],
      ['Admin acting as PPU reads step 5', 'ppu', JULY, asPpu, 5],
    ];
    it.each(stepRows)('%s', async (_name, roundTwo, now, caller, position) => {
      const f = await build({ roundTwo, now });
      const { header } = await f.service.open(caller(), 1, 5001);
      expect(header.step?.position).toBe(position);
    });
    const statusRows: Array<
      ['tpb' | 'ppu', Date, Array<() => ReviewerCaller>]
    > = [
      ['tpb', JUNE, [tpbUser, lead, asTpb]],
      ['ppu', JULY, [ppuUser, asPpu]],
    ];
    it.each(statusRows)(
      'does not change the status (%s fixture): equals the Admin read',
      async (roundTwo, now, readers) => {
        const f = await build({ roundTwo, now });
        const baseline = (await f.service.open(admin(), 1, 5001)).header.status;
        for (const reader of readers) {
          const { header } = await f.service.open(reader(), 1, 5001);
          expect(header.status).toEqual(baseline);
        }
      },
    );
  });
});
