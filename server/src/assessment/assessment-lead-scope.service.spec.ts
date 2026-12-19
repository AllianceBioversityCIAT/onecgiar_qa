// @akili-spec changes/round-one-shared-assessment
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import {
  applicableFields,
  shapeCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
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
  noReleaseDispatch,
  InMemoryAssessmentWorld,
  InMemoryTimelineLoads,
  InMemoryWorklistStore,
  type FakeComment,
  type FakeMembership,
} from '../../test/support/in-memory-assessment.js';
import { runRealLoad } from '../../test/support/real-load-writer.js';
import { AssessmentService } from './assessment.service.js';
import { isActionable, isDecidable, leadScopeOf } from './round-two-rules.js';

// T-9 (FR-11, FR-12, design 7.7, DD-8, P-16): the Lead of a round-2 result that
// was NOT FINISHED in round 1 reviews every Assessed field (`leadScope = all`);
// every other round-2 Lead stays on the core fields, and the TPB and the PPU
// always do. A field nobody reviewed in round 1 reads `notReviewedInRoundOne`,
// from the keys KEPT on the previous membership, on the fields the reader can
// act on. The fixture holds 4 core and 8 non-core Assessed fields on purpose:
// a scope test with core fields alone cannot tell the two scopes apart.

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
const NON_CORE = ASSESSED.slice(4);

const items = (): ConfigItem[] =>
  applicable.map((fieldKey) => ({
    resultTypeKey: 'policy_change',
    fieldKey,
    visibility: ASSESSED.includes(fieldKey) ? 'assessed' : 'view_only',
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
const tpb = () => userOf(12, 'TPB');
const ppu = () => userOf(13, 'PPU');

const MAY = new Date('2026-05-10T10:00:00Z'); // step 3 (lead assessors) open
const JUNE = new Date('2026-06-10T10:00:00Z'); // step 4 (tpb) open
const JULY = new Date('2026-07-10T10:00:00Z'); // step 5 (ppu) open
const RID = 'req-1';
const WHY = "The program's figure matches the evidence";

const roundOneComment = (
  id: number,
  fieldKey: string,
  state: FakeComment['state'] = 'disagreed',
): FakeComment => ({
  id,
  assessmentId: 1,
  authorId: 10,
  state,
  fieldKey,
  body: `Round-1 comment ${id}`,
});

interface Fixture {
  /** How the round-1 membership ended; `not_finished` is the `all` scope. */
  previous?: 'not_finished' | 'returned';
  /** The keys kept at the round-1 end; `null` = none kept. */
  keys?: string[] | null;
  /** The round-1 membership holds an assessment (id 1, `pending`); false = nobody opened it. */
  opened?: boolean;
  /** Round-1 greens (assessment 1). */
  greens?: string[];
  /** Round-1 comments (assessment 1). */
  comments?: FakeComment[];
  now?: Date;
}

let nextId = 1;
async function build(options: Fixture = {}) {
  const world = new InMemoryAssessmentWorld();
  const snapshots = new FakeSnapshotStore();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: [
      ...defaultFakeSteps(),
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
    ],
  });
  world.timelineUsers.push(
    { timelineId: 1, userId: 10, roleCode: 'ASSESSOR' },
    { timelineId: 1, userId: 20, roleCode: 'LEAD_ASSESSOR' },
    { timelineId: 1, userId: 12, roleCode: 'TPB' },
    { timelineId: 1, userId: 13, roleCode: 'PPU' },
  );
  world.users.push(
    { id: 10, nickname: 'Ana' },
    { id: 12, nickname: 'Tom' },
    { id: 13, nickname: 'Pia' },
    { id: 20, nickname: 'Lia' },
  );
  world.fieldConfigItems['policy_change'] = items();
  world.versionItems[1] = { policy_change: items() };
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
      listSciencePrograms: () =>
        Promise.resolve([{ id: 1, code: 'SP01', name: 'Mango' }]),
      listResultTypes: () =>
        Promise.resolve([{ key: 'policy_change', name: 'Policy change' }]),
    } as unknown as CatalogService,
    new AuthorizationService(),
    () => options.now ?? MAY,
    new InMemoryAssessmentUnitOfWork(world),
    noReleaseDispatch,
  );
  /** A membership whose snapshot the REAL load runner wrote (the key is the runner's own). */
  const add = async (extra: Partial<FakeMembership>) => {
    const id = nextId++;
    const real = await runRealLoad(
      [
        {
          resultId: 1001,
          values: { 'general.title': 'Result 5001' },
          resultTypeKey: 'policy_change',
        },
      ],
      { loadId: id },
    );
    for (const snapshot of await real.snapshots.history(5001)) {
      await snapshots.put(snapshot);
    }
    const membership: FakeMembership = {
      id,
      timelineId: 1,
      resultCode: 5001,
      title: 'Title 5001',
      programId: 1,
      resultTypeKey: 'policy_change',
      snapshotSk: real.memberships[0]!.snapshotSk,
      ...extra,
    };
    world.memberships.push(membership);
    return membership;
  };
  const previous = options.previous ?? 'not_finished';
  const first = await add({
    round: 1,
    ended: true,
    endReason: previous,
    ...(previous === 'not_finished'
      ? { roundOneUnfinishedAt: new Date('2026-04-01T00:00:00Z') }
      : {}),
    roundOneUnreviewedKeys: options.keys ?? null,
  });
  const second = await add({ round: 2, previousMembershipId: first.id });
  if (options.opened === true) {
    world.assessments.push({
      id: 1,
      membershipId: first.id,
      stepPosition: 1,
      status: 'pending',
    });
    world.comments.push(...(options.comments ?? []));
    world.validations.push(
      ...(options.greens ?? []).map((fieldKey) => ({
        assessmentId: 1,
        fieldKey,
        validated: true,
      })),
    );
  }
  const validate = (validated: boolean, fieldKeys: string[], all = false) =>
    service.validate(
      lead(),
      1,
      5001,
      all ? { validated, all: true } : { validated, fieldKeys },
      RID,
    );
  const comment = (fieldKey: string) =>
    service.comment(lead(), 1, 5001, { fieldKey, body: 'Lead comment' }, RID);
  const decide = (commentId: number, decision: 'agree_program' | 'escalate') =>
    service.decide(lead(), 1, 5001, commentId, { decision, body: WHY }, RID);
  const finish = () => service.finish(lead(), 1, 5001, RID);
  return {
    world,
    service,
    first,
    second,
    validate,
    comment,
    decide,
    finish,
  };
}

