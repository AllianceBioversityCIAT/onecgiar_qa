// @akili-spec changes/move-ahead-early-step-two
import type request from 'supertest';
import type { TimelineResult } from '../src/database/drizzle/schema/timeline-results.js';
import type {
  FeedListItem,
  FeedListQuery,
  FeedPage,
} from '../src/ingestion/results-feed.port.js';
import { bearer, buildAssessmentApp } from './support/assessment-app.js';
import {
  ASSESSED,
  addMembership,
  resultPath,
  seedTimeline,
} from './support/assessment-seed.js';
import {
  buildIngestionApp,
  NOW,
  type IngestionApp,
} from './support/ingestion-app.js';
import { IN_STEP_1, spSteps } from './support/sp-seed.js';

// MAS-R-6 over the real app: the chain of a moved cell to step 3 while the
// timeline is still in step 1 by date. The stamps come from a REAL move (the
// assessment app's `POST /timelines/:id/step-two-moves`, after the assessors
// validated and gave Finish); the two in-memory worlds are separate, so the
// stamp of each moved membership is carried over to the loads world, where
// Reporting's acknowledgement (`ended_at`, `returned`) is planted by hand.
// The ingestion clock stands at 2026-11-10 09:00 Rome, step 1 of timeline 11
// (step 2 opens 23 Nov, step 3 on 7 Dec).

const TYPE = 'policy_change';
const ACKED_AT = new Date('2026-11-06T10:00:00.000Z');
const AFTER_RETURN = '2026-11-09T00:00:00.000Z';
const STEP_3 = new Date('2026-12-08T08:00:00.000Z');

const PROGRAMS = {
  2: { clarisaId: 2, code: 'SP02' },
  3: { clarisaId: 3, code: 'SP03' },
} as const;
const SP03 = { programId: 3, resultTypeKey: TYPE };
const SP02 = { programId: 2, resultTypeKey: TYPE };

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

/** The stamps a real move writes: both results of SP1 finished and moved. */
async function realMoveStamps() {
  const a = await buildAssessmentApp(IN_STEP_1);
  try {
    seedTimeline(a, []);
    a.world.timelines[0]!.steps = spSteps();
    addMembership(a, { id: 1, resultCode: 5001 });
    addMembership(a, { id: 2, resultCode: 5002 });
    a.world.users.push({ id: a.users.admin.id, nickname: 'Ada' });
    for (const code of [5001, 5002]) {
      await a
        .send('put', resultPath('/validations', code), {
          token: bearer('sub-policy'),
          body: { validated: true, fieldKeys: ASSESSED },
        })
        .expect(200);
      await a
        .send('post', resultPath('/finish', code), {
          token: bearer('sub-policy'),
        })
        .expect(200);
    }
    const res = await a.send('post', '/timelines/1/step-two-moves', {
      token: bearer('sub-admin'),
      key: 'move-1',
      body: { earlyCells: [{ programId: 1, resultTypeKey: TYPE }] },
    });
    expect(res.status).toBe(200);
    return a.world.memberships.map((m) => ({
      resultCode: m.resultCode,
      movedToStepTwoAt: m.movedToStepTwoAt ?? null,
      stepTwoMoveId: m.stepTwoMoveId ?? null,
    }));
  } finally {
    await a.app.close();
  }
}

