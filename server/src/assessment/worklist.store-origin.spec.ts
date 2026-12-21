// @akili-spec changes/result-origin-new-updated (design 3 steps 6-7, DD-3, DD-7)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleWorklistStore,
  type WorklistPageCriteria,
} from './worklist.store.js';

// The adapter reads `timeline_results.is_replicated` as the drizzle boolean
// column (never through `sql<number>` + `Number(x) === 1`, which would read
// NULL as false) and filters over the de-duplicated set of origins. The fake
// in `test/support` mirrors both; this spec keeps the real adapter honest.

type Origin = 'new' | 'updated';

const pageCriteria = (origins: readonly Origin[]) =>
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
      origins,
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

/** The outer WHERE of the page statement (after the last join, before ORDER BY): the select list also names the column, so only this part proves a predicate. */
const outerWhere = (origins: readonly Origin[]) => {
  const { sql: text } = mock().buildPageQuery(pageCriteria(origins)).toSQL();
  const afterJoins = text.slice(text.indexOf('left join `users`'));
  return afterJoins
    .slice(afterJoins.indexOf(' where '), afterJoins.indexOf(' order by '))
    .toLowerCase();
};

describe('DrizzleWorklistStore filters by origin (DD-3)', () => {
  it('{new} keeps only is_replicated = 0', () => {
    const where = outerWhere(['new']);
    expect(where).toContain('`timeline_results`.`is_replicated` = 0');
    expect(where).not.toContain('coalesce');
    expect(where).not.toContain('`is_replicated` = 1');
  });

  it('{updated} keeps only is_replicated = 1', () => {
    const where = outerWhere(['updated']);
    expect(where).toContain('`timeline_results`.`is_replicated` = 1');
    expect(where).not.toContain('`is_replicated` = 0');
  });

  it('{new, updated} keeps the known rows only: IN (0, 1)', () => {
    const where = outerWhere(['new', 'updated']);
    expect(where).toContain('`timeline_results`.`is_replicated` in (0, 1)');
  });

  it('a set with repeated values reads as the set (new,updated,new = both)', () => {
    expect(outerWhere(['new', 'updated', 'new'])).toBe(
      outerWhere(['new', 'updated']),
    );
    expect(outerWhere(['new', 'new'])).toBe(outerWhere(['new']));
  });

  it('empty: no is_replicated predicate in the WHERE', () => {
    expect(outerWhere([])).not.toContain('is_replicated');
  });

  it('the page statement selects the column of each row', () => {
    const { sql: text } = mock().buildPageQuery(pageCriteria([])).toSQL();
    expect(text).toContain('`timeline_results`.`is_replicated`');
  });
});

describe('DrizzleWorklistStore maps is_replicated without losing null (DD-7)', () => {
  it.each([
    ['null', null, null],
    ['undefined', undefined, null],
    ['0', 0, false],
    ['false', false, false],
    ['1', 1, true],
    ['true', true, true],
  ])(
    'a page row with isReplicated %s maps to record.isReplicated %j',
    async (_label, raw, expected) => {
      const store = mock();
      vi.spyOn(store, 'buildPageQuery').mockReturnValue([
        {
          membershipId: 1,
          resultCode: 1,
          round: 1,
          endedAt: null,
          updated: 0,
          leadEscalated: 0,
          tpbEscalated: 0,
          movedEarly: 0,
          isReplicated: raw,
          comments: 0,
          answeredBySp: 0,
          assessmentId: null,
        },
      ] as unknown as ReturnType<DrizzleWorklistStore['buildPageQuery']>);
      const [record] = await store.findPage(pageCriteria([]));
      expect(record!.isReplicated).toBe(expected);
    },
  );
});
