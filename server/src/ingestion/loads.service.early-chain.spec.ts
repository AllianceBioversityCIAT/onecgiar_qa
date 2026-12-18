// @akili-spec changes/move-ahead-early-step-two
import { Logger } from '@nestjs/common';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import { FakeClock } from '../../test/support/in-memory-idempotency.js';
import {
  InMemoryLoadsDatabase,
  InMemoryLoadsTransactions,
} from '../../test/support/in-memory-loads.js';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { Cycle } from '../database/drizzle/schema/cycles.js';
import type { TimelineResult } from '../database/drizzle/schema/timeline-results.js';
import { DEFAULT_KP_RULES } from './kp-classifier.js';
import {
  EarlyCellsNotReadyError,
  EarlyStepNotProgramsError,
  LoadRoundOneOpenError,
} from './loads.errors.js';
import { LoadsService } from './loads.service.js';
import { LoadsUnitOfWork } from './loads.unit-of-work.js';
import type {
  FeedListItem,
  FeedListQuery,
  FeedPage,
} from './results-feed.port.js';

// MAS-R-6 (chain to step 3, one step at a time) at the service and the unit of
// work. Timeline 11: step 1 (assessors) 2026-11-02..20, step 2 (programs)
// 2026-11-23..12-04, step 3 (lead_assessors, id 113) 2026-12-07..18. SP03 was
// moved to step 2 and resubmitted; SP02 was never moved. Expected values are
// literals.

const ctx: AdminConfigContext = { actorId: 9, requestId: 'req-1' };
const minute = (value: string) => value as RomeMinute;
/** Rome is UTC+1 in these weeks: 09:00 Rome is 08:00Z. */
const AT_STEP_1 = new Date('2026-11-10T08:00:00.000Z');
/** Step 1 closed on the 20th at 17:30, step 2 opens on the 23rd: the gap. */
const IN_GAP = new Date('2026-11-21T09:00:00.000Z');
const AT_STEP_2 = new Date('2026-11-25T08:00:00.000Z');
const AFTER_STEP_2 = new Date('2026-12-05T09:00:00.000Z');
const AT_STEP_3 = new Date('2026-12-08T08:00:00.000Z');
const MOVED_AT = new Date('2026-11-09T09:00:00.000Z');
const ACKED_AT = new Date('2026-11-09T10:00:00.000Z');
const AFTER_RETURN = '2026-11-09T12:00:00.000Z';

const SP03 = { programId: 3, resultTypeKey: 'policy_change' };
const SP02 = { programId: 2, resultTypeKey: 'policy_change' };

beforeEach(() => {
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {});
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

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

function seedWorld() {
  const world = new InMemoryLoadsDatabase();
  world.admin.cycles.push(cycleRow());
  const created = new Date('2026-10-01T09:00:00.000Z');
  world.admin.timelines.push({
    id: 11,
    cycleId: 1,
    name: 'Timeline 11',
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
  world.admin.programs.push(
    { timelineId: 11, programId: 2 },
    { timelineId: 11, programId: 3 },
  );
  world.admin.resultTypes.push({
    timelineId: 11,
    resultTypeKey: 'policy_change',
  });
  return world;
}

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
    endedAt: ACKED_AT,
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
    ...over,
  };
  world.results.push(row);
  return row;
}

/** A round-1 result of the cell that a move ended: stamped, and Reporting has acknowledged (returned). */
const moved = (world: InMemoryLoadsDatabase, code: number, program: number) =>
  addRow(world, code, {
    programClarisaId: program,
    movedToStepTwoAt: MOVED_AT,
    stepTwoMoveId: 1,
  });

/** A round-1 result that the step-1 close ended instead of a move: returned, no stamp. */
const closeEnded = (
  world: InMemoryLoadsDatabase,
  code: number,
  program: number,
) => addRow(world, code, { programClarisaId: program });

/** A round-1 result still open in step 1: pending, not ended, nobody finished it. */
const open = (world: InMemoryLoadsDatabase, code: number, program: number) =>
  addRow(world, code, {
    programClarisaId: program,
    endedAt: null,
    endReason: null,
    activeKey: `1#${code}`,
  });

const feedItem = (
  resultCode: number,
  program: 2 | 3,
  submittedAt = AFTER_RETURN,
): FeedListItem => ({
  resultId: resultCode + 4000,
  resultCode,
  program: { clarisaId: program, code: `SP0${program}` },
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
    items,
  });
}