async function answer(promise: Promise<unknown>) {
  try {
    return { status: 200, body: await promise };
  } catch (error) {
    const http = error as {
      getStatus?: () => number;
      getResponse?: () => unknown;
    };
    return { status: http.getStatus?.(), body: http.getResponse?.() };
  }
}

const roundTwoAssessment = (world: InMemoryAssessmentWorld, id: number) =>
  world.assessments.find((a) => a.membershipId === id);
const NOT_CORE = {
  status: 409,
  body: { code: 'ASSESSMENT_FIELD_NOT_CORE' },
};

describe('rules: the Lead scope', () => {
  it('fixture: 4 core and 8 non-core Assessed fields, so the scopes differ', () => {
    expect([CORE.length, NON_CORE.length]).toEqual([4, 8]);
  });

  it('isActionable: core scope reaches Assessed core fields only; all scope reaches every Assessed field; a View only field never', () => {
    const core = { visibility: 'assessed', isCore: true };
    const other = { visibility: 'assessed', isCore: false };
    const view = { visibility: 'view_only', isCore: false };
    expect([
      isActionable(core, 'core'),
      isActionable(other, 'core'),
      isActionable(view, 'core'),
    ]).toEqual([true, false, false]);
    expect([
      isActionable(core, 'all'),
      isActionable(other, 'all'),
      isActionable(view, 'all'),
    ]).toEqual([true, true, false]);
  });

  it('leadScopeOf: all only after a previous membership that ended not_finished', () => {
    expect([
      leadScopeOf('not_finished'),
      leadScopeOf('returned'),
      leadScopeOf('quality_assessed'),
      leadScopeOf(null),
    ]).toEqual(['all', 'core', 'core', 'core']);
  });
});

