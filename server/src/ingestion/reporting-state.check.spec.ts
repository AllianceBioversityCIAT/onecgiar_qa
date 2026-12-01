// @akili-spec escalation/round-2-live-result-list
import { Logger } from '@nestjs/common';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import { ReportingStateCheck } from './reporting-state.check.js';
import type { ReportingCheckable, ReportingStateWrite } from './loads.store.js';
import type { FeedDetails, FeedDetailsQuery } from './results-feed.port.js';

// Expected values are LRL-R-5 and design 7.5 written out as literals: the four
// reasons, the lots of 50, the write per lot. The feed is the recording fake;
// the store is a stub that keeps what the check wrote.

const NOW = new Date('2026-11-30T10:00:00.000Z');

class StubStore {
  writes: Array<{ writes: ReportingStateWrite[]; checkedAt: Date }> = [];
  clears: number[] = [];
  clearFails = false;
  clearCount = 0;
  constructor(private readonly rows: ReportingCheckable[]) {}
  clearReportingStatesOfResubmitted(timelineId: number): Promise<number> {
    this.clears.push(timelineId);
    return this.clearFails
      ? Promise.reject(new Error('store down'))
      : Promise.resolve(this.clearCount);
  }
  findReportingCheckable(): Promise<ReportingCheckable[]> {
    return Promise.resolve(this.rows);
  }
  writeReportingStates(
    writes: ReportingStateWrite[],
    checkedAt: Date,
  ): Promise<void> {
    this.writes.push({ writes, checkedAt });
    return Promise.resolve();
  }
}

const details = (
  q: FeedDetailsQuery,
  notEligible: FeedDetails['notEligible'],
): FeedDetails => ({
  phase: q.phaseYear,
  catalogVersion: '2026.30',
  results: q.resultIds
    .filter((id) => !notEligible.some((n) => n.resultId === id))
    .map((id) => ({
      resultId: id,
      resultCode: id + 4000,
      resultTypeKey: 'policy_change',
      values: {},
    })),
  notEligible,
});

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((line: unknown) => {
      logged.push(String(line));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

const make = (rows: ReportingCheckable[], feed: FakeResultsFeed) => {
  const store = new StubStore(rows);
  const check = new ReportingStateCheck(store as never, feed, () => NOW);
  return { store, check };
};

describe('ReportingStateCheck (LRL-R-5, design 7.5)', () => {
  it('maps not_found to removed, not_submitted to not_submitted, served to NULL, and leaves an unknown reason out of the write', async () => {
    const feed = new FakeResultsFeed().script('details', (q) =>
      details(q, [
        { resultId: 193, reason: 'not_found' },
        { resultId: 182, reason: 'not_submitted' },
        { resultId: 179, reason: 'other_phase' },
      ]),
    );
    const { store, check } = make(
      [
        { id: 1, resultId: 193 },
        { id: 2, resultId: 182 },
        { id: 3, resultId: 179 },
        { id: 4, resultId: 150 },
      ],
      feed,
    );

    await check.check({ timelineId: 11, phaseYear: 2026, loadId: 5 });

    expect(store.writes).toEqual([
      {
        checkedAt: NOW,
        writes: [
          { id: 1, state: 'removed' },
          { id: 2, state: 'not_submitted' },
          { id: 4, state: null },
        ],
      },
    ]);
    expect(feed.callsOf('details')).toEqual([
      { phaseYear: 2026, resultIds: [193, 182, 179, 150] },
    ]);
  });

  it('asks in lots of 50 and writes once per lot', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({
      id: i + 1,
      resultId: i + 1000,
    }));
    const feed = new FakeResultsFeed().script('details', (q) => details(q, []));
    const { store, check } = make(rows, feed);

    await check.check({ timelineId: 11, phaseYear: 2026 });

    expect(
      (feed.callsOf('details') as FeedDetailsQuery[]).map(
        (q) => q.resultIds.length,
      ),
    ).toEqual([50, 50, 20]);
    expect(store.writes.map((w) => w.writes.length)).toEqual([50, 50, 20]);
  });

  it('a lot that rejects leaves its rows unchanged and the next lot still writes', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      id: i + 1,
      resultId: i + 1000,
    }));
    const feed = new FakeResultsFeed().script(
      'details',
      new Error('Reporting timed out'),
      (q) => details(q, [{ resultId: 1050, reason: 'not_found' }]),
    );
    const { store, check } = make(rows, feed);

    await check.check({ timelineId: 11, phaseYear: 2026 });

    expect(store.writes).toHaveLength(1);
    expect(store.writes[0]!.writes).toEqual([
      { id: 51, state: 'removed' },
      ...Array.from({ length: 9 }, (_, i) => ({ id: 52 + i, state: null })),
    ]);
    expect(logged.some((l) => l.includes('"outcome":"lot_failed"'))).toBe(true);
  });

  it('logs the count by reason per lot and no result id', async () => {
    const feed = new FakeResultsFeed().script('details', (q) =>
      details(q, [
        { resultId: 193, reason: 'not_found' },
        { resultId: 182, reason: 'not_submitted' },
        { resultId: 179, reason: 'other_phase' },
      ]),
    );
    const { check } = make(
      [
        { id: 1, resultId: 193 },
        { id: 2, resultId: 182 },
        { id: 3, resultId: 179 },
        { id: 4, resultId: 150 },
      ],
      feed,
    );

    await check.check({ timelineId: 11, phaseYear: 2026, loadId: 5 });

    const line = JSON.parse(
      logged.find((l) => l.includes('lot_checked'))!,
    ) as Record<string, unknown>;
    expect(line).toEqual({
      event: 'ingestion',
      route: 'reporting_check',
      loadId: 5,
      timelineId: 11,
      outcome: 'lot_checked',
      lot: 1,
      served: 1,
      removed: 1,
      notSubmitted: 1,
      other: 1,
    });
    expect(logged.join('')).not.toMatch(/193|182|179|150/);
  });

  it('does nothing in Reporting when no membership is selected (the clear still runs)', async () => {
    const feed = new FakeResultsFeed();
    const { store, check } = make([], feed);
    await check.check({ timelineId: 11, phaseYear: 2026 });
    expect(feed.calls).toEqual([]);
    expect(store.writes).toEqual([]);
    expect(store.clears).toEqual([11]);
  });

  it('clears the resubmitted states of the timeline first and logs the count, no ids (D-3)', async () => {
    const feed = new FakeResultsFeed();
    const { store, check } = make([], feed);
    store.clearCount = 3;
    await check.check({ timelineId: 11, phaseYear: 2026, loadId: 5 });
    expect(store.clears).toEqual([11]);
    expect(
      JSON.parse(logged.find((l) => l.includes('states_cleared'))!),
    ).toEqual({
      event: 'ingestion',
      route: 'reporting_check',
      loadId: 5,
      timelineId: 11,
      outcome: 'states_cleared',
      cleared: 3,
    });
  });

  it('a clear that throws is logged and the lots still run and write', async () => {
    const feed = new FakeResultsFeed().script('details', (q) =>
      details(q, [{ resultId: 193, reason: 'not_found' }]),
    );
    const { store, check } = make([{ id: 1, resultId: 193 }], feed);
    store.clearFails = true;
    await check.check({ timelineId: 11, phaseYear: 2026 });
    expect(logged.some((l) => l.includes('"outcome":"clear_failed"'))).toBe(
      true,
    );
    expect(store.writes).toEqual([
      { checkedAt: NOW, writes: [{ id: 1, state: 'removed' }] },
    ]);
  });
});
