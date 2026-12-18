// @akili-spec changes/move-ahead-early
import { createHash } from 'node:crypto';
import request from 'supertest';
import type { TimelineResult } from '../src/database/drizzle/schema/timeline-results.js';
import { canonicalJson } from '../src/ingestion/load-rules.js';
import type {
  FeedListItem,
  FeedListQuery,
  FeedPage,
} from '../src/ingestion/results-feed.port.js';
import {
  buildIngestionApp,
  NOW,
  type IngestionApp,
} from './support/ingestion-app.js';

// MAE-R-2 over the real app: the pipe (shape, 400), the idempotency
// interceptor (same key twice), the filter (`error.cells`) and the service.
// The clock is 2026-11-25 09:00 Rome, step 2 (programs) of timeline 11.

const STEP_2 = new Date('2026-11-25T08:00:00.000Z');
const RETURNED_AT = new Date('2026-11-24T10:00:00.000Z');
const AFTER_RETURN = '2026-11-25T01:00:00.000Z';
const BEFORE_RETURN = '2026-11-23T00:00:00.000Z';

const PROGRAMS = {
  2: { clarisaId: 2, code: 'SP02' },
  3: { clarisaId: 3, code: 'SP03' },
} as const;

const SP03 = { programId: 3, resultTypeKey: 'policy_change' };
const SP02 = { programId: 2, resultTypeKey: 'policy_change' };

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