describe('FR-11 validate: an all-scope Lead acts on a non-core field, a core-scope Lead is refused', () => {
  it('all scope: validates a non-core field', async () => {
    const s = await build();
    await s.validate(true, [NON_CORE[0]!]);
    expect(s.world.validations).toEqual([
      { assessmentId: expect.any(Number), fieldKey: NON_CORE[0], validated: true },
    ]);
  });

  it('core scope (returned with gaps): a non-core validation is 409 ASSESSMENT_FIELD_NOT_CORE and nothing is stored', async () => {
    const s = await build({ previous: 'returned', opened: true });
    const refused = await answer(s.validate(true, [NON_CORE[0]!]));
    expect(refused).toMatchObject(NOT_CORE);
    expect(s.world.validations).toEqual([]);
    expect(s.world.audits).toEqual([]);
  });

  it('all scope: Check all covers every Assessed field and the last green ends the review', async () => {
    const s = await build();
    const result = await s.validate(true, [], true);
    expect(result).toMatchObject({ status: 'quality_assessed' });
    expect(
      s.world.validations
        .filter((v) => v.validated)
        .map((v) => v.fieldKey)
        .sort(),
    ).toEqual([...ASSESSED].sort());
  });

  it('core scope: Check all covers the core fields only and refuses nothing', async () => {
    const s = await build({ previous: 'returned', opened: true });
    await s.validate(true, [], true);
    expect(
      s.world.validations
        .filter((v) => v.validated)
        .map((v) => v.fieldKey)
        .sort(),
    ).toEqual([...CORE].sort());
  });

  it('all scope: the core fields alone do not end the review; the last non-core green does (auto-end)', async () => {
    const s = await build();
    const core = await s.validate(true, CORE);
    expect(core.status).toBe('pending');
    const rest = await s.validate(true, NON_CORE);
    expect(rest).toMatchObject({ status: 'quality_assessed' });
  });

  it('core scope: the core fields alone end the review, as today', async () => {
    const s = await build({ previous: 'returned', opened: true });
    const core = await s.validate(true, CORE);
    expect(core).toMatchObject({ status: 'quality_assessed' });
  });

  it('all scope: a green on a non-core field with an undecided round-1 comment is refused whole', async () => {
    const s = await build({
      opened: true,
      comments: [roundOneComment(7001, NON_CORE[0]!)],
    });
    const refused = await answer(s.validate(true, [NON_CORE[0]!]));
    expect(refused).toMatchObject({
      status: 409,
      body: {
        code: 'ASSESSMENT_CORE_COMMENT_UNDECIDED',
        fields: [NON_CORE[0]],
      },
    });
    expect(s.world.validations.filter((v) => v.assessmentId !== 1)).toEqual([]);
  });
});

describe('FR-11 comment: an all-scope Lead comments a non-core field, a core-scope Lead is refused', () => {
  it('all scope: stores a round-2 comment on a non-core field', async () => {
    const s = await build();
    await s.comment(NON_CORE[0]!);
    expect(s.world.comments).toHaveLength(1);
    expect(s.world.comments[0]).toMatchObject({
      fieldKey: NON_CORE[0],
      round: 2,
    });
  });

  it('core scope: 409 ASSESSMENT_FIELD_NOT_CORE and no comment, assessment or audit row', async () => {
    const s = await build({ previous: 'returned' });
    const refused = await answer(s.comment(NON_CORE[0]!));
    expect(refused).toMatchObject(NOT_CORE);
    expect(s.world.comments).toEqual([]);
    expect(roundTwoAssessment(s.world, s.second.id)).toBeUndefined();
    expect(s.world.audits).toEqual([]);
  });
});

