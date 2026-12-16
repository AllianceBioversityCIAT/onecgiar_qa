// @akili-spec changes/reopen-step-one
import request from 'supertest';
import {
  STEP_REOPEN_STORE,
  STEP_REOPEN_UNIT_OF_WORK,
} from '../src/assessment/step-reopen.store.js';
import {
  bearer,
  buildAdminConfigApp,
  type AdminConfigApp,
} from './support/admin-config-app.js';
import {
  InMemoryAssessmentWorld,
  type FakeMembership,
} from './support/in-memory-assessment.js';
import {
  InMemoryReopenState,
  InMemoryStepReopenStore,
  InMemoryStepReopenUnitOfWork,
} from './support/in-memory-step-reopen.js';
import { LogSpy } from './support/log-spy.js';

// The step-1 reopen API over the real app (changes/reopen-step-one T-8): the
// three routes, the Admin-only guard (FR-1, NFR-4), the preview (FR-2), the
// 409 refusals (FR-1), the date problems, the exactly-once retry (P-19), the
// summary until the next close (FR-8) and the log without names (NFR-5). The
// guards, the pipe, the filter, the idempotency interceptor and OpenAPI are the
// real ones. The timeline is created over HTTP in the admin-config world (so
// the generic edit is the real one); the reopen reads and writes the in-memory
// assessment world, which mirrors the same timeline: ids and dates are equal.
//
// The timeline: step 1 closes on 6 Nov 23:59 Rome, step 2 opens on 9 Nov.
// "Now" is 8 Nov, 10:00 Rome: step 1 closed, step 2 upcoming.

const NOW = '2026-11-08T09:00:00.000Z';
const NON_ADMINS = [
  'ASSESSOR',
  'LEAD_ASSESSOR',
  'TPB',
  'PPU',
  'GUEST',
  'MULTI_GRANT',
] as const;

const STEP_1 = {
  name: 'QA Platform open for assessors',
  audience: 'assessors',
  opensOn: '2026-11-02',
  closesOn: '2026-11-06',
  round: 1,
  requiresLoad: true,
};
const STEP_2 = {
  name: 'QA open for Science Programs',
  audience: 'programs',
  opensOn: '2026-11-09',
  closesOn: '2026-11-13',
  round: 1,
  requiresLoad: false,
};

const NEW_CLOSE = '2026-11-08T23:59';

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

