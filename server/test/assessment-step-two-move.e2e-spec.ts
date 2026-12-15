// @akili-spec changes/move-ahead-early-step-two
import type request from 'supertest';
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
import { FIELD_A, FIELD_B, IN_STEP_1, spSteps } from './support/sp-seed.js';

// MAS-R-2 (the route), MAS-R-3 (writes on a moved result), MAS-R-5 (the close
// after a move) and MAS-R-7 (the history) over real HTTP. The guards, the pipe,
// the idempotency interceptor, the filter and the envelope are the app's; the
// stores, the transaction and the clock are the in-memory world. The assessors
// write through their own routes, so what "Assessed" means is what Finish does.
//
// Step 1 runs 1 to 10 Nov 2026 (23:59 Rome) and step 2 (programs) opens 11 Nov.

const admin = () => bearer('sub-admin');
const policy = () => bearer('sub-policy');
const policy2 = () => bearer('sub-policy2');
// A planted comment id is optional on the fake row; the tests that act on one need it.
const idOf = (row: { id?: number }): number => {
  if (row.id === undefined) throw new Error('planted comment has no id');
  return row.id;
};
const AFTER_CLOSE = new Date('2026-11-10T23:00:30Z');
const TYPE = 'policy_change';
const SP1 = 1;
const SP2 = 2;
// Result codes: R1 and R2 are cell SP1 (R1 returned, R2 quality assessed), R3 is cell SP2, R4 never finished.
const R1 = 5001;
const R2 = 5002;
const R3 = 5003;
const R4 = 5004;

const NON_ADMINS = [
  ['an Assessor', 'sub-assessor'],
  ['an Assessor of another timeline', 'sub-other'],
  ['a user with no role', 'sub-guest'],
  ['a TPB', 'sub-tpb'],
  ['a policy-change Assessor', 'sub-policy'],
  ['a Lead assessor', 'sub-lead'],
  ['the PPU', 'sub-ppu'],
] as const;

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

