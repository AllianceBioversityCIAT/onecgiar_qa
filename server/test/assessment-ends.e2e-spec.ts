// @akili-spec assessment/step-1-assessment
import { readFileSync } from 'node:fs';
import type request from 'supertest';
import {
  applicableFields,
  shapeCatalog,
} from '../src/admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../src/admin-config/field-config/field-config-diff.js';
import type { RomeMinute } from '../src/admin-config/rome-date.js';
import {
  bearer,
  buildAssessmentApp,
  seedEmptySnapshots,
  withoutRequestMeta,
  type AssessmentApp,
} from './support/assessment-app.js';
import { defaultFakeSteps } from './support/in-memory-assessment.js';

// The ends over real HTTP (T-11; design 6; FR-14 to FR-17, FR-21), as changed by
// spec changes/round-one-shared-assessment (FR-1, FR-2, FR-3): `PUT
// …/assessment/validations` never ends a round-1 assessment, and `POST
// …/assessment/finish` signs the reviewer off without ending it. The lock after an
// end is pinned over an assessment seeded as ended. Guards, pipe, filter, envelope
// and OpenAPI are the real ones; the stores, the unit of work, the catalog and the
// clock are fakes.

const catalog = shapeCatalog(
  JSON.parse(
    readFileSync(
      new URL(
        '../src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ),
);
const applicable = applicableFields(catalog, 'policy_change').map((f) => f.key);
const ASSESSED = applicable.slice(0, 12);
const VIEW_ONLY = applicable.slice(12, 17);
const CORE = ASSESSED.slice(0, 3);
const NON_CORE = ASSESSED[3]!;

const base = (code: number | string = 5001, timelineId: number | string = 1) =>
  `/timelines/${timelineId}/results/${code}/assessment`;
const validationsPath = (code: number | string = 5001) =>
  `${base(code)}/validations`;
const finishPath = (code: number | string = 5001) => `${base(code)}/finish`;
const policy = () => bearer('sub-policy');
const minute = (value: string) => value as RomeMinute;

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
  expect(JSON.stringify(res.body)).not.toMatch(/@/);
}

const window = () => [
  {
    position: 1,
    name: 'Step 1',
    audience: 'assessors' as const,
    opensAt: minute('2026-11-12T09:00'),
    closesAt: minute('2026-11-20T17:30'),
  },
  ...defaultFakeSteps().slice(1),
];

const byNumber = (x: number, y: number) => x - y;

describe('the ends of an assessment (e2e)', () => {
  let a: AssessmentApp;

  async function start(core: readonly string[] = CORE) {
    a = await buildAssessmentApp(new Date('2026-11-13T10:00:00Z'));
    a.world.timelines.push({
      id: 1,
      name: 'Official',
      kind: 'official',
      steps: window(),
    });
    for (const user of [a.users.policy, a.users.policy2]) {
      a.world.timelineUsers.push({
        timelineId: 1,
        userId: user.id,
        roleCode: 'ASSESSOR',
      });
    }
    a.world.users.push(
      { id: a.users.policy.id, nickname: 'Pia' },
      { id: a.users.policy2.id, nickname: 'Pablo' },
    );
    const items: ConfigItem[] = applicable.map((fieldKey) => ({
      resultTypeKey: 'policy_change',
      fieldKey,
      visibility: ASSESSED.includes(fieldKey)
        ? 'assessed'
        : VIEW_ONLY.includes(fieldKey)
          ? 'view_only'
          : 'hidden',
      isCore: core.includes(fieldKey),
      isAiInput: false,
    }));
    a.world.fieldConfigItems['policy_change'] = items;
    a.world.versionItems[1] = { policy_change: items };
    a.world.memberships.push({
      id: 1,
      timelineId: 1,
      resultCode: 5001,
      title: 'A title',
      programId: 1,
      resultTypeKey: 'policy_change',
      resultId: 777,
    });
    // The round-1 sign-off reads the snapshot for the page's fields (changes/round-one-finish-all-fields).
    await seedEmptySnapshots(a);
  }

  afterEach(async () => {
    await a.app.close();
  });

  describe('FR-3: the validation that turns the last core field green', () => {
    beforeEach(async () => {
      await start();
    });

    it('does not end the result in round 1: answers pending, queues no release, and records the writer', async () => {
      await a.send('put', validationsPath(), {
        token: policy(),
        body: { validated: true, fieldKeys: [CORE[0], CORE[1]] },
      });
      const res = await a.send('put', validationsPath(), {
        token: policy(),
        body: { validated: true, fieldKeys: [CORE[2]] },
      });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'pending',
        assessedBy: [{ id: a.users.policy.id }],
        signoffs: [],
        finishedAt: null,
      });
      expect(a.world.releases).toEqual([]);
      expect(a.world.audits.map((x) => x.action)).toEqual([
        'validate',
        'validate',
      ]);
      expect(a.world.reviewers.map((r) => r.userId)).toEqual([
        a.users.policy.id,
      ]);
    });

    it('another reviewer validates and signs off after the last core went green: both answer 200 and the result stays pending', async () => {
      await a.send('put', validationsPath(), {
        token: policy(),
        body: { validated: true, fieldKeys: [...CORE] },
      });
      // Reviewer 2 approves every other Assessed field: the sign-off asks for all the page draws.
      const validate = await a.send('put', validationsPath(), {
        token: bearer('sub-policy2'),
        body: {
          validated: true,
          fieldKeys: ASSESSED.filter((key) => !CORE.includes(key)),
        },
      });
      const finish = await a.send('post', finishPath(), {
        token: bearer('sub-policy2'),
      });
      expect(validate.status).toBe(200);
      expect(finish.status).toBe(200);
      expect(finish.body.data.status).toBe('pending');
      expect(a.world.releases).toEqual([]);
    });

    it('once the result ended, a later validation, comment or finish answers 409 ASSESSMENT_FINISHED', async () => {
      await a.send('put', validationsPath(), {
        token: policy(),
        body: { validated: true, fieldKeys: [...CORE] },
      });
      // The result ends through the step-1 close or an Admin action, not through a reviewer.
      Object.assign(a.world.assessments[0]!, {
        status: 'quality_assessed',
        finishedBy: a.users.policy.id,
        finishedAt: new Date('2026-11-13T10:00:00Z'),
      });
      const validate = await a.send('put', validationsPath(), {
        token: bearer('sub-policy2'),
        body: { validated: false, fieldKeys: [CORE[0]] },
      });
      const comment = await a.send('post', `${base()}/comments`, {
        token: bearer('sub-policy2'),
        body: { fieldKey: NON_CORE, body: 'Late' },
        key: 'late-1',
      });
      const finish = await a.send('post', finishPath(), {
        token: bearer('sub-policy2'),
      });
      expectError(validate, 409, 'ASSESSMENT_FINISHED');
      expectError(comment, 409, 'ASSESSMENT_FINISHED');
      expectError(finish, 409, 'ASSESSMENT_FINISHED');
      expect(a.world.releases).toEqual([]);
    });
  });

  describe('FR-15: POST finish', () => {
    it('401 without a token', async () => {
      await start();
      const res = await a.send('post', finishPath(), { token: null });
      expectError(res, 401, 'AUTH_TOKEN_INVALID');
    });

    it('FR-2: a grey commented core field signs off: answers 200 with status pending, queues no release, makes no comment visible', async () => {
      await start();
      await a.send('put', validationsPath(), {
        token: policy(),
        // Every Assessed field but the commented core one is approved: the sign-off asks for all the page draws.
        body: {
          validated: true,
          fieldKeys: ASSESSED.filter((key) => key !== CORE[0]),
        },
      });
      // The comment create reads a snapshot, which the comments e2e covers; here the row is given.
      a.world.comments.push({
        id: 4001,
        assessmentId: a.world.assessments[0]!.id,
        authorId: a.users.policy.id,
        state: 'open',
        fieldKey: CORE[0],
        body: 'The title is vague',
      });

      const res = await a.send('post', finishPath(), { token: policy() });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        success: true,
        meta: { requestId: res.headers['x-request-id'] },
        data: {
          status: 'pending',
          assessedBy: [{ id: a.users.policy.id }],
          signoffs: [{ id: a.users.policy.id, changedLaterBy: [] }],
          finishedAt: null,
        },
      });
      expect(a.world.releases).toEqual([]);
      expect(a.world.audits.filter((x) => x.action === 'signoff')).toHaveLength(
        1,
      );
      expect(a.world.audits.some((x) => x.action.startsWith('end_'))).toBe(
        false,
      );
      expect(a.world.comments.every((c) => c.visibleToProgramAt == null)).toBe(
        true,
      );
      expect(a.world.reviewers).toMatchObject([
        { userId: a.users.policy.id, signedAt: expect.any(Date) },
      ]);
    });

    it('409 ASSESSMENT_FIELDS_UNREVIEWED carries every unreviewed Assessed field key, core or not, in the response body, and stores nothing', async () => {
      await start();
      const res = await a.send('post', finishPath(), { token: policy() });
      expectError(res, 409, 'ASSESSMENT_FIELDS_UNREVIEWED');
      expect(res.body.error.fields).toEqual([...ASSESSED]);
      // Role-neutral text: it names no "Release as is" to an assessor.
      expect(res.body.error.message).not.toMatch(/Release as is/);
      expect(a.world.assessments).toEqual([]);
      expect(a.world.releases).toEqual([]);
    });

    it('RFA-R-1: a non-core field left grey is refused naming it, nothing is signed; approving it lets the sign-off through', async () => {
      await start();
      await a
        .send('put', validationsPath(), {
          token: policy(),
          body: {
            validated: true,
            fieldKeys: ASSESSED.filter((key) => key !== NON_CORE),
          },
        })
        .expect(200);
      const refused = await a.send('post', finishPath(), { token: policy() });
      expectError(refused, 409, 'ASSESSMENT_FIELDS_UNREVIEWED');
      expect(refused.body.error.fields).toEqual([NON_CORE]);
      expect(a.world.audits.map((x) => x.action)).toEqual(['validate']);
      expect(a.world.reviewers.every((r) => r.signedAt === null)).toBe(true);

      await a
        .send('put', validationsPath(), {
          token: policy(),
          body: { validated: true, fieldKeys: [NON_CORE] },
        })
        .expect(200);
      const signed = await a.send('post', finishPath(), { token: policy() });
      expect(signed.status).toBe(200);
      expect(signed.body.data.status).toBe('pending');
    });

    it('with no core field it signs off once every Assessed field the page draws is approved, and the result stays pending', async () => {
      await start([]);
      await a
        .send('put', validationsPath(), {
          token: policy(),
          body: { validated: true, fieldKeys: [...ASSESSED] },
        })
        .expect(200);
      const res = await a.send('post', finishPath(), { token: policy() });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('pending');
      expect(a.world.releases).toEqual([]);
    });

    it('five concurrent finishes over HTTP: five 200s (no 409 for a second reviewer), five sign-offs, no release', async () => {
      await start([]);
      a.world.assessments.push({
        id: 1,
        membershipId: 1,
        stepPosition: 1,
        status: 'pending',
        fieldConfigVersion: 1,
      });
      for (const fieldKey of ASSESSED) {
        a.world.validations.push({
          assessmentId: 1,
          fieldKey,
          validated: true,
        });
      }
      a.world.holdLockUntil = 5;
      const tokens = [
        policy(),
        bearer('sub-policy2'),
        policy(),
        bearer('sub-policy2'),
        policy(),
      ];
      const responses = await Promise.all(
        tokens.map((token) => a.send('post', finishPath(), { token })),
      );
      expect(responses.map((r) => r.status)).toEqual(Array(5).fill(200));
      expect(a.world.releases).toEqual([]);
      expect(a.world.audits.filter((x) => x.action === 'signoff')).toHaveLength(
        5,
      );
      expect(a.world.audits.filter((x) => x.action.startsWith('end_'))).toEqual(
        [],
      );
      // One row per reviewer, however many times each signed.
      expect(a.world.reviewers.map((r) => r.userId).sort(byNumber)).toEqual(
        [a.users.policy.id, a.users.policy2.id].sort(byNumber),
      );
    });

    it('403 ASSESSMENT_READ_ONLY for an ADMIN with no reviewer row', async () => {
      await start();
      const res = await a.send('post', finishPath(), {
        token: bearer('sub-admin'),
      });
      expectError(res, 403, 'ASSESSMENT_READ_ONLY');
    });

    it('the same 404 for a result that does not exist and one outside the scope', async () => {
      await start();
      // The caller sees program 1 only; result 5002 is in program 2.
      await a.programScope(a.users.policy.id, [1]);
      a.world.memberships.push({
        id: 2,
        timelineId: 1,
        resultCode: 5002,
        title: 'Another program',
        programId: 2,
        resultTypeKey: 'policy_change',
        resultId: 778,
      });
      const outOfScope = await a.send('post', finishPath(5002), {
        token: policy(),
      });
      const missing = await a.send('post', finishPath(9999), {
        token: policy(),
      });
      expectError(outOfScope, 404, 'ASSESSMENT_NOT_FOUND');
      expectError(missing, 404, 'ASSESSMENT_NOT_FOUND');
      // The WHOLE body, but for the two values that are per request.
      const shape = (res: request.Response) => ({
        status: res.status,
        body: withoutRequestMeta(res.body),
      });
      expect(shape(missing)).toEqual(shape(outOfScope));
      expect(a.world.assessments).toEqual([]);
    });

    it('400 VALIDATION_FAILED for a result code that is not a number', async () => {
      await start();
      const res = await a.send('post', finishPath('abc'), { token: policy() });
      expectError(res, 400, 'VALIDATION_FAILED');
    });

    it('409 ASSESSMENT_STEP_CLOSED once the step closed', async () => {
      await start();
      a.world.timelines[0]!.steps = defaultFakeSteps().map((step) => ({
        ...step,
        opensAt: minute('2025-01-01T00:00'),
        closesAt: minute('2025-01-31T23:59'),
      }));
      const res = await a.send('post', finishPath(), { token: policy() });
      expectError(res, 409, 'ASSESSMENT_STEP_CLOSED');
    });
  });
});
