// @akili-spec escalation/round-2-live-result-list (LRL-R-3, LRL-R-6, T3)
// The Science Program view after round 2: a result belongs to the program of
// its LATEST membership, the SP view keeps the round-1 content read only, and
// nobody answers a round-1 comment once a round-2 membership exists. The
// programs step is IN PROGRESS in every case (IN_STEP_2): a refusal here must
// come from the owner rule, never from the step window.
//
// 10186-like fixture: the round-1 membership is led by SP03, the round-2 one
// by SP02 (the catalog fake knows SP01-SP03; SP03 stands for the issue's SP09).
import {
  buildAssessmentApp,
  withoutRequestMeta,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  FIELD_A,
  IN_STEP_2,
  seedSpWorld,
  type SpWorld,
} from './support/sp-seed.js';

const OLD_LEAD = 3;
const NEW_LEAD = 2;

type Field = { key: string; comments: Array<{ id: number; body: string }> };

describe('SP view owner by latest membership (e2e)', () => {
  let a: AssessmentApp;
  let w: SpWorld;

  const get = (path: string, token: string) => a.spSend('get', path, token);
  const respond = (id: number, token: string) =>
    a.spSend('put', `/sp/comments/${id}/response`, token, { kind: 'accept' });
  const login = (programCode: string) =>
    a.spLogin({ programCode, email: `${programCode}@example.org` });
  const adminLogin = () =>
    a.spLogin({
      programCode: null,
      isReportingAdmin: true,
      email: 'admin@example.org',
    });
  const commentState = (id: number) =>
    a.world.comments.find((c) => c.id === id)!.state;
  const codes = (res: { body: { data: { rows: Array<{ resultCode: number }> } } }) =>
    res.body.data.rows.map((r) => r.resultCode);

  /** Round 1 led by `roundOneProgram`; a round-2 membership led by `roundTwoProgram` when given. */
  const build = async (roundOneProgram: number, roundTwoProgram?: number) => {
    a = await buildAssessmentApp(IN_STEP_2);
    w = await seedSpWorld(a);
    // The seed's own round-2 row (if any) is replaced by this fixture's.
    a.world.memberships = a.world.memberships.filter(
      (m) => !(m.resultCode === w.codeA && (m.round ?? 1) === 2),
    );
    a.world.memberships.find((m) => m.id === 1)!.programId = roundOneProgram;
    if (roundTwoProgram !== undefined) {
      a.world.memberships.push({
        id: 20,
        timelineId: 1,
        resultCode: w.codeA,
        title: 'Result A',
        programId: roundTwoProgram,
        resultTypeKey: 'policy_change',
        round: 2,
        previousMembershipId: 1,
        changedFields: [FIELD_A],
      });
    }
  };

  afterEach(async () => {
    await a.app.close();
  });

  describe('round 1 led by SP03, round 2 led by SP02', () => {
    beforeEach(() => build(OLD_LEAD, NEW_LEAD));

    it('SP03 (the old lead): the list lacks the result, opening it and answering are the 404 of a missing result', async () => {
      const token = await login('SP03');
      const list = await get('/sp/timelines/1/results', token).expect(200);
      expect(codes(list)).not.toContain(w.codeA);

      const open = await get(`/sp/timelines/1/results/${w.codeA}`, token);
      const missing = await get('/sp/timelines/1/results/99999', token);
      expect(open.status).toBe(404);
      expect(withoutRequestMeta(open.body)).toEqual(
        withoutRequestMeta(missing.body),
      );

      const res = await respond(w.open, token);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('SP_NOT_FOUND');
      expect(commentState(w.open)).toBe('open');
      expect(a.world.spResponses).toHaveLength(1);
    });

    it('SP02 (the new lead): sees the result once, with the round-1 comments, read only', async () => {
      const token = await login('SP02');
      const list = await get('/sp/timelines/1/results', token).expect(200);
      expect(codes(list).filter((c) => c === w.codeA)).toHaveLength(1);
      const row = list.body.data.rows.find(
        (r: { resultCode: number }) => r.resultCode === w.codeA,
      );
      expect(row).toMatchObject({ comments: 2, answered: 1, updated: true });

      const open = await get(`/sp/timelines/1/results/${w.codeA}`, token).expect(
        200,
      );
      const data = open.body.data as {
        header: { program: { id: number } };
        writable: boolean;
        sections: Array<{ fields: Field[] }>;
        other: Field[];
      };
      expect(data.header.program.id).toBe(NEW_LEAD);
      // The programs step is in progress, yet the result is read only.
      expect(data.writable).toBe(false);
      const fields = [...data.sections.flatMap((s) => s.fields), ...data.other];
      expect(
        fields.flatMap((f) => f.comments.map((c) => c.body)).sort(),
      ).toEqual(['Please add the evidence link', 'The date looks wrong']);
    });

    it('SP02 must NOT answer a round-1 comment: 409 SP_STEP_CLOSED and nothing is written', async () => {
      const token = await login('SP02');
      const res = await respond(w.open, token);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SP_STEP_CLOSED');
      expect(commentState(w.open)).toBe('open');
      expect(a.world.spResponses).toHaveLength(1);
      expect(a.world.commentEvents).toEqual([]);
    });

    it('a Reporting-admin session naming SP03 gets the 404; naming SP02 reads only', async () => {
      const token = await adminLogin();
      const old = await get(
        `/sp/timelines/1/results/${w.codeA}?programId=${OLD_LEAD}`,
        token,
      );
      expect(old.status).toBe(404);
      const oldList = await get(
        `/sp/timelines/1/results?programId=${OLD_LEAD}`,
        token,
      ).expect(200);
      expect(codes(oldList)).not.toContain(w.codeA);

      const current = await get(
        `/sp/timelines/1/results/${w.codeA}?programId=${NEW_LEAD}`,
        token,
      ).expect(200);
      expect(current.body.data.writable).toBe(false);
      const currentList = await get(
        `/sp/timelines/1/results?programId=${NEW_LEAD}`,
        token,
      ).expect(200);
      expect(codes(currentList)).toContain(w.codeA);

      const res = await respond(w.open, token);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SP_STEP_CLOSED');
      expect(commentState(w.open)).toBe('open');
    });
  });

  describe('the same program leads both rounds', () => {
    beforeEach(() => build(1, 1));

    it('SP01 still sees the result once, read only, and cannot answer (a round-2 membership exists)', async () => {
      const token = await login('SP01');
      const list = await get('/sp/timelines/1/results', token).expect(200);
      expect(codes(list).filter((c) => c === w.codeA)).toHaveLength(1);
      const open = await get(`/sp/timelines/1/results/${w.codeA}`, token).expect(
        200,
      );
      expect(open.body.data.writable).toBe(false);
      const res = await respond(w.open, token);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SP_STEP_CLOSED');
      expect(commentState(w.open)).toBe('open');
    });
  });

  describe('a result with no round 2', () => {
    beforeEach(() => build(1));

    it('behaves as today: listed, writable and answerable inside the programs step', async () => {
      const token = await login('SP01');
      const list = await get('/sp/timelines/1/results', token).expect(200);
      expect(codes(list)).toContain(w.codeA);
      const open = await get(`/sp/timelines/1/results/${w.codeA}`, token).expect(
        200,
      );
      expect(open.body.data.writable).toBe(true);
      await respond(w.open, token).expect(200);
      expect(commentState(w.open)).toBe('accepted');
    });

    it('another program still gets the 404', async () => {
      const token = await login('SP03');
      await get(`/sp/timelines/1/results/${w.codeA}`, token).expect(404);
      await respond(w.open, token).expect(404);
    });
  });

  describe('removed states in the SP list (LRL-R-6)', () => {
    beforeEach(() => build(1));

    it.each([
      ['removed', 'removed'],
      ['not_submitted', 'removed_not_submitted'],
    ] as const)(
      'a returned membership whose Reporting state is %s reads %s and is filterable',
      async (reportingState, status) => {
        const m = a.world.memberships.find((x) => x.id === 4)!; // 7003, round 1
        m.ended = true;
        m.endReason = 'returned';
        m.reportingState = reportingState;
        const token = await login('SP01');
        const list = await get(
          `/sp/timelines/1/results?status=${status}`,
          token,
        ).expect(200);
        expect(list.body.data.rows).toEqual([
          expect.objectContaining({ resultCode: 7003, status }),
        ]);
      },
    );
  });
});

