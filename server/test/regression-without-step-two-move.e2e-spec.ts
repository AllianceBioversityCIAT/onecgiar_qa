// @akili-spec changes/move-ahead-early-step-two (MAS-R-8, MAS-NFR-1; design 2, 6.4, DD-8)
import type request from 'supertest';
import type { TimelineResult } from '../src/database/drizzle/schema/timeline-results.js';
import type {
  FeedListItem,
  FeedListQuery,
  FeedPage,
} from '../src/ingestion/results-feed.port.js';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';
import { resultPath } from './support/assessment-seed.js';
import {
  buildIngestionApp,
  NOW,
  type IngestionApp,
} from './support/ingestion-app.js';
import {
  AFTER_STEP_2,
  IN_STEP_1,
  IN_STEP_2,
  seedSpWorld,
  type SpWorld,
} from './support/sp-seed.js';

// MAS-R-8 over real HTTP: in a timeline where NO result is ever moved to step
// 2 (no POST step-two-moves, no stamp), every response carries exactly the key
// set it had before this spec. The key sets are written by hand from the
// response models of origin/staging at 35ac639d (`git show`), pinned with
// `Object.keys(...).sort()` / `toEqual`, never `toMatchObject`, so a key that
// appears (a `movedToStepTwo: null`, an `inStepTwo: false`) turns them red.

const sorted = (value: object) => Object.keys(value).sort();
const policy = () => bearer('sub-policy');