function build(world: InMemoryLoadsDatabase, items: FeedListItem[], now: Date) {
  const feed = new FakeResultsFeed().script('list', pagedList(items));
  const clock = new FakeClock(now);
  const runs: number[] = [];
  const uow = new LoadsUnitOfWork(new InMemoryLoadsTransactions(world));
  const service = new LoadsService(
    uow,
    world.store,
    world.admin.timelineStore,
    feed,
    DEFAULT_KP_RULES,
    { run: (loadId: number) => void runs.push(loadId) },
    clock.now,
  );
  return { service, uow, runs };
}

/** Everything a start could write, as one comparable value. */
const writesOf = (world: InMemoryLoadsDatabase) => ({
  history: [...world.history, ...world.admin.history],
  loads: world.loads.length,
  results: world.results.length,
  audit: world.admin.auditEvents.length,
  version: world.admin.timelines.find((t) => t.id === 11)!.version,
});

const refusal = async (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => error,
  );

/**
 * SP03 was moved to step 2 (two results, both back); SP02 was never moved: one
 * result still open in step 1. A timeline-wide open count would read 1.
 */
function chainedWorld() {
  const world = seedWorld();
  moved(world, 3001, 3);
  moved(world, 3002, 3);
  open(world, 2001, 2);
  const items = [feedItem(3001, 3), feedItem(3002, 3)];
  return { world, items };
}

/** SP03 mixes a moved result with one the step-1 close ended: the gap case. */
function mixedWorld() {
  const world = seedWorld();
  moved(world, 3001, 3);
  closeEnded(world, 3002, 3);
  const items = [feedItem(3001, 3), feedItem(3002, 3)];
  return { world, items };
}

describe('MAS-R-6 scenario "KPs chained": a moved cell chains to the Lead step while the timeline is in step 1 by date', () => {
  it.each([
    ['step 1 in progress', AT_STEP_1],
    ['step 1 closed, step 2 still upcoming', IN_GAP],
  ])(
    '%s: the start is accepted as round 2 on the Lead step, although another cell still has an open round-1 result (the count judges the chosen cells only)',
    async (_label, now) => {
      const { world, items } = chainedWorld();
      const { service, runs } = build(world, items, now);

      const started = await service.start(ctx, 11, [SP03]);

      expect(started).toEqual({ id: 1, status: 'running' });
      expect(world.loads).toHaveLength(1);
      expect(world.loads[0]).toMatchObject({
        timelineStepId: 113,
        stepPosition: 3,
        round: 2,
        status: 'running',
        earlyCells: [SP03],
      });
      expect(runs).toEqual([1]);
    },
  );

  it('the unit of work alone (under the lock) accepts it too', async () => {
    const { world } = chainedWorld();
    const { uow } = build(world, [], AT_STEP_1);

    const result = await uow.start({
      cycleId: 1,
      timelineId: 11,
      actorId: 9,
      requestId: 'req-uow',
      now: AT_STEP_1,
      earlyCells: [SP03],
    });

    expect(result).toMatchObject({ kind: 'started' });
    expect(world.loads[0]).toMatchObject({ round: 2, stepPosition: 3 });
  });

  it('a chosen cell with an open round-1 result is still refused with the count of the chosen cells only', async () => {
    // SP03 is chained, but one more of its results is moved AND still open
    // (the odd state: stamped yet pending and not ended in the assessment).
    const { world, items } = chainedWorld();
    open(world, 3003, 3).movedToStepTwoAt = MOVED_AT;
    const { service } = build(world, items, AT_STEP_1);
    const before = writesOf(world);

    const error = (await refusal(
      service.start(ctx, 11, [SP03]),
    )) as LoadRoundOneOpenError;

    expect(error).toBeInstanceOf(LoadRoundOneOpenError);
    expect(error.getResponse()).toMatchObject({
      code: 'LOAD_ROUND_ONE_OPEN',
      count: 1,
    });
    expect(writesOf(world)).toEqual(before);
  });
});

