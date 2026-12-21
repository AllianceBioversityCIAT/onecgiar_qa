// @akili-spec changes/move-ahead-early (design 7.4, DD-6, DD-8)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleWorklistStore,
  type WorklistPageCriteria,
} from './worklist.store.js';

// The adapter reads the stamp from the real column, in the statements that
// already run (no new statement): the page selects it per row and the timelines
// statement tells whether the timeline holds a stamped membership. The fake in
// `test/support` mirrors this; this spec keeps the real adapter from leaving
// the column unread.

const pageCriteria = () =>
  ({
    timelineId: 7,
    userId: 10,
    access: { reviewerRows: [], admin: true, disabledRoles: [] },
    assessmentStepPosition: 1,
    roundTwoStepPositions: [3],
    clarificationWindowOpen: false,
    hideAutoValidated: false,
    filters: {
      statuses: [],
      programIds: [],
      resultTypeKeys: [],
      kpTypeKeys: [],
      meliaOnly: false,
      origins: [],
      assessorIds: [],
      leadPending: [],
      q: null,
    },
    sort: { key: 'code', dir: 'asc', programOrder: [], resultTypeOrder: [] },
    after: null,
    take: 26,
  }) as unknown as WorklistPageCriteria;

const mock = () =>
  new DrizzleWorklistStore(drizzle.mock() as unknown as DrizzleDB);

describe('DrizzleWorklistStore reads the moved-early stamp', () => {
  it('the timelines statement carries an EXISTS over moved_early_at of the timeline', () => {
    const { sql: text } = mock().buildTimelinesQuery(10).toSQL();
    expect(text).toContain('`moved_early_at` is not null');
    expect(text).toContain('`timeline_results`');
  });

  it.each([
    [1, true],
    [0, false],
    [undefined, false],
  ])(
    'a timelines row with movedEarly %s maps to timeline.movedEarly %s',
    async (raw, expected) => {
      const store = mock();
      vi.spyOn(store, 'buildTimelinesQuery').mockReturnValue([
        {
          id: 1,
          cycleId: 1,
          name: 'T',
          kind: 'official',
          position: 1,
          stepName: 'S',
          audience: 'assessors',
          opensAt: '2026-01-01T00:00',
          closesAt: '2026-01-02T00:00',
          roleCode: 'ASSESSOR',
          movedEarly: raw,
        },
      ] as unknown as ReturnType<DrizzleWorklistStore['buildTimelinesQuery']>);
      const [timeline] = await store.findTimelines(10);
      expect(timeline!.movedEarly).toBe(expected);
    },
  );

  it('the page statement selects the stamp of each row', () => {
    const criteria = pageCriteria();
    const { sql: text } = mock().buildPageQuery(criteria).toSQL();
    expect(text).toContain('(`timeline_results`.`moved_early_at` IS NOT NULL)');
  });

  it.each([
    [1, true],
    [0, false],
    [undefined, false],
  ])(
    'a page row with movedEarly %s maps to record.movedEarly %s',
    async (raw, expected) => {
      const store = mock();
      vi.spyOn(store, 'buildPageQuery').mockReturnValue([
        {
          membershipId: 1,
          resultCode: 1,
          round: 2,
          endedAt: null,
          updated: 0,
          leadEscalated: 0,
          tpbEscalated: 0,
          movedEarly: raw,
          comments: 0,
          answeredBySp: 0,
          assessmentId: null,
        },
      ] as unknown as ReturnType<DrizzleWorklistStore['buildPageQuery']>);
      const [record] = await store.findPage(pageCriteria());
      expect(record!.movedEarly).toBe(expected);
    },
  );
});
