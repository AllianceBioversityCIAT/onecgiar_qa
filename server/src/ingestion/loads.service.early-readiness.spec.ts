// @akili-spec changes/move-ahead-early
import { Logger } from '@nestjs/common';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import { InMemoryAdminConfigDatabase } from '../../test/support/in-memory-admin-config.js';
import { FakeClock } from '../../test/support/in-memory-idempotency.js';
import {
  InMemoryLoadsDatabase,
  InMemoryLoadsTransactions,
} from '../../test/support/in-memory-loads.js';
import { TimelineNotFoundError } from '../admin-config/admin-config.errors.js';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { Cycle } from '../database/drizzle/schema/cycles.js';
import type { TimelineResult } from '../database/drizzle/schema/timeline-results.js';
import { UpstreamUnavailableError } from '../users/catalogs/catalogs.errors.js';
import { DEFAULT_KP_RULES } from './kp-classifier.js';
import { LoadsService } from './loads.service.js';
import { LoadsUnitOfWork } from './loads.unit-of-work.js';
import {
  FeedError,
  type FeedListItem,
  type FeedListQuery,
  type FeedPage,
} from './results-feed.port.js';

// MAE-R-1 at the service: the time gate's reasons, the matrix returned in every
// case (also when no move is possible), one feed read, and nothing written.
// Timeline 11 has three steps: step 1 (assessors) 2026-11-02..20, step 2
// (programs) 2026-11-23..12-04, step 3 (lead_assessors) 2026-12-07..18.
// Expected values are literals.

const ctx: AdminConfigContext = { actorId: 9, requestId: 'req-1' };
const minute = (value: string) => value as RomeMinute;
/** Rome is UTC+1 in these weeks: 09:00 Rome is 08:00Z. */
const AT_STEP_2 = new Date('2026-11-25T08:00:00.000Z');
const RETURNED_AT = new Date('2026-11-24T10:00:00.000Z');
const AFTER_RETURN = '2026-11-25T01:00:00.000Z';
const BEFORE_RETURN = '2026-11-23T00:00:00.000Z';