describe('POST /timelines/:id/step-two-moves (e2e)', () => {
  let a: AssessmentApp;

  const cell = (programId: number) => ({ programId, resultTypeKey: TYPE });
  const body = (...programIds: number[]) => ({
    earlyCells: programIds.map(cell),
  });
  const move = (
    options: { token?: string | null; key?: string | null; body?: object } = {},
  ) =>
    a.send('post', '/timelines/1/step-two-moves', {
      token: options.token === undefined ? admin() : options.token,
      ...(options.key === null ? {} : { key: options.key ?? 'move-1' }),
      body: options.body ?? body(SP1),
    });
  const finish = (code: number, token = policy()) =>
    a.send('post', resultPath('/finish', code), { token });
  const validate = (code: number, keys: readonly string[], token = policy()) =>
    a.send('put', resultPath('/validations', code), {
      token,
      body: { validated: true, fieldKeys: keys },
    });

  /** The audit rows the close or a move wrote, apart from the assessors' own. */
  const closeAudits = () =>
    a.world.audits.filter((x) => x.action.startsWith('close_'));

  /** Everything the move can change, as plain data: a refusal leaves it equal. */
  const written = () =>
    JSON.parse(
      JSON.stringify({
        assessments: a.world.assessments,
        releases: a.world.releases,
        audits: a.world.audits,
        comments: a.world.comments.map((c) => c.visibleToProgramAt ?? null),
        memberships: a.world.memberships.map((m) => [
          m.id,
          m.movedToStepTwoAt ?? null,
          m.stepTwoMoveId ?? null,
        ]),
        moves: a.world.stepTwoMoves,
      }),
    ) as unknown;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = spSteps();
    // R1 and R4 carry the snapshot the real runner wrote, so a comment can be written on them (result id 1001 reads as code 5001).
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
    addMembership(a, { id: 1, resultCode: R1 });
    a.world.memberships.at(-1)!.snapshotSk = real.memberships.find(
      (m) => m.resultCode === R1,
    )!.snapshotSk;
    addMembership(a, { id: 2, resultCode: R2 });
    addMembership(a, { id: 3, resultCode: R3 });
    a.world.memberships.at(-1)!.programId = SP2;
    addMembership(a, { id: 4, resultCode: R4 });
    a.world.memberships.at(-1)!.programId = SP2;
    a.world.memberships.at(-1)!.snapshotSk = real.memberships.find(
      (m) => m.resultCode === R4,
    )!.snapshotSk;
    a.world.users.push({ id: a.users.admin.id, nickname: 'Ada' });

    // R1: one comment, every other Assessed field green, then Finish. R2 and R3: everything green, then Finish.
    await a
      .send('post', resultPath('/comments', R1), {
        token: policy(),
        body: { fieldKey: ASSESSED[0]!, body: 'Please add the evidence link' },
      })
      .expect(201);
    await validate(R1, ASSESSED.slice(1)).expect(200);
    await finish(R1).expect(200);
    for (const code of [R2, R3]) {
      await validate(code, ASSESSED).expect(200);
      await finish(code).expect(200);
    }
    // R4 is opened and validated, but nobody gave Finish: its cell is not ready.
    await validate(R4, ASSESSED).expect(200);
  });

  afterEach(async () => {
    await a.app.close();
  });

  it('the admin moves the SP1 cell: 200, the counts, the move id; the other cells are untouched', async () => {
    const res = await move();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      meta: { requestId: res.headers['x-request-id'] },
    });
    expect(res.body.data).toEqual({
      id: 1,
      counts: { returned: 1, qualityAssessed: 1 },
      cells: [cell(SP1)],
    });
    expect(
      a.world.assessments
        .filter((x) => x.status !== 'pending')
        .map((x) => [x.membershipId, x.status, x.endedBySystem]),
    ).toEqual([
      [1, 'returned', true],
      [2, 'quality_assessed', true],
    ]);
    // Reporting is told as at the close: one release row per moved result, none for the cell left.
    expect(
      a.world.releases.map((r) => [r.timelineResultId, r.outcome]),
    ).toEqual([
      [1, 'not_qaed'],
      [2, 'qaed'],
    ]);
    expect(closeAudits().map((x) => x.action)).toEqual([
      'close_returned',
      'close_quality_assessed',
    ]);
    expect(
      a.world.memberships.map((m) => [m.id, m.stepTwoMoveId ?? null]),
    ).toEqual([
      [1, 1],
      [2, 1],
      [3, null],
      [4, null],
    ]);
  });

  it('MAS-R-7: the history lists the move with who, when, the cells and the counts, newest first', async () => {
    await move().expect(200);
    a.world.assessments.find((x) => x.membershipId === 3)!;
    await move({ key: 'move-2', body: body(SP2) }).expect(409);

    const res = await a.send('get', '/timelines/1/step-two-moves', {
      token: admin(),
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      {
        id: 1,
        movedAt: IN_STEP_1.toISOString(),
        movedBy: { id: a.users.admin.id, nickname: 'Ada' },
        cells: [cell(SP1)],
        counts: { returned: 1, qualityAssessed: 1 },
      },
    ]);
  });

  it("a second admin sees the history of the first admin's move", async () => {
    await move().expect(200);

    const res = await a.send('get', '/timelines/1/step-two-moves', {
      token: admin(),
    });

    expect(res.body.data).toHaveLength(1);
  });

  describe('MAS-R-2 Same key twice', () => {
    it('the same key and the same body return the first answer and move nothing again', async () => {
      const first = await move({ key: 'same' });
      const after = written();

      const second = await move({ key: 'same' });

      expect(second.status).toBe(200);
      expect(second.headers['idempotency-replayed']).toBe('true');
      expect(second.body.data).toEqual(first.body.data);
      expect(written()).toEqual(after);
      expect(a.world.releases).toHaveLength(2);
      expect(a.world.stepTwoMoves).toHaveLength(1);
    });

    it('a new key for the same cell is a new move: 409, the cell has nothing left, and nothing is written', async () => {
      await move({ key: 'k1' }).expect(200);
      const after = written();

      const res = await move({ key: 'k2' });

      expectError(res, 409, 'EARLY_CELLS_NOT_READY');
      expect(res.body.error.cells).toEqual([cell(SP1)]);
      expect(written()).toEqual(after);
    });

    it('a refusal is remembered for its key: the same key and body answer the same 409', async () => {
      const before = written();
      const first = await move({ key: 'refused', body: body(SP2) });
      expectError(first, 409, 'EARLY_CELLS_NOT_READY');

      const again = await move({ key: 'refused', body: body(SP2) });

      expectError(again, 409, 'EARLY_CELLS_NOT_READY');
      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(a.world.stepTwoMoves).toEqual([]);
      expect(written()).toEqual(before);
    });
  });

  describe('MAS-R-2 refusals write nothing', () => {
    it('409 EARLY_CELLS_NOT_READY with error.cells for a cell that is not ready; the ready cell chosen with it is NOT moved', async () => {
      const before = written();

      const res = await move({ body: body(SP1, SP2) });

      expectError(res, 409, 'EARLY_CELLS_NOT_READY');
      expect(res.body.error.cells).toEqual([cell(SP2)]);
      expect(written()).toEqual(before);
    });

    it('409 EARLY_CELLS_NOT_READY for a cell with no result at all (unknown or out of the scope)', async () => {
      const before = written();

      const res = await move({ body: body(99) });

      expectError(res, 409, 'EARLY_CELLS_NOT_READY');
      expect(res.body.error.cells).toEqual([cell(99)]);
      expect(written()).toEqual(before);
    });

    it('409 EARLY_STEP_NOT_ASSESSORS when step 1 is closed', async () => {
      const before = written();
      a.setClock(AFTER_CLOSE);

      const res = await move();

      expectError(res, 409, 'EARLY_STEP_NOT_ASSESSORS');
      expect(written()).toEqual(before);
    });

    it('409 EARLY_NO_PROGRAMS_STEP when the timeline has no programs step', async () => {
      const before = written();
      a.world.timelines[0]!.steps = [spSteps()[0]!];

      const res = await move();

      expectError(res, 409, 'EARLY_NO_PROGRAMS_STEP');
      expect(written()).toEqual(before);
    });

    it('404 TIMELINES_NOT_FOUND for a timeline that does not exist', async () => {
      const res = await a.send('post', '/timelines/999/step-two-moves', {
        token: admin(),
        key: 'k',
        body: body(SP1),
      });
      expectError(res, 404, 'TIMELINES_NOT_FOUND');
    });
  });

  describe('MAS-R-2 Bad request: 400 naming the field, nothing written', () => {
    const tooMany = Array.from({ length: 201 }, (_, i) => cell(i + 1));
    const rows: Array<[string, object, string]> = [
      ['an empty list', { earlyCells: [] }, 'earlyCells'],
      ['no list', {}, 'earlyCells'],
      ['a null list', { earlyCells: null }, 'earlyCells'],
      ['more than 200 cells', { earlyCells: tooMany }, 'earlyCells'],
      [
        'a duplicated cell',
        { earlyCells: [cell(SP1), cell(SP1)] },
        'earlyCells',
      ],
      [
        'a program id of 0',
        { earlyCells: [{ programId: 0, resultTypeKey: TYPE }] },
        'earlyCells[0].programId',
      ],
      [
        'a program id that is not an integer',
        { earlyCells: [{ programId: 'x', resultTypeKey: TYPE }] },
        'earlyCells[0].programId',
      ],
      [
        'an empty result type key',
        { earlyCells: [{ programId: SP1, resultTypeKey: '' }] },
        'earlyCells[0].resultTypeKey',
      ],
      [
        'a result type key over 64 characters',
        { earlyCells: [{ programId: SP1, resultTypeKey: 'x'.repeat(65) }] },
        'earlyCells[0].resultTypeKey',
      ],
      ['an unknown key', { earlyCells: [cell(SP1)], extra: 1 }, 'extra'],
    ];
    it.each(rows)('%s', async (_name, payload, field) => {
      const before = written();

      const res = await move({ body: payload });

      expectError(res, 400, 'VALIDATION_FAILED');
      expect(
        (res.body.error.fields as Array<{ field: string }>).map((f) => f.field),
      ).toContain(field);
      expect(written()).toEqual(before);
    });

    it('no Idempotency-Key: 400 naming the header, nothing runs', async () => {
      const before = written();

      const res = await move({ key: null });

      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields).toEqual([
        expect.objectContaining({ field: 'Idempotency-Key', code: 'REQUIRED' }),
      ]);
      expect(written()).toEqual(before);
    });
  });

  describe('access', () => {
    it.each(NON_ADMINS)(
      '%s gets 403 AUTH_PERMISSION_DENIED and nothing is written',
      async (_who, sub) => {
        const before = written();
        const transactions = a.world.transactions;

        const res = await move({ token: bearer(sub) });

        expectError(res, 403, 'AUTH_PERMISSION_DENIED');
        expect(written()).toEqual(before);
        expect(a.world.transactions).toBe(transactions);
      },
    );

    it.each(NON_ADMINS)(
      '%s cannot read the history either: 403',
      async (_who, sub) => {
        const res = await a.send('get', '/timelines/1/step-two-moves', {
          token: bearer(sub),
        });
        expectError(res, 403, 'AUTH_PERMISSION_DENIED');
      },
    );

    it('401 without a token', async () => {
      expectError(await move({ token: null }), 401, 'AUTH_TOKEN_INVALID');
    });
  });

  describe('MAS-R-3 Moved results are read-only for assessors', () => {
    it('a comment, a validation and a Finish on a moved result are refused 409 ASSESSMENT_FINISHED, and nothing changes', async () => {
      await move().expect(200);
      const after = written();
      const reviewersBefore = JSON.stringify(a.world.reviewers);

      const comment = await a.send('post', resultPath('/comments', R1), {
        token: policy2(),
        body: { fieldKey: ASSESSED[1]!, body: 'One more thing' },
      });
      const validation = await validate(R2, [ASSESSED[0]!], policy2());
      const done = await finish(R2, policy2());

      expectError(comment, 409, 'ASSESSMENT_FINISHED');
      expectError(validation, 409, 'ASSESSMENT_FINISHED');
      expectError(done, 409, 'ASSESSMENT_FINISHED');
      expect(written()).toEqual(after);
      expect(JSON.stringify(a.world.reviewers)).toBe(reviewersBefore);
    });

    /** The Lead of the type, assigned to the timeline with the programs in scope (as the round-1 delete suite does). */
    const armLead = async () => {
      a.world.users.push({ id: a.users.lead.id, nickname: 'Lena' });
      a.world.timelineUsers.push({
        timelineId: 1,
        userId: a.users.lead.id,
        roleCode: 'LEAD_ASSESSOR',
      });
      await a.programScope(a.users.lead.id, [SP1, SP2]);
    };
    const remove = (commentId: number) =>
      a.send('post', `/assessment-comments/${commentId}/delete`, {
        token: bearer('sub-lead'),
      });
    const asAdmin = (path: string, method: 'post' | 'put', payload?: object) =>
      a.send(method, path, {
        token: admin(),
        headers: { 'X-Acting-Role': 'ASSESSOR' },
        ...(payload === undefined ? {} : { body: payload }),
      });

    it('a Lead of the type deleting a round-1 comment of a moved result is refused 409 ASSESSMENT_FINISHED; the same delete on an unmoved result is accepted', async () => {
      await armLead();
      const moved = a.world.comments.find(
        (c) => c.authorId === a.users.policy.id,
      )!;
      await move().expect(200);
      // Positive control: R4 is not moved, and this very Lead deletes its pending comment.
      const roundOne = a.world.assessments.find((x) => x.membershipId === 4)!;
      plantRoundOneComment(a, roundOne.id, 7004, { fieldKey: ASSESSED[0]! });
      const control = await remove(7004);
      expect(control.status, JSON.stringify(control.body.error)).toBe(200);
      expect(a.world.comments.find((c) => c.id === 7004)!.deletedBy).toBe(
        a.users.lead.id,
      );
      const after = written();

      const res = await remove(idOf(moved));

      expectError(res, 409, 'ASSESSMENT_FINISHED');
      expect(written()).toEqual(after);
      expect(moved.deletedBy).toBeUndefined();
    });

    it('an Admin acting as an Assessor: comment and validation on a moved result are refused 409 ASSESSMENT_FINISHED, and Finish too; the same writes on an unmoved result are accepted', async () => {
      await move().expect(200);
      // Positive control: the acting header is honored on R4 (not moved).
      const controlComment = await asAdmin(
        resultPath('/comments', R4),
        'post',
        {
          fieldKey: ASSESSED[1]!,
          body: 'Admin note',
        },
      );
      expect(
        controlComment.status,
        JSON.stringify(controlComment.body.error),
      ).toBe(201);
      const controlValidation = await asAdmin(
        resultPath('/validations', R4),
        'put',
        { validated: true, fieldKeys: [ASSESSED[0]!] },
      );
      expect(
        controlValidation.status,
        JSON.stringify(controlValidation.body.error),
      ).toBe(200);
      const after = written();

      const comment = await asAdmin(resultPath('/comments', R1), 'post', {
        fieldKey: ASSESSED[1]!,
        body: 'Admin note on a moved result',
      });
      const validation = await asAdmin(resultPath('/validations', R2), 'put', {
        validated: true,
        fieldKeys: [ASSESSED[0]!],
      });
      const done = await asAdmin(resultPath('/finish', R2), 'post');

      expectError(comment, 409, 'ASSESSMENT_FINISHED');
      expectError(validation, 409, 'ASSESSMENT_FINISHED');
      expectError(done, 409, 'ASSESSMENT_FINISHED');
      expect(written()).toEqual(after);
    });

    it('an Admin acting as an Assessor gives Finish on an unmoved result (the control for the Finish refusal above)', async () => {
      await move().expect(200);

      const done = await asAdmin(resultPath('/finish', R4), 'post');

      expect(done.status, JSON.stringify(done.body.error)).toBe(200);
    });

    // MAS-R-3 withdraw (DD-9): the stamp comes from the real move, never set by hand.
    const withdraw = (commentId: number, token = policy()) =>
      a.send('post', `/assessment-comments/${commentId}/withdraw`, { token });
    const assessmentOf = (membershipId: number) =>
      a.world.assessments.find((x) => x.membershipId === membershipId)!;
    const stateOf = (commentId: number) =>
      a.world.comments.find((c) => c.id === commentId)!.state;

    it('an assessor withdrawing an open round-1 comment of a moved result is refused 409 ASSESSMENT_STEP_CLOSED while step 1 is in progress; the comment stays open', async () => {
      const moved = a.world.comments.find(
        (c) => c.authorId === a.users.policy.id,
      )!;
      await move().expect(200);
      const after = written();

      const res = await withdraw(idOf(moved));

      expectError(res, 409, 'ASSESSMENT_STEP_CLOSED');
      expect(stateOf(idOf(moved))).toBe('open');
      expect(written()).toEqual(after);
    });

    it('an Admin acting as an Assessor withdrawing their own comment on a moved result is refused 409 ASSESSMENT_STEP_CLOSED; the same withdraw on an unmoved result is accepted', async () => {
      plantRoundOneComment(a, assessmentOf(1).id, 7101, {
        authorId: a.users.admin.id,
      });
      plantRoundOneComment(a, assessmentOf(4).id, 7104, {
        authorId: a.users.admin.id,
      });
      await move().expect(200);
      const control = await asAdmin(
        '/assessment-comments/7104/withdraw',
        'post',
      );
      expect(control.status, JSON.stringify(control.body.error)).toBe(200);
      expect(stateOf(7104)).toBe('withdrawn');
      const after = written();

      const res = await asAdmin('/assessment-comments/7101/withdraw', 'post');

      expectError(res, 409, 'ASSESSMENT_STEP_CLOSED');
      expect(stateOf(7101)).toBe('open');
      expect(written()).toEqual(after);
    });

    it('OQ-8 stays: a round-1 withdraw on a membership ended by the close and NOT moved is accepted while step 2 is in progress', async () => {
      await move().expect(200);
      plantRoundOneComment(a, assessmentOf(3).id, 7103);
      a.setClock(AFTER_CLOSE);
      await a.stepClose.run(AFTER_CLOSE);
      expect(assessmentOf(3).status).not.toBe('pending');
      expect(
        a.world.memberships.find((m) => m.id === 3)!.movedToStepTwoAt ?? null,
      ).toBeNull();

      const ended = await withdraw(7103);

      expect(ended.status, JSON.stringify(ended.body.error)).toBe(200);
      expect(stateOf(7103)).toBe('withdrawn');
    });

    it('a round-1 withdraw on a pending result of a cell NOT moved is accepted', async () => {
      await move().expect(200);
      plantRoundOneComment(a, assessmentOf(4).id, 7104);

      const pending = await withdraw(7104);

      expect(pending.status, JSON.stringify(pending.body.error)).toBe(200);
      expect(stateOf(7104)).toBe('withdrawn');
    });

    it('a result of a cell NOT moved stays writable for its assessors', async () => {
      await move().expect(200);

      const validation = await validate(R4, [ASSESSED[0]!], policy2());
      const done = await finish(R4);

      expect(validation.status).toBe(200);
      expect(done.status).toBe(200);
      expect(
        a.world.assessments.find((x) => x.membershipId === 4)!.status,
      ).toBe('pending');
    });
  });

  describe('MAS-R-5 Results left in step 1 are untouched: the close after a move', () => {
    it('the close ends the cell left as today and skips the moved results: no second end, release or audit row', async () => {
      await move().expect(200);
      const movedAssessments = JSON.stringify(
        a.world.assessments.filter((x) => x.membershipId <= 2),
      );
      a.setClock(AFTER_CLOSE);

      const { timelines } = await a.stepClose.run(AFTER_CLOSE);

      // R3 (signed) and R4 (validated, not signed) are all that is left to the close.
      expect(timelines[0]!.counts).toMatchObject({
        quality_assessed: 2,
        returned: 0,
        failed: 0,
      });
      expect(
        JSON.stringify(a.world.assessments.filter((x) => x.membershipId <= 2)),
      ).toBe(movedAssessments);
      const releaseCount = (id: number) =>
        a.world.releases.filter((r) => r.timelineResultId === id).length;
      expect([1, 2, 3, 4].map(releaseCount)).toEqual([1, 1, 1, 1]);
      expect(closeAudits()).toHaveLength(4);
    });
  });
});
