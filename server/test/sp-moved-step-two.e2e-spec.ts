// @akili-spec changes/move-ahead-early-step-two
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  ASSESSED,
  addMembership,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import { runRealLoad } from './support/real-load-writer.js';
import { plantRoundOneComment } from './support/round-two-fixture.js';
import {
  AFTER_STEP_2,
  FIELD_A,
  FIELD_B,
  IN_STEP_1,
  spSteps,
} from './support/sp-seed.js';

// MAS-R-4 (the program answers moved results now), MAS-R-5 (unmoved results
// stay as today) and MAS-NFR-3 (the mark) over real HTTP. The stamp always
// comes from a REAL move (POST step-two-moves, as in the T-5 suite); the
// unmoved control is a result the REAL step-1 close ended, so its comments
// became visible at the close, exactly as in production. One test per reader
// of design 7.3 (the table at the foot of this file maps each reader to its
// tests).
//
// Step 1 runs 1 to 10 Nov, step 2 (programs) opens 15 Nov and closes 20 Nov
// (a gap of days between them), step 3 21 to 30 Nov.
//   R1  SP01 cell  returned, one comment      -> MOVED (stamped)
//   R2  SP01 cell  quality assessed           -> MOVED (stamped)
//   R3  SP02 cell  signed                     -> ended by the close (unstamped)
//   R4  SP02 cell  one live comment           -> ended by the close, returned (unstamped)

const admin = () => bearer('sub-admin');
const policy = () => bearer('sub-policy');
const GAP = new Date('2026-11-12T10:00:00Z'); // step 1 closed, step 2 upcoming
const IN_STEP_2_BY_DATE = new Date('2026-11-16T10:00:00Z');
const R1 = 5001;
const R2 = 5002;
const R3 = 5003;
const R4 = 5004;
const SP1 = 1;
const COMMENT_R4 = 7104;

const minute = (v: string) => v as never;
const stepsWith = (programs: { opensAt: string; closesAt: string }) =>
  spSteps().map((step) =>
    step.audience === 'programs'
      ? {
          ...step,
          opensAt: minute(programs.opensAt),
          closesAt: minute(programs.closesAt),
        }
      : step,
  );
const STEPS = stepsWith({
  opensAt: '2026-11-15T00:00',
  closesAt: '2026-11-20T23:59',
});