beforeEach(() => {
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {});
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

function cycleRow(id: number, status: Cycle['status']): Cycle {
  const created = new Date('2026-10-01T09:00:00.000Z');
  return {
    id,
    year: 2025 + id,
    status,
    activeKey: status === 'active' ? 1 : null,
    createdAt: created,
    createdBy: 1,
    activatedAt: created,
    activatedBy: 1,
    closedAt: status === 'closed' ? created : null,
    closedBy: status === 'closed' ? 1 : null,
    reportingPhaseId: null,
    reportingIpsrPhaseId: null,
  };
}

function addTimeline(
  admin: InMemoryAdminConfigDatabase,
  seed: { id: number; cycleId: number; lastCloses?: string },
): void {
  const created = new Date('2026-10-01T09:00:00.000Z');
  admin.timelines.push({
    id: seed.id,
    cycleId: seed.cycleId,
    name: `Timeline ${seed.id}`,
    kind: 'additional',
    officialKey: null,
    allPrograms: false,
    allResultTypes: false,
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
    ['2026-12-07T09:00', seed.lastCloses ?? '2026-12-18T17:30'],
  ] as const;
  moments.forEach(([opensAt, closesAt], index) => {
    admin.steps.push({
      id: seed.id * 10 + index + 1,
      timelineId: seed.id,
      position: index + 1,
      name: `Step ${index + 1}`,
      audience: audiences[index]!,
      opensAt: minute(opensAt),
      closesAt: minute(closesAt),
      round: index === 2 ? 2 : 1,
      requiresLoad: index === 0,
    });
  });
  admin.programs.push(
    { timelineId: seed.id, programId: 2 },
    { timelineId: seed.id, programId: 3 },
  );
  admin.resultTypes.push({
    timelineId: seed.id,
    resultTypeKey: 'policy_change',
  });
}

function seedWorld() {
  const world = new InMemoryLoadsDatabase();
  world.admin.cycles.push(cycleRow(1, 'active'), cycleRow(3, 'closed'));
  addTimeline(world.admin, { id: 11, cycleId: 1 });
  addTimeline(world.admin, { id: 31, cycleId: 3 });
  return world;
}

/** A round-1 membership of timeline 11; `over` shapes it (returned, marked, round 2, ...). */
function addRow(
  world: InMemoryLoadsDatabase,
  resultCode: number,
  over: Partial<TimelineResult>,
): TimelineResult {
  const row: TimelineResult = {
    id: world.nextResultId(),
    cycleId: 1,
    timelineId: 11,
    loadId: 40,
    resultCode,
    resultId: resultCode + 4000,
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
    ...over,
  };
  world.results.push(row);
  return row;
}

const feedItem = (
  resultCode: number,
  submittedAt: string,
  program = { clarisaId: 3, code: 'SP03' },
): FeedListItem => ({
  resultId: resultCode + 4000,
  resultCode,
  program,
  resultTypeKey: 'policy_change',
  submittedAt,
});

function pagedList(items: FeedListItem[]) {
  return (q: FeedListQuery): FeedPage => ({
    phase: q.phaseYear,
    page: q.page ?? 1,
    pageSize: q.pageSize ?? 200,
    total: items.length,
    breakdown: { byProgram: [], byResultType: [] },
    items: items.slice(
      ((q.page ?? 1) - 1) * (q.pageSize ?? 200),
      (q.page ?? 1) * (q.pageSize ?? 200),
    ),
  });
}

function build(
  options: {
    world?: InMemoryLoadsDatabase;
    items?: FeedListItem[];
    now?: Date;
    catalog?: {
      list: () => Promise<Array<{ id: number; code: string; name: string }>>;
    };
  } = {},
) {
  const world = options.world ?? seedWorld();
  const feed = new FakeResultsFeed().script(
    'list',
    pagedList(options.items ?? []),
  );
  const clock = new FakeClock(options.now ?? AT_STEP_2);
  const service = new LoadsService(
    new LoadsUnitOfWork(new InMemoryLoadsTransactions(world)),
    world.store,
    world.admin.timelineStore,
    feed,
    DEFAULT_KP_RULES,
    { run: () => {} },
    clock.now,
    options.catalog,
  );
  return { world, feed, service, clock };
}

describe('LoadsService.earlyReadiness (MAE-R-1)', () => {
  it('December testing batch in step 2: every SP03 cell is ready, an SP02 cell with a waiting result is not, the answer says a move is possible, and nothing is written', async () => {
    const world = seedWorld();
    // SP03: 2 back. SP02: 1 back and 1 waiting.
    addRow(world, 3001, { programClarisaId: 3 });
    addRow(world, 3002, { programClarisaId: 3 });
    addRow(world, 2001, { programClarisaId: 2 });
    addRow(world, 2002, { programClarisaId: 2 });
    const { service, feed } = build({
      world,
      items: [
        feedItem(3001, AFTER_RETURN),
        feedItem(3002, AFTER_RETURN),
        feedItem(2001, AFTER_RETURN, { clarisaId: 2, code: 'SP02' }),
        feedItem(2002, BEFORE_RETURN, { clarisaId: 2, code: 'SP02' }),
      ],
    });
    const writesBefore = world.history.length;

    const view = await service.earlyReadiness(ctx, 11);

    expect(view).toEqual({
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
    // One feed read of the timeline's scope; nothing written.
    expect(feed.callsOf('list')).toHaveLength(1);
    expect(feed.callsOf('list')[0]).toMatchObject({
      phaseYear: 2026,
      programIds: [2, 3],
      resultTypeKeys: ['policy_change'],
    });
    expect(world.history).toHaveLength(writesBefore);
  });

  it('a carried result whose step-1 assessment ended is not carried; an open one is', async () => {
    const world = seedWorld();
    const mark = new Date('2026-11-23T08:00:00.000Z');
    addRow(world, 3101, {
      endedAt: null,
      endReason: null,
      activeKey: '1#3101',
      roundOneUnfinishedAt: mark,
    });
    const ended = addRow(world, 3102, {
      endedAt: null,
      endReason: null,
      activeKey: '1#3102',
      roundOneUnfinishedAt: mark,
    });
    (ended as TimelineResult & { assessmentEnded?: boolean }).assessmentEnded =
      true;
    const { service } = build({
      world,
      items: [feedItem(3101, BEFORE_RETURN), feedItem(3102, BEFORE_RETURN)],
    });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells).toEqual([
      expect.objectContaining({
        programId: 3,
        carried: 1,
        waiting: 0,
        ready: true,
      }),
    ]);
  });

  it('a result moved early is counted in the cell of its round-1 row', async () => {
    const world = seedWorld();
    const roundOne = addRow(world, 4001, { programClarisaId: 2 });
    addRow(world, 4001, {
      programClarisaId: 3,
      entryRound: 2,
      endedAt: null,
      endReason: null,
      activeKey: '1#4001',
      previousMembershipId: roundOne.id,
      movedEarlyAt: new Date('2026-11-25T07:00:00.000Z'),
    });
    const { service } = build({ world, items: [] });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells).toEqual([
      expect.objectContaining({ programId: 2, moved: 1, ready: false }),
    ]);
    expect(view.totals).toEqual({
      resubmitted: 0,
      carried: 0,
      waiting: 0,
      moved: 1,
    });
  });

  it('names a program the feed does not list from the catalog, and null when neither knows it', async () => {
    const world = seedWorld();
    addRow(world, 5001, { programClarisaId: 9 });
    addRow(world, 5002, { programClarisaId: 8 });
    const { service } = build({
      world,
      items: [
        feedItem(5001, AFTER_RETURN, { clarisaId: 2, code: 'SP02' }),
        feedItem(5002, AFTER_RETURN, { clarisaId: 2, code: 'SP02' }),
      ],
      catalog: {
        list: () => Promise.resolve([{ id: 9, code: 'SP09', name: 'Nine' }]),
      },
    });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells.map((c) => [c.programId, c.programCode])).toEqual([
      [8, null],
      [9, 'SP09'],
    ]);
  });

  it('a catalog that fails never fails the read', async () => {
    const world = seedWorld();
    addRow(world, 5003, { programClarisaId: 9 });
    const { service } = build({
      world,
      items: [feedItem(5003, AFTER_RETURN)],
      catalog: { list: () => Promise.reject(new Error('clarisa down')) },
    });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells).toEqual([
      expect.objectContaining({ programId: 9, programCode: null }),
    ]);
  });

  describe('why a move is not possible (the matrix is still returned, never an error)', () => {
    /** One back result of SP03 so that every case has a matrix to read. */
    function withOneBack(world = seedWorld()) {
      addRow(world, 6001, { programClarisaId: 3 });
      return world;
    }
    const items = [feedItem(6001, AFTER_RETURN)];
    const matrix = [
      expect.objectContaining({
        programId: 3,
        programCode: 'SP03',
        resubmitted: 1,
        ready: true,
      }),
    ];

    it.each([
      ['step 1 in force', '2026-11-10T08:00:00.000Z'],
      ['step 2 not started yet', '2026-11-22T08:00:00.000Z'],
      ['between step 2 and step 3', '2026-12-05T08:00:00.000Z'],
    ])('STEP_NOT_PROGRAMS: %s', async (_label, at) => {
      const { service } = build({
        world: withOneBack(),
        items,
        now: new Date(at),
      });

      const view = await service.earlyReadiness(ctx, 11);

      expect(view).toMatchObject({
        available: false,
        reason: 'STEP_NOT_PROGRAMS',
        target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
        cells: matrix,
      });
      expect(view).not.toHaveProperty('roundOneOpen');
    });

    it('round-two-move-existing-only: with the Lead step in force the move is available', async () => {
      const world = withOneBack();
      // RCC-R-1: in the Lead window a returned result needs a live core comment.
      world.coreCommentedCodes.add(6001);
      const { service } = build({
        world,
        items,
        now: new Date('2026-12-08T08:00:00.000Z'),
      });

      const view = await service.earlyReadiness(ctx, 11);

      expect(view).toMatchObject({
        available: true,
        target: { round: 2, stepPosition: 3, stepName: 'Step 3' },
        cells: matrix,
      });
      expect(view).not.toHaveProperty('reason');
    });

    it('ROUND_ONE_OPEN with the count when the step-1 close has not reached 2 round-1 results', async () => {
      const world = withOneBack();
      for (const code of [6101, 6102]) {
        addRow(world, code, {
          endedAt: null,
          endReason: null,
          activeKey: `1#${code}`,
        });
      }
      const { service } = build({ world, items });

      const view = await service.earlyReadiness(ctx, 11);

      expect(view).toMatchObject({
        available: false,
        reason: 'ROUND_ONE_OPEN',
        roundOneOpen: 2,
        cells: matrix,
      });
    });

    it('NO_LEAD_STEP with a null target when the timeline has no lead_assessors step', async () => {
      const world = withOneBack();
      world.admin.steps.splice(
        0,
        world.admin.steps.length,
        ...world.admin.steps.filter((s) => s.audience !== 'lead_assessors'),
      );
      const { service } = build({ world, items });

      const view = await service.earlyReadiness(ctx, 11);

      expect(view).toMatchObject({
        available: false,
        reason: 'NO_LEAD_STEP',
        target: null,
        cells: matrix,
      });
    });

    it('WINDOW_CLOSED after the closing minute of the last step', async () => {
      const { service } = build({
        world: withOneBack(),
        items,
        now: new Date('2026-12-18T16:31:00.000Z'),
      });

      const view = await service.earlyReadiness(ctx, 11);

      expect(view).toMatchObject({
        available: false,
        reason: 'WINDOW_CLOSED',
        cells: matrix,
      });
    });

    it('CYCLE_CLOSED when the cycle of the timeline is closed', async () => {
      const world = seedWorld();
      addRow(world, 6001, { cycleId: 3, timelineId: 31, activeKey: null });
      const { service } = build({ world, items });

      const view = await service.earlyReadiness(ctx, 31);

      expect(view).toMatchObject({
        available: false,
        reason: 'CYCLE_CLOSED',
        cells: matrix,
      });
    });
  });

  it('a timeline that does not exist is TimelineNotFoundError and the feed is not read', async () => {
    const { service, feed } = build();

    await expect(service.earlyReadiness(ctx, 999)).rejects.toBeInstanceOf(
      TimelineNotFoundError,
    );
    expect(feed.calls).toEqual([]);
  });

  it('a feed that is down is the same 503 as the preview, and nothing is written', async () => {
    const world = seedWorld();
    const feed = new FakeResultsFeed().script(
      'list',
      new FeedError('unavailable'),
    );
    const service = new LoadsService(
      new LoadsUnitOfWork(new InMemoryLoadsTransactions(world)),
      world.store,
      world.admin.timelineStore,
      feed,
      DEFAULT_KP_RULES,
      { run: () => {} },
      new FakeClock(AT_STEP_2).now,
    );

    await expect(service.earlyReadiness(ctx, 11)).rejects.toBeInstanceOf(
      UpstreamUnavailableError,
    );
    expect(world.history).toEqual([]);
  });
});

