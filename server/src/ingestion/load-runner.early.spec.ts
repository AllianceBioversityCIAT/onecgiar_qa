// @akili-spec changes/move-ahead-early
import { Logger } from '@nestjs/common';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import { FakeSnapshotStore } from '../../test/support/fake-snapshot-store.js';
import {
  InMemoryLoadsDatabase,
  InMemoryLoadsTransactions,
} from '../../test/support/in-memory-loads.js';
import type { FieldCatalogSource } from '../admin-config/field-config/field-catalog.ports.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { snapshotSortSuffix } from '../database/dynamodb/entities/result-snapshot.entity.js';
import type { Cycle } from '../database/drizzle/schema/cycles.js';
import type { TimelineLoad } from '../database/drizzle/schema/timeline-loads.js';
import type { TimelineResult } from '../database/drizzle/schema/timeline-results.js';
import { DEFAULT_KP_RULES } from './kp-classifier.js';
import { EMPTY_SUMMARY, type LoadSummary } from './load-rules.js';
import { LoadRunner } from './load-runner.js';
import { LoadsUnitOfWork } from './loads.unit-of-work.js';
import { ReportingStateCheck } from './reporting-state.check.js';
import type {
  FeedDetailsQuery,
  FeedIntakeQuery,
  FeedListItem,
} from './results-feed.port.js';

// MAE-R-2 (the run), MAE-R-5 (waiting results of other cells stay untouched),
// MAE-R-6 and design 7.3 at the runner (T-4). The world is the in-memory loads
// world over the real unit of work and the REAL Reporting-state check (wrapped
// in a spy, so a call is counted while its writes still happen: a mutation of
// the early skip shows as a state on a waiting row, not as a vanished spy).
// Expected values are literals of the fixture below, none read from the code.
//
// Timeline 11, every row returned at RETURNED_AT in round 1. The chosen cells
// are SP03 policy_change (program 3) and SP09 innovation_development (9):
//   5001  SP03  back (resubmitted)                         -> moves
//   5002  SP03  back                                       -> moves
//   5003  SP09  back                                       -> moves
//   5004  SP09  back in the feed, unsubmitted at intake    -> skipped, stays
//   5008  SP03  back, listed now under program 1 (DD-2)    -> moves
//   5005  SP01  waiting (not resubmitted)                  -> untouched
//   5006  SP01  resubmitted, but its cell is not chosen    -> untouched
//   5007  new to QA, listed, in no chosen cell             -> never taken

const NOW = new Date('2026-11-10T08:00:00.000Z');
const RETURNED_AT = '2026-11-05T10:00:00.000Z';
const LATER = '2026-11-05T10:00:01.000Z';
const ROUND_1_LOAD = 7;
const minute = (value: string) => value as RomeMinute;

const FAKE = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'Date',
] as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...FAKE] });
  vi.setSystemTime(NOW);
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {});
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Result 1001 comes back from the details as a MELIA journal article (KPM-R-1). */
const EARLY_KP_ID = 1001;
const EARLY_KP_VALUES = {
  title: 'result 1001',
  'knowledge_product.type': 'Journal Article',
  'knowledge_product.is_melia': true,
};

const CHOSEN = [
  { programId: 3, resultTypeKey: 'policy_change' },
  { programId: 9, resultTypeKey: 'innovation_development' },
];

function cycleRow(): Cycle {
  const created = new Date('2026-10-01T09:00:00.000Z');
  return {
    id: 1,
    year: 2026,
    status: 'active',
    activeKey: 1,
    createdAt: created,
    createdBy: 1,
    activatedAt: created,
    activatedBy: 1,
    closedAt: null,
    closedBy: null,
    reportingPhaseId: null,
    reportingIpsrPhaseId: null,
  };
}

function addTimeline(world: InMemoryLoadsDatabase) {
  const created = new Date('2026-10-01T09:00:00.000Z');
  world.admin.timelines.push({
    id: 11,
    cycleId: 1,
    name: 'July 2026',
    kind: 'additional',
    officialKey: null,
    allPrograms: true,
    allResultTypes: true,
    createdAt: created,
    createdBy: 1,
    version: 1,
    updatedAt: null,
    updatedBy: null,
  });
  const audiences = ['assessors', 'programs', 'lead_assessors'] as const;
  const moments = [
    ['2026-11-02T09:00', '2026-11-20T17:30'],
    ['2026-11-23T09:00', '2026-12-04T17:30'],
    ['2026-12-07T09:00', '2026-12-18T17:30'],
  ] as const;
  moments.forEach(([opensAt, closesAt], index) => {
    world.admin.steps.push({
      id: 110 + index + 1,
      timelineId: 11,
      position: index + 1,
      name: `Step ${index + 1}`,
      audience: audiences[index]!,
      opensAt: minute(opensAt),
      closesAt: minute(closesAt),
      round: index === 2 ? 2 : 1,
      requiresLoad: index === 0,
    });
  });
}