describe('SP and QA-stage responses without a move keep their exact key sets (e2e)', () => {
  let a: AssessmentApp;
  let w: SpWorld;
  let token: string;

  const build = async (at: Date) => {
    a = await buildAssessmentApp(at);
    w = await seedSpWorld(a);
    token = await a.spLogin();
  };

  afterEach(async () => {
    await a.app.close();
  });

  // The three clocks of the program side: step 2 upcoming, in progress, closed.
  describe.each([
    ['step 2 upcoming', IN_STEP_1],
    ['step 2 in progress', IN_STEP_2],
    ['step 2 closed', AFTER_STEP_2],
  ] as const)('%s', (_label, at) => {
    beforeEach(() => build(at));

    it('SP listing: the data, a row, the options and the step carry exactly the pre-change keys', async () => {
      const res = await a.spSend('get', '/sp/timelines/1/results', token);
      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(sorted(data)).toEqual(['options', 'rows', 'step']);
      expect(data.rows.length).toBeGreaterThan(0);
      for (const row of data.rows) {
        expect(sorted(row)).toEqual([
          'answered',
          'comments',
          'resultCode',
          'resultType',
          'status',
          'title',
          'updated',
        ]);
      }
      expect(sorted(data.options)).toEqual(['resultTypes', 'statuses']);
      expect(sorted(data.step)).toEqual([
        'closesAt',
        'name',
        'opensAt',
        'position',
        'state',
      ]);
    });

    it('SP detail: the top level, header, program, step and counts carry exactly the pre-change keys', async () => {
      const res = await a.spSend(
        'get',
        `/sp/timelines/1/results/${w.codeA}`,
        token,
      );
      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(sorted(data)).toEqual([
        'counts',
        'header',
        'other',
        'readOnlyReason',
        'sections',
        'step',
        'writable',
      ]);
      expect(sorted(data.header)).toEqual([
        'program',
        'reportingUrl',
        'resultCode',
        'resultType',
        'status',
        'timeline',
        'title',
      ]);
      expect(sorted(data.header.program)).toEqual(['code', 'id', 'name']);
      expect(sorted(data.header.timeline)).toEqual(['id', 'name']);
      expect(sorted(data.counts)).toEqual(['answered', 'comments']);
      expect(sorted(data.step)).toEqual([
        'closesAt',
        'name',
        'opensAt',
        'position',
        'state',
      ]);
      expect(Object.hasOwn(data, 'movedToStepTwo')).toBe(false);
    });

    it('the SP detail answer gate is the timeline step alone: writable only while step 2 is in progress', async () => {
      const res = await a.spSend(
        'get',
        `/sp/timelines/1/results/${w.codeA}`,
        token,
      );
      const expected = {
        'step 2 upcoming': { writable: false, readOnlyReason: 'step_not_open' },
        'step 2 in progress': { writable: true, readOnlyReason: null },
        'step 2 closed': { writable: false, readOnlyReason: 'step_closed' },
      }[_label];
      expect({
        writable: res.body.data.writable,
        readOnlyReason: res.body.data.readOnlyReason,
      }).toEqual(expected);
    });

    it('assessor detail: the top level and header carry exactly the pre-change keys, no movedToStepTwo', async () => {
      const res = await a.send('get', resultPath('', w.codeA), {
        token: policy(),
      });
      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(sorted(data)).toEqual([
        'assessment',
        'header',
        'other',
        'previousMembershipId',
        'readAt',
        'readOnlyReason',
        'round',
        'sections',
        'writable',
      ]);
      expect(sorted(data.header)).toEqual([
        'canDeleteComments',
        'program',
        'reportingUrl',
        'resultCode',
        'resultType',
        'reviewerRole',
        'status',
        'step',
        'timeline',
        'title',
      ]);
    });

    it('worklist: a row carries exactly the pre-change keys', async () => {
      const res = await a.send('get', '/timelines/1/worklist', {
        token: policy(),
      });
      expect(res.status).toBe(200);
      expect(res.body.data.rows.length).toBeGreaterThan(0);
      for (const row of res.body.data.rows) {
        expect(sorted(row)).toEqual([
          'answeredBySp',
          'assessedBy',
          'canOpen',
          'comments',
          'isReplicated',
          'kp',
          'leadPending',
          'leadUnsent',
          'membershipId',
          'program',
          'readOnlyReason',
          'resultCode',
          'resultType',
          'round',
          'status',
          'title',
          'updated',
        ]);
      }
    });
  });

  describe('the QA stage of a returned result without a stamp reads from the timeline flag alone', () => {
    // Result A is returned with a comment. Before step 2 starts by date the
    // result reads Assessed (F-034); once it started, Returned to program.
    it.each([
      ['step 2 upcoming', IN_STEP_1, 'assessed'],
      ['step 2 in progress', IN_STEP_2, 'returned_to_program'],
      ['step 2 closed', AFTER_STEP_2, 'returned_to_program'],
    ] as const)(
      '%s -> %s in the worklist and the assessor header',
      async (_l, at, status) => {
        await build(at);
        const list = await a.send('get', '/timelines/1/worklist', {
          token: policy(),
        });
        const row = list.body.data.rows.find(
          (r: { resultCode: number }) => r.resultCode === w.codeA,
        );
        expect(row.status).toBe(status);
        const detail = await a.send('get', resultPath('', w.codeA), {
          token: policy(),
        });
        expect(detail.body.data.header.status).toBe(status);
      },
    );
  });
});

// ---------------------------------------------------------------------------
// Step 3 (early readiness and start) for a timeline with no moved cell.

const STEP_1_AT = new Date('2026-11-10T08:00:00.000Z'); // step 1 of timeline 11
const GAP_AT = new Date('2026-11-21T09:00:00.000Z'); // step 1 closed, step 2 upcoming
const STEP_2_AT = new Date('2026-11-25T08:00:00.000Z');
const AFTER_STEP_2_AT = new Date('2026-12-05T09:00:00.000Z');
const STEP_3_AT = new Date('2026-12-08T08:00:00.000Z');
const RETURNED_AT = new Date('2026-11-09T10:00:00.000Z');
const AFTER_RETURN = '2026-11-10T01:00:00.000Z';

const PROGRAMS = { 3: { clarisaId: 3, code: 'SP03' } } as const;
const SP03 = { programId: 3, resultTypeKey: 'policy_change' };

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