describe('MAS-R-6 scenario "No jump": a cell that was not moved stays out', () => {
  it('an unmoved cell in step 1: EARLY_STEP_NOT_PROGRAMS and nothing is written', async () => {
    const world = seedWorld();
    closeEnded(world, 2001, 2);
    const { service, runs } = build(world, [feedItem(2001, 2)], AT_STEP_1);
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 11, [SP02]));

    expect(error).toBeInstanceOf(EarlyStepNotProgramsError);
    expect(world.loads).toEqual([]);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('a chosen set that holds one moved cell and one unmoved cell is refused whole (every chosen cell is judged)', async () => {
    const { world, items } = chainedWorld();
    const { service } = build(world, items, AT_STEP_1);
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 11, [SP03, SP02]));

    expect(error).toBeInstanceOf(EarlyStepNotProgramsError);
    expect(writesOf(world)).toEqual(before);
  });

  it('a cell that mixes moved and close-ended results (the gap) is refused: it waits for step 2 by date', async () => {
    const { world, items } = mixedWorld();
    const { service, runs } = build(world, items, IN_GAP);
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 11, [SP03]));

    expect(error).toBeInstanceOf(EarlyStepNotProgramsError);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('the unit of work alone refuses the mixed cell and the unmoved cell under the lock, writing nothing', async () => {
    const { world } = mixedWorld();
    const { uow } = build(world, [], IN_GAP);
    const before = writesOf(world);

    const result = await uow.start({
      cycleId: 1,
      timelineId: 11,
      actorId: 9,
      requestId: 'req-uow',
      now: IN_GAP,
      earlyCells: [SP03],
    });

    expect(result).toEqual({ kind: 'early_step_not_programs' });
    expect(writesOf(world)).toEqual(before);
  });
});

describe('MAS-R-6 "BUT must NOT change timelines already in step 2": the window is the by-move window only', () => {
  it.each([['step 2 closed, step 3 not open yet', AFTER_STEP_2]])(
    'a moved cell with %s is refused: a normal load applies there',
    async (_label, now) => {
      const { world, items } = chainedWorld();
      const { service, uow, runs } = build(world, items, now);
      const before = writesOf(world);

      const error = await refusal(service.start(ctx, 11, [SP03]));
      const underLock = await uow.start({
        cycleId: 1,
        timelineId: 11,
        actorId: 9,
        requestId: 'req-uow',
        now,
        earlyCells: [SP03],
      });

      expect(error).toBeInstanceOf(EarlyStepNotProgramsError);
      expect(underLock).toEqual({ kind: 'early_step_not_programs' });
      expect(runs).toEqual([]);
      expect(writesOf(world)).toEqual(before);
    },
  );

  it("timeline in step 2 by date: the answers are exactly today's: the timeline-wide open count still refuses a ready cell", async () => {
    const { world, items } = chainedWorld();
    const { service } = build(world, items, AT_STEP_2);
    const before = writesOf(world);

    const error = (await refusal(
      service.start(ctx, 11, [SP03]),
    )) as LoadRoundOneOpenError;

    expect(error).toBeInstanceOf(LoadRoundOneOpenError);
    expect(error.getResponse()).toMatchObject({ count: 1 });
    expect(writesOf(world)).toEqual(before);
  });

  it('timeline in step 2 by date with no open round-1 result: accepted as today, and a cell never moved is judged by readiness alone', async () => {
    const world = seedWorld();
    moved(world, 3001, 3);
    closeEnded(world, 2001, 2);
    const { service } = build(
      world,
      [feedItem(3001, 3), feedItem(2001, 2, '2026-11-01T00:00:00.000Z')],
      AT_STEP_2,
    );

    const notReady = (await refusal(
      service.start(ctx, 11, [SP03, SP02]),
    )) as EarlyCellsNotReadyError;
    expect(notReady).toBeInstanceOf(EarlyCellsNotReadyError);
    expect(notReady.getResponse()).toMatchObject({ cells: [SP02] });

    const started = await service.start(ctx, 11, [SP03]);
    expect(started).toEqual({ id: 1, status: 'running' });
  });
});