// @akili-spec changes/round-two-core-comments-only (RCC-R-1, RCC-R-2, design 6.2)
describe('LoadsService.earlyReadiness: the core-comment rule follows the window (RCC-R-1)', () => {
  const IN_STEP_2 = AT_STEP_2;
  const IN_STEP_3 = new Date('2026-12-08T08:00:00.000Z');

  /** SP03 policy_change: 7001 core-commented, 7002 non-core only; both back. */
  function twoBack() {
    const world = seedWorld();
    addRow(world, 7001, { programClarisaId: 3 });
    addRow(world, 7002, { programClarisaId: 3 });
    world.coreCommentedCodes.add(7001);
    return world;
  }
  const items = [feedItem(7001, AFTER_RETURN), feedItem(7002, AFTER_RETURN)];

  it('Lead window: the store is asked for core-commented candidates', async () => {
    const world = twoBack();
    const spy = vi.spyOn(world.store, 'findEarlyCandidateCodes');
    const { service } = build({ world, items, now: IN_STEP_3 });

    await service.earlyReadiness(ctx, 11);

    expect(spy).toHaveBeenCalledWith(11, { coreCommentsOnly: true });
  });

  it('programs window (step 2 -> 3): the store is asked without the rule', async () => {
    const world = twoBack();
    const spy = vi.spyOn(world.store, 'findEarlyCandidateCodes');
    const { service } = build({ world, items, now: IN_STEP_2 });

    await service.earlyReadiness(ctx, 11);

    expect(spy).toHaveBeenCalledWith(11, { coreCommentsOnly: false });
  });

  it('Lead window: a result with only non-core comments is absent from the cells and from the totals', async () => {
    const { service } = build({ world: twoBack(), items, now: IN_STEP_3 });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells).toEqual([
      expect.objectContaining({
        programId: 3,
        resubmitted: 1,
        waiting: 0,
        backCodes: [7001],
        waitingCodes: [],
        ready: true,
      }),
    ]);
    expect(view.totals).toEqual({
      resubmitted: 1,
      carried: 0,
      waiting: 0,
      moved: 0,
    });
  });

  it('programs window: both results count, whatever their comments (the rule is off)', async () => {
    const { service } = build({ world: twoBack(), items, now: IN_STEP_2 });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells[0]).toMatchObject({
      resubmitted: 2,
      backCodes: [7001, 7002],
    });
  });

  it('a cell with only a non-core result is absent in the Lead window', async () => {
    const world = seedWorld();
    addRow(world, 7101, { programClarisaId: 2 });
    const { service } = build({
      world,
      items: [feedItem(7101, AFTER_RETURN, { clarisaId: 2, code: 'SP02' })],
      now: IN_STEP_3,
    });

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.cells).toEqual([]);
    expect(view.totals).toEqual({
      resubmitted: 0,
      carried: 0,
      waiting: 0,
      moved: 0,
    });
  });
});