describe('FR-11 decide: the Lead decides a round-1 comment on a non-core field only under the all scope', () => {
  const comments = () => [roundOneComment(7002, NON_CORE[1]!)];

  it('all scope: agree_program is stored and the field turns green', async () => {
    const s = await build({ opened: true, comments: comments() });
    const result = await s.decide(7002, 'agree_program');
    expect(result.decision).toMatchObject({ decision: 'agree_program' });
    expect(s.world.commentDecisions).toHaveLength(1);
    expect(
      s.world.validations.filter(
        (v) => v.fieldKey === NON_CORE[1] && v.validated,
      ),
    ).toHaveLength(1);
  });

  it('core scope: 409 ASSESSMENT_DECISION_INVALID and no decision is stored', async () => {
    const s = await build({
      previous: 'returned',
      opened: true,
      comments: comments(),
    });
    const refused = await answer(s.decide(7002, 'agree_program'));
    expect(refused).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_DECISION_INVALID' },
    });
    expect(s.world.commentDecisions).toEqual([]);
  });
});

describe('FR-11 escalate: escalation stays core-only, whatever the Lead scope (design 7.7)', () => {
  const comments = () => [
    roundOneComment(7001, CORE[0]!),
    roundOneComment(7002, NON_CORE[1]!),
  ];

  it('all scope: escalate on a non-core field is 409 ASSESSMENT_FIELD_NOT_CORE and nothing is written', async () => {
    const s = await build({ opened: true, comments: comments() });
    const before = JSON.stringify(s.world.audits);
    const refused = await answer(s.decide(7002, 'escalate'));
    expect(refused).toMatchObject(NOT_CORE);
    expect(s.world.commentDecisions).toEqual([]);
    expect(s.world.validations.filter((v) => v.assessmentId !== 1)).toEqual([]);
    expect(JSON.stringify(s.world.audits)).toBe(before);
  });

  it("all scope: escalate on the Lead's own comment on a non-core field is the same 409, nothing stored", async () => {
    const s = await build();
    const own = await s.comment(NON_CORE[0]!);
    const refused = await answer(s.decide(own.id, 'escalate'));
    expect(refused).toMatchObject(NOT_CORE);
    expect(s.world.commentDecisions).toEqual([]);
  });

  it('all scope: escalate on a core field is allowed', async () => {
    const s = await build({ opened: true, comments: comments() });
    const result = await s.decide(7001, 'escalate');
    expect(result.decision).toMatchObject({ decision: 'escalate' });
    expect(s.world.commentDecisions).toHaveLength(1);
  });

  it('all scope: agree_program on a non-core field is still allowed', async () => {
    const s = await build({ opened: true, comments: comments() });
    const result = await s.decide(7002, 'agree_program');
    expect(result.decision).toMatchObject({ decision: 'agree_program' });
    expect(s.world.commentDecisions).toHaveLength(1);
  });

  it('core scope: unchanged, a core field escalates and a non-core one is refused with nothing stored', async () => {
    const s = await build({
      previous: 'returned',
      opened: true,
      comments: comments(),
    });
    const refused = await answer(s.decide(7002, 'escalate'));
    expect(refused).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_DECISION_INVALID' },
    });
    expect(s.world.commentDecisions).toEqual([]);
    const result = await s.decide(7001, 'escalate');
    expect(result.decision).toMatchObject({ decision: 'escalate' });
    expect(s.world.commentDecisions).toHaveLength(1);
  });

  it('isDecidable: escalate is offered on a core field only, in both scopes; agree_program stays on any actionable field', () => {
    const core = { visibility: 'assessed', isCore: true };
    const other = { visibility: 'assessed', isCore: false };
    const roundOne = {
      origin: 'round_one' as const,
      state: 'disagreed' as const,
      deleted: false,
    };
    const own = {
      origin: 'lead_round_two' as const,
      state: 'open' as const,
      deleted: false,
    };
    const lead = 'LEAD_ASSESSOR';
    expect(isDecidable(roundOne, core, lead, 'all', false)).toEqual([
      'agree_program',
      'escalate',
    ]);
    expect(isDecidable(roundOne, other, lead, 'all', false)).toEqual([
      'agree_program',
    ]);
    expect(isDecidable(own, core, lead, 'all', false)).toEqual(['escalate']);
    expect(isDecidable(own, other, lead, 'all', false)).toEqual([]);
    expect(isDecidable(roundOne, other, lead, 'core', false)).toEqual([]);
  });
});

