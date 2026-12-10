// @akili-spec changes/round-one-shared-assessment
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  addMembership,
  addSnapshotMembership,
  ASSESSED,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import { spSteps } from './support/sp-seed.js';

// The Admin's two actions on a result not finished in round 1 (T-7; FR-9,
// FR-10, NFR-7; design 6, 7.1, 7.5, 7.10), over real HTTP: guards, pipe,
// filter, envelope and OpenAPI are the real ones; the stores, the transaction
// and the clock are the in-memory world. A real assessor works during step 1 and
// the real step-1 close marks the results, so the Admin meets them as they will
// be met in production. Expected values are the FR-10 scenarios, written out.
//
// Step 1 runs 1 to 10 Nov 2026 (the close runs at 2026-11-10T23:00:30Z). Result A
// (5001) was opened: ten of its twelve Assessed fields are green, two are grey
// and uncommented. Result B (5002) was never opened.

const IN_STEP_1 = new Date('2026-11-05T10:00:00Z');
const AFTER_CLOSE = new Date('2026-11-10T23:00:30Z');
const admin = () => bearer('sub-admin');
const as = (role: string) => ({ 'X-Acting-Role': role });
const A = 5001;
const B = 5002;
const GREY = [ASSESSED[10]!, ASSESSED[11]!];
const releasePath = (code: number) => resultPath('/release-as-is', code);

