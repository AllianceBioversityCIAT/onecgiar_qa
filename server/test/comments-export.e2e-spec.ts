// F-061: GET /timelines/:timelineId/comments.xlsx over real HTTP. Guards, pipe,
// envelope and OpenAPI are real; the stores, catalogs and clock are fakes.
// The file is opened with exceljs, as a spreadsheet would.
import ExcelJS from 'exceljs';
import type request from 'supertest';
import { defaultFakeSteps } from './support/in-memory-assessment.js';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PLANTED_EMAIL = 'responder-planted@example.org';

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

/** Reads a binary body whatever its content type. */
function binary(
  res: request.Response,
  callback: (error: Error | null, body: Buffer) => void,
) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

async function sheetOf(body: Buffer) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(body);
  const sheet = book.getWorksheet('Comments')!;
  const rows: unknown[][] = [];
  sheet.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
  return rows;
}

describe('Comments export (F-061, e2e)', () => {
  let a: AssessmentApp;

  beforeEach(async () => {
    a = await buildAssessmentApp();
    a.world.timelines.push({
      id: 1,
      name: 'Official 2026',
      kind: 'official',
      steps: defaultFakeSteps(),
    });
    a.world.timelineUsers.push(
      { timelineId: 1, userId: a.users.assessor.id, roleCode: 'ASSESSOR' },
      { timelineId: 1, userId: a.users.lead.id, roleCode: 'LEAD_ASSESSOR' },
    );
    a.world.users.push({ id: a.users.policy.id, nickname: 'Pia' });
    a.world.memberships.push(
      {
        id: 1,
        timelineId: 1,
        resultCode: 101,
        title: 'Result one',
        programId: 1,
        resultTypeKey: 'policy_change',
      },
      {
        id: 2,
        timelineId: 1,
        resultCode: 102,
        title: 'Result two',
        programId: 1,
        resultTypeKey: 'policy_change',
      },
    );
    a.world.assessments.push({
      id: 11,
      membershipId: 1,
      stepPosition: 1,
      status: 'returned',
      finishedBy: a.users.policy.id,
      finishedAt: new Date('2026-03-10T10:00:00Z'),
    });
    a.world.validations.push({
      assessmentId: 11,
      fieldKey: 'title',
      validated: false,
    });
    a.world.comments.push(
      {
        id: 501,
        assessmentId: 11,
        authorId: a.users.policy.id,
        state: 'disagreed',
        fieldKey: 'title',
        body: 'El título no coincide',
        createdAt: new Date('2026-03-05T09:00:00Z'),
        stepPosition: 1,
        round: 1,
        visibleToProgramAt: new Date('2026-03-10T10:00:00Z'),
      },
      {
        id: 502,
        assessmentId: 11,
        authorId: a.users.policy.id,
        state: 'open',
        fieldKey: 'title',
        body: 'Comentario borrado',
        createdAt: new Date('2026-03-06T09:00:00Z'),
        stepPosition: 1,
        round: 1,
        deletedAt: new Date('2026-03-07T09:00:00Z'),
        deletedBy: a.users.lead.id,
      },
    );
    a.world.spResponses.push({
      id: 3001,
      commentId: 501,
      kind: 'disagree',
      body: 'Sí coincide',
      responderName: 'Sam Program',
      responderEmail: PLANTED_EMAIL,
      programId: 1,
      createdAt: new Date('2026-03-12T10:00:00Z'),
    });
  });

  afterEach(async () => {
    await a.app.close();
  });

  const download = (path: string, token = bearer('sub-admin')) =>
    a.send('get', path, { token }).buffer(true).parse(binary);

  it('Admin: 200 with the .xlsx, its name, one row per comment and one per result without comments', async () => {
    const res = await download('/timelines/1/comments.xlsx');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="qa-comments-timeline-1-2026-03-15.xlsx"',
    );
    expect(res.headers['cache-control']).toBe('no-store');
    const rows = await sheetOf(res.body as Buffer);
    expect(rows[0]).toHaveLength(28);
    expect(rows[0].slice(0, 3)).toEqual(['Result code', 'Title', 'Timeline']);
    // Header + result 101 (its live comment; the deleted one hidden) + result 102 (no comments).
    expect(rows).toHaveLength(3);
    expect(rows[1].slice(0, 3)).toEqual([101, 'Result one', 'Official 2026']);
    expect(rows[1][13]).toBe('El título no coincide');
    expect(rows[1][14]).toBe('Pia');
    expect(rows[1][17]).toBe('Disagreed');
    expect(rows[1][18]).toBe('Disagreed');
    expect(rows[1][20]).toBe('Sam Program');
    expect(rows[2][0]).toBe(102);
    expect(
      rows[2].slice(9).filter((cell) => cell !== undefined && cell !== ''),
    ).toEqual([]);
  });

  it('a round-2 row also carries the comments of its round-1 membership (LRL-R-2)', async () => {
    a.world.memberships.push({
      id: 3,
      timelineId: 1,
      resultCode: 101,
      title: 'Result one',
      programId: 1,
      resultTypeKey: 'policy_change',
      round: 2,
      previousMembershipId: 1,
    });
    a.world.assessments.push({
      id: 13,
      membershipId: 3,
      stepPosition: 3,
      status: 'pending',
    });
    a.world.comments.push({
      id: 503,
      assessmentId: 13,
      authorId: a.users.lead.id,
      state: 'open',
      fieldKey: 'title',
      body: 'Lead round-2 comment',
      createdAt: new Date('2026-03-13T09:00:00Z'),
      stepPosition: 3,
      round: 2,
    });
    const res = await download('/timelines/1/comments.xlsx');
    expect(res.status).toBe(200);
    const rows = await sheetOf(res.body as Buffer);
    // The real worklist lists only the latest round (`latestInScope`); this fake
    // also lists the round-1 row, so read the round-2 row of 101 only.
    const roundTwo = rows.filter((r) => r[0] === 101 && r[3] === 2);
    expect(roundTwo.map((r) => r[13])).toEqual([
      'El título no coincide',
      'Lead round-2 comment',
    ]);
  });

  it('never carries an email: the planted responder email is not in the inflated sheet', async () => {
    const res = await download(
      '/timelines/1/comments.xlsx?includeDeleted=true',
    );
    const rows = await sheetOf(res.body as Buffer);
    expect(JSON.stringify(rows)).not.toContain(PLANTED_EMAIL);
    expect(JSON.stringify(rows)).not.toContain('@cgiar.org');
  });

  it('includeDeleted=true adds the deleted comment, marked Deleted', async () => {
    const res = await download(
      '/timelines/1/comments.xlsx?includeDeleted=true',
    );
    const rows = await sheetOf(res.body as Buffer);
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r[17]).slice(1, 3)).toEqual([
      'Disagreed',
      'Deleted',
    ]);
  });

  it('step=3 keeps the results but no step-1 comment', async () => {
    const res = await download('/timelines/1/comments.xlsx?step=3');
    const rows = await sheetOf(res.body as Buffer);
    expect(rows.map((r) => [r[0], r[13] ?? ''])).toEqual([
      ['Result code', 'Comment'],
      [101, ''],
      [102, ''],
    ]);
  });

  it('the clarification answer belongs to the latest response: a new response after an answered request leaves it empty', async () => {
    // 3001 was the old answer; 3002 asked for clarification, answered by 4001; 3003 is the program's newest response.
    a.world.spResponses.push(
      {
        id: 3002,
        commentId: 501,
        kind: 'request_clarification',
        body: '¿Qué título?',
        responderName: 'Sam Program',
        responderEmail: PLANTED_EMAIL,
        programId: 1,
        createdAt: new Date('2026-03-13T10:00:00Z'),
      },
      {
        id: 3003,
        commentId: 501,
        kind: 'accept',
        body: 'De acuerdo',
        responderName: 'Sam Program',
        responderEmail: PLANTED_EMAIL,
        programId: 1,
        createdAt: new Date('2026-03-14T10:00:00Z'),
      },
    );
    a.world.clarificationAnswers.push({
      id: 4001,
      commentId: 501,
      responseId: 3002,
      authorId: a.users.policy.id,
      body: 'El del documento',
      createdAt: new Date('2026-03-13T12:00:00Z'),
    });
    const newest = await sheetOf(
      (await download('/timelines/1/comments.xlsx')).body as Buffer,
    );
    expect(newest[1][18]).toBe('Accepted');
    expect(newest[1][22] ?? '').toBe('');

    // The answered request is the latest response: its answer shows.
    a.world.spResponses.splice(
      a.world.spResponses.findIndex((r) => r.id === 3003),
      1,
    );
    const answered = await sheetOf(
      (await download('/timelines/1/comments.xlsx')).body as Buffer,
    );
    expect(answered[1][22]).toBe('El del documento');
  });

  it('step=2 on a timeline whose step 2 is Programs: the step-1 comments the program saw', async () => {
    const res = await download('/timelines/1/comments.xlsx?step=2');
    const rows = await sheetOf(res.body as Buffer);
    expect(rows.map((r) => [r[0], r[13] ?? ''])).toEqual([
      ['Result code', 'Comment'],
      [101, 'El título no coincide'],
      [102, ''],
    ]);
  });

  it('step=2 on a timeline with no Programs step (a gap): the Lead comments of step 2, not the step-1 ones', async () => {
    const [assessors, , lead] = defaultFakeSteps();
    a.world.timelines.push({
      id: 2,
      name: 'Gap 2026',
      kind: 'official',
      steps: [assessors, { ...lead, position: 2, name: 'Lead assessors' }],
    });
    a.world.memberships.push({
      id: 3,
      timelineId: 2,
      resultCode: 103,
      title: 'Result three',
      programId: 1,
      resultTypeKey: 'policy_change',
    });
    a.world.assessments.push(
      { id: 31, membershipId: 3, stepPosition: 1, status: 'returned' },
      { id: 32, membershipId: 3, stepPosition: 2, status: 'in_progress' },
    );
    a.world.comments.push(
      {
        id: 601,
        assessmentId: 31,
        authorId: a.users.policy.id,
        state: 'disagreed',
        fieldKey: 'title',
        body: 'Comentario del paso 1',
        createdAt: new Date('2026-03-05T09:00:00Z'),
        stepPosition: 1,
        round: 1,
        visibleToProgramAt: new Date('2026-03-10T10:00:00Z'),
      },
      {
        id: 602,
        assessmentId: 32,
        authorId: a.users.policy.id,
        state: 'open',
        fieldKey: 'title',
        body: 'Comentario del Lead',
        createdAt: new Date('2026-03-12T09:00:00Z'),
        stepPosition: 2,
        round: 1,
      },
    );
    const res = await download('/timelines/2/comments.xlsx?step=2');
    expect(res.status).toBe(200);
    const rows = await sheetOf(res.body as Buffer);
    expect(rows.map((r) => [r[0], r[13] ?? ''])).toEqual([
      ['Result code', 'Comment'],
      [103, 'Comentario del Lead'],
    ]);
  });

  it.each([
    ['an Assessor', 'sub-assessor'],
    ['a Lead assessor', 'sub-lead'],
  ])('%s gets 403 AUTH_PERMISSION_DENIED', async (_who, sub) => {
    const res = await a.send('get', '/timelines/1/comments.xlsx', {
      token: bearer(sub),
    });
    expectError(res, 403, 'AUTH_PERMISSION_DENIED');
  });

  it('401 without a token', async () => {
    const res = await a.send('get', '/timelines/1/comments.xlsx', {
      token: null,
    });
    expectError(res, 401, 'AUTH_TOKEN_INVALID');
  });

  it('404 TIMELINES_NOT_FOUND for a timeline that does not exist', async () => {
    const res = await a.send('get', '/timelines/999/comments.xlsx', {
      token: bearer('sub-admin'),
    });
    expectError(res, 404, 'TIMELINES_NOT_FOUND');
  });

  it.each(['status=foo', 'step=6', 'includeDeleted=yes', 'sort=code'])(
    '400 VALIDATION_FAILED for %s',
    async (query) => {
      const res = await a.send('get', `/timelines/1/comments.xlsx?${query}`, {
        token: bearer('sub-admin'),
      });
      expectError(res, 400, 'VALIDATION_FAILED');
    },
  );

  it('503 before any byte when the Reporting catalog cannot be read', async () => {
    a.catalogSource.down = true;
    const res = await a.send('get', '/timelines/1/comments.xlsx', {
      token: bearer('sub-admin'),
    });
    expectError(res, 503, 'SERVICE_UNAVAILABLE');
  });
});