describe('FR-11 finish: the round-2 end reads the Lead scope', () => {
  const allGreen = (assessmentId: number, keys: string[]) =>
    keys.map((fieldKey) => ({ assessmentId, fieldKey, validated: true }));

  it('all scope: a grey non-core field blocks Finish (409 ASSESSMENT_CORE_UNDECIDED, naming it)', async () => {
    const s = await build();
    await s.validate(true, CORE);
    const refused = await answer(s.finish());
    expect(refused).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_CORE_UNDECIDED' },
    });
    expect(
      [...(refused.body as { fields: string[] }).fields].sort(),
    ).toEqual([...NON_CORE].sort());
    expect(roundTwoAssessment(s.world, s.second.id)).toMatchObject({
      status: 'pending',
    });
  });

  it('all scope: every Assessed field green, Finish ends quality_assessed', async () => {
    const s = await build();
    await s.validate(true, CORE);
    s.world.validations.push(
      ...allGreen(roundTwoAssessment(s.world, s.second.id)!.id, NON_CORE),
    );
    expect(await s.finish()).toMatchObject({ status: 'quality_assessed' });
  });

  it('core scope: a grey non-core field does not block Finish', async () => {
    const s = await build({ previous: 'returned', opened: true });
    // Auto-end would close it first; keep one core field grey, then green it by a stored row and finish.
    await s.validate(true, CORE.slice(0, 3));
    s.world.validations.push(
      ...allGreen(roundTwoAssessment(s.world, s.second.id)!.id, [CORE[3]!]),
    );
    expect(await s.finish()).toMatchObject({ status: 'quality_assessed' });
  });
});

describe('FR-11 delete: a delete that leaves every field of the scope green ends the review', () => {
  const setup = (previous: 'not_finished' | 'returned') =>
    build({
      previous,
      opened: true,
      greens: ASSESSED,
      comments: [roundOneComment(7001, NON_CORE[0]!, 'open')],
    });

  it('all scope: deleting the only comment of a greened non-core field carries the green and ends the review', async () => {
    const s = await setup('not_finished');
    await s.service.deleteComment(lead(), 7001, RID);
    expect(roundTwoAssessment(s.world, s.second.id)).toMatchObject({
      status: 'quality_assessed',
    });
  });

  it('core scope: the same delete does not end the review (a non-core field is not judged)', async () => {
    const s = await setup('returned');
    await s.service.deleteComment(lead(), 7001, RID);
    expect(roundTwoAssessment(s.world, s.second.id)).toMatchObject({
      status: 'pending',
    });
  });
});

