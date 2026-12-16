// @akili-spec changes/lead-not-implemented-highlight (LNI-R-3, LNI-R-5)
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { ASSESSED, resultPath } from './support/assessment-seed.js';
import {
  IN_LEAD_STEP,
  IN_PPU_STEP,
  plantProgramResponse,
  plantRoundOneComment,
  ppuStep,
  roundTwoSteps,
  seedPpuWorld,
  seedRoundTwoWorld,
  tpbStep,
} from './support/round-two-fixture.js';
import type {
  FeedDetails,
  FeedDetailsQuery,
  FeedRelease,
  FeedReleaseQuery,
} from '../src/ingestion/results-feed.port.js';

// A result the Lead's end sent straight to the PPU: the Lead row ended
// `escalated`, NO step-4 row, a pending step-5 row, the Lead's not-implemented
// cases live. Built from the shared PPU world with the TPB row taken out and
// the PPU's planted (as T4's Lead end leaves it). Expected values are written
// out from LNI-R-3 (the PPU can open it) and LNI-R-5 (Done on a
// not-implemented case; a clear never ends the result).

const FIRST = ASSESSED[3]!;
const SECOND = ASSESSED[2]!;
const ppu = () => bearer('sub-ppu');

describe('the PPU on a result with no TPB row (e2e, LNI-R-3, LNI-R-5)', () => {
  let a: AssessmentApp;
  let code: number;
  let roundTwoId: number;

  /** NI comments `ids` on FIRST; a TPB-sided case 7010 on SECOND when `mixed`. */
  const seed = async (ids: number[], mixed = false) => {
    a = await buildAssessmentApp(IN_PPU_STEP);
    const built = await seedPpuWorld(a, {
      core: mixed ? [FIRST, SECOND] : [FIRST],
      decided: mixed ? [{ id: 7010, fieldKey: SECOND }] : [],
    });
    // The Lead's end leaves no step-4 row for a straight result.
    a.world.assessments = a.world.assessments.filter(
      (x) => x.stepPosition !== 4,
    );
    if (mixed) {
      // A mixed result passes the TPB: keep its row and its decision.
      a.world.assessments.push({
        id: 950 + built.roundTwoId,
        membershipId: built.roundTwoId,
        stepPosition: 4,
        status: 'escalated',
        roleCode: 'TPB',
        finishedBy: a.users.tpb.id,
        finishedAt: new Date('2026-12-01T10:00:00Z'),
      });
    }
    a.world.assessments.push({
      id: 960 + built.roundTwoId,
      membershipId: built.roundTwoId,
      stepPosition: 5,
      status: 'pending',
      roleCode: 'PPU',
      createdBy: a.users.lead.id,
    });
    for (const id of ids) {
      plantRoundOneComment(a, built.roundOneId, id, {
        state: 'not_implemented',
        fieldKey: FIRST,
      });
      a.world.commentDecisions.push({
        commentId: id,
        assessmentId: built.leadAssessmentId,
        roleCode: 'LEAD_ASSESSOR',
        decision: 'not_implemented',
        body: 'Not done',
        decidedAt: new Date('2026-11-25T12:00:00Z'),
        decidedBy: a.users.lead.id,
      });
    }
    plantProgramResponse(a, 1, ids[0]!, 'accept', 'Agreed', 22);
    a.feed.script('release', (q: FeedReleaseQuery): FeedRelease => ({
      phaseYear: q.phaseYear,
      released: q.items.map((item) => ({
        resultId: item.resultId,
        resultCode: built.code,
        outcome: item.outcome,
      })),
      notReleased: [],
    }));
    code = built.code;
    roundTwoId = built.roundTwoId;
  };
  const done = (commentId: number) =>
    a.send('put', resultPath(`/decisions/${commentId}`, code), {
      token: ppu(),
      body: { decision: 'ppu_done' },
    });
  const undo = (commentId: number) =>
    a.send('delete', resultPath(`/decisions/${commentId}`, code), {
      token: ppu(),
    });
  const view = async () =>
    (await a.send('get', resultPath('', code), { token: ppu() })).body.data;
  const fieldOf = (data: any, key: string) =>
    data.sections
      .flatMap((s: { fields: Array<{ key: string }> }) => s.fields)
      .find((f: { key: string }) => f.key === key);

  afterEach(async () => {
    await a.app.close();
  });

  it('the PPU opens it, the case is decidable, and Done is the only choice', async () => {
    await seed([7005]);

    const opened = await a.send('get', resultPath('', code), { token: ppu() });

    expect(opened.status).toBe(200);
    expect(opened.body.data).toMatchObject({ writable: true });
    expect(fieldOf(opened.body.data, FIRST).thread[0]).toMatchObject({
      commentId: 7005,
      decidable: true,
      choices: ['ppu_done'],
    });
  });

  it('Done on the not-implemented case ends it Quality Assessed: field green, one qaed release', async () => {
    await seed([7005]);

    const res = await done(7005);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'quality_assessed',
      validations: [{ fieldKey: FIRST, validated: true }],
    });
    expect(a.world.releases).toHaveLength(1);
    expect(a.world.releases[0]).toMatchObject({
      timelineResultId: roundTwoId,
      outcome: 'qaed',
    });
    expect(a.world.comments.find((c) => c.id === 7005)!.state).toBe('done');
  });

  it('a clear before the end does not end it: no Quality Assessed, no release', async () => {
    await seed([7005, 7006]);
    await done(7005);

    const cleared = await undo(7005);

    expect(cleared.status).toBe(200);
    expect(cleared.body.data).toMatchObject({ status: 'pending' });
    expect(a.world.releases).toEqual([]);
    expect(a.world.comments.find((c) => c.id === 7005)!.state).toBe(
      'not_implemented',
    );
    // Both cases Done ends it; the clear never did.
    await done(7005);
    expect((await done(7006)).body.data.status).toBe('quality_assessed');
    expect(a.world.releases).toHaveLength(1);
  });

  it('a mixed result has two cases and both are needed to end it', async () => {
    await seed([7005], true);

    const first = await done(7005);
    expect(first.body.data.status).toBe('pending');
    expect(a.world.releases).toEqual([]);

    const last = await done(7010);
    expect(last.body.data.status).toBe('quality_assessed');
    expect(a.world.releases).toHaveLength(1);
  });

  it('reads Reporting and stores the changed-field date on the straight route', async () => {
    await seed([7005]);
    a.feed.script('details', (q: FeedDetailsQuery): FeedDetails => ({
      phase: q.phaseYear,
      catalogVersion: '1',
      results: q.resultIds.map((resultId) => ({
        resultId,
        resultCode: code,
        resultTypeKey: 'policy_change',
        values: { [FIRST]: 'Corrected in Reporting' },
      })),
      notEligible: [],
    }));

    const opened = await view();

    expect(fieldOf(opened, FIRST).changedInReporting).toEqual({
      detectedAt: '2026-12-04T10:00:00.000Z',
      value: 'Corrected in Reporting',
    });
    expect(a.world.reportingChanges).toEqual([
      {
        timelineResultId: roundTwoId,
        fieldKey: FIRST,
        detectedAt: new Date('2026-12-04T10:00:00.000Z'),
      },
    ]);
  });

  // The chained case: nothing of the post-Lead world is planted. The Lead's own
  // calls write it and the PPU lists, opens and ends it (LNI-R-3, LNI-R-5, LNI-R-8).
  it('chained: Lead not-implemented + Finish, then the PPU lists it, opens it and Done ends it Quality Assessed', async () => {
    a = await buildAssessmentApp(IN_LEAD_STEP);
    const built = await seedRoundTwoWorld(a, {
      core: [FIRST],
      changedFields: null,
      roundOneGreens: [],
    });
    // Configuration and actors only, never a result's state: the timeline gets
    // its TPB and PPU steps and the PPU is assigned.
    a.world.timelines[0]!.steps = [...roundTwoSteps(), tpbStep(), ppuStep()];
    a.world.timelineUsers.push({
      timelineId: 1,
      userId: a.users.ppu.id,
      roleCode: 'PPU',
    });
    await a.programScope(a.users.ppu.id, []);
    if (!a.world.users.some((x) => x.id === a.users.ppu.id)) {
      a.world.users.push({ id: a.users.ppu.id, nickname: a.users.ppu.nickname });
    }
    plantRoundOneComment(a, built.roundOneId, 7005, {
      state: 'accepted',
      fieldKey: FIRST,
    });
    plantProgramResponse(a, 1, 7005, 'accept', 'Agreed', 22);
    a.feed.script('release', (q: FeedReleaseQuery): FeedRelease => ({
      phaseYear: q.phaseYear,
      released: q.items.map((item) => ({
        resultId: item.resultId,
        resultCode: built.code,
        outcome: item.outcome,
      })),
      notReleased: [],
    }));
    code = built.code;
    roundTwoId = built.roundTwoId;
    const lead = () => bearer('sub-lead');

    // 1. The Lead marks the accepted core comment not implemented, then Finishes.
    const marked = await a.send('put', resultPath('/decisions/7005', code), {
      token: lead(),
      body: { decision: 'not_implemented', body: 'Not done in the new version' },
    });
    expect(marked.status).toBe(200);
    const finished = await a.send('post', resultPath('/finish', code), {
      token: lead(),
    });
    expect(finished.status).toBe(200);
    expect(finished.body.data.status).toBe('escalated');

    // 2. What the real Lead end wrote: a step-5 row, no step-4 row.
    const rows = a.world.assessments.filter((x) => x.membershipId === roundTwoId);
    expect(rows.find((x) => x.stepPosition === 3)).toMatchObject({
      status: 'escalated',
    });
    expect(rows.find((x) => x.stepPosition === 5)).toMatchObject({
      status: 'pending',
      roleCode: 'PPU',
    });
    expect(rows.some((x) => x.stepPosition === 4)).toBe(false);
    expect(a.world.releases).toEqual([]);

    // 3. The PPU's step opens: the worklist lists it as Pending PPU.
    a.setClock(IN_PPU_STEP);
    const listed = await a.send('get', '/timelines/1/worklist', {
      token: ppu(),
    });
    expect(listed.status).toBe(200);
    expect(
      listed.body.data.rows.map((r: any) => [r.membershipId, r.status]),
    ).toEqual([[roundTwoId, 'pending_ppu']]);

    // 4. The PPU opens it: writable, Done the only choice.
    const opened = await a.send('get', resultPath('', code), { token: ppu() });
    expect(opened.status).toBe(200);
    expect(opened.body.data).toMatchObject({ writable: true });
    expect(fieldOf(opened.body.data, FIRST).thread[0]).toMatchObject({
      commentId: 7005,
      decidable: true,
      choices: ['ppu_done'],
    });

    // 5. Done ends it Quality Assessed with one qaed release.
    const ended = await a.send('put', resultPath('/decisions/7005', code), {
      token: ppu(),
      body: { decision: 'ppu_done' },
    });
    expect(ended.status).toBe(200);
    expect(ended.body.data).toMatchObject({ status: 'quality_assessed' });
    expect(a.world.releases).toHaveLength(1);
    expect(a.world.releases[0]).toMatchObject({
      timelineResultId: roundTwoId,
      outcome: 'qaed',
    });
    expect(a.world.comments.find((c) => c.id === 7005)!.state).toBe('done');
    // LNI-R-8: the audit trail of the PPU's Done.
    expect(a.world.commentEvents).toContainEqual(
      expect.objectContaining({
        commentId: 7005,
        fromState: 'not_implemented',
        toState: 'done',
        actorId: a.users.ppu.id,
      }),
    );
  });
});
