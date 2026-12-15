// @akili-spec changes/move-ahead-early-step-two
import type request from 'supertest';
import type { RomeMinute } from '../src/admin-config/rome-date.js';
import { GRANTABLE_ROLES } from '../src/users/permissions.js';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';

// MAS-R-1 over real HTTP: the guards (global `PermissionGuard` with the class
// decorator of the controller), the pipe, the filter and the envelope are the
// app's; the stores, the field configuration and the clock are the in-memory
// world. Step 1 runs 1 to 10 Dec 2026 and step 2 (programs) 11 to 20 Dec.

const IN_STEP_1 = new Date('2026-12-05T10:00:00Z');
const FINISH = new Date('2026-12-04T10:00:00Z');
const BEFORE = new Date('2026-12-04T09:00:00Z');
const FIELDS = ['f.a', 'f.b'];
const minute = (value: string) => value as RomeMinute;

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

describe('GET /timelines/:id/step-two-moves/readiness (e2e)', () => {
  let a: AssessmentApp;
  const admin = () => bearer('sub-admin');

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_1);
    a.world.timelines.push({
      id: 1,
      name: 'Official',
      kind: 'official',
      steps: [
        {
          position: 1,
          name: 'Assessors',
          audience: 'assessors',
          opensAt: minute('2026-12-01T09:00'),
          closesAt: minute('2026-12-10T17:00'),
        },
        {
          position: 2,
          name: 'Programs',
          audience: 'programs',
          opensAt: minute('2026-12-11T09:00'),
          closesAt: minute('2026-12-20T17:00'),
        },
      ],
    });
    a.world.versionItems[1] = {
      knowledge_product: FIELDS.map((fieldKey) => ({
        resultTypeKey: 'knowledge_product',
        fieldKey,
        visibility: 'assessed',
        isCore: false,
        isAiInput: false,
      })),
    };
  });

  afterEach(async () => {
    await a.app.close();
  });

  /** A round-1 membership of timeline 1 with its assessment and one reviewer row per entry. */
  const addResult = (
    id: number,
    reviewers: Array<{
      signedAt: Date | null;
      lastChangeAt: Date | null;
      asAdmin?: boolean;
    }>,
    programId = 3,
  ) => {
    a.world.memberships.push({
      id,
      timelineId: 1,
      resultCode: 6000 + id,
      title: null,
      programId,
      resultTypeKey: 'knowledge_product',
      resultId: 9000 + id,
    });
    a.world.assessments.push({
      id: 100 + id,
      membershipId: id,
      stepPosition: 1,
      status: 'pending',
      fieldConfigVersion: 1,
    });
    reviewers.forEach((r, i) =>
      a.world.reviewers.push({
        assessmentId: 100 + id,
        userId: 10 + i,
        asAdmin: r.asAdmin ?? false,
        firstAt: BEFORE,
        lastAt: FINISH,
        lastChangeAt: r.lastChangeAt,
        signedAt: r.signedAt,
      }),
    );
    for (const fieldKey of FIELDS) {
      a.world.validations.push({
        assessmentId: 100 + id,
        fieldKey,
        validated: true,
      });
    }
  };

  const read = (timelineId: number | string = 1) =>
    a.send('get', `/timelines/${timelineId}/step-two-moves/readiness`, {
      token: admin(),
    });

  it('has a 403 row for every grantable role (a new role without one fails here)', () => {
    // The role codes of NON_ADMINS are those of the world's users: a grantable role the world has no user for is a gap.
    const covered = new Set<string>([
      'ADMIN',
      'ASSESSOR',
      'LEAD_ASSESSOR',
      'TPB',
      'PPU',
    ]);
    for (const { code } of GRANTABLE_ROLES) {
      expect(covered.has(code), `no 403 row for ${code}`).toBe(true);
    }
  });

  it('the admin reads the matrix: the envelope, the cells and a move that is possible', async () => {
    addResult(1, [{ signedAt: FINISH, lastChangeAt: BEFORE }]);
    addResult(2, [
      { signedAt: FINISH, lastChangeAt: BEFORE },
      // The acting Admin who never gave Finish: still a reviewer row (DD-3).
      { signedAt: null, lastChangeAt: BEFORE, asAdmin: true },
    ]);

    const res = await read();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      meta: { requestId: res.headers['x-request-id'] },
    });
    expect(res.body.data).toEqual({
      available: true,
      target: { round: 1, stepPosition: 2, stepName: 'Programs' },
      cells: [
        {
          programId: 3,
          programCode: 'SP03',
          resultTypeKey: 'knowledge_product',
          assessed: 1,
          notAssessed: 1,
          wouldNotFinish: 0,
          moved: 0,
          ready: false,
        },
      ],
      totals: { assessed: 1, notAssessed: 1, wouldNotFinish: 0, moved: 0 },
    });
  });

  it('not in step 1: 200 with the matrix, `available` false and the reason, never a time error', async () => {
    addResult(1, [{ signedAt: FINISH, lastChangeAt: BEFORE }]);
    a.setClock(new Date('2026-12-12T10:00:00Z'));

    const res = await read();

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      available: false,
      reason: 'STEP_NOT_ASSESSORS',
      cells: [{ programId: 3, assessed: 1, ready: true }],
    });
  });

  it.each(NON_ADMINS)(
    '%s gets 403 AUTH_PERMISSION_DENIED and nothing is read',
    async (_who, sub) => {
      addResult(1, [{ signedAt: FINISH, lastChangeAt: BEFORE }]);
      const before = a.stepTwoMoveStore.statements;

      const res = await a.send('get', '/timelines/1/step-two-moves/readiness', {
        token: bearer(sub),
      });

      expectError(res, 403, 'AUTH_PERMISSION_DENIED');
      expect(a.stepTwoMoveStore.statements).toBe(before);
    },
  );

  it('401 without a token', async () => {
    const res = await a.send('get', '/timelines/1/step-two-moves/readiness', {
      token: null,
    });
    expectError(res, 401, 'AUTH_TOKEN_INVALID');
    expect(a.stepTwoMoveStore.statements).toBe(0);
  });

  it('404 TIMELINES_NOT_FOUND for a timeline that does not exist', async () => {
    expectError(await read(999), 404, 'TIMELINES_NOT_FOUND');
  });

  it('400 VALIDATION_FAILED for an id that is not a positive integer', async () => {
    expectError(await read('abc'), 400, 'VALIDATION_FAILED');
    expectError(await read(0), 400, 'VALIDATION_FAILED');
  });
});