describe('The program side of results moved to step 2 (e2e)', () => {
  let a: AssessmentApp;
  let sp1: string;
  let sp2: string;
  let moveId: number;

  const assessmentOf = (membershipId: number) =>
    a.world.assessments.find((x) => x.membershipId === membershipId)!;
  // The planted comment id is optional on the fake row; narrow it once here.
  const commentOfR1 = () => {
    const c = a.world.comments.find(
      (x) => x.assessmentId === assessmentOf(1).id,
    )!;
    if (c.id === undefined) throw new Error('planted comment has no id');
    return { ...c, id: c.id };
  };
  const commentState = (id: number) =>
    a.world.comments.find((c) => c.id === id)!.state;
  const respond = (id: number, body: object, token = sp1) =>
    a.spSend('put', `/sp/comments/${id}/response`, token, body);
  const accept = (id: number, token = sp1) =>
    respond(id, { kind: 'accept' }, token);
  const answer = (id: number, text = 'The DOI link', token = policy()) =>
    a.send('post', `/assessment-comments/${id}/clarification-answer`, {
      token,
      body: { body: text },
    });
  const list = async (token: string) =>
    (await a.spSend('get', '/sp/timelines/1/results', token)).body.data as {
      rows: Array<{
        resultCode: number;
        comments: number;
        answered: number;
        status: string;
      }>;
      step: { state: string };
    };
  const rowOf = async (token: string, code: number) =>
    (await list(token)).rows.find((r) => r.resultCode === code)!;
  const detail = async (token: string, code: number) =>
    (await a.spSend('get', `/sp/timelines/1/results/${code}`, token)).body
      .data as {
      writable: boolean;
      readOnlyReason: string | null;
      step: { state: string };
      header: { status: string };
      sections: Array<{
        fields: Array<{ comments: Array<{ id: number; body: string }> }>;
      }>;
      counts: { comments: number };
      movedToStepTwo?: { at: string; moveId: number };
    };
  const commentsOf = (view: Awaited<ReturnType<typeof detail>>) =>
    view.sections.flatMap((s) => s.fields.flatMap((f) => f.comments));
  const threads = async (sub: string, code = R1) =>
    (
      await a.send('get', `/timelines/1/results/${code}/sp-responses`, {
        token: bearer(sub),
      })
    ).body.data.comments as Array<{ commentId: number; answerable: boolean }>;
  const worklist = async (query = '') =>
    (await a.send('get', `/timelines/1/worklist${query}`, { token: policy() }))
      .body.data as {
      rows: Array<{ resultCode: number; status: string }>;
      counters: { byStatus: Record<string, number> };
    };
  const statusIn = async (code: number) =>
    (await worklist()).rows.find((r) => r.resultCode === code)?.status;

  /** Moves the clock and signs both programs in again (an SP session is short-lived, so it is issued at the clock it is used at). */
  const clockAt = async (at: Date) => {
    a.setClock(at);
    sp1 = await a.spLogin({ programCode: 'SP01', email: 'sp01@example.org' });
    sp2 = await a.spLogin({ programCode: 'SP02', email: 'sp02@example.org' });
  };

  /**
   * Stores a program clarification request, as rows written before LRM-R-5 are
   * (the program can no longer SEND one: `request_clarification` is refused
   * 400), so the assessor-answer paths of MAS-R-4 / MAS-R-5 stay covered.
   */
  const plantClarification = (
    commentId: number,
    programId = SP1,
    email = 'sp01@example.org',
  ) => {
    a.world.comments.find((c) => c.id === commentId)!.state =
      'clarification_requested';
    a.world.spResponses.push({
      id: a.world.nextSpResponseId++,
      commentId,
      kind: 'request_clarification',
      body: 'Which link?',
      responderName: 'Sam Program',
      responderEmail: email,
      programId,
      createdAt: GAP,
    });
  };
  const askClarification = () => plantClarification(commentOfR1().id);

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = STEPS;
    const real = await runRealLoad([
      {
        resultId: 1001,
        values: { [FIELD_A]: 'Value A', [FIELD_B]: 'Value B' },
      },
      {
        resultId: 1004,
        values: { [FIELD_A]: 'Value A', [FIELD_B]: 'Value B' },
      },
    ]);
    for (const written of real.memberships) {
      for (const snapshot of await real.snapshots.history(written.resultCode)) {
        await a.snapshots.put(snapshot);
      }
    }
    const snapshotOf = (code: number) =>
      real.memberships.find((m) => m.resultCode === code)!.snapshotSk;
    addMembership(a, { id: 1, resultCode: R1 });
    a.world.memberships.at(-1)!.snapshotSk = snapshotOf(R1);
    addMembership(a, { id: 2, resultCode: R2 });
    addMembership(a, { id: 3, resultCode: R3 });
    a.world.memberships.at(-1)!.programId = 2;
    addMembership(a, { id: 4, resultCode: R4 });
    a.world.memberships.at(-1)!.programId = 2;
    a.world.memberships.at(-1)!.snapshotSk = snapshotOf(R4);
    a.world.users.push({ id: a.users.admin.id, nickname: 'Ada' });

    // R1: one comment, every other Assessed field green, Finish. R2 and R3: all green, Finish.
    await a
      .send('post', resultPath('/comments', R1), {
        token: policy(),
        body: { fieldKey: ASSESSED[0]!, body: 'Please add the evidence link' },
      })
      .expect(201);
    await a
      .send('put', resultPath('/validations', R1), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED.slice(1) },
      })
      .expect(200);
    await a
      .send('post', resultPath('/finish', R1), { token: policy() })
      .expect(200);
    for (const code of [R2, R3]) {
      await a
        .send('put', resultPath('/validations', code), {
          token: policy(),
          body: { validated: true, fieldKeys: ASSESSED },
        })
        .expect(200);
      await a
        .send('post', resultPath('/finish', code), { token: policy() })
        .expect(200);
    }
    // R4: opened and validated, nobody gave Finish; one live comment on a validated field.
    await a
      .send('put', resultPath('/validations', R4), {
        token: policy(),
        body: { validated: true, fieldKeys: ASSESSED },
      })
      .expect(200);
    plantRoundOneComment(a, assessmentOf(4).id, COMMENT_R4, {
      fieldKey: ASSESSED[0]!,
      body: 'R4 needs the evidence link',
    });

    // The REAL move of the SP01 cell, then the REAL close of what is left (R3, R4), while step 2 is still upcoming.
    const moved = await a.send('post', '/timelines/1/step-two-moves', {
      token: admin(),
      key: 'move-1',
      body: {
        earlyCells: [{ programId: SP1, resultTypeKey: 'policy_change' }],
      },
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    moveId = moved.body.data.id as number;
    a.setClock(GAP);
    await a.stepClose.run(GAP);
    expect(assessmentOf(1).status).toBe('returned');
    expect(assessmentOf(4).status).toBe('returned');
    await clockAt(GAP);
  });

  afterEach(async () => {
    await a.app.close();
  });

  describe('the fixture is what the tests say it is', () => {
    it('R1 and R2 carry the stamp of the real move; R3 and R4 (ended by the close) do not', () => {
      const stamped = (id: number) =>
        a.world.memberships.find((m) => m.id === id)!.stepTwoMoveId ?? null;
      expect([1, 2, 3, 4].map(stamped)).toEqual([moveId, moveId, null, null]);
      expect(
        a.world.memberships.find((m) => m.id === 1)!.movedToStepTwoAt,
      ).toEqual(IN_STEP_1);
      // R4's comment reached the program through the close, not through a plant.
      expect(
        a.world.comments.find((c) => c.id === COMMENT_R4)!.visibleToProgramAt,
      ).not.toBeNull();
    });
  });

  describe('step 2 upcoming (the early window)', () => {
    // sp-view.service.ts:260 (listing, per-row SQL flag)
    it('SP list: the moved row counts its comments, the unmoved row of the same state counts none, and the strip stays upcoming', async () => {
      const mine = await list(sp1);
      expect(mine.rows.find((r) => r.resultCode === R1)).toMatchObject({
        comments: 1,
        answered: 0,
      });
      expect(mine.step.state).toBe('upcoming');
      expect(await rowOf(sp2, R4)).toMatchObject({ comments: 0, answered: 0 });
    });

    // sp-view.service.ts:363 (comments of a result) + :426-475 (writable) + MAS-NFR-3
    it('SP detail of a moved result: its comment is visible, it is writable, and it names the move', async () => {
      const view = await detail(sp1, R1);

      expect(commentsOf(view).map((c) => c.id)).toEqual([commentOfR1().id]);
      expect(view.counts.comments).toBe(1);
      expect(view.writable).toBe(true);
      expect(view.readOnlyReason).toBeNull();
      expect(view.step.state).toBe('upcoming');
      expect(view.movedToStepTwo).toEqual({
        at: IN_STEP_1.toISOString(),
        moveId,
      });
    });

    it('SP detail of an unmoved result: no comment, not writable (step_not_open), and no movedToStepTwo key at all', async () => {
      const view = await detail(sp2, R4);

      expect(commentsOf(view)).toEqual([]);
      expect(view.writable).toBe(false);
      expect(view.readOnlyReason).toBe('step_not_open');
      expect(Object.keys(view)).not.toContain('movedToStepTwo');
    });

    // sp-response.service.ts:158-163 (visibility) + :179 (pre-lock) + :211-218 (under the lock)
    it('MAS-R-4 SP02 answers early: the comment of a moved result is accepted', async () => {
      const res = await accept(commentOfR1().id);

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data.comment.state).toBe('accepted');
      expect(commentState(commentOfR1().id)).toBe('accepted');
      expect(a.world.writeLog).toContain('insertResponse');
      // The list counts it as answered.
      expect(await rowOf(sp1, R1)).toMatchObject({ comments: 1, answered: 1 });
    });

    it('MAS-R-5 an unmoved result is not opened early: its comment is the same 404 as a missing one, and nothing is written', async () => {
      const before = a.world.spResponses.length;

      const res = await accept(COMMENT_R4, sp2);
      const missing = await accept(999999, sp2);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('SP_NOT_FOUND');
      expect(missing.body.error.code).toBe('SP_NOT_FOUND');
      expect(a.world.spResponses).toHaveLength(before);
      expect(commentState(COMMENT_R4)).toBe('open');
    });

    // sp-response.service.ts:211-218 (under the lock): a timeline edit that commits between the check and the lock
    it('under the lock: a moved result is still answerable when the timeline edit leaves step 2 upcoming, and refused when the edit closes it; nothing is written on the refusal', async () => {
      const before = a.world.spResponses.length;
      a.world.beforeLockTimeline = () => {
        a.world.timelines[0]!.steps = stepsWith({
          opensAt: '2026-11-10T00:00',
          closesAt: '2026-11-11T12:00',
        });
        a.world.beforeLockTimeline = null;
      };

      const closed = await accept(commentOfR1().id);

      expect(closed.status).toBe(409);
      expect(closed.body.error.code).toBe('SP_STEP_CLOSED');
      expect(a.world.spResponses).toHaveLength(before);
      expect(commentState(commentOfR1().id)).toBe('open');

      a.world.timelines[0]!.steps = STEPS;
      const upcoming = await accept(commentOfR1().id);
      expect(upcoming.status, JSON.stringify(upcoming.body)).toBe(200);
    });

    // sp-response.service.ts:336-341 (pre-lock) and :350-354 (under the lock): the assessor answers the clarification
    it('MAS-R-4 Clarification: SP02 asks while step 2 is upcoming and the assessor who wrote the comment answers; the program can respond again', async () => {
      askClarification();
      expect(commentState(commentOfR1().id)).toBe('clarification_requested');

      const res = await answer(commentOfR1().id);

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(commentState(commentOfR1().id)).toBe('open');
      expect(a.world.clarificationAnswers).toEqual([
        expect.objectContaining({
          commentId: commentOfR1().id,
          body: 'The DOI link',
        }),
      ]);
      await accept(commentOfR1().id).expect(200);
    });

    it('the clarification answer under the lock: refused when the timeline edit closes step 2 after the pre-lock check; nothing is written', async () => {
      askClarification();
      a.world.beforeLockTimeline = () => {
        a.world.timelines[0]!.steps = stepsWith({
          opensAt: '2026-11-10T00:00',
          closesAt: '2026-11-11T12:00',
        });
        a.world.beforeLockTimeline = null;
      };

      const res = await answer(commentOfR1().id);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_STEP_CLOSED');
      expect(a.world.clarificationAnswers).toEqual([]);
      expect(commentState(commentOfR1().id)).toBe('clarification_requested');
    });

    // sp-response.service.ts:417-423 (the assessor's thread form)
    it('the assessor thread form flags the pending clarification of a moved result answerable, for its author only', async () => {
      const flagOf = async (sub: string) =>
        (await threads(sub)).find((t) => t.commentId === commentOfR1().id)!
          .answerable;
      expect(await flagOf('sub-policy')).toBe(false);

      askClarification();

      expect(await flagOf('sub-policy')).toBe(true);
      expect(await flagOf('sub-policy2')).toBe(false);
    });

    it('the same pending clarification on an UNMOVED result is not answerable and its answer is refused (today)', async () => {
      // An unmoved result cannot be asked while step 2 is upcoming (404 above), so the request is planted.
      a.world.comments.find((c) => c.id === COMMENT_R4)!.state =
        'clarification_requested';
      a.world.spResponses.push({
        id: 9001,
        commentId: COMMENT_R4,
        kind: 'request_clarification',
        body: 'Which link?',
        responderName: 'Sam Program',
        responderEmail: 'sp02@example.org',
        programId: 2,
        createdAt: GAP,
      });
      a.world.nextSpResponseId = 9002;

      const flag = (await threads('sub-policy', R4)).find(
        (t) => t.commentId === COMMENT_R4,
      )!;
      const res = await answer(COMMENT_R4);

      expect(flag.answerable).toBe(false);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_STEP_CLOSED');
      expect(a.world.clarificationAnswers).toEqual([]);
    });

    // qa-status per row: worklist SQL (statusSqlCase), counters, filter and sort; the assessment header (TS)
    it('MAS-R-4 QA stage: a moved result that ended returned reads Returned to program in the worklist rows, the counters and the status filter; an unmoved one reads Assessed', async () => {
      expect(await statusIn(R1)).toBe('returned_to_program');
      expect(await statusIn(R4)).toBe('assessed');

      const counters = (await worklist()).counters.byStatus;
      expect(counters.returned_to_program).toBe(1);

      const filtered = await worklist('?status=returned_to_program');
      expect(filtered.rows.map((r) => r.resultCode)).toEqual([R1]);
      const assessed = await worklist('?status=assessed');
      expect(assessed.rows.map((r) => r.resultCode)).toContain(R4);
      expect(assessed.rows.map((r) => r.resultCode)).not.toContain(R1);
      const sorted = await worklist('?sort=status&dir=asc');
      expect(sorted.rows.find((r) => r.resultCode === R1)!.status).toBe(
        'returned_to_program',
      );
    });

    it('MAS-R-4 QA stage: the assessment header of the assessor and of the admin read the same stage', async () => {
      const header = async (token: string, code: number) =>
        (await a.send('get', resultPath('', code), { token })).body.data;

      expect((await header(policy(), R1)).header.status).toBe(
        'returned_to_program',
      );
      expect((await header(policy(), R4)).header.status).toBe('assessed');
      expect((await header(admin(), R1)).header.status).toBe(
        'returned_to_program',
      );
    });

    it('the SP view reads the stage the same for a moved and an unmoved returned result (it never reads the step flag)', async () => {
      expect((await rowOf(sp1, R1)).status).toBe('returned_to_program');
      expect((await rowOf(sp2, R4)).status).toBe('returned_to_program');
    });

    // worklist.service.ts:394 / scope.ts:353 (the clarification window) through the real list
    it('the worklist keeps listing a moved result whose assessor holds a pending clarification, and the scope reaches the store', async () => {
      askClarification();

      const rows = (await worklist()).rows.map((r) => r.resultCode);

      expect(rows).toContain(R1);
    });

    // MAS-NFR-3 for the assessor and the admin
    it('MAS-NFR-3 the assessment detail of the assessor and of the admin names the move; an unmoved result has no such key', async () => {
      const read = async (token: string, code: number) =>
        (await a.send('get', resultPath('', code), { token })).body.data;

      const asAssessor = await read(policy(), R1);
      const asAdmin = await read(admin(), R1);
      const unmoved = await read(policy(), R4);

      expect(asAssessor.movedToStepTwo).toEqual({
        at: IN_STEP_1.toISOString(),
        moveId,
      });
      expect(asAdmin.movedToStepTwo).toEqual(asAssessor.movedToStepTwo);
      expect(Object.keys(unmoved)).not.toContain('movedToStepTwo');
    });

    it('MAS-R-5 the close skipped the moved results: nothing before step 2 opens by date shows the unmoved program its comments', async () => {
      const view = await detail(sp2, R4);
      expect(commentsOf(view)).toEqual([]);
      expect(
        a.world.releases.filter((r) => r.timelineResultId === 1),
      ).toHaveLength(1);
    });
  });

  describe('step 2 in progress by date: both read as today', () => {
    beforeEach(() => clockAt(IN_STEP_2_BY_DATE));

    it('a moved and an unmoved result both show their comments, are writable and are answered', async () => {
      expect((await detail(sp1, R1)).writable).toBe(true);
      expect((await detail(sp2, R4)).writable).toBe(true);
      expect((await rowOf(sp1, R1)).comments).toBe(1);
      expect((await rowOf(sp2, R4)).comments).toBe(1);

      await accept(commentOfR1().id).expect(200);
      await accept(COMMENT_R4, sp2).expect(200);
    });

    it('the clarification answer is accepted for the moved and for the unmoved result', async () => {
      askClarification();
      plantClarification(COMMENT_R4, 2, 'sp02@example.org');

      await answer(commentOfR1().id).expect(200);
      await answer(COMMENT_R4).expect(200);
    });

    it('QA stage: both read Returned to program (the timeline flag is on)', async () => {
      expect(await statusIn(R1)).toBe('returned_to_program');
      expect(await statusIn(R4)).toBe('returned_to_program');
    });

    it('a timeline edit that moves step 2 to upcoming under the lock refuses an unmoved result and keeps a moved one answerable', async () => {
      const later = () => {
        a.world.beforeLockTimeline = () => {
          a.world.timelines[0]!.steps = stepsWith({
            opensAt: '2026-11-18T00:00',
            closesAt: '2026-11-20T23:59',
          });
          a.world.beforeLockTimeline = null;
        };
      };
      const before = a.world.spResponses.length;

      later();
      const unmoved = await accept(COMMENT_R4, sp2);
      expect(unmoved.status).toBe(409);
      expect(unmoved.body.error.code).toBe('SP_STEP_CLOSED');
      expect(a.world.spResponses).toHaveLength(before);

      a.world.timelines[0]!.steps = STEPS;
      later();
      const moved = await accept(commentOfR1().id);
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    });
  });

  describe('step 2 closed by date: answering is refused, the comments stay visible', () => {
    beforeEach(() => clockAt(AFTER_STEP_2));

    // sp-response.service.ts:179 (pre-lock) after :158-163 (visible)
    it('MAS-R-4 a moved result: the response is refused SP_STEP_CLOSED (not 404: it is still visible) and nothing is written', async () => {
      const before = a.world.spResponses.length;

      const res = await accept(commentOfR1().id);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SP_STEP_CLOSED');
      expect(a.world.spResponses).toHaveLength(before);
      expect(commentState(commentOfR1().id)).toBe('open');
    });

    it('an unmoved result: the same refusal, as for any result today', async () => {
      const res = await accept(COMMENT_R4, sp2);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SP_STEP_CLOSED');
    });

    it('the comments stay visible to the program: the list counts them and the detail shows them, moved or not', async () => {
      expect((await rowOf(sp1, R1)).comments).toBe(1);
      expect((await rowOf(sp2, R4)).comments).toBe(1);
      expect(commentsOf(await detail(sp1, R1))).toHaveLength(1);
      expect(commentsOf(await detail(sp2, R4))).toHaveLength(1);
    });

    it('the detail is read only (step_closed) for the moved and the unmoved result, and still names the move', async () => {
      const moved = await detail(sp1, R1);
      const unmoved = await detail(sp2, R4);

      expect(moved.writable).toBe(false);
      expect(moved.readOnlyReason).toBe('step_closed');
      expect(moved.movedToStepTwo).toEqual({
        at: IN_STEP_1.toISOString(),
        moveId,
      });
      expect(unmoved.writable).toBe(false);
      expect(unmoved.readOnlyReason).toBe('step_closed');
      expect(Object.keys(unmoved)).not.toContain('movedToStepTwo');
    });

    it('the clarification answer is refused ASSESSMENT_STEP_CLOSED for a moved result, and its thread form is not answerable', async () => {
      await clockAt(GAP);
      askClarification();
      await clockAt(AFTER_STEP_2);

      const res = await answer(commentOfR1().id);
      const flag = (await threads('sub-policy')).find(
        (t) => t.commentId === commentOfR1().id,
      )!;

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_STEP_CLOSED');
      expect(flag.answerable).toBe(false);
      expect(a.world.clarificationAnswers).toEqual([]);
    });

    it('QA stage: moved and unmoved both read Returned to program', async () => {
      expect(await statusIn(R1)).toBe('returned_to_program');
      expect(await statusIn(R4)).toBe('returned_to_program');
    });
  });
});

