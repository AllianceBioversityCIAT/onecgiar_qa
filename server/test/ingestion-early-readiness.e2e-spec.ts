// @akili-spec changes/move-ahead-early
import request from 'supertest';
import type { TimelineResult } from '../src/database/drizzle/schema/timeline-results.js';
import type {
  FeedListItem,
  FeedListQuery,
  FeedPage,
} from '../src/ingestion/results-feed.port.js';
import { GRANTABLE_ROLES } from '../src/users/permissions.js';
import {
  bearer,
  buildIngestionApp,
  NOW,
  type IngestionApp,
} from './support/ingestion-app.js';

// MAE-R-1 over the real app: the guards, the pipe, the filter, the service and
// the in-memory stores are the app's; the feed is the fake of the world. The
// clock is moved to 2026-11-25 09:00 Rome, step 2 (programs) of timeline 11.

const NON_ADMINS = [
  'ASSESSOR',
  'LEAD_ASSESSOR',
  'TPB',
  'PPU',
  'GUEST',
  'MULTI_GRANT',
] as const;

const STEP_2 = new Date('2026-11-25T08:00:00.000Z');
const RETURNED_AT = new Date('2026-11-24T10:00:00.000Z');
const AFTER_RETURN = '2026-11-25T01:00:00.000Z';
const BEFORE_RETURN = '2026-11-23T00:00:00.000Z';

const PROGRAMS = {
  2: { clarisaId: 2, code: 'SP02' },
  3: { clarisaId: 3, code: 'SP03' },
} as const;

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

describe('GET /timelines/:id/loads/early-readiness (e2e)', () => {
  let w: IngestionApp;

  beforeEach(async () => {
    w = await buildIngestionApp();
    w.clock.advance(STEP_2.getTime() - NOW.getTime());
  });

  afterEach(async () => {
    await w.app.close();
  });

  /** A round-1 membership of timeline 11 the program returned. */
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

  const listing = (...items: Array<[number, 2 | 3, string]>): FeedListItem[] =>
    items.map(([resultCode, program, submittedAt]) => ({
      resultId: resultCode + 4000,
      resultCode,
      program: PROGRAMS[program],
      resultTypeKey: 'policy_change',
      submittedAt,
    }));

  const scriptList = (items: FeedListItem[]) =>
    w.feed.script('list', (q: FeedListQuery): FeedPage => ({
      phase: q.phaseYear,
      page: q.page ?? 1,
      pageSize: q.pageSize ?? 200,
      total: items.length,
      breakdown: { byProgram: [], byResultType: [] },
      items,
    }));

  it('has a 403 row for every grantable role (a new role without one fails here)', () => {
    const covered = new Set<string>(['ADMIN', ...NON_ADMINS]);
    for (const { code } of GRANTABLE_ROLES) {
      expect(covered.has(code), `no 403 row for ${code}`).toBe(true);
    }
  });

  it('December testing batch: the admin reads the matrix, the literal route wins over :loadId, and the answer is the envelope', async () => {
    // SP03: 2 back. SP02: 1 back and 1 not submitted again.
    addReturned(3001, 3);
    addReturned(3002, 3);
    addReturned(2001, 2);
    addReturned(2002, 2);
    scriptList(
      listing(
        [3001, 3, AFTER_RETURN],
        [3002, 3, AFTER_RETURN],
        [2001, 2, AFTER_RETURN],
        [2002, 2, BEFORE_RETURN],
      ),
    );

    const res = await w.send('get', '/timelines/11/loads/early-readiness');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      meta: { requestId: res.headers['x-request-id'] },
    });
    expect(res.body.data).toEqual({
      available: true,
      target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
      cells: [
        {
          programId: 2,
          programCode: 'SP02',
          resultTypeKey: 'policy_change',
          resubmitted: 1,
          carried: 0,
          waiting: 1,
          moved: 0,
          backCodes: [2001],
          waitingCodes: [2002],
          ready: false,
        },
        {
          programId: 3,
          programCode: 'SP03',
          resultTypeKey: 'policy_change',
          resubmitted: 2,
          carried: 0,
          waiting: 0,
          moved: 0,
          backCodes: [3001, 3002],
          waitingCodes: [],
          ready: true,
        },
      ],
      totals: { resubmitted: 3, carried: 0, waiting: 1, moved: 0 },
    });
    expect(w.feed.callsOf('list')).toHaveLength(1);
  });

  it('not in step 2: 200 with the reason and the matrix, never an error', async () => {
    w.clock.advance(-15 * 24 * 60 * 60 * 1000);
    addReturned(3001, 3);
    scriptList(listing([3001, 3, AFTER_RETURN]));

    const res = await w.send('get', '/timelines/11/loads/early-readiness');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      available: false,
      reason: 'STEP_NOT_PROGRAMS',
      cells: [{ programId: 3, resubmitted: 1, ready: true }],
    });
  });

  it('a timeline that does not exist is 404 TIMELINES_NOT_FOUND', async () => {
    expectError(
      await w.send('get', '/timelines/999/loads/early-readiness'),
      404,
      'TIMELINES_NOT_FOUND',
    );
    expect(w.feed.calls).toEqual([]);
  });

  it('401 without a token and with one that is not valid, before anything else', async () => {
    for (const token of [null, 'Bearer not-a-token']) {
      expectError(
        await w.send('get', '/timelines/11/loads/early-readiness', { token }),
        401,
        'AUTH_TOKEN_INVALID',
      );
    }
    expect(w.feed.calls).toEqual([]);
  });

  // The real permission guard answers; nothing in this app is mocked out of it.
  for (const role of NON_ADMINS) {
    it(`${role}: 403 AUTH_PERMISSION_DENIED, Reporting is never called and nothing is read`, async () => {
      addReturned(3001, 3);
      scriptList(listing([3001, 3, AFTER_RETURN]));
      const reads = w.loadsWorld.store.membershipReads;

      const res = await w.send('get', '/timelines/11/loads/early-readiness', {
        token: bearer(`sub-${role.toLowerCase()}`),
      });

      expectError(res, 403, 'AUTH_PERMISSION_DENIED');
      expect(w.feed.calls).toEqual([]);
      expect(w.loadsWorld.store.membershipReads).toBe(reads);
    });
  }
});
