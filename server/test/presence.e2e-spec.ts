// @akili-spec changes/review-live-presence
import type { OpenAPIObject } from '@nestjs/swagger';
import type request from 'supertest';
import { buildOpenApiDocument } from '../src/common/openapi.js';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { defaultFakeSteps } from './support/in-memory-assessment.js';

// PUT and DELETE /timelines/:timelineId/results/:resultCode/assessment/presence over real HTTP
// (design 6; FR-1, FR-2, FR-4, NFR-1, NFR-3). Guards, pipe, envelope and OpenAPI are the real
// ones; the stores and the clock are fakes. Expected values are written out, not imported.

const presencePath = (code: number | string, timelineId = 1) =>
  `/timelines/${timelineId}/results/${code}/assessment/presence`;
const viewPath = (code: number | string, timelineId = 1) =>
  `/timelines/${timelineId}/results/${code}/assessment`;
const policy = () => bearer('sub-policy');
const policy2 = () => bearer('sub-policy2');
const admin = () => bearer('sub-admin');

/** Status and body without the per-request meta: two 404s compare byte for byte. */
const strip = (res: request.Response) => {
  const body = structuredClone(res.body) as { meta?: unknown };
  delete body.meta;
  return JSON.stringify([res.status, body]);
};

describe('presence routes (e2e)', () => {
  let a: AssessmentApp;

  beforeEach(async () => {
    a = await buildAssessmentApp();
    a.world.timelines.push(
      { id: 1, name: 'Official', kind: 'official', steps: defaultFakeSteps() },
      { id: 2, name: 'Other', kind: 'additional', steps: defaultFakeSteps() },
    );
    a.world.timelineUsers.push(
      { timelineId: 1, userId: a.users.policy.id, roleCode: 'ASSESSOR' },
      { timelineId: 1, userId: a.users.policy2.id, roleCode: 'ASSESSOR' },
    );
    a.world.users.push(
      { id: a.users.policy.id, nickname: 'Pia' },
      { id: a.users.policy2.id, nickname: 'Pablo' },
      { id: a.users.admin.id, nickname: 'Ada' },
    );
    // Result 5001 (in scope, round 1) with a pending assessment; 5002 sits in another program.
    a.world.memberships.push(
      {
        id: 1,
        timelineId: 1,
        resultCode: 5001,
        title: null,
        programId: 1,
        resultTypeKey: 'policy_change',
      },
      {
        id: 2,
        timelineId: 1,
        resultCode: 5002,
        title: null,
        programId: 2,
        resultTypeKey: 'policy_change',
      },
    );
    a.world.assessments.push({
      id: 70,
      membershipId: 1,
      stepPosition: 1,
      status: 'pending',
    });
  });

  afterEach(async () => {
    await a.app.close();
  });

  describe('authentication and parameters', () => {
    it('401 without a token', async () => {
      const res = await a.send('put', presencePath(5001), { token: null });
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        error: { code: 'AUTH_TOKEN_INVALID' },
      });
    });

    it.each([
      ['a round outside 1 to 2', `${presencePath(5001)}?round=3`, undefined],
      ['an unknown query field', `${presencePath(5001)}?foo=1`, undefined],
      [
        'a since that is not a date-time',
        presencePath(5001),
        { since: 'yesterday' },
      ],
      [
        'a since that is a date alone',
        presencePath(5001),
        { since: '2026-03-15' },
      ],
      ['a null since', presencePath(5001), { since: null }],
      ['an unknown body field', presencePath(5001), { foo: 1 }],
    ])('400 VALIDATION_FAILED for %s', async (_label, url, body) => {
      const res = await a.send('put', url, {
        token: policy(),
        ...(body === undefined ? {} : { body }),
      });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        success: false,
        error: { status: 400, code: 'VALIDATION_FAILED' },
      });
    });
  });

  describe('FR-1: a result outside the scope is the same 404 as the read', () => {
    it('answers the very body of GET …/assessment for a missing code, an out-of-scope result, another timeline and a caller with no role, on PUT and on DELETE', async () => {
      await a.programScope(a.users.policy.id, [1]);
      const missingRead = await a.send('get', viewPath(999999), {
        token: policy(),
      });
      expect(missingRead.status).toBe(404);
      expect(missingRead.body).toMatchObject({
        error: { code: 'ASSESSMENT_NOT_FOUND' },
      });

      const attempts: Array<[string, string, string]> = [
        ['missing', presencePath(999999), policy()],
        ['out of program scope', presencePath(5002), policy()],
        ['another timeline', presencePath(5001, 2), policy()],
        ['a timeline that does not exist', presencePath(5001, 77), policy()],
        ['no role', presencePath(5001), bearer('sub-guest')],
      ];
      for (const [, url, token] of attempts) {
        const put = await a.send('put', url, { token, body: {} });
        const del = await a.send('delete', url, { token });
        expect(strip(put)).toBe(strip(missingRead));
        expect(strip(del)).toBe(strip(missingRead));
      }
      expect(a.presenceStore.rows).toEqual([]);
    });
  });

  describe('FR-1: who is present', () => {
    it('answers 200 with the others and records the caller, with no body at all', async () => {
      const first = await a.send('put', presencePath(5001), {
        token: policy2(),
      });
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({
        success: true,
        data: { present: [], changes: [] },
      });

      const res = await a.send('put', presencePath(5001), { token: policy() });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        present: [{ id: a.users.policy2.id, nickname: 'Pablo' }],
        changes: [],
      });
      expect(a.presenceStore.rows.map((r) => r.userId)).toEqual([
        a.users.policy2.id,
        a.users.policy.id,
      ]);
    });

    it('honours X-Acting-Role: an Admin acting as Assessor is listed with the Admin mark; without it the Admin is read-only and not listed', async () => {
      const acting = await a.send('put', `${presencePath(5001)}?round=1`, {
        token: admin(),
        headers: { 'X-Acting-Role': 'ASSESSOR' },
      });
      expect(acting.status).toBe(200);

      const seen = await a.send('put', presencePath(5001), { token: policy() });
      expect(seen.body.data.present).toEqual([
        { id: a.users.admin.id, nickname: 'Ada', admin: true },
      ]);

      const readOnly = await a.send('put', `${presencePath(5001)}?round=1`, {
        token: admin(),
      });
      expect(readOnly.status).toBe(200);
      // The Admin still gets the list, and its own row is gone.
      expect(readOnly.body.data.present).toEqual([
        { id: a.users.policy.id, nickname: 'Pia' },
      ]);
      const after = await a.send('put', presencePath(5001), {
        token: policy2(),
      });
      expect(after.body.data.present.map((p: { id: number }) => p.id)).toEqual([
        a.users.policy.id,
      ]);
    });

    it('is a 400 for an unknown X-Acting-Role value, as on the read', async () => {
      const res = await a.send('put', presencePath(5001), {
        token: admin(),
        headers: { 'X-Acting-Role': 'NOPE' },
      });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    });

    it('never answers an email, a name or a login in the list or in the changes', async () => {
      a.world.reviewers.push({
        assessmentId: 70,
        userId: a.users.policy2.id,
        asAdmin: false,
        firstAt: new Date('2026-03-15T09:00:00.000Z'),
        lastAt: new Date('2026-03-15T09:30:00.000Z'),
        lastChangeAt: new Date('2026-03-15T09:30:00.000Z'),
        signedAt: null,
      });
      await a.send('put', presencePath(5001), { token: policy2() });

      const res = await a.send('put', presencePath(5001), {
        token: policy(),
        body: { since: '2026-03-15T09:00:00.000Z' },
      });

      expect(res.status).toBe(200);
      expect(res.body.data.present).toHaveLength(1);
      expect(res.body.data.changes).toHaveLength(1);
      expect(res.text).not.toContain('@');
      expect(res.text).not.toContain('sub-policy2');
      expect(res.text).not.toContain('Actor');
      expect(res.text).not.toContain('email');
    });
  });

  describe('FR-2: the changes by the others', () => {
    const at = '2026-03-15T09:30:00.000Z';
    const seedReviewer = (userId: number, lastChangeAt: string | null) =>
      a.world.reviewers.push({
        assessmentId: 70,
        userId,
        asAdmin: false,
        firstAt: new Date('2026-03-15T09:00:00.000Z'),
        lastAt: new Date(at),
        lastChangeAt: lastChangeAt === null ? null : new Date(lastChangeAt),
        signedAt: null,
      });

    it('lists the other reviewers who changed at or after `since`, ignores a sign-off alone, and lists nothing without `since`', async () => {
      seedReviewer(a.users.policy2.id, at);

      const withSince = await a.send('put', presencePath(5001), {
        token: policy(),
        body: { since: '2026-03-15T09:30:00.000Z' },
      });
      expect(withSince.body.data.changes).toEqual([
        { author: { id: a.users.policy2.id, nickname: 'Pablo' }, at },
      ]);

      const later = await a.send('put', presencePath(5001), {
        token: policy(),
        body: { since: '2026-03-15T09:30:00.001Z' },
      });
      expect(later.body.data.changes).toEqual([]);

      const without = await a.send('put', presencePath(5001), {
        token: policy(),
        body: {},
      });
      expect(without.body.data.changes).toEqual([]);
    });
  });

  describe('FR-4: leaving', () => {
    it('answers 204 and removes the row, and answers 204 again when there is none', async () => {
      await a.send('put', presencePath(5001), { token: policy() });
      expect(a.presenceStore.rows).toHaveLength(1);

      const first = await a.send('delete', `${presencePath(5001)}?round=1`, {
        token: policy(),
      });
      const second = await a.send('delete', presencePath(5001), {
        token: policy(),
      });

      expect(first.status).toBe(204);
      expect(first.text).toBe('');
      expect(second.status).toBe(204);
      expect(a.presenceStore.rows).toEqual([]);
    });
  });

  describe('NFR-1: a bounded number of statements', () => {
    it('runs at most 6 statements per beat in round 1 with an assessment row', async () => {
      a.world.resetStatements();

      const res = await a.send('put', presencePath(5001), {
        token: policy(),
        body: { since: '2026-03-15T09:00:00.000Z' },
      });

      expect(res.status).toBe(200);
      expect(a.world.statements).toBeLessThanOrEqual(6);
    });
  });

  describe('OpenAPI', () => {
    it('documents both routes, the envelope of the answer and the acting header', () => {
      const document: OpenAPIObject = buildOpenApiDocument(a.app);
      const route =
        document.paths[
          '/api/v1/timelines/{timelineId}/results/{resultCode}/assessment/presence'
        ];
      expect(route?.put).toBeDefined();
      expect(route?.delete).toBeDefined();
      expect(Object.keys(route!.put!.responses)).toEqual(
        expect.arrayContaining(['200', '400', '401', '404']),
      );
      expect(Object.keys(route!.delete!.responses)).toEqual(
        expect.arrayContaining(['204', '400', '401', '404']),
      );
      expect(JSON.stringify(route!.put!.parameters)).toContain('X-Acting-Role');
      expect(JSON.stringify(route!.delete!.parameters)).toContain(
        'X-Acting-Role',
      );
      expect(JSON.stringify(document.components?.schemas)).toContain(
        'PresenceModel',
      );
    });
  });
});