describe('Step-1 reopen routes (e2e)', () => {
  let w: AdminConfigApp;
  let qa: InMemoryAssessmentWorld;
  let state: InMemoryReopenState;
  let spy: LogSpy;
  let timelineId: number;

  beforeEach(async () => {
    qa = new InMemoryAssessmentWorld();
    state = new InMemoryReopenState();
    w = await buildAdminConfigApp((builder) =>
      builder
        .overrideProvider(STEP_REOPEN_STORE)
        .useValue(new InMemoryStepReopenStore(qa, state))
        .overrideProvider(STEP_REOPEN_UNIT_OF_WORK)
        .useValue(new InMemoryStepReopenUnitOfWork(qa, state)),
    );
    spy = new LogSpy();
    spy.attach();

    const cycle = await w.send('post', '/cycles', { body: { year: 2026 } });
    const cycleId = cycle.body.data.id as number;
    await w.send('post', `/cycles/${cycleId}/activate`).expect(200);
    const created = await w.send('post', `/cycles/${cycleId}/timelines`, {
      body: {
        name: 'July 2026',
        allPrograms: false,
        programIds: [2],
        allResultTypes: false,
        resultTypeKeys: ['INNOVATION_DEV'],
        steps: [STEP_1, STEP_2],
      },
    });
    expect(created.status).toBe(201);
    timelineId = created.body.data.id as number;
    w.world.loads.markLoaded(timelineId);
    w.adminClock.advance(
      new Date(NOW).getTime() - w.adminClock.now().getTime(),
    );

    // The same timeline in the assessment world, with the same dates.
    qa.timelines.push({
      id: timelineId,
      cycleId: 1,
      name: 'July 2026',
      kind: 'official',
      steps: [
        {
          position: 1,
          name: STEP_1.name,
          audience: 'assessors',
          opensAt: '2026-11-02T00:00' as never,
          closesAt: '2026-11-06T23:59' as never,
        },
        {
          position: 2,
          name: STEP_2.name,
          audience: 'programs',
          opensAt: '2026-11-09T00:00' as never,
          closesAt: '2026-11-13T23:59' as never,
        },
      ],
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    spy.detach();
    await w.app.close();
  });

  /** One round-1 membership of the timeline; `assessment` and `release` as the close left them. */
  const seed = (spec: {
    id: number;
    marked?: boolean;
    ended?: 'returned' | 'released_qaed';
    assessment?: 'pending' | 'returned' | 'quality_assessed';
    release?: { outcome: 'qaed' | 'not_qaed'; status: 'pending' | 'sent' };
  }) => {
    const membership: FakeMembership = {
      id: spec.id,
      timelineId,
      resultCode: spec.id,
      resultId: 50_000 + spec.id,
      phaseYear: 2026,
      title: `Result ${spec.id}`,
      programId: 3,
      resultTypeKey: 'policy_change',
      status: 'pending',
      ended: spec.ended !== undefined,
      endReason: spec.ended ?? null,
      reportingState: spec.ended === 'returned' ? 'not_submitted' : null,
      roundOneUnfinishedAt: spec.marked
        ? new Date('2026-11-07T00:00:00Z')
        : null,
      roundOneUnreviewedKeys: spec.marked ? ['f.a'] : null,
    };
    qa.memberships.push(membership);
    if (spec.assessment === undefined) return;
    const pending = spec.assessment === 'pending';
    qa.assessments.push({
      id: 1000 + spec.id,
      membershipId: spec.id,
      stepPosition: 1,
      status: spec.assessment,
      finishedAt: pending ? null : new Date('2026-11-07T00:00:00Z'),
      finishedBy: null,
      endedBySystem: !pending,
      finishedAsAdmin: false,
      fieldConfigVersion: 1,
    });
    if (spec.release !== undefined) {
      qa.releases.push({
        assessmentId: 1000 + spec.id,
        timelineResultId: spec.id,
        resultId: membership.resultId!,
        phaseYear: 2026,
        outcome: spec.release.outcome,
        at: new Date('2026-11-07T00:00:05Z'),
        status: spec.release.status,
      });
    }
  };

  /** 4 go back (2 re-lock, 1 cancelled release, 1 not finished), 1 stays Quality Assessed. */
  const seedTheClose = () => {
    seed({
      id: 1,
      ended: 'returned',
      assessment: 'returned',
      release: { outcome: 'not_qaed', status: 'sent' },
    });
    seed({
      id: 2,
      ended: 'returned',
      assessment: 'returned',
      release: { outcome: 'not_qaed', status: 'sent' },
    });
    seed({
      id: 3,
      assessment: 'returned',
      release: { outcome: 'not_qaed', status: 'pending' },
    });
    seed({ id: 4, marked: true, assessment: 'pending' });
    seed({
      id: 5,
      ended: 'released_qaed',
      assessment: 'quality_assessed',
      release: { outcome: 'qaed', status: 'sent' },
    });
    state.jobs.push({
      timelineId,
      stepPosition: 1,
      job: 'close',
      doneAt: new Date('2026-11-07T00:00:00Z'),
    });
  };
  const COUNTS = {
    back: 4,
    notFinished: 1,
    cancelled: 1,
    relockQueued: 2,
    keptQaed: 1,
    activeElsewhere: 0,
  };

  const preview = (id = timelineId) =>
    w.send('get', `/timelines/${id}/steps/1/reopen-preview`);
  const reopen = (
    body: object,
    options: { key?: string; token?: string | null; id?: number } = {},
  ) =>
    w.send('post', `/timelines/${options.id ?? timelineId}/steps/1/reopen`, {
      body,
      ...(options.key === undefined ? {} : { key: options.key }),
      ...(options.token === undefined ? {} : { token: options.token }),
    });
  const latest = (id = timelineId) =>
    w.send('get', `/timelines/${id}/reopens/latest`);

  const ROUTES = [
    ['preview', 'get', () => `/timelines/${timelineId}/steps/1/reopen-preview`],
    ['reopen', 'post', () => `/timelines/${timelineId}/steps/1/reopen`],
    ['latest', 'get', () => `/timelines/${timelineId}/reopens/latest`],
  ] as const;

  describe('FR-1, NFR-4: Admin only', () => {
    for (const role of NON_ADMINS) {
      it.each(ROUTES)(
        `%s: ${role} gets 403 AUTH_PERMISSION_DENIED and nothing is read or written`,
        async (_name, method, path) => {
          seedTheClose();
          const statements = qa.statements;
          const transactions = qa.transactions;

          const res = await w.send(method, path(), {
            token: bearer(`sub-${role.toLowerCase()}`),
            ...(method === 'post'
              ? { body: { version: 1, closesAt: NEW_CLOSE } }
              : {}),
          });

          expectError(res, 403, 'AUTH_PERMISSION_DENIED');
          expect(qa.statements).toBe(statements);
          expect(qa.transactions).toBe(transactions);
          expect(state.reopens).toEqual([]);
        },
      );
    }

    it.each(ROUTES)(
      '%s: 401 without a token or with one that is not valid',
      async (_name, method, path) => {
        for (const token of [null, 'Bearer not-a-token']) {
          const res = await w.send(method, path(), {
            token,
            ...(method === 'post'
              ? { body: { version: 1, closesAt: NEW_CLOSE } }
              : {}),
          });
          expectError(res, 401, 'AUTH_TOKEN_INVALID');
        }
      },
    );

    it.each(ROUTES)(
      '%s: an unknown timeline is 404 TIMELINES_NOT_FOUND',
      async (_name, method, path) => {
        const res = await w.send(
          method,
          path().replace(`/${timelineId}/`, '/999/'),
          {
            body:
              method === 'post'
                ? { version: 1, closesAt: NEW_CLOSE }
                : undefined,
          },
        );
        expectError(res, 404, 'TIMELINES_NOT_FOUND');
      },
    );
  });

  describe('FR-2: preview', () => {
    it('answers the counts of the close with no lock and no write', async () => {
      seedTheClose();
      const transactions = qa.transactions;
      const writes = [...qa.writeLog];

      const res = await preview();

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        eligible: true,
        counts: COUNTS,
        timelineVersion: 1,
      });
      expect(qa.transactions).toBe(transactions);
      expect(qa.writeLog).toEqual(writes);
      expect(state.reopens).toEqual([]);
    });

    it('a step 1 that is not closed is not eligible, with the reason and zero counts', async () => {
      w.adminClock.advance(-5 * 24 * 3600 * 1000); // 3 Nov: step 1 is open
      const res = await preview();

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        eligible: false,
        reason: 'REOPEN_NOT_CLOSED',
        counts: { back: 0, relockQueued: 0 },
      });
    });
  });

  describe('FR-1, FR-2: reopen', () => {
    it('happy path: 200 with the real counts, the timeline, and one reopen written', async () => {
      seedTheClose();

      const res = await reopen({ version: 1, closesAt: NEW_CLOSE });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        reopenId: 1,
        counts: COUNTS,
        timeline: { id: timelineId },
      });
      expect(state.reopens).toHaveLength(1);
      expect(state.relocks).toHaveLength(2);
      expect(state.jobs.filter((j) => j.job === 'close')).toEqual([]);
    });

    it('REOPEN_NOT_CLOSED: step 1 still open is 409 and nothing is written', async () => {
      seedTheClose();
      w.adminClock.advance(-5 * 24 * 3600 * 1000);

      const res = await reopen({ version: 1, closesAt: '2026-11-08T23:59' });

      expectError(res, 409, 'REOPEN_NOT_CLOSED');
      expect(state.reopens).toEqual([]);
    });

    it('REOPEN_STEP_TWO_STARTED: step 2 has closed is 409, and the generic edit of the closed step stays LOCKED', async () => {
      seedTheClose();
      w.adminClock.advance(6 * 24 * 3600 * 1000); // 14 Nov: step 2 closed on the 13th

      const res = await reopen({ version: 1, closesAt: '2026-11-16T23:59' });
      const edit = await w.send('patch', `/timelines/${timelineId}`, {
        body: { version: 1, steps: [{ position: 1, closesOn: '2026-11-12' }] },
      });

      expectError(res, 409, 'REOPEN_STEP_TWO_STARTED');
      expect(state.reopens).toEqual([]);
      expectError(edit, 400, 'VALIDATION_FAILED');
      expect(edit.body.error.fields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'steps[0].closesOn',
            code: 'LOCKED',
          }),
        ]),
      );
    });

    it('T-12: step 2 in progress with no program response is allowed: 200, and step 2 moves after the new close', async () => {
      seedTheClose();
      w.adminClock.advance(2 * 24 * 3600 * 1000); // 10 Nov: step 2 is open
      expect((await preview()).body.data).toMatchObject({ eligible: true });

      const res = await reopen({
        version: 1,
        closesAt: '2026-11-11T23:59',
        step2OpensAt: '2026-11-12T00:00',
      });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ reopenId: 1, counts: COUNTS });
      expect(state.reopens).toHaveLength(1);
      expect(qa.timelines[0]!.steps[1]!.opensAt).toBe('2026-11-12T00:00');
    });

    it('T-12: step 2 in progress without step2OpensAt is 400 VALIDATION_FAILED on steps[1].opensAt, and nothing is written', async () => {
      seedTheClose();
      w.adminClock.advance(2 * 24 * 3600 * 1000);

      const res = await reopen({ version: 1, closesAt: '2026-11-11T23:59' });

      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields).toEqual([
        expect.objectContaining({
          field: 'steps[1].opensAt',
          code: 'OVERLAPS_PREVIOUS_STEP',
        }),
      ]);
      expect(state.reopens).toEqual([]);
    });

    it('T-12 REOPEN_PROGRAMS_RESPONDED: a program response is 409 on the reopen and the reason of the preview, and nothing is written', async () => {
      seedTheClose();
      w.adminClock.advance(2 * 24 * 3600 * 1000); // step 2 is open
      qa.comments.push({
        assessmentId: 1001,
        authorId: 5,
        state: 'open',
        id: 7001,
        fieldKey: 'f.a',
        body: 'A comment',
        visibleToProgramAt: new Date('2026-11-09T00:00:06Z'),
      });
      qa.spResponses.push({
        id: 3000,
        commentId: 7001,
        kind: 'accept',
        body: null,
        responderName: 'A Program',
        responderEmail: 'program@example.org',
        programId: 3,
        createdAt: new Date('2026-11-09T08:00:00Z'),
      });

      const previewed = await preview();
      const res = await reopen({
        version: 1,
        closesAt: '2026-11-11T23:59',
        step2OpensAt: '2026-11-12T00:00',
      });

      expect(previewed.status).toBe(200);
      expect(previewed.body.data).toMatchObject({
        eligible: false,
        reason: 'REOPEN_PROGRAMS_RESPONDED',
        counts: { back: 0 },
      });
      expectError(res, 409, 'REOPEN_PROGRAMS_RESPONDED');
      expect(res.body.error.message).toBe(
        'A science program has already responded on this timeline, so step 1 cannot be reopened.',
      );
      expect(state.reopens).toEqual([]);
    });

    it('REOPEN_ROUND_TWO_STARTED: a round-2 load is 409 and nothing is written', async () => {
      seedTheClose();
      state.roundTwoLoads.add(timelineId);

      const res = await reopen({ version: 1, closesAt: NEW_CLOSE });

      expectError(res, 409, 'REOPEN_ROUND_TWO_STARTED');
      expect(state.reopens).toEqual([]);
    });

    it('a new close before today is 400 VALIDATION_FAILED with the BEFORE_TODAY field, and nothing is written', async () => {
      seedTheClose();

      const res = await reopen({ version: 1, closesAt: '2026-11-07T10:00' });

      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields).toEqual([
        expect.objectContaining({
          field: 'steps[0].closesAt',
          code: 'BEFORE_TODAY',
        }),
      ]);
      expect(state.reopens).toEqual([]);
    });

    it('a body without the version, or with an unknown key, is 400 VALIDATION_FAILED', async () => {
      for (const body of [
        { closesAt: NEW_CLOSE },
        { version: 1, closesAt: NEW_CLOSE, extra: true },
      ]) {
        expectError(await reopen(body), 400, 'VALIDATION_FAILED');
      }
      expect(state.reopens).toEqual([]);
    });

    it('a version that moved is 409 TIMELINES_VERSION_STALE', async () => {
      seedTheClose();
      state.versions.set(timelineId, 2);

      expectError(
        await reopen({ version: 1, closesAt: NEW_CLOSE }),
        409,
        'TIMELINES_VERSION_STALE',
      );
      expect(state.reopens).toEqual([]);
    });

    it('P-19: the same Idempotency-Key answers the same body and reopens once', async () => {
      seedTheClose();
      const body = { version: 1, closesAt: NEW_CLOSE };

      const first = await reopen(body, { key: 'reopen-key-1' });
      const second = await reopen(body, { key: 'reopen-key-1' });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(second.headers['idempotency-replayed']).toBe('true');
      expect(second.body.data).toEqual(first.body.data);
      expect(state.reopens).toHaveLength(1);
      expect(state.relocks).toHaveLength(2);
      // The mark of the exactly-once fence went in the reopen's transaction.
      expect(qa.marks).toEqual([{ key: 'reopen-key-1', targetId: 1 }]);
    });
  });

  describe('FR-8: latest', () => {
    it('is null when the timeline was never reopened', async () => {
      seedTheClose();

      const res = await latest();

      expect(res.status).toBe(200);
      expect(res.body.data).toBeNull();
    });

    it('answers the counts, the pending re-locks and the ones Reporting refused, ids only', async () => {
      seedTheClose();
      await reopen({ version: 1, closesAt: NEW_CLOSE }).expect(200);
      state.relocks[1]!.status = 'not_taken';
      state.relocks[1]!.reason = 'not_locked';

      const res = await latest();

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        reopenId: 1,
        createdAt: expect.any(String),
        counts: COUNTS,
        settledCounts: null,
        pendingRelocks: 1,
        notRelocked: [{ resultCode: 2, reason: 'not_locked' }],
      });
    });

    it('is null again after step 1 closes once more (a new close marker)', async () => {
      seedTheClose();
      await reopen({ version: 1, closesAt: NEW_CLOSE }).expect(200);
      expect((await latest()).body.data).not.toBeNull();

      state.jobs.push({
        timelineId,
        stepPosition: 1,
        job: 'close',
        doneAt: new Date(w.adminClock.now().getTime() + 60_000),
      });

      expect((await latest()).body.data).toBeNull();
    });
  });

  describe('NFR-5: logs', () => {
    it('the step_reopen line carries ids and counts, never an email or a name', async () => {
      seedTheClose();

      await reopen({ version: 1, closesAt: NEW_CLOSE }).expect(200);

      const lines = spy.lines.filter((l) =>
        l.includes('"event":"step_reopen"'),
      );
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toMatchObject({
        event: 'step_reopen',
        timeline: timelineId,
        back: 4,
      });
      for (const line of spy.lines) {
        expect(line).not.toMatch(/cgiar\.org|sub-admin|Actor/);
      }
    });
  });
});