describe('the Admin actions on a not-finished result (e2e)', () => {
  let a: AssessmentApp;

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = spSteps();
    a.world.users.push({ id: a.users.admin.id, nickname: 'Ada' });
    // The assessor of A and its snapshot (a comment copies a value from it).
    await addSnapshotMembership(a, { [ASSESSED[10]!]: 'A value' });
    expect(a.world.memberships.at(-1)!.resultCode).toBe(A);
    addMembership(a, { id: 2, resultCode: B });
    await a
      .send('put', resultPath('/validations', A), {
        token: bearer('sub-policy'),
        body: { validated: true, fieldKeys: ASSESSED.slice(0, 10) },
      })
      .expect(200);
    a.setClock(AFTER_CLOSE);
    await a.stepClose.run(AFTER_CLOSE);
  });

  afterEach(async () => {
    await a.app.close();
  });

  const membershipOf = (code: number) =>
    a.world.memberships.find((m) => m.resultCode === code)!;
  const untouched = () => ({
    assessments: a.world.assessments.map((x) => ({ ...x })),
    releases: a.world.releases.length,
    audits: a.world.audits.length,
    reviewers: a.world.reviewers.length,
  });

  it('the close left both results not finished, with the grey fields kept (the fixture the rest stands on)', () => {
    expect(membershipOf(A).roundOneUnfinishedAt).toBeTruthy();
    expect(membershipOf(A).roundOneUnreviewedKeys).toEqual(GREY);
    expect(membershipOf(B).roundOneUnfinishedAt).toBeTruthy();
    expect(membershipOf(B).roundOneUnreviewedKeys).toEqual([...ASSESSED]);
  });

  describe('Release as is: one role, one route (NFR-7)', () => {
    it('an ADMIN gets 200: Quality Assessed by the Admin, one qaed release, the Admin in "Assessed by"', async () => {
      const res = await a.send('post', releasePath(A), { token: admin() });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'quality_assessed',
        assessedBy: [
          { id: a.users.policy.id, nickname: 'Pia' },
          { id: a.users.admin.id, nickname: 'Ada', admin: true },
        ],
        signoffs: [],
      });
      expect(res.body.data.finishedAt).toBeTruthy();
      expect(a.world.releases).toHaveLength(1);
      expect(a.world.releases[0]).toMatchObject({ outcome: 'qaed' });
      expect(a.world.assessments[0]).toMatchObject({
        status: 'quality_assessed',
        finishedBy: a.users.admin.id,
        finishedAsAdmin: true,
      });
      expect(a.world.audits.at(-1)).toMatchObject({
        action: 'release_as_is',
        actorId: a.users.admin.id,
      });
      expect(a.world.audits.filter((x) => x.action.startsWith('end_'))).toEqual(
        [],
      );
      // The Admin's end is no change and no sign-off.
      expect(
        a.world.reviewers.find((r) => r.userId === a.users.admin.id),
      ).toMatchObject({ asAdmin: true, lastChangeAt: null, signedAt: null });
    });

    it('an ADMIN is answered the same with an acting role header: the header is ignored', async () => {
      const res = await a.send('post', releasePath(A), {
        token: admin(),
        headers: as('ASSESSOR'),
      });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('quality_assessed');
    });

    it.each([
      ['ASSESSOR', () => bearer('sub-policy')],
      ['LEAD_ASSESSOR', () => bearer('sub-lead')],
      ['TPB', () => bearer('sub-tpb')],
      ['PPU', () => bearer('sub-ppu')],
      ['PROGRAM', () => bearer('sub-guest')],
    ])(
      '%s gets 403 AUTH_PERMISSION_DENIED and nothing is written',
      async (role, token) => {
        if (role === 'PROGRAM')
          await a.grant(a.users.guest.id, 'PROGRAM', null, 1);
        const before = untouched();

        const res = await a.send('post', releasePath(A), { token: token() });

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('AUTH_PERMISSION_DENIED');
        expect(untouched()).toEqual(before);
      },
    );

    it('no token is 401', async () => {
      const res = await a.send('post', releasePath(A), { token: null });
      expect(res.status).toBe(401);
    });

    it('a never-opened result: the Admin creates its row (step 1, the current version, created by the Admin) and ends it Quality Assessed', async () => {
      expect(a.world.assessments).toHaveLength(1);

      const res = await a.send('post', releasePath(B), { token: admin() });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('quality_assessed');
      expect(res.body.data.assessedBy).toEqual([
        { id: a.users.admin.id, nickname: 'Ada', admin: true },
      ]);
      const created = a.world.assessments.find(
        (x) => x.membershipId === membershipOf(B).id,
      );
      expect(created).toMatchObject({
        stepPosition: 1,
        roleCode: 'ASSESSOR',
        fieldConfigVersion: 1,
        createdBy: a.users.admin.id,
        status: 'quality_assessed',
        finishedBy: a.users.admin.id,
        finishedAsAdmin: true,
      });
      expect(a.world.releases).toMatchObject([{ outcome: 'qaed' }]);
      expect(
        a.world.audits.filter((x) => x.assessmentId === created!.id),
      ).toMatchObject([{ action: 'release_as_is' }]);
    });

    it('a result that is not unfinished is 409 ASSESSMENT_NOT_UNFINISHED and nothing is written', async () => {
      membershipOf(A).roundOneUnfinishedAt = null;
      const before = untouched();

      const res = await a.send('post', releasePath(A), { token: admin() });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_NOT_UNFINISHED');
      expect(untouched()).toEqual(before);
    });

    it('a round-1 membership that ended (carried into round 2) is 409 ASSESSMENT_NOT_UNFINISHED and nothing is written', async () => {
      const carried = membershipOf(A);
      carried.ended = true;
      carried.endReason = 'not_finished';
      addMembership(a, { id: 9, resultCode: A });
      a.world.memberships.at(-1)!.round = 2;
      a.world.memberships.at(-1)!.previousMembershipId = carried.id;
      const before = untouched();

      const res = await a.send('post', releasePath(A), { token: admin() });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_NOT_UNFINISHED');
      expect(untouched()).toEqual(before);
    });

    it('a second release is 409 ASSESSMENT_NOT_UNFINISHED: one release row', async () => {
      await a.send('post', releasePath(A), { token: admin() }).expect(200);

      const again = await a.send('post', releasePath(A), { token: admin() });

      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('ASSESSMENT_NOT_UNFINISHED');
      expect(a.world.releases).toHaveLength(1);
    });

    it('a result outside the timeline is 404', async () => {
      const res = await a.send('post', releasePath(9999), { token: admin() });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('ASSESSMENT_NOT_FOUND');
    });
  });

  describe('Finish after the close (an Admin acting as Assessor)', () => {
    const finish = (code: number) =>
      a.send('post', resultPath('/finish', code), {
        token: admin(),
        headers: as('ASSESSOR'),
      });

    it('an ADMIN with no acting role stays read-only on finish: 403 ASSESSMENT_READ_ONLY, as today', async () => {
      const res = await a.send('post', resultPath('/finish', A), {
        token: admin(),
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ASSESSMENT_READ_ONLY');
    });

    it('any other reviewer is still refused ASSESSMENT_STEP_CLOSED', async () => {
      const res = await a.send('post', resultPath('/finish', A), {
        token: bearer('sub-policy'),
      });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSESSMENT_STEP_CLOSED');
    });

    it('with a grey field and no comment: 409 ASSESSMENT_FIELDS_UNREVIEWED naming it, and the result stays not finished', async () => {
      const before = untouched();

      const res = await finish(A);

      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({
        code: 'ASSESSMENT_FIELDS_UNREVIEWED',
        fields: GREY,
      });
      expect(untouched()).toEqual(before);
      expect(membershipOf(A).roundOneUnfinishedAt).toBeTruthy();
    });

    it('with a comment on one of them: ends returned, the Admin joins "Assessed by", the answer carries signoffs, the left-over field is kept', async () => {
      await a
        .send('post', resultPath('/comments', A), {
          token: admin(),
          headers: as('ASSESSOR'),
          body: { fieldKey: GREY[0], body: 'Check this' },
        })
        .expect(201);

      const res = await finish(A);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'returned',
        assessedBy: [
          { id: a.users.policy.id, nickname: 'Pia' },
          { id: a.users.admin.id, nickname: 'Ada', admin: true },
        ],
        signoffs: [],
      });
      expect(a.world.releases).toMatchObject([{ outcome: 'not_qaed' }]);
      expect(a.world.assessments[0]).toMatchObject({
        status: 'returned',
        finishedBy: a.users.admin.id,
        finishedAsAdmin: true,
      });
      expect(membershipOf(A).roundOneUnreviewedKeys).toEqual([GREY[1]]);
      expect(a.world.audits.at(-1)).toMatchObject({
        action: 'end_returned',
        actorId: a.users.admin.id,
      });
    });

    it('after the Admin validated every grey field: ends Quality Assessed', async () => {
      await a
        .send('put', resultPath('/validations', A), {
          token: admin(),
          headers: as('ASSESSOR'),
          body: { validated: true, fieldKeys: GREY },
        })
        .expect(200);

      const res = await finish(A);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('quality_assessed');
      expect(a.world.releases).toMatchObject([{ outcome: 'qaed' }]);
      expect(membershipOf(A).roundOneUnreviewedKeys).toEqual([]);
    });

    it('a result nobody opened cannot be finished by review alone: 409 naming every Assessed field, no row left behind', async () => {
      const res = await finish(B);

      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({
        code: 'ASSESSMENT_FIELDS_UNREVIEWED',
        fields: [...ASSESSED],
      });
      expect(
        a.world.assessments.filter(
          (x) => x.membershipId === membershipOf(B).id,
        ),
      ).toEqual([]);
    });
  });
});