function loadRow(
  id: number,
  overrides: Partial<TimelineLoad> = {},
): TimelineLoad {
  const row: TimelineLoad = {
    id,
    cycleId: 1,
    timelineId: 11,
    timelineStepId: 113,
    stepPosition: 3,
    round: 2,
    phaseYear: 2026,
    scope: {
      allPrograms: true,
      programIds: [],
      allResultTypes: true,
      resultTypeKeys: [],
    },
    status: 'running',
    runningKey: null,
    total: null,
    processed: 0,
    summary: { ...EMPTY_SUMMARY, round: 2 } as unknown as Record<
      string,
      unknown
    >,
    failureReason: null,
    startedBy: 9,
    startedAt: NOW,
    heartbeatAt: NOW,
    finishedAt: null,
    requestId: `req-${id}`,
    earlyCells: null,
    ...overrides,
  };
  row.runningKey = row.status === 'running' ? row.cycleId : null;
  return row;
}

function returnedRow(
  id: number,
  code: number,
  programClarisaId: number,
  resultTypeKey: string,
): TimelineResult {
  return {
    id,
    cycleId: 1,
    timelineId: 11,
    loadId: ROUND_1_LOAD,
    resultCode: code,
    resultId: code - 4000,
    phaseYear: 2026,
    programClarisaId,
    resultTypeKey,
    status: 'pending',
    kpGroup: null,
    awaitsStep: null,
    movedToStepTwoAt: null,
    stepTwoMoveId: null,
    snapshotSk: `SNAP#${snapshotSortSuffix({
      phaseYear: 2026,
      cycleId: 1,
      timelineId: 11,
      loadId: ROUND_1_LOAD,
    })}`,
    snapshotHash: 'a'.repeat(64),
    catalogVersion: '1.29',
    createdAt: new Date('2026-11-03T09:00:00.000Z'),
    endedAt: new Date(RETURNED_AT),
    endReason: 'returned',
    activeKey: null,
    entryRound: 1,
    previousMembershipId: null,
    changedFields: null,
    title: null,
    reportingState: null,
    reportingCheckedAt: null,
    movedEarlyAt: null,
    kpType: null,
    kpTypeKey: null,
    kpIsMelia: null,
  };
}

const feedItem = (
  n: number,
  program: { clarisaId: number; code: string },
  resultTypeKey: string,
  submittedAt: string | null,
): FeedListItem => ({
  resultId: 1000 + n,
  resultCode: 5000 + n,
  program,
  resultTypeKey,
  submittedAt,
});

const SP01 = { clarisaId: 1, code: 'SP01' };
const SP03 = { clarisaId: 3, code: 'SP03' };
const SP09 = { clarisaId: 9, code: 'SP09' };