// Reader -> tests (design 7.3). Each reader has a stamped row and an unstamped one:
//   sp-response.service.ts:158-163 visibility     : "MAS-R-4 SP02 answers early" / "MAS-R-5 an unmoved ... 404" / "step 2 closed" (SP_STEP_CLOSED, not 404)
//   sp-response.service.ts:179 pre-lock            : same, plus "step 2 in progress by date: both ... answered"
//   sp-response.service.ts:211-218 under the lock  : "under the lock" (upcoming kept / closed refused) and the in-progress -> upcoming edit
//   sp-response.service.ts:336-354 clarification   : "MAS-R-4 Clarification", "the clarification answer under the lock", "refused ... step 2 closed", unmoved "today"
//   sp-response.service.ts:417-423 thread form     : "the assessor thread form flags ...", unmoved "not answerable", closed "not answerable"
//   sp-view.service.ts:225,233-236 strip           : "SP list ... the strip stays upcoming"
//   sp-view.service.ts:260 listing flag            : "SP list: the moved row counts its comments ..."; closed "comments stay visible"
//   sp-view.service.ts:363 comments of a result    : "SP detail of a moved result ..."; unmoved "no comment"; closed "detail shows them"
//   sp-view.service.ts:426-475 writable            : "SP detail ..." (moved writable / unmoved step_not_open); closed "step_closed"
//   scope.ts:353 + worklist.service.ts:394         : "the worklist keeps listing ..." here; the ended-and-stamped branch is unit-tested (scope-moved-step-two.spec.ts)
//   qa-status per row                              : "QA stage ..." in the three windows (worklist rows, counters, filter, sort, header)
//   assessment.service.ts detail mark              : "MAS-NFR-3 the assessment detail ..."