describe('step 3 readiness and start without a moved cell answer as before (e2e)', () => {
  let w: IngestionApp;

  const goTo = (at: Date) => w.clock.advance(at.getTime() - NOW.getTime());

  beforeEach(async () => {
    w = await buildIngestionApp();
    // One returned round-1 result of SP03, never moved to step 2 (no stamp).
    const row: TimelineResult = {
      id: w.loadsWorld.nextResultId(),
      cycleId: 1,
      timelineId: 11,
      loadId: 40,
      resultCode: 3001,
      resultId: 7001,
      phaseYear: 2026,
      programClarisaId: 3,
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
      title: null,
      reportingState: null,
      reportingCheckedAt: null,
      roundOneUnfinishedAt: null,
      roundOneUnreviewedKeys: null,
      movedEarlyAt: null,
      isReplicated: null,
    };
    w.loadsWorld.results.push(row);
    const items: FeedListItem[] = [
      {
        resultId: 7001,
        resultCode: 3001,
        program: PROGRAMS[3],
        resultTypeKey: 'policy_change',
        submittedAt: AFTER_RETURN,
      },
    ];
    w.feed.script('list', (q: FeedListQuery): FeedPage => ({
      phase: q.phaseYear,
      page: q.page ?? 1,
      pageSize: q.pageSize ?? 200,
      total: items.length,
      breakdown: { byProgram: [], byResultType: [] },
      items,
    }));
  });

  afterEach(async () => {
    await w.app.close();
  });

  const CELL = {
    programId: 3,
    programCode: 'SP03',
    resultTypeKey: 'policy_change',
    resubmitted: 1,
    carried: 0,
    waiting: 0,
    moved: 0,
    backCodes: [3001],
    waitingCodes: [],
    ready: true,
  };
  const TOTALS = { resubmitted: 1, carried: 0, waiting: 0, moved: 0 };
  const TARGET = { round: 2, stepPosition: 3, stepName: 'Step 3' };

  it('inside step 2 by date: the exact pre-change answer, the cell has no inStepTwo key', async () => {
    goTo(STEP_2_AT);
    const res = await w.send('get', '/timelines/11/loads/early-readiness');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      available: true,
      target: TARGET,
      cells: [CELL],
      totals: TOTALS,
    });
    expect(sorted(res.body.data.cells[0])).toEqual([
      'backCodes',
      'carried',
      'moved',
      'programCode',
      'programId',
      'ready',
      'resubmitted',
      'resultTypeKey',
      'waiting',
      'waitingCodes',
    ]);
  });

  it.each([
    ['in step 1', STEP_1_AT],
    ['in the gap after step 1', GAP_AT],
    ['after step 2', AFTER_STEP_2_AT],
  ] as const)(
    '%s: available false with STEP_NOT_PROGRAMS, the cell is ready and carries no inStepTwo key',
    async (_label, at) => {
      goTo(at);
      const res = await w.send('get', '/timelines/11/loads/early-readiness');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        available: false,
        reason: 'STEP_NOT_PROGRAMS',
        target: TARGET,
        cells: [CELL],
        totals: TOTALS,
      });
    },
  );

  it.each([
    ['in step 1', STEP_1_AT],
    ['in the gap after step 1', GAP_AT],
    ['after step 2', AFTER_STEP_2_AT],
  ] as const)(
    'a start with a ready cell %s is refused 409 EARLY_STEP_NOT_PROGRAMS and writes nothing',
    async (_label, at) => {
      goTo(at);
      const res = await w.send('post', '/timelines/11/loads', {
        key: 'regression-start',
        body: { earlyCells: [SP03] },
      });
      expectError(res, 409, 'EARLY_STEP_NOT_PROGRAMS');
      expect(w.loadsWorld.loads).toHaveLength(0);
      expect(w.world.auditEvents).toHaveLength(0);
    },
  );

  it('round-two-move-existing-only: in step 3 the readiness is available and a start with the ready cell is 202', async () => {
    goTo(STEP_3_AT);
    // RCC-R-1: the Lead window counts only core-commented returned results.
    w.loadsWorld.coreCommentedCodes.add(3001);
    const readiness = await w.send(
      'get',
      '/timelines/11/loads/early-readiness',
    );
    const start = await w.send('post', '/timelines/11/loads', {
      key: 'regression-start-3',
      body: { earlyCells: [SP03] },
    });

    expect(readiness.body.data).toEqual({
      available: true,
      target: TARGET,
      cells: [CELL],
      totals: TOTALS,
    });
    expect(start.status).toBe(202);
    expect(w.loadsWorld.loads).toHaveLength(1);
  });
});