/** The rows and the feed of the header comment. Result id = code - 4000. */
async function mixedWorld() {
  const world = new InMemoryLoadsDatabase();
  world.admin.cycles.push(cycleRow());
  addTimeline(world);
  const rows = [
    returnedRow(1, 5001, 3, 'policy_change'),
    returnedRow(2, 5002, 3, 'policy_change'),
    returnedRow(3, 5003, 9, 'innovation_development'),
    returnedRow(4, 5004, 9, 'innovation_development'),
    returnedRow(5, 5005, 1, 'policy_change'),
    returnedRow(6, 5006, 1, 'policy_change'),
    returnedRow(8, 5008, 3, 'policy_change'),
  ];
  world.results.push(...rows);
  const listed: FeedListItem[] = [
    feedItem(1, SP03, 'policy_change', LATER),
    feedItem(2, SP03, 'policy_change', LATER),
    feedItem(3, SP09, 'innovation_development', LATER),
    feedItem(4, SP09, 'innovation_development', LATER),
    feedItem(5, SP01, 'policy_change', RETURNED_AT),
    feedItem(6, SP01, 'policy_change', LATER),
    feedItem(7, SP03, 'policy_change', null),
    // Resubmitted under another program: the cell stays the round-1 one (DD-2).
    feedItem(8, SP01, 'policy_change', LATER),
  ];
  const snapshots = new FakeSnapshotStore();
  for (const row of rows) {
    await snapshots.put({
      resultCode: row.resultCode,
      resultId: row.resultId,
      phaseYear: 2026,
      cycleId: 1,
      timelineId: 11,
      loadId: ROUND_1_LOAD,
      resultTypeKey: row.resultTypeKey,
      programClarisaId: row.programClarisaId,
      catalogVersion: '1.29',
      hash: row.snapshotHash,
      loadedAt: '2026-11-03T09:00:00.000Z',
      values: { title: 'old' },
    });
  }
  const feed = new FakeResultsFeed();
  feed.script('list', {
    phase: 2026,
    page: 1,
    pageSize: 200,
    total: listed.length,
    breakdown: { byProgram: [], byResultType: [] },
    items: listed,
  });
  // Reporting unsubmitted 5004 after the matrix was read; 5005 is not submitted.
  feed.script('intake', (q: FeedIntakeQuery) => ({
    phaseYear: q.phaseYear,
    taken: q.resultIds
      .filter((id) => id !== 1004)
      .map((id) => ({ resultId: id, resultCode: id + 4000, changed: true })),
    notTaken: q.resultIds
      .filter((id) => id === 1004)
      .map((id) => ({
        resultId: id,
        resultCode: id + 4000,
        reason: 'not_submitted',
      })),
  }));
  const typeOf = new Map(listed.map((i) => [i.resultId, i.resultTypeKey]));
  feed.script('details', (q: FeedDetailsQuery) => ({
    phase: q.phaseYear,
    catalogVersion: '1.29',
    results: q.resultIds
      .filter((id) => id !== 1005)
      .map((id) => ({
        resultId: id,
        resultCode: id + 4000,
        resultTypeKey:
          id === EARLY_KP_ID
            ? 'knowledge_product'
            : (typeOf.get(id) ?? 'policy_change'),
        values:
          id === EARLY_KP_ID ? EARLY_KP_VALUES : { title: `result ${id}` },
      })),
    notEligible: q.resultIds
      .filter((id) => id === 1005)
      .map((id) => ({ resultId: id, reason: 'not_submitted' })),
  }));
  return { world, rows, feed, snapshots };
}