describe('the chain to step 3 over HTTP (MAS-R-6, e2e)', () => {
  let w: IngestionApp;
  const held: Array<() => void> = [];

  const addRow = (resultCode: number, over: Partial<TimelineResult>) => {
    w.loadsWorld.results.push({
      id: w.loadsWorld.nextResultId(),
      cycleId: 1,
      timelineId: 11,
      loadId: 40,
      resultCode,
      resultId: resultCode + 4000,
      phaseYear: 2026,
      programClarisaId: 3,
      resultTypeKey: TYPE,
      status: 'pending',
      kpGroup: null,
      awaitsStep: null,
      movedToStepTwoAt: null,
      stepTwoMoveId: null,
      snapshotSk: 'SNAP#',
      snapshotHash: 'b'.repeat(64),
      catalogVersion: '1.29',
      createdAt: new Date('2026-11-03T09:00:00.000Z'),
      endedAt: ACKED_AT,
      endReason: 'returned',
      activeKey: null,
      entryRound: 1,
      previousMembershipId: null,
      changedFields: null,
      title: null,
      reportingState: null,
      reportingCheckedAt: null,
      roundOneUnfinishedAt: null,
      roundOneUnreviewedKeys: null,
      movedEarlyAt: null,
      isReplicated: null,
      ...over,
    });
  };

  const item = (resultCode: number, program: 2 | 3): FeedListItem => ({
    resultId: resultCode + 4000,
    resultCode,
    program: PROGRAMS[program],
    resultTypeKey: TYPE,
    submittedAt: AFTER_RETURN,
  });

  /** The start's own readiness read answers; the runner's second read waits, so these tests judge the start only. */
  const scriptList = (items: FeedListItem[]) => {
    const answer = (q: FeedListQuery): FeedPage => ({
      phase: q.phaseYear,
      page: q.page ?? 1,
      pageSize: q.pageSize ?? 200,
      total: items.length,
      breakdown: { byProgram: [], byResultType: [] },
      items,
    });
    let reads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    held.push(release);
    w.feed.list = (q) =>
      ++reads === 2 ? gate.then(() => answer(q)) : Promise.resolve(answer(q));
  };

  beforeEach(async () => {
    const stamps = await realMoveStamps();
    expect(stamps.every((s) => s.movedToStepTwoAt !== null)).toBe(true);
    w = await buildIngestionApp();
    expect(w.clock.now().getTime()).toBe(NOW.getTime());
    // SP03: the two results the real move stamped, back and resubmitted.
    for (const stamp of stamps) {
      addRow(stamp.resultCode, {
        movedToStepTwoAt: stamp.movedToStepTwoAt,
        stepTwoMoveId: stamp.stepTwoMoveId,
      });
    }
    // SP02: never moved. One result back (closed by the step-1 close, no stamp) and one still open.
    addRow(2001, { programClarisaId: 2 });
    addRow(2002, {
      programClarisaId: 2,
      endedAt: null,
      endReason: null,
      activeKey: '1#2002',
    });
    scriptList([item(5001, 3), item(5002, 3), item(2001, 2)]);
  });

  afterEach(async () => {
    for (const release of held.splice(0)) release();
    await w.app.close();
  });

  it('KPs chained: the moved cell is accepted in step 1 as round 2 on the Lead step, although another cell has an open round-1 result', async () => {
    const res = await w.send('post', '/timelines/11/loads', {
      key: 'chain-1',
      body: { earlyCells: [SP03] },
    });

    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ id: 1, status: 'running' });
    expect(w.loadsWorld.loads[0]).toMatchObject({
      round: 2,
      stepPosition: 3,
      earlyCells: [SP03],
    });
  });

  it('the readiness GET reads inStepTwo on the moved cell only, and is available', async () => {
    const res = await w.send('get', '/timelines/11/loads/early-readiness');

    expect(res.status).toBe(200);
    expect(res.body.data.available).toBe(true);
    const cells = res.body.data.cells as Array<Record<string, unknown>>;
    expect(cells.find((c) => c.programId === 3)).toMatchObject({
      ready: true,
      resubmitted: 2,
      inStepTwo: true,
    });
    expect(cells.find((c) => c.programId === 2)).not.toHaveProperty(
      'inStepTwo',
    );
  });

  it('No jump: a cell never moved is refused with EARLY_STEP_NOT_PROGRAMS and nothing is written', async () => {
    const res = await w.send('post', '/timelines/11/loads', {
      key: 'chain-2',
      body: { earlyCells: [SP02] },
    });

    expectError(res, 409, 'EARLY_STEP_NOT_PROGRAMS');
    expect(w.loadsWorld.loads).toHaveLength(0);
    expect(w.world.auditEvents).toHaveLength(0);
  });

  it('Step 3 in force (round-two-move-existing-only): the gate is open, but round-1 results still open refuse the move like a normal load (LOAD_ROUND_ONE_OPEN), with no inStepTwo', async () => {
    w.clock.advance(STEP_3.getTime() - NOW.getTime());

    const start = await w.send('post', '/timelines/11/loads', {
      key: 'chain-3',
      body: { earlyCells: [SP03] },
    });
    const readiness = await w.send(
      'get',
      '/timelines/11/loads/early-readiness',
    );

    expectError(start, 409, 'LOAD_ROUND_ONE_OPEN');
    expect(w.loadsWorld.loads).toHaveLength(0);
    expect(w.world.auditEvents).toHaveLength(0);
    expect(readiness.status).toBe(200);
    expect(readiness.body.data).toMatchObject({
      available: false,
      reason: 'ROUND_ONE_OPEN',
    });
    for (const cell of readiness.body.data.cells) {
      expect(cell).not.toHaveProperty('inStepTwo');
    }
  });
});