describe('POST /timelines/:id/loads with earlyCells (e2e)', () => {
  let w: IngestionApp;
  const held: Array<() => void> = [];

  beforeEach(async () => {
    w = await buildIngestionApp();
    w.clock.advance(STEP_2.getTime() - NOW.getTime());
    // SP03: 2 back and ready. SP02: 1 back and 1 not submitted again.
    addReturned(3001, 3);
    addReturned(3002, 3);
    addReturned(2001, 2);
    addReturned(2002, 2);
    scriptList([
      item(3001, 3, AFTER_RETURN),
      item(3002, 3, AFTER_RETURN),
      item(2001, 2, AFTER_RETURN),
      item(2002, 2, BEFORE_RETURN),
    ]);
  });

  afterEach(async () => {
    for (const release of held.splice(0)) release();
    await w.app.close();
  });

  const addReturned = (resultCode: number, programClarisaId: 2 | 3) => {
    const row: TimelineResult = {
      id: w.loadsWorld.nextResultId(),
      cycleId: 1,
      timelineId: 11,
      loadId: 40,
      resultCode,
      resultId: resultCode + 4000,
      phaseYear: 2026,
      programClarisaId,
      resultTypeKey: 'policy_change',
      status: 'pending',
      kpGroup: null,
      awaitsStep: null,
      movedToStepTwoAt: null,
      stepTwoMoveId: null,
      snapshotSk: 'SNAP#',
      snapshotHash: 'b'.repeat(64),
      catalogVersion: '1.29',
      createdAt: new Date('2026-11-03T09:00:00.000Z'),
      endedAt: RETURNED_AT,
      endReason: 'returned',
      activeKey: null,
      entryRound: 1,
      previousMembershipId: null,
      changedFields: null,
    };
    w.loadsWorld.results.push(row);
  };

  const item = (
    resultCode: number,
    program: 2 | 3,
    submittedAt: string,
  ): FeedListItem => ({
    resultId: resultCode + 4000,
    resultCode,
    program: PROGRAMS[program],
    resultTypeKey: 'policy_change',
    submittedAt,
  });

  let reads = 0;

  /**
   * The first feed read (the start's readiness) answers; the second (the
   * runner's, which T-4 teaches to filter by cells) waits, so these tests only
   * judge the start; any later one (another request's readiness) answers.
   */
  const scriptList = (items: FeedListItem[]) => {
    const answer = (q: FeedListQuery): FeedPage => ({
      phase: q.phaseYear,
      page: q.page ?? 1,
      pageSize: q.pageSize ?? 200,
      total: items.length,
      breakdown: { byProgram: [], byResultType: [] },
      items,
    });
    reads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    held.push(release);
    w.feed.list = (q) =>
      ++reads === 2 ? gate.then(() => answer(q)) : Promise.resolve(answer(q));
  };

  it('Move SAAF and S4I: 202 with the load id, one load recorded as round 2 on the Lead step with its cells', async () => {
    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-1',
      body: { earlyCells: [SP03] },
    });

    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ id: 1, status: 'running' });
    expect(w.loadsWorld.loads).toHaveLength(1);
    expect(w.loadsWorld.loads[0]).toMatchObject({
      round: 2,
      stepPosition: 3,
      earlyCells: [SP03],
    });
  });

  it('Same key twice: the same load id comes back, flagged as replayed, and no second load or audit row exists', async () => {
    const body = { earlyCells: [SP03] };
    const first = await w.send('post', '/timelines/11/loads', {
      key: 'early-same',
      body,
    });
    const reads = w.feed.calls.length;
    const second = await w.send('post', '/timelines/11/loads', {
      key: 'early-same',
      body: { earlyCells: [{ ...SP03 }] },
    });

    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(second.body.data).toEqual(first.body.data);
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(w.loadsWorld.loads).toHaveLength(1);
    expect(
      w.world.auditEvents.filter((e) => e.action === 'load_start'),
    ).toHaveLength(1);
    expect(w.feed.calls).toHaveLength(reads);
  });

  it('Another load is running: the existing LOADS_ALREADY_RUNNING, with nothing more written', async () => {
    await w.send('post', '/timelines/11/loads', {
      key: 'early-a',
      body: { earlyCells: [SP03] },
    });
    // The runner has taken its (held) read: the next read is the request's own.
    while (reads < 2) await new Promise((resolve) => setTimeout(resolve, 5));
    const audits = w.world.auditEvents.length;

    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-b',
      body: { earlyCells: [SP03] },
    });

    expectError(res, 409, 'LOADS_ALREADY_RUNNING');
    expect(w.loadsWorld.loads).toHaveLength(1);
    expect(w.world.auditEvents).toHaveLength(audits);
  });

  it('A chosen cell is not ready: 409 EARLY_CELLS_NOT_READY with error.cells, and nothing is written', async () => {
    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-nr',
      body: { earlyCells: [SP03, SP02] },
    });

    expectError(res, 409, 'EARLY_CELLS_NOT_READY');
    expect(res.body.error.cells).toEqual([SP02]);
    expect(w.loadsWorld.loads).toHaveLength(0);
    expect(w.world.auditEvents).toHaveLength(0);
  });

  it('round-two-move-existing-only: in step 3 the existing-only move starts (202) as a round-2 load with its cells', async () => {
    w.clock.advance(13 * 24 * 60 * 60 * 1000);
    // RCC-R-1: in the Lead window the SP03 results need a live core comment.
    w.loadsWorld.coreCommentedCodes.add(3001);
    w.loadsWorld.coreCommentedCodes.add(3002);

    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-wm',
      body: { earlyCells: [SP03] },
    });

    expect(res.status).toBe(202);
    expect(w.loadsWorld.loads).toHaveLength(1);
    expect(w.loadsWorld.loads[0]).toMatchObject({
      round: 2,
      earlyCells: [SP03],
    });
  });

  it.each([
    ['an empty list', { earlyCells: [] }, 'earlyCells'],
    [
      'a malformed program id',
      { earlyCells: [{ programId: 'x', resultTypeKey: 'kp' }] },
      'earlyCells[0].programId',
    ],
    ['a duplicated cell', { earlyCells: [SP03, SP03] }, 'earlyCells'],
  ])(
    'Bad request: %s is 400 VALIDATION_FAILED naming the field, nothing is written',
    async (_name, body, field) => {
      const res = await w.send('post', '/timelines/11/loads', {
        key: 'early-bad',
        body,
      });

      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields[0].field).toBe(field);
      expect(w.loadsWorld.loads).toHaveLength(0);
      expect(w.world.auditEvents).toHaveLength(0);
    },
  );

  it('Bad request: more than 200 cells is 400 naming earlyCells', async () => {
    const earlyCells = Array.from({ length: 201 }, (_, n) => ({
      programId: n + 1,
      resultTypeKey: 'kp',
    }));

    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-many',
      body: { earlyCells },
    });

    expectError(res, 400, 'VALIDATION_FAILED');
    expect(res.body.error.fields[0].field).toBe('earlyCells');
    expect(w.loadsWorld.loads).toHaveLength(0);
  });

  it('Bad request: no Idempotency-Key is 400 naming the header, nothing is written', async () => {
    const res = await w.send('post', '/timelines/11/loads', {
      key: null,
      body: { earlyCells: [SP03] },
    });

    expectError(res, 400, 'VALIDATION_FAILED');
    expect(res.body.error.fields[0].field).toBe('Idempotency-Key');
    expect(w.loadsWorld.loads).toHaveLength(0);
  });

  it('a well-formed cell outside the timeline scope is 409 EARLY_CELLS_NOT_READY (data, not shape)', async () => {
    const outside = { programId: 99, resultTypeKey: 'policy_change' };

    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-out',
      body: { earlyCells: [outside] },
    });

    expectError(res, 409, 'EARLY_CELLS_NOT_READY');
    expect(res.body.error.cells).toEqual([outside]);
    expect(w.loadsWorld.loads).toHaveLength(0);
  });

  // @akili-spec changes/result-origin-new-updated (ROU-R-2)
  it('ROU-R-2: an early move stores the flag of each item on the round-2 rows it creates: true and false', async () => {
    scriptList([
      { ...item(3001, 3, AFTER_RETURN), isReplicated: true },
      { ...item(3002, 3, AFTER_RETURN), isReplicated: false },
      item(2001, 2, AFTER_RETURN),
      item(2002, 2, BEFORE_RETURN),
    ]);
    w.feed.script('intake', (q) => ({
      phaseYear: q.phaseYear,
      taken: q.resultIds.map((id) => ({
        resultId: id,
        resultCode: id - 4000,
        changed: true,
      })),
      notTaken: [],
    }));
    w.feed.script('release', (q) => ({
      phaseYear: q.phaseYear,
      released: [],
      notReleased: [],
    }));
    w.feed.script('details', (q) => ({
      phase: q.phaseYear,
      catalogVersion: '1.29',
      notEligible: [],
      results: q.resultIds.map((id) => ({
        resultId: id,
        resultCode: id - 4000,
        resultTypeKey: 'policy_change',
        values: { title: `Result title ${id}` },
      })),
    }));

    // The earlier memberships carry the hash of the values the details return, so
    // the run compares hashes and never reads an earlier snapshot (changedFields []).
    for (const row of w.loadsWorld.results) {
      row.snapshotHash = createHash('sha256')
        .update(canonicalJson({ title: `Result title ${row.resultId}` }))
        .digest('hex');
    }
    const res = await w.send('post', '/timelines/11/loads', {
      key: 'early-flag',
      body: { earlyCells: [SP03] },
    });
    for (const release of held.splice(0)) release();
    await w.settled(11);

    expect(res.status).toBe(202);
    expect(
      w.loadsWorld.results
        .filter((r) => r.movedEarlyAt)
        .map((r) => [r.resultCode, r.isReplicated]),
    ).toEqual([
      [3001, true],
      [3002, false],
    ]);
  });

  // @akili-spec changes/round-two-core-comments-only (RCC-R-1, RCC-R-2; proves the wiring, not the SQL: P-12)
  it('RCC-R-1: in step 3 one core-commented and one non-core returned result are both back, the readiness counts only the core one, and the start moves only it', async () => {
    w.clock.advance(13 * 24 * 60 * 60 * 1000);
    w.loadsWorld.coreCommentedCodes.add(3001);
    scriptList([
      item(3001, 3, AFTER_RETURN),
      item(3002, 3, AFTER_RETURN),
      item(2001, 2, AFTER_RETURN),
      item(2002, 2, BEFORE_RETURN),
    ]);
    // The first read is the readiness GET's own.
    const readiness = await w.send(
      'get',
      '/timelines/11/loads/early-readiness',
    );
    expect(readiness.status).toBe(200);
    expect(readiness.body.data.cells).toEqual([
      expect.objectContaining({
        programId: 3,
        resubmitted: 1,
        waiting: 0,
        backCodes: [3001],
        waitingCodes: [],
        ready: true,
      }),
    ]);
    expect(readiness.body.data.totals).toEqual({
      resubmitted: 1,
      carried: 0,
      waiting: 0,
      moved: 0,
    });
    // Re-arm the held read: the start's own read answers, the runner's waits.
    scriptList([
      item(3001, 3, AFTER_RETURN),
      item(3002, 3, AFTER_RETURN),
      item(2001, 2, AFTER_RETURN),
      item(2002, 2, BEFORE_RETURN),
    ]);
    w.feed.script('intake', (q) => ({
      phaseYear: q.phaseYear,
      taken: q.resultIds.map((id) => ({
        resultId: id,
        resultCode: id - 4000,
        changed: true,
      })),
      notTaken: [],
    }));
    w.feed.script('release', (q) => ({
      phaseYear: q.phaseYear,
      released: [],
      notReleased: [],
    }));
    w.feed.script('details', (q) => ({
      phase: q.phaseYear,
      catalogVersion: '1.29',
      notEligible: [],
      results: q.resultIds.map((id) => ({
        resultId: id,
        resultCode: id - 4000,
        resultTypeKey: 'policy_change',
        values: { title: `Result title ${id}` },
      })),
    }));
    for (const row of w.loadsWorld.results) {
      row.snapshotHash = createHash('sha256')
        .update(canonicalJson({ title: `Result title ${row.resultId}` }))
        .digest('hex');
    }

    const res = await w.send('post', '/timelines/11/loads', {
      key: 'rcc-start',
      body: { earlyCells: [SP03] },
    });
    for (const release of held.splice(0)) release();
    await w.settled(11);

    expect(res.status).toBe(202);
    expect(
      w.loadsWorld.results
        .filter((r) => r.entryRound === 2)
        .map((r) => r.resultCode),
    ).toEqual([3001]);
  });

  it("body {} still starts today's load: round 1, the step in force, no early cells", async () => {
    w.feed.list = (q) =>
      Promise.resolve({
        phase: q.phaseYear,
        page: q.page ?? 1,
        pageSize: q.pageSize ?? 200,
        total: 0,
        breakdown: { byProgram: [], byResultType: [] },
        items: [],
      });

    const res = await w.send('post', '/timelines/11/loads', { key: 'plain-1' });

    expect(res.status).toBe(202);
    expect(w.loadsWorld.loads[0]).toMatchObject({
      round: 1,
      stepPosition: 2,
      earlyCells: null,
    });
  });
});