async function build(earlyCells: TimelineLoad['earlyCells']) {
  const { world, rows, feed, snapshots } = await mixedWorld();
  world.loads.push(loadRow(1, { earlyCells }));
  const check = new ReportingStateCheck(world.store, feed, () => new Date());
  const checkSpy = vi.spyOn(check, 'check');
  const catalogs = {
    forYear: vi.fn(async () => ({ catalogVersion: '1.29' }) as never),
    refresh: vi.fn(async () => ({ catalogVersion: '1.29' }) as never),
  } satisfies FieldCatalogSource;
  const runner = new LoadRunner(
    new LoadsUnitOfWork(new InMemoryLoadsTransactions(world)),
    world.store,
    feed,
    snapshots,
    catalogs,
    DEFAULT_KP_RULES,
    () => new Date(),
    undefined,
    undefined,
    check,
  );
  return { world, rows, feed, runner, checkSpy };
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

async function runLoad(ctx: Awaited<ReturnType<typeof build>>, loadId = 1) {
  const load = () => ctx.world.loads.find((l) => l.id === loadId)!;
  ctx.runner.run(loadId);
  for (let i = 0; i < 3000 && load().status === 'running'; i++) {
    await vi.advanceTimersByTimeAsync(0);
    await turn();
  }
  return load();
}

const summaryOf = (load: TimelineLoad) =>
  load.summary as unknown as LoadSummary;
const byNumber = (a: number, b: number) => a - b;
const roundTwoCodes = (world: InMemoryLoadsDatabase) =>
  world.results
    .filter((r) => r.entryRound === 2)
    .map((r) => r.resultCode)
    .sort(byNumber);
const rowOf = (world: InMemoryLoadsDatabase, code: number) =>
  world.results.find((r) => r.resultCode === code && r.entryRound === 1)!;

describe('an early run (MAE-R-2, design 7.3)', () => {
  it('Move SAAF and S4I: only the back candidates of the chosen cells get round-2 rows, stamped with the load time', async () => {
    const ctx = await build(CHOSEN);

    const load = await runLoad(ctx);

    expect(load.status).toBe('completed');
    // 5008 moves through its round-1 cell although the feed now names program 1.
    expect(roundTwoCodes(ctx.world)).toEqual([5001, 5002, 5003, 5008]);
    const moved = ctx.world.results.filter((r) => r.entryRound === 2);
    expect(moved.every((r) => r.loadId === 1)).toBe(true);
    expect(moved.map((r) => r.movedEarlyAt)).toEqual([NOW, NOW, NOW, NOW]);
    expect(summaryOf(load)).toMatchObject({
      round: 2,
      loaded: 4,
      loadedResubmitted: 4,
      skipped: { not_submitted: 1 },
    });
  });

  it('only the candidates of the chosen cells are listed, counted and asked about: total and progress describe the move (DD-4, P-16)', async () => {
    const ctx = await build(CHOSEN);

    const load = await runLoad(ctx);

    expect(load.total).toBe(5);
    expect(load.processed).toBe(5);
    // Never an SP01 result and never the result new to QA.
    expect(
      (ctx.feed.callsOf('intake')[0] as FeedIntakeQuery).resultIds.sort(
        byNumber,
      ),
    ).toEqual([1001, 1002, 1003, 1004, 1008]);
    expect(
      (ctx.feed.callsOf('details')[0] as FeedDetailsQuery).resultIds.sort(
        byNumber,
      ),
    ).toEqual([1001, 1002, 1003, 1008]);
  });

  it('a result of an unchosen cell is untouched, even when it was resubmitted (MAE-R-2: no unchosen cell)', async () => {
    const ctx = await build(CHOSEN);
    const before = structuredClone(rowOf(ctx.world, 5006));

    await runLoad(ctx);

    expect(rowOf(ctx.world, 5006)).toEqual(before);
    expect(
      ctx.world.results.some(
        (r) => r.resultCode === 5006 && r.entryRound === 2,
      ),
    ).toBe(false);
    // The result new to QA was never taken: a normal load would have.
    expect(ctx.world.results.some((r) => r.resultCode === 5007)).toBe(false);
  });

  it('Waiting results of other cells stay untouched: SP01 keeps its rows and its reporting state, and Reporting is not asked (MAE-R-5, J-1)', async () => {
    const ctx = await build(CHOSEN);
    const before = structuredClone(rowOf(ctx.world, 5005));

    await runLoad(ctx);

    expect(rowOf(ctx.world, 5005).reportingState).toBeNull();
    expect(rowOf(ctx.world, 5005).reportingCheckedAt).toBeNull();
    expect(rowOf(ctx.world, 5005)).toEqual(before);
    expect(ctx.checkSpy).not.toHaveBeenCalled();
    // No details call ever named an SP01 result (the check would have).
    const asked = ctx.feed
      .callsOf('details')
      .flatMap((q) => (q as FeedDetailsQuery).resultIds);
    expect(asked).not.toContain(1005);
    expect(asked).not.toContain(1006);
  });

  it("A result leaves the submitted state meanwhile: it is skipped with Reporting's reason and stays in round 1, the rest of its cell moves", async () => {
    const ctx = await build(CHOSEN);

    const load = await runLoad(ctx);

    expect(summaryOf(load).skipped).toEqual({ not_submitted: 1 });
    expect(
      ctx.world.results.some(
        (r) => r.resultCode === 5004 && r.entryRound === 2,
      ),
    ).toBe(false);
    expect(rowOf(ctx.world, 5004).endReason).toBe('returned');
    // 5003 shares the SP09 cell with 5004 and moved.
    expect(roundTwoCodes(ctx.world)).toContain(5003);
  });

  it('the stored returnedNotResubmitted stays timeline-wide: 5004, 5005 and 5006 (P-17)', async () => {
    const ctx = await build(CHOSEN);

    const load = await runLoad(ctx);

    expect(summaryOf(load).returnedNotResubmitted.total).toBe(3);
  });
});

describe('the KP fields of an early move (KPM-R-1)', () => {
  it('a KP moved early carries its type and MELIA; a non-KP moved with it carries null', async () => {
    const ctx = await build(CHOSEN);

    await runLoad(ctx);

    const moved = ctx.world.results.filter((r) => r.entryRound === 2);
    const kp = moved.find((r) => r.resultCode === 5001)!;
    const other = moved.find((r) => r.resultCode === 5002)!;
    expect([kp.kpType, kp.kpTypeKey, kp.kpIsMelia]).toEqual([
      'Journal Article',
      'journal_article',
      true,
    ]);
    expect([other.kpType, other.kpTypeKey, other.kpIsMelia]).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('the normal round-2 load after an early move (MAE-R-6)', () => {
  it('skips the moved results as already in this timeline, takes the rest, and runs the Reporting-state check as today', async () => {
    const ctx = await build(CHOSEN);
    await runLoad(ctx);
    expect(ctx.checkSpy).not.toHaveBeenCalled();
    ctx.world.loads.push(loadRow(2));

    const load = await runLoad(ctx, 2);

    expect(load.status).toBe('completed');
    // 5001, 5002, 5003 and 5008 are not taken twice.
    expect(summaryOf(load).skipped).toMatchObject({
      ALREADY_IN_THIS_TIMELINE: 4,
      RETURNED_NOT_RESUBMITTED: 1,
      not_submitted: 1,
    });
    expect(
      ctx.world.results.filter((r) => r.entryRound === 2 && r.loadId === 1),
    ).toHaveLength(4);
    // Only the unchosen resubmitted result and the new one enter now, unstamped.
    const entered = ctx.world.results.filter(
      (r) => r.entryRound === 2 && r.loadId === 2,
    );
    expect(entered.map((r) => r.resultCode).sort(byNumber)).toEqual([
      5006, 5007,
    ]);
    expect(entered.every((r) => r.movedEarlyAt == null)).toBe(true);
    // Today's timing: the first normal round-2 load is where the check starts.
    expect(ctx.checkSpy).toHaveBeenCalledTimes(1);
    expect(rowOf(ctx.world, 5005).reportingState).toBe('not_submitted');
  });
});

describe('a catch-up run in the Lead step (round-two-move-existing-only)', () => {
  const IN_STEP_3 = new Date('2026-12-08T08:00:00.000Z');

  it('takes the same back candidates, stamps none as moved early, and asks Reporting like a normal round-2 load', async () => {
    vi.setSystemTime(IN_STEP_3);
    const ctx = await build(CHOSEN);
    // RCC-R-1: every back candidate of the chosen cells has a core comment here.
    for (const code of [5001, 5002, 5003, 5008]) {
      ctx.world.coreCommentedCodes.add(code);
    }
    // The catch-up is decided by the minute the load was started (judged under the lock).
    ctx.world.loads[0]!.startedAt = IN_STEP_3;

    const load = await runLoad(ctx);

    expect(load.status).toBe('completed');
    expect(roundTwoCodes(ctx.world)).toEqual([5001, 5002, 5003, 5008]);
    const entered = ctx.world.results.filter((r) => r.entryRound === 2);
    expect(entered.every((r) => r.movedEarlyAt == null)).toBe(true);
    expect(ctx.checkSpy).toHaveBeenCalledTimes(1);
    // Never the result new to QA.
    expect(ctx.world.results.some((r) => r.resultCode === 5007)).toBe(false);
  });
});

// @akili-spec changes/round-two-core-comments-only (RCC-R-1, design 6.2, DD-4)
describe('the core-comment rule at the run (RCC-R-1)', () => {
  const IN_STEP_3 = new Date('2026-12-08T08:00:00.000Z');

  it('a catch-up run asks for core-commented candidates and takes the core result, not the non-core one of the same feed', async () => {
    vi.setSystemTime(IN_STEP_3);
    const ctx = await build(CHOSEN);
    ctx.world.loads[0]!.startedAt = IN_STEP_3;
    // 5001, 5003 and 5008 have a core comment; 5002 (same cell as 5001, back in
    // the feed too) has only non-core ones.
    for (const code of [5001, 5003, 5008]) {
      ctx.world.coreCommentedCodes.add(code);
    }
    const asked = vi.spyOn(ctx.world.store, 'findEarlyCandidateCodes');

    const load = await runLoad(ctx);

    expect(load.status).toBe('completed');
    expect(asked).toHaveBeenCalledWith(11, { coreCommentsOnly: true });
    expect(roundTwoCodes(ctx.world)).toEqual([5001, 5003, 5008]);
    expect(
      (ctx.feed.callsOf('intake')[0] as FeedIntakeQuery).resultIds.sort(
        byNumber,
      ),
    ).not.toContain(1002);
    // Left exactly as it was: still a returned round-1 row with no round-2 row.
    expect(rowOf(ctx.world, 5002).endReason).toBe('returned');
  });

  it('a run outside the Lead window (step-2 to 3 early move) asks without the rule and takes both', async () => {
    const ctx = await build(CHOSEN);
    const asked = vi.spyOn(ctx.world.store, 'findEarlyCandidateCodes');

    await runLoad(ctx);

    expect(asked).toHaveBeenCalledWith(11, { coreCommentsOnly: false });
    expect(roundTwoCodes(ctx.world)).toEqual([5001, 5002, 5003, 5008]);
  });
});