describe('MAS-R-6 readiness GET (design 7.5)', () => {
  it('in the by-move window a ready cell in step 2 by move reads inStepTwo, the matrix is available, and an unmoved cell has no such key', async () => {
    const { world, items } = chainedWorld();
    closeEnded(world, 2002, 2);
    const { service } = build(world, [...items, feedItem(2002, 2)], AT_STEP_1);

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.available).toBe(true);
    expect(view.reason).toBeUndefined();
    expect(view.target).toEqual({
      round: 2,
      stepPosition: 3,
      stepName: 'Step 3',
    });
    const sp03 = view.cells.find((cell) => cell.programId === 3)!;
    const sp02 = view.cells.find((cell) => cell.programId === 2)!;
    expect(sp03).toMatchObject({
      ready: true,
      resubmitted: 2,
      inStepTwo: true,
    });
    expect(sp02.ready).toBe(true);
    expect('inStepTwo' in sp02).toBe(false);
  });

  it('in the window with only unmoved ready cells: not available, STEP_NOT_PROGRAMS, no inStepTwo key', async () => {
    const world = seedWorld();
    closeEnded(world, 2001, 2);
    const { service } = build(world, [feedItem(2001, 2)], IN_GAP);

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.available).toBe(false);
    expect(view.reason).toBe('STEP_NOT_PROGRAMS');
    expect(view.cells.map((cell) => 'inStepTwo' in cell)).toEqual([false]);
  });

  it('in the window a mixed cell is not inStepTwo and does not open the matrix', async () => {
    const { world, items } = mixedWorld();
    const { service } = build(world, items, IN_GAP);

    const view = await service.earlyReadiness(ctx, 11);

    expect(view.available).toBe(false);
    expect(view.reason).toBe('STEP_NOT_PROGRAMS');
    expect(view.cells.some((cell) => 'inStepTwo' in cell)).toBe(false);
  });

  it.each([
    ['step 2 by date', AT_STEP_2, null],
    ['step 2 closed', AFTER_STEP_2, 'STEP_NOT_PROGRAMS'],
    // round-two-move-existing-only: the Lead step in force is open (catch-up move).
    ['step 3 in force', AT_STEP_3, null],
  ])(
    "outside the window (%s) the answer is today's and no cell carries inStepTwo, even a stamped one",
    async (_label, now, reason) => {
      const world = seedWorld();
      moved(world, 3001, 3);
      moved(world, 3002, 3);
      // RCC-R-1: in the Lead window (step 3) a returned result needs a core comment.
      world.coreCommentedCodes.add(3001);
      world.coreCommentedCodes.add(3002);
      const { service } = build(
        world,
        [feedItem(3001, 3), feedItem(3002, 3)],
        now,
      );

      const view = await service.earlyReadiness(ctx, 11);

      expect(view.reason).toBe(reason ?? undefined);
      expect(view.available).toBe(reason === null);
      expect(view.cells).toHaveLength(1);
      expect('inStepTwo' in view.cells[0]!).toBe(false);
    },
  );
});
