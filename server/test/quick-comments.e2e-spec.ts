// @akili-spec assessment/step-1-assessment
import type request from 'supertest';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';

// GET and POST /quick-comments over real HTTP (T-11; design 6, 7.7; FR-12,
// FR-21). Guards, pipe, filter, envelope and OpenAPI are the real ones; the
// stores and the unit of work are fakes.

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
  expect(JSON.stringify(res.body)).not.toMatch(/@/);
}

describe('quick comments (e2e)', () => {
  let a: AssessmentApp;

  beforeEach(async () => {
    a = await buildAssessmentApp(new Date('2026-11-13T10:00:00Z'));
  });
  afterEach(async () => {
    await a.app.close();
  });

  const assessorA = () => bearer('sub-policy');
  const assessorB = () => bearer('sub-policy2');
  const tpb = () => bearer('sub-tpb');

  it('401 without a token', async () => {
    const res = await a.send('get', '/quick-comments?role=ASSESSOR', {
      token: null,
    });
    expectError(res, 401, 'AUTH_TOKEN_INVALID');
  });

  it('Shared by role: A saves a text (201), B sees it newest first, a TPB user gets 403 on the ASSESSOR list', async () => {
    const saved = await a.send('post', '/quick-comments', {
      token: assessorA(),
      body: { role: 'ASSESSOR', body: '  Please add the evidence link  ' },
    });
    expect(saved.status).toBe(201);
    expect(saved.body).toMatchObject({
      success: true,
      data: {
        body: 'Please add the evidence link',
        createdAt: '2026-11-13T10:00:00.000Z',
      },
    });
    expect(typeof saved.body.data.id).toBe('number');

    const list = await a.send('get', '/quick-comments?role=ASSESSOR', {
      token: assessorB(),
    });
    expect(list.status).toBe(200);
    // Saved texts first; the fixed list of the old platform (negative ids, F-006) follows.
    expect(list.body.data.filter((q: { id: number }) => q.id > 0)).toEqual([
      {
        id: saved.body.data.id,
        body: 'Please add the evidence link',
        createdAt: '2026-11-13T10:00:00.000Z',
        editable: false,
      },
    ]);

    const denied = await a.send('get', '/quick-comments?role=ASSESSOR', {
      token: tpb(),
    });
    expectError(denied, 403, 'AUTH_PERMISSION_DENIED');
    const deniedSave = await a.send('post', '/quick-comments', {
      token: tpb(),
      body: { role: 'ASSESSOR', body: 'Sneaky' },
    });
    expectError(deniedSave, 403, 'AUTH_PERMISSION_DENIED');
  });

  it('the same trimmed text twice keeps one row: the second answer is 200 with the existing row', async () => {
    const first = await a.send('post', '/quick-comments', {
      token: assessorA(),
      body: { role: 'ASSESSOR', body: 'Same text' },
    });
    const second = await a.send('post', '/quick-comments', {
      token: assessorB(),
      body: { role: 'ASSESSOR', body: ' Same text ' },
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    // Same entry; `editable` is per caller (the second caller did not save it).
    expect(second.body.data).toEqual({ ...first.body.data, editable: false });
    expect(a.world.quickComments).toHaveLength(1);
    expect(a.world.audits.map((x) => x.action)).toEqual(['quick_comment_save']);
  });

  it.each([
    ['a missing role', { body: 'Text' }],
    ['a role that is not a reviewer role', { role: 'ADMIN', body: 'Text' }],
    ['an unknown role', { role: 'NOPE', body: 'Text' }],
    ['an empty body', { role: 'ASSESSOR', body: '   ' }],
    [
      'a body over 2,000 characters',
      { role: 'ASSESSOR', body: 'x'.repeat(2001) },
    ],
    ['an unknown field', { role: 'ASSESSOR', body: 'Text', extra: 1 }],
  ])('400 VALIDATION_FAILED for %s', async (_label, body) => {
    const res = await a.send('post', '/quick-comments', {
      token: assessorA(),
      body,
    });
    expectError(res, 400, 'VALIDATION_FAILED');
    expect(a.world.quickComments).toEqual([]);
  });

  it('400 VALIDATION_FAILED for a list with no role or an unknown one', async () => {
    expectError(
      await a.send('get', '/quick-comments', { token: assessorA() }),
      400,
      'VALIDATION_FAILED',
    );
    expectError(
      await a.send('get', '/quick-comments?role=NOPE', { token: assessorA() }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('200 for an ADMIN with no ASSESSOR grant: it acts as the role (admin/acts-as-reviewer)', async () => {
    const res = await a.send('get', '/quick-comments?role=ASSESSOR', {
      token: bearer('sub-admin'),
    });
    expect(res.status).toBe(200);
  });

  it('400 for ADMIN as the quick-comment role (not a role that comments)', async () => {
    const res = await a.send('get', '/quick-comments?role=ADMIN', {
      token: bearer('sub-admin'),
    });
    expect(res.status).toBe(400);
  });

  describe('PATCH and DELETE /quick-comments/:id (F-006)', () => {
    const save = async (token: string, text: string, role = 'ASSESSOR') =>
      (
        await a.send('post', '/quick-comments', {
          token,
          body: { role, body: text },
        })
      ).body.data as { id: number };

    it('401 without a token', async () => {
      expectError(
        await a.send('patch', '/quick-comments/1', {
          token: null,
          body: { body: 'x' },
        }),
        401,
        'AUTH_TOKEN_INVALID',
      );
      expectError(
        await a.send('delete', '/quick-comments/1', { token: null }),
        401,
        'AUTH_TOKEN_INVALID',
      );
    });

    it('the list marks editable per caller: true for the author, false for the colleague and for fixed texts', async () => {
      await save(assessorA(), 'By A');
      const forA = await a.send('get', '/quick-comments?role=ASSESSOR', {
        token: assessorA(),
      });
      const forB = await a.send('get', '/quick-comments?role=ASSESSOR', {
        token: assessorB(),
      });
      expect(forA.body.data[0]).toMatchObject({ body: 'By A', editable: true });
      expect(forB.body.data[0]).toMatchObject({
        body: 'By A',
        editable: false,
      });
      expect(
        forA.body.data
          .filter((q: { id: number }) => q.id < 0)
          .every((q: { editable: boolean }) => q.editable === false),
      ).toBe(true);
    });

    it('PATCH: the author edits (200, trimmed), the colleague gets 403, the text is changed for everyone', async () => {
      const { id } = await save(assessorA(), 'Before');
      const denied = await a.send('patch', `/quick-comments/${id}`, {
        token: assessorB(),
        body: { body: 'Hijack' },
      });
      expectError(denied, 403, 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER');
      const ok = await a.send('patch', `/quick-comments/${id}`, {
        token: assessorA(),
        body: { body: '  After  ' },
      });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({
        success: true,
        data: { id, body: 'After', editable: true },
      });
      const list = await a.send('get', '/quick-comments?role=ASSESSOR', {
        token: assessorB(),
      });
      expect(list.body.data[0]).toMatchObject({ id, body: 'After' });
    });

    it('PATCH: 409 on a fixed text, 409 on a duplicate, 404 when gone, 403 for a TPB user', async () => {
      const first = await save(assessorA(), 'First');
      await save(assessorA(), 'Second');
      expectError(
        await a.send('patch', '/quick-comments/-1', {
          token: assessorA(),
          body: { body: 'Changed' },
        }),
        409,
        'ASSESSMENT_QUICK_COMMENT_FIXED',
      );
      expectError(
        await a.send('patch', `/quick-comments/${first.id}`, {
          token: assessorA(),
          body: { body: 'Second' },
        }),
        409,
        'ASSESSMENT_QUICK_COMMENT_DUPLICATE',
      );
      expectError(
        await a.send('patch', '/quick-comments/987654', {
          token: assessorA(),
          body: { body: 'Text' },
        }),
        404,
        'ASSESSMENT_QUICK_COMMENT_NOT_FOUND',
      );
      expectError(
        await a.send('patch', `/quick-comments/${first.id}`, {
          token: tpb(),
          body: { body: 'Text' },
        }),
        403,
        'AUTH_PERMISSION_DENIED',
      );
    });

    it.each([
      ['an empty body', { body: '   ' }],
      ['a body over 2,000 characters', { body: 'x'.repeat(2001) }],
      ['a missing body', {}],
      ['an unknown field', { body: 'Text', role: 'TPB' }],
    ])('PATCH: 400 VALIDATION_FAILED for %s', async (_label, body) => {
      const { id } = await save(assessorA(), 'Keep');
      expectError(
        await a.send('patch', `/quick-comments/${id}`, {
          token: assessorA(),
          body,
        }),
        400,
        'VALIDATION_FAILED',
      );
      expect(a.world.quickComments[0]!.body).toBe('Keep');
    });

    it('400 VALIDATION_FAILED for an id that is not an integer', async () => {
      expectError(
        await a.send('delete', '/quick-comments/abc', { token: assessorA() }),
        400,
        'VALIDATION_FAILED',
      );
      expectError(
        await a.send('patch', '/quick-comments/1.5', {
          token: assessorA(),
          body: { body: 'Text' },
        }),
        400,
        'VALIDATION_FAILED',
      );
    });

    it('DELETE: the author deletes (200 with the id); a repeat is 404; the colleague is 403; a fixed text is 409', async () => {
      const { id } = await save(assessorA(), 'To delete');
      expectError(
        await a.send('delete', `/quick-comments/${id}`, { token: assessorB() }),
        403,
        'ASSESSMENT_QUICK_COMMENT_NOT_OWNER',
      );
      expect(a.world.quickComments).toHaveLength(1);
      const ok = await a.send('delete', `/quick-comments/${id}`, {
        token: assessorA(),
      });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ success: true, data: { id } });
      expect(a.world.quickComments).toEqual([]);
      expectError(
        await a.send('delete', `/quick-comments/${id}`, { token: assessorA() }),
        404,
        'ASSESSMENT_QUICK_COMMENT_NOT_FOUND',
      );
      expectError(
        await a.send('delete', '/quick-comments/-3', { token: assessorA() }),
        409,
        'ASSESSMENT_QUICK_COMMENT_FIXED',
      );
    });
  });
});
