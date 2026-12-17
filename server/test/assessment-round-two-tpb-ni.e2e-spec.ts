// @akili-spec changes/lead-not-implemented-highlight
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { ASSESSED, resultPath } from './support/assessment-seed.js';
import {
  IN_TPB_STEP,
  plantProgramResponse,
  plantRoundOneComment,
  seedTpbWorld,
} from './support/round-two-fixture.js';

// LNI-R-4 / LNI-R-2 over real HTTP: a result the Lead ended with BOTH an
// `escalate` and a `not_implemented` case goes to the TPB first. The TPB
// decides only the escalated case; a field with a live not-implemented case
// stays grey at step 4, and the TPB end escalates the result to the PPU.

const CARRIED = ASSESSED[1]!;
const SECOND = ASSESSED[2]!; // F in case (a) is FIRST; G in (b) is SECOND
const FIRST = ASSESSED[3]!;
const tpb = () => bearer('sub-tpb');

describe('the TPB with a not-implemented case (e2e, LNI-R-4)', () => {
  let a: AssessmentApp;
  let code: number;
  let leadAssessmentId: number;

  /** Escalated comment 7001 on FIRST; not-implemented comment 7005 on `niField`. */
  const seed = async (niField: string) => {
    a = await buildAssessmentApp(IN_TPB_STEP);
    const built = await seedTpbWorld(a, {
      core: [CARRIED, SECOND, FIRST],
      // SECOND is green unless it is the not-implemented field, so no other core field is undecided.
      roundOneGreens: niField === SECOND ? [CARRIED] : [CARRIED, SECOND],
      escalated: [{ id: 7001, fieldKey: FIRST }],
    });
    plantProgramResponse(a, 1, 7001, 'disagree', 'Our figure is right', 22);
    code = built.code;
    leadAssessmentId = built.leadAssessmentId;
    plantRoundOneComment(a, built.roundOneId, 7005, {
      state: 'not_implemented',
      fieldKey: niField,
    });
    a.world.commentDecisions.push({
      commentId: 7005,
      assessmentId: leadAssessmentId,
      roleCode: 'LEAD_ASSESSOR',
      decision: 'not_implemented',
      body: 'Not done',
      decidedAt: new Date('2026-11-25T12:00:00Z'),
      decidedBy: a.users.lead.id,
    });
  };
  const decide = (commentId: number, decision: string) =>
    a.send('put', resultPath(`/decisions/${commentId}`, code), {
      token: tpb(),
      body: { decision, body: 'Reason given' },
    });
  const finish = () => a.send('post', resultPath('/finish', code), { token: tpb() });
  const stateOf = (id: number) => a.world.comments.find((c) => c.id === id)!.state;

  afterEach(async () => {
    await a.app.close();
  });

  it('(a) escalate and not-implemented on the same field: agree with the program keeps it grey, Finish escalates', async () => {
    await seed(FIRST);
    const res = await decide(7001, 'tpb_agree_program');
    expect(res.status).toBe(200);
    expect(res.body.data.validations).not.toContainEqual({
      fieldKey: FIRST,
      validated: true,
    });
    const done = await finish();
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('escalated');
    expect(stateOf(7001)).toBe('tpb_sided_program');
    expect(stateOf(7005)).toBe('not_implemented');
  });

  it('(b) a separate not-implemented field: the escalated field turns green, the other stays grey, Finish escalates', async () => {
    await seed(SECOND);
    const res = await decide(7001, 'tpb_agree_program');
    expect(res.status).toBe(200);
    expect(res.body.data.validations).toContainEqual({
      fieldKey: FIRST,
      validated: true,
    });
    expect(res.body.data.validations).not.toContainEqual({
      fieldKey: SECOND,
      validated: true,
    });
    const done = await finish();
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('escalated');
    expect(stateOf(7005)).toBe('not_implemented');
  });

  it('(c) the TPB sides with the assessor: the PPU gets both cases', async () => {
    await seed(SECOND);
    expect((await decide(7001, 'tpb_agree_assessor')).status).toBe(200);
    const done = await finish();
    expect(done.body.data.status).toBe('escalated');
    expect(stateOf(7001)).toBe('tpb_sided_assessor');
    expect(stateOf(7005)).toBe('not_implemented');
  });

  it('(d) the TPB thread lists the not-implemented comment with no choices, and refuses a decision on it', async () => {
    await seed(SECOND);
    const data = (await a.send('get', resultPath('', code), { token: tpb() })).body
      .data;
    const field = data.sections
      .flatMap((s: { fields: Array<{ key: string }> }) => s.fields)
      .find((f: { key: string }) => f.key === SECOND);
    expect(field.thread).toMatchObject([
      { commentId: 7005, state: 'not_implemented', decidable: false, choices: [] },
    ]);
    const refused = await decide(7005, 'tpb_agree_program');
    expect(refused.status).toBe(409);
    expect(a.world.commentDecisions.filter((d) => d.roleCode === 'TPB')).toEqual([]);
  });
});