describe('FR-11 AND IT MUST: the TPB and the PPU stay core-only on an all-scope result', () => {
  /** An all-scope membership whose Lead ended `escalated` (assessment 2) with an escalated comment on `fieldKey`. */
  async function escalated(fieldKey: string, now: Date) {
    const s = await build({ now });
    const leadRow = {
      id: 2,
      membershipId: s.second.id,
      stepPosition: 3,
      status: 'escalated' as const,
    };
    s.world.assessments.push(leadRow);
    s.world.comments.push({
      id: 8001,
      assessmentId: 2,
      authorId: 20,
      state: 'escalated',
      fieldKey,
      body: 'Lead comment',
      round: 2,
      stepPosition: 3,
    });
    return s;
  }
  const decideAsTpb = (s: Awaited<ReturnType<typeof escalated>>) =>
    s.service.decide(
      tpb(),
      1,
      5001,
      8001,
      { decision: 'tpb_agree_program', body: WHY },
      RID,
    );

  it('TPB: a core field takes its decision (the control), a non-core field is 409 ASSESSMENT_DECISION_INVALID', async () => {
    const control = await escalated(CORE[0]!, JUNE);
    expect(await answer(decideAsTpb(control))).toMatchObject({ status: 200 });

    const s = await escalated(NON_CORE[0]!, JUNE);
    expect(await answer(decideAsTpb(s))).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_DECISION_INVALID' },
    });
    expect(s.world.commentDecisions).toEqual([]);
  });

  it('PPU: a core case takes Done (the control), a non-core case is 409 ASSESSMENT_DECISION_INVALID', async () => {
    const decideAsPpu = (s: Awaited<ReturnType<typeof escalated>>) =>
      s.service.decide(ppu(), 1, 5001, 8001, { decision: 'ppu_done', body: WHY }, RID);
    const prepare = async (fieldKey: string) => {
      const s = await escalated(fieldKey, JULY);
      s.world.assessments.find((a) => a.id === 2)!.status = 'escalated';
      s.world.assessments.push({
        id: 3,
        membershipId: s.second.id,
        stepPosition: 4,
        status: 'escalated',
      });
      s.world.comments.find((c) => c.id === 8001)!.state = 'tpb_sided_assessor';
      return s;
    };
    expect(await answer(decideAsPpu(await prepare(CORE[0]!)))).toMatchObject({
      status: 200,
    });
    const s = await prepare(NON_CORE[0]!);
    expect(await answer(decideAsPpu(s))).toMatchObject({
      status: 409,
      body: { code: 'ASSESSMENT_DECISION_INVALID' },
    });
    expect(s.world.commentDecisions).toEqual([]);
  });

  it('TPB Finish judges the core fields alone: a grey non-core field does not block it', async () => {
    const s = await escalated(CORE[0]!, JUNE);
    s.world.validations.push(
      ...CORE.slice(1).map((fieldKey) => ({
        assessmentId: 2,
        fieldKey,
        validated: true,
      })),
    );
    await decideAsTpb(s);
    const result = await s.service.finish(tpb(), 1, 5001, RID);
    expect(result).toMatchObject({ status: 'quality_assessed' });
  });

  // @akili-spec changes/round-one-finish-all-fields (RFA-R-3, DD-7)
  it('TPB Finish never reads the page fields (the round-1 rule is not its own)', async () => {
    const s = await escalated(CORE[0]!, JUNE);
    s.world.validations.push(
      ...CORE.slice(1).map((fieldKey) => ({
        assessmentId: 2,
        fieldKey,
        validated: true,
      })),
    );
    await decideAsTpb(s);
    const sources = vi.spyOn(
      s.service as unknown as { fieldSourcesOf: () => unknown },
      'fieldSourcesOf',
    );
    const view = vi.spyOn(
      s.service as unknown as { roundViewOf: () => unknown },
      'roundViewOf',
    );

    await s.service.finish(tpb(), 1, 5001, RID);

    expect(sources).not.toHaveBeenCalled();
    expect(view).not.toHaveBeenCalled();
    expect(s.world.writeLog).not.toContain('findComments');
    expect(s.world.writeLog).not.toContain('hasTakenRelock');
  });

  it('TPB and PPU views: no leadScope, no non-core field actionable, no tag', async () => {
    for (const [user, now] of [
      [tpb(), JUNE],
      [ppu(), JULY],
    ] as const) {
      const s = await build({ now, keys: ASSESSED });
      s.world.assessments.push({
        id: 2,
        membershipId: s.second.id,
        stepPosition: 3,
        status: 'escalated',
      });
      if (now === JULY) {
        s.world.assessments.push({
          id: 3,
          membershipId: s.second.id,
          stepPosition: 4,
          status: 'escalated',
        });
      }
      const view = await s.service.open(user, 1, 5001);
      const fields = view.sections.flatMap((section) => section.fields);
      expect(view.leadScope).toBeUndefined();
      expect(fields.filter((f) => f.actionable).map((f) => f.key).sort()).toEqual(
        CORE.filter((key) => fields.some((f) => f.key === key)).sort(),
      );
      expect(fields.some((f) => f.notReviewedInRoundOne)).toBe(false);
    }
  });
});

