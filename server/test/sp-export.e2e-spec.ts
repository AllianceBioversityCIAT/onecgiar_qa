// SVF-R-7/9/10: GET /sp/timelines/:timelineId/comments.xlsx over real HTTP.
// The file is opened with exceljs, as a spreadsheet would.
import ExcelJS from 'exceljs';
import type request from 'supertest';
import { SP_EXPORT_HEADER } from '../src/assessment/sp-view/sp-export.rows.js';
import { SP_VIEW_STORE } from '../src/assessment/sp-view/sp-view.store.js';
import {
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { IN_STEP_2, PLANTED, seedSpWorld } from './support/sp-seed.js';

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function binary(
  res: request.Response,
  callback: (error: Error | null, body: Buffer) => void,
) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

describe('SP comments xlsx (e2e)', () => {
  let a: AssessmentApp;
  let token: string;
  const path = '/sp/timelines/1/comments.xlsx';
  const get = (p: string, as: string | null = token) =>
    a.spSend('get', p, as).buffer(true).parse(binary);

  beforeEach(async () => {
    a = await buildAssessmentApp(IN_STEP_2, {
      nicknames: { policy: PLANTED.nickname, policy2: PLANTED.nickname2 },
      names: { policy: { first: PLANTED.first, last: PLANTED.last } },
    });
    await seedSpWorld(a);
    token = await a.spLogin();
  });

  afterEach(async () => {
    await a.app.close();
  });

  it('downloads a valid xlsx: 14 columns, a comment row, no assessor, no email', async () => {
    const res = await get(path);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX);
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="sp-qa-comments-[A-Za-z0-9-]+-timeline-1-\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body as Buffer);
    const rows: unknown[][] = [];
    book.getWorksheet('Comments')!.eachRow((row) => {
      rows.push((row.values as unknown[]).slice(1));
    });
    expect(rows[0]).toEqual([...SP_EXPORT_HEADER]);
    expect(rows.length).toBeGreaterThan(1);
    const text = JSON.stringify(rows);
    expect(text).toContain('Please add the evidence link');
    for (const absent of [
      PLANTED.nickname,
      PLANTED.nickname2,
      PLANTED.first,
      PLANTED.last,
      'sp-user@example.org',
      'Withdrawn text never shown',
    ]) {
      expect(text, absent).not.toContain(absent);
    }
  });

  it('keeps the JSON envelope for another program, an admin without programId and a bad filter', async () => {
    const foreign = await get('/sp/timelines/2/comments.xlsx').expect(404);
    expect(foreign.headers['content-type']).toMatch(/application\/json/);
    expect(JSON.parse(String(foreign.body)).error.code).toBe('SP_NOT_FOUND');
    const other = await get(`${path}?programId=2`).expect(404);
    expect(other.headers['content-type']).toMatch(/application\/json/);
    expect(JSON.parse(String(other.body)).error.code).toBe('SP_NOT_FOUND');
    const admin = await a.spLogin({
      programCode: null,
      isReportingAdmin: true,
    });
    await get(path, admin).expect(400);
    await get(`${path}?programId=999`, admin).expect(404);
    await get(`${path}?submittedBy=1`).expect(400);
  });

  it('cuts the connection when the rows fail after the file started', async () => {
    const store = a.app.get(SP_VIEW_STORE);
    store.findExportComments = () => Promise.reject(new Error('boom'));
    await expect(get(path)).rejects.toThrow();
  });
});
