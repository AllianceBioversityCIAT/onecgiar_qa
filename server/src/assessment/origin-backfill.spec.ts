// @akili-spec changes/result-origin-new-updated
import { Logger } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/mysql2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import type {
  FeedListItem,
  FeedListQuery,
  FeedPage,
  ResultsFeed,
} from '../ingestion/results-feed.port.js';
import {
  DrizzleOriginBackfillStore,
  OriginBackfill,
  type OriginBackfillStore,
} from './origin-backfill.js';

// Origin backfill: rows loaded before 0024 get `is_replicated` from Reporting's
// list, once, only while still NULL, scoped to the cycle year's timelines.

interface Row {
  year: number;
  resultCode: number;
  isReplicated: boolean | null;
}

class FakeStore implements OriginBackfillStore {
  constructor(readonly rows: Row[]) {}

  yearsWithUnknown(): Promise<number[]> {
    const years = new Set(
      this.rows.filter((r) => r.isReplicated === null).map((r) => r.year),
    );
    return Promise.resolve([...years].sort((a, b) => a - b));
  }

  fillUnknown(
    year: number,
    codes: readonly number[],
    value: boolean,
  ): Promise<number> {
    let n = 0;
    for (const r of this.rows) {
      if (
        r.year === year &&
        r.isReplicated === null &&
        codes.includes(r.resultCode)
      ) {
        r.isReplicated = value;
        n++;
      }
    }
    return Promise.resolve(n);
  }

  countUnknown(year: number): Promise<number> {
    return Promise.resolve(
      this.rows.filter((r) => r.year === year && r.isReplicated === null)
        .length,
    );
  }
}

function item(
  resultCode: number,
  isReplicated: boolean | null | undefined,
): FeedListItem {
  return {
    resultId: resultCode * 10,
    resultCode,
    program: { clarisaId: 1, code: 'SP01' },
    resultTypeKey: 'policy_change',
    submittedAt: null,
    isReplicated,
  };
}

function feedOf(byYear: Record<number, FeedListItem[]>) {
  const calls: FeedListQuery[] = [];
  const feed: ResultsFeed = {
    list: (q: FeedListQuery): Promise<FeedPage> => {
      calls.push(q);
      const items = byYear[q.phaseYear] ?? [];
      return Promise.resolve({
        phase: q.phaseYear,
        page: q.page ?? 1,
        pageSize: q.pageSize ?? 200,
        total: items.length,
        breakdown: { byProgram: [], byResultType: [] },
        items: (q.page ?? 1) === 1 ? items : [],
      });
    },
    details: () => Promise.reject(new Error('not used')),
    intake: () => Promise.reject(new Error('not used')),
    release: () => Promise.reject(new Error('not used')),
  };
  return { feed, calls };
}

afterEach(() => vi.restoreAllMocks());

describe('OriginBackfill.run', () => {
  it('fills unknown rows with the flag Reporting lists, per year, and leaves known and unlisted rows alone', async () => {
    const store = new FakeStore([
      { year: 2025, resultCode: 1, isReplicated: null },
      { year: 2025, resultCode: 2, isReplicated: null },
      { year: 2025, resultCode: 3, isReplicated: null }, // not listed
      { year: 2025, resultCode: 4, isReplicated: false }, // known: kept
      { year: 2026, resultCode: 1, isReplicated: null }, // same code, other year
    ]);
    const { feed, calls } = feedOf({
      2025: [item(1, true), item(2, false), item(4, true), item(5, null)],
      2026: [item(1, false)],
    });

    const result = await new OriginBackfill(store, feed).run();

    expect(calls.map((c) => c.phaseYear)).toEqual([2025, 2026]);
    expect(calls[0]).not.toHaveProperty('programIds');
    expect(calls[0]).not.toHaveProperty('resultTypeKeys');
    expect(store.rows.map((r) => r.isReplicated)).toEqual([
      true,
      false,
      null,
      false,
      false,
    ]);
    expect(result).toEqual({ years: 2, listed: 4, filled: 3, missing: 1 });
  });

  it('writes nothing on a second run', async () => {
    const store = new FakeStore([
      { year: 2025, resultCode: 1, isReplicated: null },
    ]);
    const { feed, calls } = feedOf({ 2025: [item(1, true)] });
    const backfill = new OriginBackfill(store, feed);
    await backfill.run();
    const second = await backfill.run();
    expect(second).toEqual({ years: 0, listed: 0, filled: 0, missing: 0 });
    expect(calls).toHaveLength(1);
  });

  it('logs counts only when the feed fails, and the bootstrap never throws', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const store = new FakeStore([
      { year: 2025, resultCode: 1, isReplicated: null },
    ]);
    const feed = feedOf({}).feed;
    feed.list = () => Promise.reject(new TypeError('host secret'));
    const backfill = new OriginBackfill(store, feed);
    backfill.onApplicationBootstrap();
    await backfill.whenDone();
    expect(error).toHaveBeenCalledWith({
      event: 'assessment_origin_backfill',
      outcome: 'failed',
      years: 0,
      listed: 0,
      filled: 0,
      missing: 0,
      error: 'TypeError',
    });
  });
});

describe('DrizzleOriginBackfillStore SQL', () => {
  const store = new DrizzleOriginBackfillStore(
    drizzle.mock() as unknown as DrizzleDB,
  );

  it('updates only NULL rows of the codes, inside the year timelines', () => {
    const { sql, params } = store.buildFill(2025, [7, 8], true).toSQL();
    expect(sql).toMatch(/^update `timeline_results` set `is_replicated` = \?/);
    expect(sql).toContain('`timeline_results`.`is_replicated` is null');
    expect(sql).toContain('`timeline_results`.`result_code` in (?, ?)');
    expect(sql).toMatch(
      /`timeline_results`\.`timeline_id` in \(select `timelines`\.`id` from `timelines` inner join `cycles` on `cycles`\.`id` = `timelines`\.`cycle_id` where `cycles`\.`year` = \?\)/,
    );
    expect(params).toEqual([true, 7, 8, 2025]);
  });

  it('lists the years that still hold NULL rows', () => {
    const { sql } = store.buildYears().toSQL();
    expect(sql).toMatch(/^select distinct `cycles`\.`year`/);
    expect(sql).toContain('`timeline_results`.`is_replicated` is null');
  });
});