describe('FR-12 the view: leadScope and "Not reviewed in round 1"', () => {
  const read = async (s: Awaited<ReturnType<typeof build>>) => {
    const view = await s.service.open(lead(), 1, 5001);
    const fields = view.sections.flatMap((section) => section.fields);
    const tagged = fields
      .filter((f) => f.notReviewedInRoundOne)
      .map((f) => f.key)
      .sort();
    const actionable = fields
      .filter((f) => f.actionable)
      .map((f) => f.key)
      .sort();
    return { view, fields, tagged, actionable };
  };
  const shown = (keys: string[], fields: Array<{ key: string }>) =>
    keys.filter((key) => fields.some((f) => f.key === key)).sort();

  it('all scope: every Assessed field is actionable and every listed field is tagged', async () => {
    const keys = [CORE[0]!, NON_CORE[0]!, NON_CORE[1]!];
    const s = await build({ keys });
    const { view, fields, tagged, actionable } = await read(s);
    expect(view.leadScope).toBe('all');
    expect(tagged).toEqual(shown(keys, fields));
    expect(tagged.length).toBeGreaterThan(1);
    expect(actionable).toEqual(shown(ASSESSED, fields));
    expect(actionable.some((key) => NON_CORE.includes(key))).toBe(true);
  });

  it('core scope (returned with gaps): only the listed CORE fields are tagged; a listed non-core field is not', async () => {
    const keys = [CORE[0]!, CORE[1]!, NON_CORE[0]!, NON_CORE[1]!];
    const s = await build({ previous: 'returned', opened: true, keys });
    const { view, fields, tagged, actionable } = await read(s);
    expect(view.leadScope).toBe('core');
    expect(tagged).toEqual(shown([CORE[0]!, CORE[1]!], fields));
    expect(tagged).toHaveLength(2);
    expect(actionable).toEqual(shown(CORE, fields));
    expect(fields.find((f) => f.key === NON_CORE[0])).toMatchObject({
      actionable: false,
      notReviewedInRoundOne: false,
    });
  });

  it('a never-opened carried result tags every Assessed field', async () => {
    const s = await build({ keys: ASSESSED });
    const { fields, tagged } = await read(s);
    const assessed = fields.filter((f) => f.mode === 'assessed').map((f) => f.key);
    expect(assessed.length).toBeGreaterThan(CORE.length);
    expect(tagged).toEqual([...assessed].sort());
  });

  it('no kept keys (null) and an empty list read alike: no tag', async () => {
    for (const keys of [null, []]) {
      const s = await build({ keys });
      const { tagged } = await read(s);
      expect(tagged).toEqual([]);
    }
  });

  it('the keys are kept, never recomputed: a later round-1 comment or validation does not change the tags', async () => {
    const keys = [NON_CORE[0]!, NON_CORE[1]!];
    // Every other Assessed field is green in round 1, so a recompute NOW would give exactly the kept list.
    const s = await build({
      keys,
      opened: true,
      greens: ASSESSED.filter((key) => !keys.includes(key)),
    });
    const before = await read(s);
    // Both listed fields would read as "reviewed" if the list were recomputed after this.
    s.world.comments.push(roundOneComment(7005, NON_CORE[0]!, 'open'));
    s.world.validations.push({
      assessmentId: 1,
      fieldKey: NON_CORE[1]!,
      validated: true,
    });
    const after = await read(s);
    expect(before.tagged).toEqual(shown(keys, before.fields));
    expect(before.tagged).toHaveLength(2);
    expect(after.tagged).toEqual(before.tagged);
  });

  it('a round-1 read carries no scope and no tag', async () => {
    const s = await build({ keys: ASSESSED });
    const view = await s.service.open(
      userOf(10, 'ASSESSOR'),
      1,
      5001,
      1,
    );
    expect(view.leadScope).toBeUndefined();
    expect(
      view.sections
        .flatMap((section) => section.fields)
        .some((f) => f.notReviewedInRoundOne),
    ).toBe(false);
  });
});