// @akili-spec escalation/round-2-live-result-list (LRL-R-6, T3 rework)
// A returned result with NO round-2 membership whose stored Reporting state is
// removed / not_submitted: the header reads the same status as the list, the
// row opens read only with its comments, and no answer is accepted. The
// programs step is in progress (IN_STEP_2), so the refusal is not the window.
describe('SP view removed states on the result (e2e)', () => {
  let a: AssessmentApp;
  let w: SpWorld;

  const setup = async (
    reportingState: 'removed' | 'not_submitted' | null,
  ) => {
    a = await buildAssessmentApp(IN_STEP_2);
    w = await seedSpWorld(a);
    // Result A: seed round-2 row dropped; returned; the Reporting state under test.
    a.world.memberships = a.world.memberships.filter(
      (m) => !(m.resultCode === w.codeA && (m.round ?? 1) === 2),
    );
    const m = a.world.memberships.find((x) => x.id === 1)!;
    m.ended = true;
    m.endReason = 'returned';
    m.reportingState = reportingState;
    return await a.spLogin({ programCode: 'SP01' });
  };

  afterEach(async () => {
    await a.app.close();
  });

  it.each([
    ['removed', 'removed'],
    ['not_submitted', 'removed_not_submitted'],
  ] as const)(
    'Reporting state %s: header reads %s, the row opens read only with its comments, and an answer is the 409',
    async (reportingState, status) => {
      const token = await setup(reportingState);
      const open = await a
        .spSend('get', `/sp/timelines/1/results/${w.codeA}`, token)
        .expect(200);
      expect(open.body.data.header.status).toBe(status);
      expect(open.body.data.writable).toBe(false);
      expect(open.body.data.readOnlyReason).toBe('step_closed');
      expect(open.body.data.counts).toEqual({ comments: 2, answered: 1 });

      const list = await a
        .spSend('get', '/sp/timelines/1/results', token)
        .expect(200);
      expect(
        list.body.data.rows.find(
          (r: { resultCode: number }) => r.resultCode === w.codeA,
        ).status,
      ).toBe(status);

      const res = await a.spSend(
        'put',
        `/sp/comments/${w.open}/response`,
        token,
        { kind: 'accept' },
      );
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SP_STEP_CLOSED');
      expect(a.world.comments.find((c) => c.id === w.open)!.state).toBe('open');
      expect(a.world.spResponses).toHaveLength(1);
    },
  );

  it('control: the same returned result with no Reporting state stays writable and answerable', async () => {
    const token = await setup(null);
    const open = await a
      .spSend('get', `/sp/timelines/1/results/${w.codeA}`, token)
      .expect(200);
    expect(open.body.data.header.status).toBe('returned_to_program');
    expect(open.body.data.writable).toBe(true);
    await a
      .spSend('put', `/sp/comments/${w.open}/response`, token, {
        kind: 'accept',
      })
      .expect(200);
  });
});
