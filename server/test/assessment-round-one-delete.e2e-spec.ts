// @akili-spec bugfix/lead-round-one-delete
import {
  bearer,
  buildAssessmentApp,
  withoutRequestMeta,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  addSnapshotMembership,
  ASSESSED,
  IN_STEP_1,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import {
  plantProgramResponse,
  plantRoundOneComment,
} from './support/round-two-fixture.js';

// The Lead of a result type deletes another assessor's comment on a ROUND-1
// result, over real HTTP (bugfix/lead-round-one-delete T-2; FR-1, FR-2, NFR-1,
// NFR-2). Step 1 is open 12-20 Nov 2026 (`stepOneWindow`); `STEP_1_CLOSED` is
// the day after it closed. Expected values are written out from the scenarios.

const CORE = ASSESSED.slice(0, 3);
const NON_CORE = ASSESSED[3]!;
const STEP_1_CLOSED = new Date('2026-11-21T10:00:00Z');
const lead = () => bearer('sub-lead');
const plain = () => bearer('sub-policy2'); // a plain Assessor of policy change
const admin = () => bearer('sub-admin');
const ACTING = { 'X-Acting-Role': 'ASSESSOR' };

interface ViewField {
  key: string;
  comments: Array<{ id: number }>;
}
const threadOf = (
  body: {
    data: { sections: Array<{ fields: ViewField[] }>; other: ViewField[] };
  },
  fieldKey: string,
) =>
  [...body.data.sections.flatMap((s) => s.fields), ...body.data.other]
    .find((f) => f.key === fieldKey)!
    .comments.map((item) => item.id);

describe('The Lead deletes another assessor comment in round 1 (e2e)', () => {
  let a: AssessmentApp;
  let code: number;
  let assessmentId: number;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    seedTimeline(a, CORE);
    a.world.users.push({ id: a.users.lead.id, nickname: 'Lena' });
    // The Lead of policy change, assigned to the timeline as Lead (F-036).
    a.world.timelineUsers.push({
      timelineId: 1,
      userId: a.users.lead.id,
      roleCode: 'LEAD_ASSESSOR',
    });
    await a.programScope(a.users.lead.id, [1]);
    await addSnapshotMembership(a, { [NON_CORE]: 'A value' });
    code = a.world.memberships.at(-1)!.resultCode;
    assessmentId = 1;
    a.world.assessments.push({
      id: assessmentId,
      membershipId: a.world.memberships.at(-1)!.id,
      stepPosition: 1,
      status: 'pending',
    });
    // Another assessor's open comment on a non-core field, not answered.
    plantRoundOneComment(a, assessmentId, 7001, {
      state: 'open',
      fieldKey: NON_CORE,
    });
  });

  afterEach(async () => {
    await a.app.close();
  });

  const remove = (
    commentId: number,
    token: string = lead(),
    headers?: Record<string, string>,
  ) =>
    a.send('post', `/assessment-comments/${commentId}/delete`, {
      token,
      headers,
    });
  const open = (token: string = lead(), headers?: Record<string, string>) =>
    a.send('get', resultPath('', code), { token, headers });
  const snapshotOfWrites = () =>
    JSON.stringify([a.world.comments, a.world.commentEvents, a.world.audits]);

  it('FR-1 Delete: the Lead of the type deletes it (200, deletedBy the Lead); it leaves the thread; the history names LEAD_ASSESSOR; nothing else changes', async () => {
    // The Lead's view opens writable and lists the comment first: a 404 later
    // can only be the delete route, never the fixture.
    const before = await open();
    expect(before.status).toBe(200);
    expect(before.body.data).toMatchObject({
      writable: true,
      header: { reviewerRole: 'ASSESSOR' },
    });
    expect(threadOf(before.body, NON_CORE)).toEqual([7001]);

    const res = await remove(7001);

    expect(res.status, JSON.stringify(res.body.error)).toBe(200);
    expect(res.body.data).toMatchObject({
      id: 7001,
      state: 'open',
      deletedAt: '2026-11-13T10:00:00.000Z',
      deletedBy: a.users.lead.id,
    });
    expect(threadOf((await open()).body, NON_CORE)).toEqual([]);
    expect(a.world.comments.find((c) => c.id === 7001)).toMatchObject({
      state: 'open',
      deletedBy: a.users.lead.id,
    });
    expect(a.world.commentEvents).toEqual([
      expect.objectContaining({
        commentId: 7001,
        actorId: a.users.lead.id,
        actorRole: 'LEAD_ASSESSOR',
        fromState: 'open',
        toState: 'open',
      }),
    ]);
    expect(a.world.audits.map((x) => x.action)).toEqual(['comment_delete']);
    // A delete validates nothing and ends nothing.
    expect(a.world.validations).toEqual([]);
    expect(a.world.assessments.find((x) => x.id === assessmentId)!.status).toBe(
      'pending',
    );
    expect(a.world.writeLog).not.toContain('deleteDecision');
  });

  it('FR-1 Delete: when the round-1 end releases the comments, the program view and its counts show the live comment and never the deleted one', async () => {
    // A live control comment: an empty program view could not tell "deleted"
    // from "never shown".
    plantRoundOneComment(a, assessmentId, 7005, {
      state: 'open',
      fieldKey: NON_CORE,
      authorId: a.users.policy2.id,
    });
    expect((await remove(7001)).status).toBe(200);
    // The real end of the round-1 assessment: an assessor greens every core
    // field (a validation never ends a round-1 result, FR-3), step 1 closes and
    // the Admin acting as Assessor finishes (a reviewer's Finish is only a
    // sign-off, FR-2); `returned` makes the comments visible to the program
    // (`markCommentsVisible`).
    const greens = await a.send('put', resultPath('/validations', code), {
      token: plain(),
      body: { validated: true, fieldKeys: CORE },
    });
    expect(greens.status, JSON.stringify(greens.body.error)).toBe(200);
    a.setClock(STEP_1_CLOSED);
    const end = await a.send('post', resultPath('/finish', code), {
      token: admin(),
      headers: ACTING,
    });
    expect(end.status, JSON.stringify(end.body.error)).toBe(200);
    expect(end.body.data.status).toBe('returned');
    const sp = await a.spLogin();
    const program = () =>
      a.spSend('get', `/sp/timelines/1/results/${code}`, sp);

    const released = await program();

    expect(released.status).toBe(200);
    expect(threadOf(released.body, NON_CORE)).toEqual([7005]);
    expect(released.body.data.counts).toEqual({ comments: 1, answered: 0 });
    const list = await a.spSend('get', '/sp/timelines/1/results', sp);
    expect(
      list.body.data.rows.find(
        (row: { resultCode: number }) => row.resultCode === code,
      ),
    ).toMatchObject({ comments: 1, answered: 0 });
    // The program reader excludes a deleted comment on its own, not only
    // because the end skipped it: even a deleted row stamped visible stays out.
    a.world.comments.find((c) => c.id === 7001)!.visibleToProgramAt = new Date(
      '2026-11-13T10:00:00Z',
    );

    const stamped = await program();

    expect(threadOf(stamped.body, NON_CORE)).toEqual([7005]);
    expect(stamped.body.data.counts).toEqual({ comments: 1, answered: 0 });
  });

  it('FR-1 BUT with every core field green and a comment on a core field, the delete still validates nothing and the assessment stays pending', async () => {
    a.world.validations.push(
      ...CORE.slice(1).map((fieldKey) => ({
        assessmentId,
        fieldKey,
        validated: true,
      })),
    );
    plantRoundOneComment(a, assessmentId, 7002, {
      state: 'open',
      fieldKey: CORE[0]!,
    });
    const greens = JSON.stringify(a.world.validations);

    const res = await remove(7002);

    expect(res.status).toBe(200);
    expect(JSON.stringify(a.world.validations)).toBe(greens);
    expect(a.world.assessments.find((x) => x.id === assessmentId)!.status).toBe(
      'pending',
    );
    expect(a.world.releases ?? []).toEqual([]);
  });

  describe('refusals', () => {
    it('the Lead own comment is 409 ASSESSMENT_COMMENT_NOT_DELETABLE and nothing is written', async () => {
      plantRoundOneComment(a, assessmentId, 7003, {
        state: 'open',
        fieldKey: NON_CORE,
        authorId: a.users.lead.id,
      });
      const before = snapshotOfWrites();

      const res = await remove(7003);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_COMMENT_NOT_DELETABLE');
      expect(snapshotOfWrites()).toBe(before);
    });

    it('a withdrawn comment is 409 ASSESSMENT_COMMENT_NOT_DELETABLE', async () => {
      plantRoundOneComment(a, assessmentId, 7003, {
        state: 'withdrawn',
        fieldKey: NON_CORE,
        withdrawnAt: new Date('2026-11-13T09:00:00Z'),
      });
      const before = snapshotOfWrites();

      const res = await remove(7003);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_COMMENT_NOT_DELETABLE');
      expect(snapshotOfWrites()).toBe(before);
    });

    it('NFR-2 a second delete of the same comment is 409 ASSESSMENT_COMMENT_NOT_DELETABLE and writes nothing more', async () => {
      expect((await remove(7001)).status).toBe(200);
      const after = snapshotOfWrites();

      const again = await remove(7001);

      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('ASSESSMENT_COMMENT_NOT_DELETABLE');
      expect(snapshotOfWrites()).toBe(after);
    });

    it('a comment the program answered is 409 ASSESSMENT_COMMENT_NOT_DELETABLE and stays in the thread', async () => {
      plantProgramResponse(a, 3001, 7001, 'disagree', 'We disagree', 22);
      const before = snapshotOfWrites();

      const res = await remove(7001);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_COMMENT_NOT_DELETABLE');
      expect(snapshotOfWrites()).toBe(before);
      expect(threadOf((await open()).body, NON_CORE)).toEqual([7001]);
    });

    it('an assessment that is no longer pending is 409 ASSESSMENT_FINISHED and nothing is deleted', async () => {
      a.world.assessments.find((x) => x.id === assessmentId)!.status =
        'returned';

      const res = await remove(7001);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_FINISHED');
      expect(
        a.world.comments.every((c) => (c.deletedAt ?? null) === null),
      ).toBe(true);
    });

    it('step 1 closed: the Lead gets 409 ASSESSMENT_STEP_CLOSED (the step dates, not a mocked open clock)', async () => {
      a.setClock(STEP_1_CLOSED);

      const res = await remove(7001);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_STEP_CLOSED');
      expect(
        a.world.comments.every((c) => (c.deletedAt ?? null) === null),
      ).toBe(true);
    });

    describe('a Lead of another result type', () => {
      // `sub-policy` assesses policy change (step 1, timeline Assessor) and is
      // ALSO the Lead of KP, assigned to the timeline in both roles: D2 allows
      // it (scope-lead-assessor.spec.ts, "Assessor on one type and Lead on
      // another"). Step 1 therefore opens writable for them on the policy
      // change result, as an Assessor, but they do not lead its type. The
      // comment 7010 is another assessor's, so only the type can refuse it.
      const otherTypeLead = async () => {
        await a.grant(a.users.policy.id, 'LEAD_ASSESSOR', 'KP');
        a.world.timelineUsers.push({
          timelineId: 1,
          userId: a.users.policy.id,
          roleCode: 'LEAD_ASSESSOR',
        });
        plantRoundOneComment(a, assessmentId, 7010, {
          state: 'open',
          fieldKey: NON_CORE,
          authorId: a.users.policy2.id,
        });
        const token = bearer('sub-policy');
        // The fixture is proved first: this caller's view of the result opens
        // writable and lists the comment, so a 404 below can only be the
        // delete route refusing the type, never a scope miss.
        const view = await open(token);
        expect(view.status).toBe(200);
        expect(view.body.data).toMatchObject({
          writable: true,
          header: { reviewerRole: 'ASSESSOR' },
        });
        expect(threadOf(view.body, NON_CORE)).toContain(7010);
        return token;
      };

      it('NFR-1 with step 1 open it is 404, the same body as a comment that does not exist, and nothing is written', async () => {
        const token = await otherTypeLead();
        const missing = await remove(987654, token);
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe('ASSESSMENT_NOT_FOUND');
        const before = snapshotOfWrites();

        const res = await remove(7010, token);

        expect(res.status).toBe(404);
        expect(withoutRequestMeta(res.body)).toEqual(
          withoutRequestMeta(missing.body),
        );
        expect(snapshotOfWrites()).toBe(before);
        expect(
          a.world.comments.every((c) => (c.deletedAt ?? null) === null),
        ).toBe(true);
      });

      it('NFR-1 with step 1 closed it is still 404, never the 409 of the step', async () => {
        const token = await otherTypeLead();
        a.setClock(STEP_1_CLOSED);
        const missing = await remove(987654, token);
        const before = snapshotOfWrites();

        const res = await remove(7010, token);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('ASSESSMENT_NOT_FOUND');
        expect(withoutRequestMeta(res.body)).toEqual(
          withoutRequestMeta(missing.body),
        );
        expect(snapshotOfWrites()).toBe(before);
      });
    });

    it('NFR-1 a plain Assessor is 404 with step 1 open, and still 404 (never 409) with step 1 closed', async () => {
      const missing = await remove(987654);

      const open1 = await remove(7001, plain());
      a.setClock(STEP_1_CLOSED);
      const closed1 = await remove(7001, plain());

      expect(open1.status).toBe(404);
      expect(open1.body.error.code).toBe('ASSESSMENT_NOT_FOUND');
      expect(withoutRequestMeta(open1.body)).toEqual(
        withoutRequestMeta(missing.body),
      );
      expect(closed1.status).toBe(404);
      expect(withoutRequestMeta(closed1.body)).toEqual(
        withoutRequestMeta(missing.body),
      );
      expect(
        a.world.comments.every((c) => (c.deletedAt ?? null) === null),
      ).toBe(true);
    });
  });

  describe('FR-2 an Admin', () => {
    it('without the header keeps 403 ASSESSMENT_READ_ONLY', async () => {
      const res = await remove(7001, admin());

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ASSESSMENT_READ_ONLY');
      expect(
        a.world.comments.every((c) => (c.deletedAt ?? null) === null),
      ).toBe(true);
    });

    it('acting as ASSESSOR deletes (200), the step dates waived, and the history names the acting role', async () => {
      a.setClock(STEP_1_CLOSED);

      const res = await remove(7001, admin(), ACTING);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        id: 7001,
        deletedBy: a.users.admin.id,
      });
      expect(a.world.commentEvents).toEqual([
        expect.objectContaining({
          commentId: 7001,
          actorId: a.users.admin.id,
          actorRole: 'ASSESSOR',
        }),
      ]);
      expect(a.world.audits.map((x) => x.action)).toEqual(['comment_delete']);
    });
  });
});
