// @akili-spec assessment/step-1-assessment
import type { OpenAPIObject } from '@nestjs/swagger';
import type request from 'supertest';
import { buildOpenApiDocument } from '../src/common/openapi.js';
import {
  defaultFakeSteps,
  type FakeMembership,
} from './support/in-memory-assessment.js';
import {
  bearer,
  buildAssessmentApp,
  type AssessmentApp,
} from './support/assessment-app.js';

// The worklist routes over real HTTP (design 6, first three rows; FR-1, FR-3,
// FR-7, FR-22). Guards, validation pipe, envelope and OpenAPI are the real
// ones; only the stores, catalogs and clock are fakes. Expected values are
// written out, not imported.

function expectError(res: request.Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({
    success: false,
    error: { status, code },
    meta: { requestId: res.headers['x-request-id'] },
  });
}

let nextMembership = 1;
function membership(
  resultCode: number,
  extra: Partial<FakeMembership> = {},
): FakeMembership {
  return {
    id: nextMembership++,
    timelineId: 1,
    resultCode,
    title: `Result ${resultCode}`,
    programId: 1,
    resultTypeKey: 'KP',
    ...extra,
  };
}

describe('Worklist routes (e2e)', () => {
  let a: AssessmentApp;

  beforeEach(async () => {
    a = await buildAssessmentApp();
    a.world.timelines.push(
      { id: 1, name: 'Official', kind: 'official', steps: defaultFakeSteps() },
      {
        id: 2,
        name: 'Additional',
        kind: 'additional',
        steps: defaultFakeSteps(),
      },
      {
        id: 3,
        name: 'Draft cycle',
        kind: 'official',
        cycleStatus: 'draft',
        steps: defaultFakeSteps(),
      },
    );
    // The assessor is assigned to timeline 1 only; the admin to none.
    a.world.timelineUsers.push({
      timelineId: 1,
      userId: a.users.assessor.id,
      roleCode: 'ASSESSOR',
    });
  });

  afterEach(async () => {
    await a.app.close();
  });

  describe('FR-22: every route requires authentication', () => {
    it.each([
      '/worklist/timelines',
      '/timelines/1/worklist',
      '/timelines/1/worklist/options',
    ])('GET %s: 401 without a token', async (path) => {
      const res = await a.send('get', path, { token: null });
      expectError(res, 401, 'AUTH_TOKEN_INVALID');
    });

    it('401 for a malformed token', async () => {
      const res = await a.send('get', '/timelines/1/worklist', {
        token: 'Bearer not-a-token',
      });
      expectError(res, 401, 'AUTH_TOKEN_INVALID');
    });
  });

  describe('GET /worklist/timelines (FR-3)', () => {
    it('answers the envelope with the timelines the caller is assigned to, the default and the time zone', async () => {
      // A step that requires a load opens only once the timeline holds one.
      a.world.memberships.push(membership(101));
      const res = await a.send('get', '/worklist/timelines');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        success: true,
        meta: { requestId: res.headers['x-request-id'] },
      });
      expect(typeof res.body.meta.timestamp).toBe('string');
      expect(res.body.meta.page).toBeUndefined();
      expect(res.body.data).toEqual({
        timelines: [
          {
            id: 1,
            name: 'Official',
            kind: 'official',
            roles: ['ASSESSOR'],
            step: {
              position: 1,
              name: 'Step 1',
              opensAt: '2026-03-01T00:00',
              closesAt: '2026-03-31T23:59',
              state: 'in_progress',
            },
            roleSteps: [
              {
                role: 'ASSESSOR',
                position: 1,
                name: 'Step 1',
                opensAt: '2026-03-01T00:00',
                closesAt: '2026-03-31T23:59',
                state: 'in_progress',
              },
            ],
            steps: [
              {
                position: 1,
                name: 'Step 1',
                audience: 'assessors',
                opensAt: '2026-03-01T00:00',
                closesAt: '2026-03-31T23:59',
                status: 'in_progress',
              },
              {
                position: 2,
                name: 'Step 2',
                audience: 'programs',
                opensAt: '2026-04-01T00:00',
                closesAt: '2026-04-30T23:59',
                status: 'upcoming',
              },
              {
                position: 3,
                name: 'Step 3',
                audience: 'lead_assessors',
                opensAt: '2026-05-01T00:00',
                closesAt: '2026-05-31T23:59',
                status: 'upcoming',
              },
            ],
            roundTwoHasResults: false,
          },
        ],
        defaultTimelineId: 1,
        timeZone: 'Europe/Rome',
      });
    });

    // @akili-spec changes/round-two-sync-guard (RSG-R-5, DD-3, DD-7)
    it('roundTwoHasResults flips to true when a round-2 membership is added, on the same timeline and caller', async () => {
      a.world.memberships.push(membership(101, { round: 1 }));
      const flagOf = async () => {
        const res = await a.send('get', '/worklist/timelines');
        expect(res.status).toBe(200);
        return res.body.data.timelines.find((t: { id: number }) => t.id === 1)
          .roundTwoHasResults;
      };
      expect(await flagOf()).toBe(false);
      a.world.memberships.push(membership(102, { round: 2 }));
      expect(await flagOf()).toBe(true);
    });

    it('an ADMIN is offered every timeline of the active cycle, with the role ADMIN', async () => {
      const res = await a.send('get', '/worklist/timelines', {
        token: bearer('sub-admin'),
      });
      expect(res.status).toBe(200);
      expect(
        res.body.data.timelines.map((t: { id: number; roles: string[] }) => [
          t.id,
          t.roles,
        ]),
      ).toEqual([
        [1, ['ADMIN']],
        [2, ['ADMIN']],
      ]);
    });

    // @akili-spec changes/worklist-timeline-steps (FR-1)
    it('two different callers read equal steps on the same timeline', async () => {
      a.world.memberships.push(membership(101));
      const stepsOf = async (token?: string) => {
        const res = await a.send(
          'get',
          '/worklist/timelines',
          token === undefined ? {} : { token },
        );
        expect(res.status).toBe(200);
        return res.body.data.timelines.find((t: { id: number }) => t.id === 1)
          .steps;
      };

      const asAssessor = await stepsOf();
      const asAdmin = await stepsOf(bearer('sub-admin'));

      expect(asAssessor).toHaveLength(3);
      expect(asAdmin).toEqual(asAssessor);
    });

    it('a caller with no assignment gets an empty list, not an error', async () => {
      const res = await a.send('get', '/worklist/timelines', {
        token: bearer('sub-other'),
      });
      expect(res.status).toBe(200);
      expect(res.body.data.timelines).toEqual([]);
      expect(res.body.data.defaultTimelineId).toBeNull();
    });
  });

  describe('GET /timelines/:timelineId/worklist', () => {
    it('answers rows, counters (with the total) and writable in data, and the cursor in meta.page', async () => {
      a.world.memberships.push(
        membership(101),
        membership(102),
        membership(103, { programId: 2 }),
      );
      const res = await a.send('get', '/timelines/1/worklist');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        success: true,
        meta: {
          requestId: res.headers['x-request-id'],
          page: { nextCursor: null },
        },
      });
      expect(Object.keys(res.body.data).sort()).toEqual([
        'counters',
        'noActiveRole',
        'rows',
        'writable',
      ]);
      expect(res.body.data.counters).toEqual({
        pending: 3,
        finished: 0,
        total: 3,
        autoValidated: 0,
        byStatus: {
          pending: 3,
          assessed: 0,
          returned_to_program: 0,
          clarification_requested: 0,
          pending_tpb_review: 0,
          pending_ppu: 0,
          unresolved: 0,
          quality_assessed: 0,
          auto_validated: 0,
          removed: 0,
          removed_not_submitted: 0,
          not_finished: 0,
        },
        roundTwoLead: {
          validated: 0,
          escalated: 0,
          notYetAssessed: 0,
          unsent: 0,
        },
        leadComments: {
          disagreedPending: 0,
          acceptedUnchangedPending: 0,
          decided: 0,
          total: 0,
        },
      });
      expect(res.body.data.writable).toBe(true);
      expect(res.body.data.noActiveRole).toBe(false);
      expect(
        res.body.data.rows.map((r: { resultCode: number }) => r.resultCode),
      ).toEqual([101, 102, 103]);
      expect(res.body.data.rows[0]).toEqual({
        membershipId: expect.any(Number),
        resultCode: 101,
        title: 'Result 101',
        round: 1,
        updated: false,
        isReplicated: null,
        program: { id: 1, code: 'SP01', name: 'Breeding' },
        resultType: { key: 'KP', label: 'Knowledge product' },
        kp: null,
        comments: 0,
        answeredBySp: 0,
        leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 },
        leadUnsent: false,
        assessedBy: [],
        status: 'pending',
        canOpen: true,
        readOnlyReason: null,
      });
    });

    it('pages with meta.page.nextCursor until it is null', async () => {
      a.world.memberships.push(
        ...[101, 102, 103, 104, 105].map((code) => membership(code)),
      );
      const first = await a.send('get', '/timelines/1/worklist?limit=2');
      expect(first.status).toBe(200);
      expect(
        first.body.data.rows.map((r: { resultCode: number }) => r.resultCode),
      ).toEqual([101, 102]);
      const cursor = first.body.meta.page.nextCursor as string;
      expect(typeof cursor).toBe('string');
      // The counters do not depend on the page (FR-7).
      expect(first.body.data.counters.total).toBe(5);

      const second = await a.send(
        'get',
        `/timelines/1/worklist?limit=2&cursor=${encodeURIComponent(cursor)}`,
      );
      expect(
        second.body.data.rows.map((r: { resultCode: number }) => r.resultCode),
      ).toEqual([103, 104]);
      const last = await a.send(
        'get',
        `/timelines/1/worklist?limit=2&cursor=${encodeURIComponent(
          second.body.meta.page.nextCursor,
        )}`,
      );
      expect(
        last.body.data.rows.map((r: { resultCode: number }) => r.resultCode),
      ).toEqual([105]);
      expect(last.body.meta.page.nextCursor).toBeNull();
    });

    it('limit defaults to 25 and accepts 1 and 100', async () => {
      a.world.memberships.push(
        ...Array.from({ length: 30 }, (_, i) => membership(200 + i)),
      );
      const byDefault = await a.send('get', '/timelines/1/worklist');
      expect(byDefault.body.data.rows).toHaveLength(25);
      expect(byDefault.body.meta.page.nextCursor).not.toBeNull();
      const one = await a.send('get', '/timelines/1/worklist?limit=1');
      expect(one.body.data.rows).toHaveLength(1);
      const hundred = await a.send('get', '/timelines/1/worklist?limit=100');
      expect(hundred.body.data.rows).toHaveLength(30);
      expect(hundred.body.meta.page.nextCursor).toBeNull();
    });

    it.each(['0', '101', '-1', 'abc', '2.5'])(
      'limit=%s: 400 VALIDATION_FAILED on limit',
      async (limit) => {
        a.world.memberships.push(membership(101));
        const res = await a.send('get', `/timelines/1/worklist?limit=${limit}`);
        expectError(res, 400, 'VALIDATION_FAILED');
        expect(res.body.error.fields).toEqual([
          expect.objectContaining({ field: 'limit' }),
        ]);
      },
    );

    it('a cursor that is not ours: 400 VALIDATION_FAILED on cursor', async () => {
      const res = await a.send('get', '/timelines/1/worklist?cursor=garbage');
      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields).toEqual([
        expect.objectContaining({ field: 'cursor' }),
      ]);
    });

    it.each([
      ['sort=nope', 'sort'],
      ['dir=sideways', 'dir'],
      ['status=pending,bogus', 'status'],
      ['programId=x', 'programId'],
      ['programId=1,0', 'programId'],
    ])('%s: 400 VALIDATION_FAILED on %s', async (query, field) => {
      const res = await a.send('get', `/timelines/1/worklist?${query}`);
      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields).toEqual([
        expect.objectContaining({ field }),
      ]);
    });

    it('an unknown query parameter is a 400 UNKNOWN_FIELD', async () => {
      const res = await a.send('get', '/timelines/1/worklist?scope=all');
      expectError(res, 400, 'VALIDATION_FAILED');
      expect(res.body.error.fields).toEqual([
        expect.objectContaining({ field: 'scope', code: 'UNKNOWN_FIELD' }),
      ]);
    });

    it('a timeline id that is not a positive integer is a 400, never a lookup', async () => {
      const res = await a.send('get', '/timelines/abc/worklist');
      expectError(res, 400, 'VALIDATION_FAILED');
    });

    it('filters by csv status, programId and resultTypeKey, and sorts', async () => {
      a.world.memberships.push(
        membership(101, { programId: 1, resultTypeKey: 'KP' }),
        membership(102, { programId: 2, resultTypeKey: 'KP' }),
        membership(103, { programId: 3, resultTypeKey: 'KP' }),
        membership(104, { programId: 1, resultTypeKey: 'POLICY' }),
      );
      const byProgram = await a.send(
        'get',
        '/timelines/1/worklist?programId=1,2&status=pending&resultTypeKey=KP&sort=code&dir=desc',
      );
      expect(byProgram.status).toBe(200);
      expect(
        byProgram.body.data.rows.map(
          (r: { resultCode: number }) => r.resultCode,
        ),
      ).toEqual([102, 101]);
      const search = await a.send('get', '/timelines/1/worklist?q=Result 10');
      expect(search.status).toBe(200);
    });

    describe('changes/worklist-kp-type-melia: kp, kpType and melia', () => {
      const kpRow = (code: number, extra: Partial<FakeMembership> = {}) =>
        membership(code, {
          resultTypeKey: 'knowledge_product',
          kpType: 'Journal Article',
          kpTypeKey: 'journal_article',
          kpIsMelia: true,
          kpGroup: 'review',
          ...extra,
        });
      const asAdmin = () => ({ token: bearer('sub-admin') });
      const resultCodes = (res: request.Response) =>
        res.body.data.rows.map((r: { resultCode: number }) => r.resultCode);

      it.each([
        ['kpType=', 'kpType'],
        [
          `kpType=${Array.from({ length: 51 }, (_, i) => `k${i}`).join(',')}`,
          'kpType',
        ],
        [`kpType=${'a'.repeat(65)}`, 'kpType'],
        ['kpType=ok,', 'kpType'],
        ['melia=false', 'melia'],
        ['melia=1', 'melia'],
        ['melia=', 'melia'],
        ['melia=yes', 'melia'],
        ['unsent=false', 'unsent'],
        ['unsent=1', 'unsent'],
      ])(
        '%s: 400 VALIDATION_FAILED on the %s field only',
        async (query, field) => {
          const res = await a.send('get', `/timelines/1/worklist?${query}`);
          expectError(res, 400, 'VALIDATION_FAILED');
          expect(res.body.error.fields).toEqual([
            expect.objectContaining({ field }),
          ]);
        },
      );

      it('a 65-character key is TOO_LONG, a 64-character key is a well-formed empty page', async () => {
        const tooLong = await a.send(
          'get',
          `/timelines/1/worklist?kpType=${'a'.repeat(65)}`,
        );
        expect(tooLong.body.error.fields).toEqual([
          expect.objectContaining({ field: 'kpType', code: 'TOO_LONG' }),
        ]);
        const ok = await a.send(
          'get',
          `/timelines/1/worklist?kpType=${'a'.repeat(64)}`,
        );
        expect(ok.status).toBe(200);
        expect(ok.body.data.rows).toEqual([]);
      });

      it('kpType and melia=true filter KP rows, and every row carries kp', async () => {
        a.world.memberships.push(
          kpRow(101),
          kpRow(102, {
            kpType: 'Working Paper',
            kpTypeKey: 'working_paper',
            kpIsMelia: false,
          }),
          kpRow(103, { kpIsMelia: false }),
          membership(104, { resultTypeKey: 'policy_change' }),
        );
        const all = await a.send('get', '/timelines/1/worklist', asAdmin());
        expect(all.status).toBe(200);
        const byCode = (code: number) =>
          all.body.data.rows.find(
            (r: { resultCode: number }) => r.resultCode === code,
          );
        expect(byCode(101).kp).toEqual({
          type: 'Journal Article',
          typeKey: 'journal_article',
          isMelia: true,
          group: 'review',
        });
        expect(byCode(104).kp).toBeNull();
        const byType = await a.send(
          'get',
          '/timelines/1/worklist?kpType=journal_article',
          asAdmin(),
        );
        expect(resultCodes(byType)).toEqual([101, 103]);
        const melia = await a.send(
          'get',
          '/timelines/1/worklist?melia=true',
          asAdmin(),
        );
        expect(melia.status).toBe(200);
        expect(resultCodes(melia)).toEqual([101]);
        const both = await a.send(
          'get',
          '/timelines/1/worklist?kpType=journal_article,working_paper&melia=true',
          asAdmin(),
        );
        expect(resultCodes(both)).toEqual([101]);
      });
    });

    describe('result origin (changes/result-origin-new-updated, ROU-R-3, ROU-R-4)', () => {
      const codesOf = (res: request.Response) =>
        res.body.data.rows.map((r: { resultCode: number }) => r.resultCode);

      beforeEach(() => {
        a.world.memberships.push(
          membership(101, { isReplicated: true }),
          membership(102, { isReplicated: false, programId: 1 }),
          membership(103, { isReplicated: null }),
          membership(104),
          membership(105, { isReplicated: false, programId: 2 }),
          // programId 2 rows that `origin=new` must remove: the AND test below needs them.
          membership(106, { isReplicated: true, programId: 2 }),
          membership(107, { isReplicated: null, programId: 2 }),
        );
      });

      it('rows read true, false, null and null, and the key is present on every row', async () => {
        const res = await a.send('get', '/timelines/1/worklist');
        expect(res.status).toBe(200);
        const rows = res.body.data.rows as Array<Record<string, unknown>>;
        expect(rows.map((r) => r.isReplicated)).toEqual([
          true,
          false,
          null,
          null,
          false,
          true,
          null,
        ]);
        expect(rows.every((r) => Object.hasOwn(r, 'isReplicated'))).toBe(true);
        // The `updated` flag is not the origin.
        expect(rows.every((r) => r.updated === false)).toBe(true);
      });

      it('no origin: the same rows as before, the null ones included', async () => {
        const res = await a.send('get', '/timelines/1/worklist');
        expect(codesOf(res)).toEqual([101, 102, 103, 104, 105, 106, 107]);
      });

      it.each([
        ['origin=new', [102, 105]],
        ['origin=updated', [101, 106]],
        ['origin=new,updated', [101, 102, 105, 106]],
        ['origin=new,updated,new', [101, 102, 105, 106]],
        ['origin=new,new', [102, 105]],
        ['origin=updated&origin=new', [101, 102, 105, 106]],
      ])('%s lists %j', async (query, expected) => {
        const res = await a.send('get', `/timelines/1/worklist?${query}`);
        expect(res.status).toBe(200);
        expect(codesOf(res)).toEqual(expected);
      });

      it('combines with another filter by AND', async () => {
        // programId=2 alone returns 105, 106 and 107; origin=new alone returns 102 and 105.
        const res = await a.send(
          'get',
          '/timelines/1/worklist?origin=new&programId=2',
        );
        expect(res.status).toBe(200);
        expect(codesOf(res)).toEqual([105]);
      });

      it('the counters ignore origin', async () => {
        const plain = await a.send('get', '/timelines/1/worklist');
        const filtered = await a.send(
          'get',
          '/timelines/1/worklist?origin=updated',
        );
        expect(filtered.body.data.counters).toEqual(plain.body.data.counters);
        expect(filtered.body.data.counters.total).toBe(7);
      });

      it('pages through the false rows only with meta.page.nextCursor', async () => {
        const first = await a.send(
          'get',
          '/timelines/1/worklist?limit=1&origin=new',
        );
        expect(codesOf(first)).toEqual([102]);
        const cursor = first.body.meta.page.nextCursor as string;
        expect(typeof cursor).toBe('string');
        const second = await a.send(
          'get',
          `/timelines/1/worklist?limit=1&origin=new&cursor=${encodeURIComponent(cursor)}`,
        );
        expect(codesOf(second)).toEqual([105]);
        expect(second.body.meta.page.nextCursor).toBeNull();
      });

      it.each([
        ['origin=old'],
        ['origin='],
        ['origin=new,old'],
        [`origin=${Array.from({ length: 51 }, () => 'new').join(',')}`],
      ])('%s: 400 VALIDATION_FAILED on origin', async (query) => {
        const res = await a.send('get', `/timelines/1/worklist?${query}`);
        expectError(res, 400, 'VALIDATION_FAILED');
        expect(res.body.error.fields).toEqual([
          expect.objectContaining({ field: 'origin' }),
        ]);
      });
    });

    describe('Lead pending filter and sort (changes/lead-round-two-worklist-counts, LWC-R-3, LWC-R-4)', () => {
      const codesOf = (res: request.Response) =>
        res.body.data.rows.map((r: { resultCode: number }) => r.resultCode);

      beforeEach(() => {
        a.world.memberships.push(
          membership(101),
          membership(102),
          membership(103),
        );
      });

      it.each([
        ['leadPending=disagreed'],
        ['leadPending=accepted_unchanged,none'],
        ['sort=leadPending&dir=desc'],
      ])('%s answers 200', async (query) => {
        const res = await a.send('get', `/timelines/1/worklist?${query}`);
        expect(res.status).toBe(200);
      });

      it('sort=leadPending pages with a numeric cursor, ties by code ascending', async () => {
        const first = await a.send(
          'get',
          '/timelines/1/worklist?limit=1&sort=leadPending&dir=desc',
        );
        expect(first.status).toBe(200);
        expect(codesOf(first)).toEqual([101]);
        const cursor = first.body.meta.page.nextCursor as string;
        const second = await a.send(
          'get',
          `/timelines/1/worklist?limit=1&sort=leadPending&dir=desc&cursor=${encodeURIComponent(cursor)}`,
        );
        expect(second.status).toBe(200);
        expect(codesOf(second)).toEqual([102]);
      });

      it.each([
        ['leadPending=other'],
        ['leadPending='],
        ['leadPending=disagreed,other'],
        [`leadPending=${Array.from({ length: 51 }, () => 'none').join(',')}`],
      ])('%s: 400 VALIDATION_FAILED on leadPending', async (query) => {
        const res = await a.send('get', `/timelines/1/worklist?${query}`);
        expectError(res, 400, 'VALIDATION_FAILED');
        expect(res.body.error.fields).toEqual([
          expect.objectContaining({ field: 'leadPending' }),
        ]);
      });
    });

    it('an unassigned timeline is a 404 TIMELINES_NOT_FOUND, byte-equal to a missing one', async () => {
      a.world.memberships.push(membership(301, { timelineId: 2 }));
      const unassigned = await a.send('get', '/timelines/2/worklist');
      const missing = await a.send('get', '/timelines/999/worklist');
      expectError(unassigned, 404, 'TIMELINES_NOT_FOUND');
      expectError(missing, 404, 'TIMELINES_NOT_FOUND');
      expect(unassigned.body.error).toEqual(missing.body.error);
      // `error` only: `meta.requestId` (a UUID) and `meta.timestamp` may contain "301" by chance.
      expect(JSON.stringify(unassigned.body.error)).not.toContain('301');
    });

    it('a caller assigned to no timeline gets 404 on timeline 1', async () => {
      a.world.memberships.push(membership(101));
      const res = await a.send('get', '/timelines/1/worklist', {
        token: bearer('sub-other'),
      });
      expectError(res, 404, 'TIMELINES_NOT_FOUND');
    });

    it('a timeline of a cycle that is not active is a 404', async () => {
      a.world.timelineUsers.push({
        timelineId: 3,
        userId: a.users.assessor.id,
        roleCode: 'ASSESSOR',
      });
      const res = await a.send('get', '/timelines/3/worklist');
      expectError(res, 404, 'TIMELINES_NOT_FOUND');
    });

    it('an ADMIN reads any timeline of the active cycle, read-only', async () => {
      a.world.memberships.push(membership(301, { timelineId: 2 }));
      const res = await a.send('get', '/timelines/2/worklist', {
        token: bearer('sub-admin'),
      });
      expect(res.status).toBe(200);
      expect(res.body.data.rows).toHaveLength(1);
      expect(res.body.data.writable).toBe(false);
    });
  });

  // @akili-spec changes/lead-round-two-counts (RTL-R-1, RTL-R-2, RTL-R-3): the Lead's round-2 work by result state.
  describe('counters.roundTwoLead', () => {
    const LEAD_STEP = 3;
    const TPB_STEP = 4;
    const PPU_STEP = 5;
    const admin = () => bearer('sub-admin');
    const zeros = { validated: 0, escalated: 0, notYetAssessed: 0, unsent: 0 };

    beforeEach(() => {
      // Timeline 4: the five steps of a round-2 timeline (assessors, programs, lead, tpb, ppu).
      a.world.timelines.push({
        id: 4,
        name: 'Round two',
        kind: 'official',
        steps: [
          ...defaultFakeSteps(),
          {
            position: TPB_STEP,
            name: 'Step 4',
            audience: 'tpb',
            opensAt: '2026-06-01T00:00' as never,
            closesAt: '2026-06-30T23:59' as never,
          },
          {
            position: PPU_STEP,
            name: 'Step 5',
            audience: 'ppu',
            opensAt: '2026-07-01T00:00' as never,
            closesAt: '2026-07-31T23:59' as never,
          },
        ],
      });
    });

    /** A membership of timeline 4, with its Lead row when `lead` is given. */
    function seed(
      resultCode: number,
      extra: Partial<FakeMembership>,
      lead?: 'pending' | 'quality_assessed' | 'escalated',
    ): FakeMembership {
      const m = membership(resultCode, { timelineId: 4, round: 2, ...extra });
      a.world.memberships.push(m);
      if (lead !== undefined) {
        a.world.assessments.push({
          id: m.id,
          membershipId: m.id,
          stepPosition: LEAD_STEP,
          status: lead,
        });
      }
      return m;
    }

    const counters = async (query = '') => {
      const res = await a.send('get', `/timelines/4/worklist${query}`, {
        token: admin(),
      });
      expect(res.status).toBe(200);
      return res.body.data.counters;
    };

    it('counts a validated, an escalated and two not-yet-assessed round-2 results (a pending Lead row, and none)', async () => {
      seed(201, {}, 'quality_assessed');
      seed(202, {}, 'escalated');
      seed(203, {}, 'pending');
      seed(204, {});
      const c = await counters();
      expect(c.roundTwoLead).toEqual({
        validated: 1,
        escalated: 1,
        notYetAssessed: 2,
        unsent: 0,
      });
      // The other counters are what they were: the four memberships by their own status.
      expect(c.total).toBe(4);
    });

    // @akili-spec changes/lead-not-implemented-highlight (LNI-R-7): the straight route counts as Escalated.
    it('counts a result straight to the PPU (no TPB row) as escalated: 1 validated, 2 escalated, 0 not yet', async () => {
      seed(201, {}, 'quality_assessed');
      seed(202, {}, 'escalated');
      const straight = seed(203, {}, 'escalated');
      a.world.assessments.push({
        id: 9201,
        membershipId: straight.id,
        stepPosition: PPU_STEP,
        status: 'pending',
      });
      a.world.assessments.push({
        id: 9202,
        membershipId: 202,
        stepPosition: TPB_STEP,
        status: 'pending',
      });
      const c = await counters();
      expect(c.roundTwoLead).toEqual({
        validated: 1,
        escalated: 2,
        notYetAssessed: 0,
        unsent: 0,
      });
      expect(c.byStatus.pending_ppu).toBe(1);
      expect(c.byStatus.pending_tpb_review).toBe(1);
    });

    it('an escalated result stays escalated after the TPB and the PPU finish it, and validated does not move', async () => {
      seed(201, {}, 'quality_assessed');
      const escalated = seed(202, {}, 'escalated');
      expect((await counters()).roundTwoLead).toEqual({
        validated: 1,
        escalated: 1,
        notYetAssessed: 0,
        unsent: 0,
      });
      a.world.assessments.push(
        {
          id: 9001,
          membershipId: escalated.id,
          stepPosition: TPB_STEP,
          status: 'escalated',
        },
        {
          id: 9002,
          membershipId: escalated.id,
          stepPosition: PPU_STEP,
          status: 'quality_assessed',
        },
      );
      const after = await counters();
      expect(after.roundTwoLead).toEqual({
        validated: 1,
        escalated: 1,
        notYetAssessed: 0,
        unsent: 0,
      });
      // The current step did move: the QA status is no longer the Lead's.
      expect(after.byStatus.quality_assessed).toBe(2);
    });

    it('a round-2 result ended released_qaed with a pending Lead row, and an Auto-validated one with no Lead row, count in none', async () => {
      seed(201, { ended: true, endReason: 'released_qaed' }, 'pending');
      seed(202, { status: 'auto_validated' });
      expect((await counters()).roundTwoLead).toEqual(zeros);
    });

    it('a Lead row finished before the result ended released_qaed keeps its bucket', async () => {
      seed(
        201,
        { ended: true, endReason: 'released_qaed' },
        'quality_assessed',
      );
      expect((await counters()).roundTwoLead).toEqual({
        validated: 1,
        escalated: 0,
        notYetAssessed: 0,
        unsent: 0,
      });
    });

    it('round-1 results count in none, and a timeline with no round 2 answers zeros', async () => {
      seed(201, { round: 1 });
      seed(202, { round: 1 });
      a.world.assessments.push({
        id: 9100,
        membershipId: 1,
        stepPosition: 1,
        status: 'pending',
      });
      expect((await counters()).roundTwoLead).toEqual(zeros);
    });

    it('the programId and status filters and a one-row page give the same block', async () => {
      seed(201, { programId: 1 }, 'quality_assessed');
      seed(202, { programId: 2 }, 'escalated');
      seed(203, { programId: 1 }, 'pending');
      const whole = (await counters()).roundTwoLead;
      expect(whole).toEqual({
        validated: 1,
        escalated: 1,
        notYetAssessed: 1,
        unsent: 0,
      });
      expect((await counters('?programId=2')).roundTwoLead).toEqual(whole);
      expect((await counters('?status=pending')).roundTwoLead).toEqual(whole);
      expect((await counters('?limit=1')).roundTwoLead).toEqual(whole);
    });
  });

  describe('GET /timelines/:timelineId/worklist/options', () => {
    it('lists the programs, result types and statuses inside the caller scope', async () => {
      const res = await a.send('get', '/timelines/1/worklist/options');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.programs).toEqual([
        { id: 1, code: 'SP01', name: 'Breeding' },
        { id: 2, code: 'SP02', name: 'Multifunctional landscapes' },
        { id: 3, code: 'SP03', name: 'Climate action' },
      ]);
      // The assessor is granted result type KP only.
      expect(res.body.data.resultTypes).toEqual([
        { key: 'KP', label: 'Knowledge product' },
      ]);
      expect(res.body.data.statuses).toEqual(
        expect.arrayContaining([
          { key: 'pending', label: 'Pending' },
          { key: 'auto_validated', label: 'Auto-validated' },
        ]),
      );
    });

    it('offers the KP types of the caller scope, sorted by label', async () => {
      a.world.memberships.push(
        membership(101, {
          resultTypeKey: 'knowledge_product',
          kpType: 'Working Paper',
          kpTypeKey: 'working_paper',
        }),
        membership(102, {
          resultTypeKey: 'knowledge_product',
          kpType: 'Book',
          kpTypeKey: 'book',
        }),
      );
      const res = await a.send('get', '/timelines/1/worklist/options', {
        token: bearer('sub-admin'),
      });
      expect(res.status).toBe(200);
      expect(res.body.data.kpTypes).toEqual([
        { key: 'book', label: 'Book' },
        { key: 'working_paper', label: 'Working Paper' },
      ]);
    });

    it('kpTypes is an empty list when the scope has no typed KP', async () => {
      const res = await a.send('get', '/timelines/1/worklist/options');
      expect(res.body.data.kpTypes).toEqual([]);
    });

    it('a program outside the caller program scope is not listed', async () => {
      await a.programScope(a.users.assessor.id, [2]);
      const res = await a.send('get', '/timelines/1/worklist/options');
      expect(res.body.data.programs).toEqual([
        { id: 2, code: 'SP02', name: 'Multifunctional landscapes' },
      ]);
    });

    it('an unassigned timeline is a 404 TIMELINES_NOT_FOUND', async () => {
      const res = await a.send('get', '/timelines/2/worklist/options');
      expectError(res, 404, 'TIMELINES_NOT_FOUND');
    });
  });

  // @akili-spec changes/worklist-assessor-filter (WAF-R-1, WAF-R-2)
  describe('assessedBy filter and assessors option (changes/worklist-assessor-filter)', () => {
    const admin = () => bearer('sub-admin');
    const LEAD_STEP = 3;
    const codesOf = (res: request.Response) =>
      res.body.data.rows.map((r: { resultCode: number }) => r.resultCode);
    const reviewer = (
      assessmentId: number,
      userId: number,
      minute: number,
    ) => ({
      assessmentId,
      userId,
      asAdmin: false,
      firstAt: new Date(Date.UTC(2026, 2, 10, 10, minute)),
      lastAt: new Date(Date.UTC(2026, 2, 10, 10, minute)),
      lastChangeAt: new Date(Date.UTC(2026, 2, 10, 10, minute)),
      signedAt: null,
    });

    beforeEach(() => {
      a.world.users.push(
        { id: 7, nickname: 'Zed' },
        { id: 9, nickname: 'Amy' },
        { id: 11, nickname: null },
      );
      // A: round 1 by 7 and 9; B: round 1 by 9; C: round 2 finished by 7; D: nobody.
      const rowA = membership(101, { programId: 1 });
      const rowB = membership(102, { programId: 2 });
      const rowC = membership(103, { programId: 2, round: 2 });
      const rowD = membership(104, { programId: 1 });
      a.world.memberships.push(rowA, rowB, rowC, rowD);
      a.world.assessments.push(
        {
          id: 501,
          membershipId: rowA.id,
          stepPosition: 1,
          status: 'pending',
        },
        {
          id: 502,
          membershipId: rowB.id,
          stepPosition: 1,
          status: 'pending',
        },
        {
          id: 503,
          membershipId: rowC.id,
          stepPosition: LEAD_STEP,
          status: 'quality_assessed',
          finishedBy: 7,
        },
      );
      a.world.reviewers.push(
        reviewer(501, 7, 1),
        reviewer(501, 9, 2),
        reviewer(502, 9, 3),
        // A reviewer row on the round-2 assessment: a round-2 row reads its finisher only.
        reviewer(503, 11, 4),
      );
    });

    it.each([
      ['assessedBy=7', [101, 103]],
      ['assessedBy=7,9', [101, 102, 103]],
      ['assessedBy=9', [101, 102]],
      ['assessedBy=11', []],
      ['assessedBy=7&assessedBy=7,7', [101, 103]],
    ])('%s lists %j (an unassessed row never)', async (query, expected) => {
      const res = await a.send('get', `/timelines/1/worklist?${query}`, {
        token: admin(),
      });
      expect(res.status).toBe(200);
      expect(codesOf(res)).toEqual(expected);
    });

    it('combines with programId by AND', async () => {
      const res = await a.send(
        'get',
        '/timelines/1/worklist?assessedBy=7,9&programId=2',
        { token: admin() },
      );
      expect(codesOf(res)).toEqual([102, 103]);
    });

    it('the counters ignore the filter', async () => {
      const plain = await a.send('get', '/timelines/1/worklist', {
        token: admin(),
      });
      const filtered = await a.send(
        'get',
        '/timelines/1/worklist?assessedBy=7',
        { token: admin() },
      );
      expect(filtered.body.data.counters).toEqual(plain.body.data.counters);
      expect(filtered.body.data.counters.total).toBe(4);
    });

    it.each(['abc', '0', '-1', '1.5', '7,x'])(
      'assessedBy=%s is a 400 VALIDATION_FAILED',
      async (value) => {
        const res = await a.send(
          'get',
          `/timelines/1/worklist?assessedBy=${value}`,
          { token: admin() },
        );
        expectError(res, 400, 'VALIDATION_FAILED');
      },
    );

    it('more than 50 ids is a 400 VALIDATION_FAILED', async () => {
      const ids = Array.from({ length: 51 }, (_, i) => i + 1).join(',');
      const res = await a.send(
        'get',
        `/timelines/1/worklist?assessedBy=${ids}`,
        { token: admin() },
      );
      expectError(res, 400, 'VALIDATION_FAILED');
    });

    it('options list each assessor of the rows in scope once, by nickname (none last), id and nickname only', async () => {
      const res = await a.send('get', '/timelines/1/worklist/options', {
        token: admin(),
      });
      expect(res.status).toBe(200);
      // 11 is a reviewer row of the round-2 assessment only: not an assessor of any row.
      expect(res.body.data.assessors).toEqual([
        { id: 9, nickname: 'Amy' },
        { id: 7, nickname: 'Zed' },
      ]);
      expect(JSON.stringify(res.body.data.assessors)).not.toContain('@');
    });

    it('options of a reviewer scoped to one program list only the assessors of that program', async () => {
      await a.programScope(a.users.assessor.id, [2]);
      // Program 2 holds B (reviewed by 9) and C (round 2, outside an assessor scope).
      const res = await a.send('get', '/timelines/1/worklist/options');
      expect(res.status).toBe(200);
      expect(res.body.data.assessors).toEqual([{ id: 9, nickname: 'Amy' }]);
    });

    it('the filter never widens a scoped reviewer: a row outside the scope is not listed', async () => {
      await a.programScope(a.users.assessor.id, [2]);
      const res = await a.send('get', '/timelines/1/worklist?assessedBy=7,9');
      expect(codesOf(res)).toEqual([102]);
    });
  });

  describe('OpenAPI listing', () => {
    let doc: OpenAPIObject;
    beforeEach(() => {
      doc = buildOpenApiDocument(a.app);
    });

    it('documents the three routes, bearer-protected, with 401 and the 404 code', () => {
      for (const path of [
        '/api/v1/worklist/timelines',
        '/api/v1/timelines/{timelineId}/worklist',
        '/api/v1/timelines/{timelineId}/worklist/options',
      ]) {
        const item = doc.paths[path] as Record<string, any> | undefined;
        expect(item, path).toBeDefined();
        const op = item!.get;
        expect(op.summary, path).toBeTruthy();
        expect(JSON.stringify(op.security), path).toContain('access-token');
        expect(Object.keys(op.responses), path).toEqual(
          expect.arrayContaining(['200', '401']),
        );
      }
      const list = (doc.paths['/api/v1/timelines/{timelineId}/worklist'] as any)
        .get;
      expect(Object.keys(list.responses)).toEqual(
        expect.arrayContaining(['400', '404']),
      );
      expect(list.responses['404'].description).toContain(
        'TIMELINES_NOT_FOUND',
      );
      const queryNames = list.parameters
        .filter((p: { in: string }) => p.in === 'query')
        .map((p: { name: string }) => p.name)
        .sort();
      expect(queryNames).toEqual([
        'assessedBy',
        'cursor',
        'dir',
        'kpType',
        'leadPending',
        'limit',
        'melia',
        'origin',
        'programId',
        'q',
        'resultTypeKey',
        'sort',
        'status',
        'unsent',
      ]);
    });

    it('describes counters.total and that roles can include ADMIN', () => {
      const schemas = doc.components?.schemas as Record<string, any>;
      expect(schemas.WorklistCountersModel.required).toEqual(
        expect.arrayContaining(['pending', 'finished', 'total']),
      );
      expect(
        schemas.WorklistTimelineModel.properties.roles.description,
      ).toMatch(/ADMIN/);
      expect(schemas.WorklistPageModel.required).toEqual(
        expect.arrayContaining(['rows', 'counters', 'writable']),
      );
    });
  });
});
