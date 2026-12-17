// @akili-spec changes/lead-not-implemented-highlight (LNI-R-3, LNI-R-7)
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { ASSESSED, resultPath } from './support/assessment-seed.js';
import { IN_PPU_STEP, seedPpuWorld } from './support/round-two-fixture.js';

// A result the Lead's end sent straight to the PPU (only not-implemented
// cases, no TPB case): the Lead row ended `escalated`, NO step-4 row, a
// step-5 (PPU) row. Built from the shared PPU world with the TPB's row taken
// out and the PPU's planted, as the Lead's end leaves it (T4). Expected values
// are written out from LNI-R-3 and LNI-R-7. PPU write access on such a result
// (the view, Done) is T7, not asserted here.

const FIRST = ASSESSED[3]!;
const ppu = () => bearer('sub-ppu');
const tpb = () => bearer('sub-tpb');
const admin = () => bearer('sub-admin');

describe('a result straight to the PPU (e2e, LNI-R-3, LNI-R-7)', () => {
  let a: AssessmentApp;
  let code: number;
  let roundTwoId: number;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_PPU_STEP);
    const built = await seedPpuWorld(a, { core: [FIRST], decided: [] });
    a.world.assessments = a.world.assessments.filter(
      (x) => x.stepPosition !== 4,
    );
    a.world.assessments.push({
      id: 960 + built.roundTwoId,
      membershipId: built.roundTwoId,
      stepPosition: 5,
      status: 'pending',
      roleCode: 'PPU',
      createdBy: a.users.lead.id,
    });
    code = built.code;
    roundTwoId = built.roundTwoId;
  });

  afterEach(async () => {
    await a.app.close();
  });

  const list = (token: string, query = '') =>
    a.send('get', `/timelines/1/worklist${query}`, { token });

  it('the PPU lists it as Pending PPU, with no read-only reason', async () => {
    const res = await list(ppu());

    expect(res.status).toBe(200);
    expect(
      res.body.data.rows.map((r: any) => [
        r.membershipId,
        r.status,
        r.readOnlyReason,
      ]),
    ).toEqual([[roundTwoId, 'pending_ppu', null]]);
    expect(res.body.data.counters).toMatchObject({ pending: 1, finished: 0 });
  });

  it('after step 5 closes it reads Unresolved', async () => {
    await a.app.close();
    a = await buildAssessmentApp(new Date('2026-12-10T10:00:00Z'));
    const built = await seedPpuWorld(a, { core: [FIRST], decided: [] });
    a.world.assessments = a.world.assessments.filter(
      (x) => x.stepPosition !== 4,
    );
    a.world.assessments.push({
      id: 960,
      membershipId: built.roundTwoId,
      stepPosition: 5,
      status: 'pending',
      roleCode: 'PPU',
    });

    const res = await list(ppu());

    expect(res.body.data.rows.map((r: any) => r.status)).toEqual([
      'unresolved',
    ]);
  });

  it('the TPB does not list it, does not count it and gets the usual 404 by URL', async () => {
    const res = await list(tpb());

    expect(res.body.data.rows).toEqual([]);
    expect(res.body.data.counters.total).toBe(0);
    expect(res.body.data.counters.byStatus.pending_tpb_review).toBe(0);
    const opened = await a.send('get', resultPath('', code), { token: tpb() });
    expect(opened.status).toBe(404);
    expect(opened.body.error.code).toBe('ASSESSMENT_NOT_FOUND');
  });

  it('the admin reads it Pending PPU, never Pending for TPB review', async () => {
    const res = await list(admin());

    const mine = res.body.data.rows.find(
      (r: any) => r.membershipId === roundTwoId,
    );
    expect(mine.status).toBe('pending_ppu');
    expect(res.body.data.counters.byStatus.pending_tpb_review).toBe(0);
    expect(res.body.data.counters.byStatus.pending_ppu).toBe(1);
  });
});
