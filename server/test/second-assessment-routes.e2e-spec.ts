// @akili-spec changes/round-one-second-assessment (FR-1, FR-4, FR-5, FR-7; design 6 rows 1-2)
import type request from 'supertest';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import {
  ASSESSED,
  IN_STEP_1,
  addMembership,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import {
  IN_LEAD_STEP,
  seedRoundTwoWorld,
} from './support/round-two-fixture.js';

// The two new routes over real HTTP: the real guards, acting-role header,
// envelope and `@Idempotent` interceptor; the stores and clock are fakes. The
// branches of the rules are unit specs in
// `src/assessment/assessment-second-routes.service.spec.ts`.

const CORE = ASSESSED.slice(0, 3);
const NON_CORE = ASSESSED[3]!;
const flagPath = (code = 5001) => resultPath('/further-assessment', code);
const firstPath = (code = 5001) => resultPath('/validate-first', code);
const releasePath = (code = 5001) => resultPath('/release-single', code);
const STEP_1_CLOSED = new Date('2026-11-21T10:00:00Z');
const A = () => bearer('sub-policy');
const B = () => bearer('sub-policy2');

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({ success: false, error: { status, code } });
}

describe('Further assessment routes (e2e)', () => {
  let a: AssessmentApp;

  const start = async (at: Date = IN_STEP_1) => {
    a = await buildAssessmentApp(at);
    // A real PROGRAM principal: the fixture's role-less user is granted PROGRAM at store level (an admin cannot grant it); it is in no timeline.
    await a.grant(a.users.guest.id, 'PROGRAM', null, 1);
    seedTimeline(a, CORE);
    addMembership(a);
  };
  const firstEnd = () => {
    a.world.assessments.push({
      id: 1,
      membershipId: 1,
      stepPosition: 1,
      status: 'pending',
      furtherAssessment: true,
      firstEndedBy: a.users.policy.id,
      firstEndedAt: IN_STEP_1,
      firstEndedAsAdmin: false,
      firstEndOutcome: 'quality_assessed',
    });
    for (const fieldKey of CORE) {
      a.world.validations.push({ assessmentId: 1, fieldKey, validated: true });
    }
  };

  afterEach(async () => {
    await a.app.close();
  });

  describe('PUT further-assessment (FR-1)', () => {
    beforeEach(() => start());

    it('marks, answers 200 with the flag, and writes one flag_set audit row', async () => {
      const res = await a.send('put', flagPath(), {
        token: A(),
        body: { value: true },
      });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        status: 'pending',
        assessedBy: null,
        finishedAt: null,
        furtherAssessment: true,
      });
      expect(a.world.audits.map((x) => x.action)).toEqual(['flag_set']);
    });

    it('a bad body is 400 VALIDATION_FAILED', async () => {
      const res = await a.send('put', flagPath(), {
        token: A(),
        body: { value: 'yes' },
      });
      expectError(res, 400, 'VALIDATION_FAILED');
    });

    it('no token is 401', async () => {
      const res = await a.send('put', flagPath(), {
        token: null,
        body: { value: true },
      });
      expect(res.status).toBe(401);
    });

    it.each([
      ['TPB', 'tpb', 404, 'ASSESSMENT_NOT_FOUND'],
      ['PPU', 'ppu', 404, 'ASSESSMENT_NOT_FOUND'],
      ['PROGRAM', 'guest', 404, 'ASSESSMENT_NOT_FOUND'],
      ['an ADMIN with no acting role', 'admin', 403, 'ASSESSMENT_READ_ONLY'],
    ] as const)(
      '%s is refused with %s and nothing changes',
      async (_name, who, status, code) => {
        const res = await a.send('put', flagPath(), {
          token: bearer(`sub-${who}`),
          body: { value: true },
        });
        expectError(res, status, code);
        expect(a.world.assessments).toEqual([]);
        expect(a.world.audits).toEqual([]);
      },
    );

    it('an ADMIN acting as ASSESSOR may mark', async () => {
      const res = await a.send('put', flagPath(), {
        token: bearer('sub-admin'),
        headers: { 'X-Acting-Role': 'ASSESSOR' },
        body: { value: true },
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ furtherAssessment: true });
    });

    it('after a first end every non-admin caller, the first-end reviewer included, gets 409 FLAG_LOCKED', async () => {
      firstEnd();
      for (const token of [A(), B()]) {
        const res = await a.send('put', flagPath(), {
          token,
          body: { value: false },
        });
        expectError(res, 409, 'ASSESSMENT_FLAG_LOCKED');
      }
      expect(a.world.assessments[0]!.furtherAssessment).toBe(true);
    });

    it('the same Idempotency-Key replays the answer and writes one audit row', async () => {
      const first = await a.send('put', flagPath(), {
        token: A(),
        key: 'flag-key-1',
        body: { value: true },
      });
      const again = await a.send('put', flagPath(), {
        token: A(),
        key: 'flag-key-1',
        body: { value: true },
      });

      expect(first.status).toBe(200);
      expect(again.status).toBe(200);
      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(again.body.data).toEqual(first.body.data);
      expect(a.world.audits.map((x) => x.action)).toEqual(['flag_set']);

      const reused = await a.send('put', flagPath(), {
        token: A(),
        key: 'flag-key-1',
        body: { value: false },
      });
      expectError(reused, 422, 'IDEMPOTENCY_KEY_REUSED');
    });
  });

  describe('PUT further-assessment on a closed step or a round-2 result', () => {
    it('step 1 closed is 409 STEP_CLOSED', async () => {
      await start(new Date('2026-11-21T10:00:00Z'));
      const res = await a.send('put', flagPath(), {
        token: A(),
        body: { value: true },
      });
      expectError(res, 409, 'ASSESSMENT_STEP_CLOSED');
    });

    it('an ended assessment is 409 FINISHED', async () => {
      await start();
      firstEnd();
      a.world.assessments[0]!.status = 'returned';
      const res = await a.send('put', flagPath(), {
        token: A(),
        body: { value: true },
      });
      expectError(res, 409, 'ASSESSMENT_FINISHED');
    });

    it('a round-2 membership is 409 FLAG_ROUND_ONE_ONLY', async () => {
      a = await buildAssessmentApp(IN_LEAD_STEP);
      const built = await seedRoundTwoWorld(a, {
        core: CORE,
        changedFields: null,
        roundOneGreens: [],
      });
      const res = await a.send('put', flagPath(built.code), {
        token: bearer('sub-lead'),
        body: { value: true },
      });
      expectError(res, 409, 'ASSESSMENT_FLAG_ROUND_ONE_ONLY');
    });
  });

  describe('POST validate-first (FR-4, FR-5)', () => {
    beforeEach(() => start());

    it('B validates: quality_assessed, Assessed by B then first A, one qaed release, both audit rows', async () => {
      firstEnd();
      const res = await a.send('post', firstPath(), { token: B() });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'quality_assessed',
        assessedBy: { id: a.users.policy2.id },
        firstAssessedBy: { id: a.users.policy.id },
        firstEndOutcome: 'quality_assessed',
      });
      expect(a.world.releases.map((r) => r.outcome)).toEqual(['qaed']);
      expect(a.world.audits.map((x) => x.action)).toEqual([
        'validate_first',
        'end_quality_assessed',
      ]);
    });

    it('by the first-end reviewer is 409 SECOND_REVIEWER_REQUIRED', async () => {
      firstEnd();
      const res = await a.send('post', firstPath(), { token: A() });
      expectError(res, 409, 'ASSESSMENT_SECOND_REVIEWER_REQUIRED');
      expect(a.world.releases).toEqual([]);
    });

    it('before a first end is 409 NO_FIRST_END', async () => {
      const res = await a.send('post', firstPath(), { token: B() });
      expectError(res, 409, 'ASSESSMENT_NO_FIRST_END');
    });

    it.each([
      ['TPB', 'tpb', 404, 'ASSESSMENT_NOT_FOUND'],
      ['PPU', 'ppu', 404, 'ASSESSMENT_NOT_FOUND'],
      ['PROGRAM', 'guest', 404, 'ASSESSMENT_NOT_FOUND'],
      ['an ADMIN with no acting role', 'admin', 403, 'ASSESSMENT_READ_ONLY'],
    ] as const)('%s is refused with %s', async (_name, who, status, code) => {
      firstEnd();
      const res = await a.send('post', firstPath(), {
        token: bearer(`sub-${who}`),
      });
      expectError(res, status, code);
      expect(a.world.releases).toEqual([]);
      expect(a.world.audits).toEqual([]);
      expect(a.world.assessments[0]).toMatchObject({
        status: 'pending',
        firstEndedBy: a.users.policy.id,
      });
    });

    it('the same Idempotency-Key replays the answer and queues one release', async () => {
      firstEnd();
      const first = await a.send('post', firstPath(), {
        token: B(),
        key: 'first-key-1',
      });
      const again = await a.send('post', firstPath(), {
        token: B(),
        key: 'first-key-1',
      });

      expect(first.status).toBe(200);
      expect(again.status).toBe(200);
      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(again.body.data).toEqual(first.body.data);
      expect(a.world.releases).toHaveLength(1);
    });

    it('FR-5: B comments on a non-core field and finishes: returned, both reviewers named', async () => {
      firstEnd();
      a.world.comments.push({
        id: 300,
        assessmentId: 1,
        authorId: a.users.policy2.id,
        state: 'open',
        fieldKey: NON_CORE,
        body: 'B remark',
      });
      const res = await a.send('post', resultPath('/finish'), { token: B() });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'returned',
        assessedBy: { id: a.users.policy2.id },
        firstAssessedBy: { id: a.users.policy.id },
      });
      expect(a.world.releases.map((r) => r.outcome)).toEqual(['not_qaed']);
    });
  });

  // The only admin write with no acting role: every request below sends no X-Acting-Role header.
  describe('POST release-single (FR-7)', () => {
    const ADMIN = () => bearer('sub-admin');

    beforeEach(async () => {
      await start(STEP_1_CLOSED);
      firstEnd();
    });

    it('step 1 closed: the final end keeps A as Assessed by, the end audit row names the Admin, one release', async () => {
      const res = await a.send('post', releasePath(), { token: ADMIN() });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'quality_assessed',
        assessedBy: { id: a.users.policy.id },
        firstAssessedBy: { id: a.users.policy.id },
        furtherAssessment: false,
      });
      expect(a.world.assessments[0]).toMatchObject({
        status: 'quality_assessed',
        finishedBy: a.users.policy.id,
        furtherAssessment: false,
      });
      expect(a.world.audits.map((x) => [x.action, x.actorId])).toEqual([
        ['flag_clear', a.users.admin.id],
        ['end_quality_assessed', a.users.admin.id],
      ]);
      expect(a.world.releases.map((r) => r.outcome)).toEqual(['qaed']);
      // Lock order: the timeline FOR SHARE, then the assessment FOR UPDATE; no row is created.
      const log = a.world.writeLog;
      expect(log.indexOf('lockTimelineShared')).toBeLessThan(
        log.indexOf('lockAssessment'),
      );
      expect(log).not.toContain('ensureAssessment');
    });

    it('repair path: a membership ended timeline_closed while first-ended and pending is released', async () => {
      Object.assign(a.world.memberships[0]!, {
        ended: true,
        endReason: 'timeline_closed',
      });
      const res = await a.send('post', releasePath(), { token: ADMIN() });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'quality_assessed',
        assessedBy: { id: a.users.policy.id },
      });
      expect(a.world.releases).toHaveLength(1);
    });

    it('a non-admin is 403', async () => {
      const res = await a.send('post', releasePath(), { token: B() });
      expectError(res, 403, 'AUTH_PERMISSION_DENIED');
      expect(a.world.releases).toEqual([]);
    });

    it('a result with no first end is 409 NO_FIRST_END', async () => {
      Object.assign(a.world.assessments[0]!, {
        firstEndedBy: null,
        firstEndedAt: null,
        firstEndOutcome: null,
      });
      const res = await a.send('post', releasePath(), { token: ADMIN() });
      expectError(res, 409, 'ASSESSMENT_NO_FIRST_END');
    });

    it('an ended assessment is 409 FINISHED', async () => {
      a.world.assessments[0]!.status = 'returned';
      const res = await a.send('post', releasePath(), { token: ADMIN() });
      expectError(res, 409, 'ASSESSMENT_FINISHED');
      expect(a.world.releases).toEqual([]);
    });

    it('a membership ended for another reason is 409 FINISHED', async () => {
      Object.assign(a.world.memberships[0]!, {
        ended: true,
        endReason: 'released_qaed',
      });
      const res = await a.send('post', releasePath(), { token: ADMIN() });
      expectError(res, 409, 'ASSESSMENT_FINISHED');
      expect(a.world.releases).toEqual([]);
    });

    it('an uncommented grey core field is 409 CORE_UNCOMMENTED and nothing is written', async () => {
      a.world.validations.length = 0;
      const res = await a.send('post', releasePath(), { token: ADMIN() });
      expectError(res, 409, 'ASSESSMENT_CORE_UNCOMMENTED');
      expect(a.world.audits).toEqual([]);
      expect(a.world.assessments[0]!.furtherAssessment).toBe(true);
    });

    it('a round-2 membership is 409 FLAG_ROUND_ONE_ONLY', async () => {
      await a.app.close();
      a = await buildAssessmentApp(IN_LEAD_STEP);
      const built = await seedRoundTwoWorld(a, {
        core: CORE,
        changedFields: null,
        roundOneGreens: [],
      });
      const res = await a.send('post', releasePath(built.code), {
        token: ADMIN(),
      });
      expectError(res, 409, 'ASSESSMENT_FLAG_ROUND_ONE_ONLY');
    });
  });
});
