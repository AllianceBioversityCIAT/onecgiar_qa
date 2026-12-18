// @akili-spec changes/move-ahead-early
import { Logger } from '@nestjs/common';
import { FakeResultsFeed } from '../../test/support/fake-results-feed.js';
import { InMemoryAdminConfigDatabase } from '../../test/support/in-memory-admin-config.js';
import { FakeClock } from '../../test/support/in-memory-idempotency.js';
import {
  InMemoryLoadsDatabase,
  InMemoryLoadsTransactions,
} from '../../test/support/in-memory-loads.js';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import {
  CycleClosedError,
  TimelineNotFoundError,
} from '../admin-config/admin-config.errors.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { ERROR_CATALOG } from '../common/error-codes.js';
import type { Cycle } from '../database/drizzle/schema/cycles.js';
import type { TimelineResult } from '../database/drizzle/schema/timeline-results.js';
import { UpstreamUnavailableError } from '../users/catalogs/catalogs.errors.js';
import { DEFAULT_KP_RULES } from './kp-classifier.js';
import {
  EarlyCellsNotReadyError,
  EarlyNoLeadStepError,
  EarlyStepNotProgramsError,
  LoadAlreadyRunningError,
  LoadRoundOneOpenError,
} from './loads.errors.js';
import { LoadsService } from './loads.service.js';
import { LoadsUnitOfWork } from './loads.unit-of-work.js';
import {
  FeedError,
  type FeedListItem,
  type FeedListQuery,
  type FeedPage,
} from './results-feed.port.js';

// MAE-R-2 at the service and the unit of work (T-3): the early start, its
// refusals (each asserting that nothing was written) and the order of the
// checks. Timeline 11: step 1 (assessors) 2026-11-02..20, step 2 (programs)
// 2026-11-23..12-04, step 3 (lead_assessors, id 113) 2026-12-07..18.
// Expected values are literals.

const ctx: AdminConfigContext = { actorId: 9, requestId: 'req-1' };
const minute = (value: string) => value as RomeMinute;
/** Rome is UTC+1 in these weeks: 09:00 Rome is 08:00Z. */
const AT_STEP_2 = new Date('2026-11-25T08:00:00.000Z');
const AT_STEP_3 = new Date('2026-12-08T08:00:00.000Z');
const AT_STEP_1 = new Date('2026-11-10T08:00:00.000Z');
const RETURNED_AT = new Date('2026-11-24T10:00:00.000Z');
const AFTER_RETURN = '2026-11-25T01:00:00.000Z';
const BEFORE_RETURN = '2026-11-23T00:00:00.000Z';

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
  seed: { id: number; cycleId: number },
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
    ['2026-12-07T09:00', '2026-12-18T17:30'],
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

function dropLeadStep(world: InMemoryLoadsDatabase) {
  const kept = world.admin.steps.filter(
    (step) => !(step.timelineId === 11 && step.position === 3),
  );
  world.admin.steps.splice(0, world.admin.steps.length, ...kept);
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
    feed?: FakeResultsFeed;
  } = {},
) {
  const world = options.world ?? seedWorld();
  const feed =
    options.feed ??
    new FakeResultsFeed().script('list', pagedList(options.items ?? []));
  const clock = new FakeClock(options.now ?? AT_STEP_2);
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
  return { world, feed, service, uow, runs };
}

/** Everything a start could write, as one comparable value. */
const writesOf = (world: InMemoryLoadsDatabase) => ({
  history: [...world.history, ...world.admin.history],
  timelineWrites: [...world.admin.timelineWriteLog],
  loads: world.loads.length,
  results: world.results.length,
  audit: world.admin.auditEvents.length,
  version: world.admin.timelines.find((t) => t.id === 11)!.version,
});

/** SP03: two back and ready. SP02: one back, one not submitted again. */
function readyAndWaitingWorld() {
  const world = seedWorld();
  addRow(world, 3001, { programClarisaId: 3 });
  addRow(world, 3002, { programClarisaId: 3 });
  addRow(world, 2001, { programClarisaId: 2 });
  addRow(world, 2002, { programClarisaId: 2 });
  const items = [
    feedItem(3001, AFTER_RETURN),
    feedItem(3002, AFTER_RETURN),
    feedItem(2001, AFTER_RETURN, { clarisaId: 2, code: 'SP02' }),
    feedItem(2002, BEFORE_RETURN, { clarisaId: 2, code: 'SP02' }),
  ];
  return { world, items };
}

const refusal = async (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => error,
  );

describe('LoadsService.start with earlyCells (MAE-R-2)', () => {
  it('Move SAAF and S4I: a ready cell starts a running load recorded as round 2 on the Lead step with its cells, the audit carries them, and the runner starts', async () => {
    const { world, items } = readyAndWaitingWorld();
    const { service, feed, runs } = build({ world, items });
    const versionBefore = writesOf(world).version;

    const started = await service.start(ctx, 11, [SP03]);

    expect(started).toEqual({ id: 1, status: 'running' });
    expect(world.loads).toHaveLength(1);
    expect(world.loads[0]).toMatchObject({
      id: 1,
      cycleId: 1,
      timelineId: 11,
      timelineStepId: 113,
      stepPosition: 3,
      round: 2,
      status: 'running',
      earlyCells: [{ programId: 3, resultTypeKey: 'policy_change' }],
      scope: {
        allPrograms: false,
        programIds: [2, 3],
        allResultTypes: false,
        resultTypeKeys: ['policy_change'],
      },
      summary: expect.objectContaining({ round: 2 }),
    });
    const audit = world.admin.auditEvents.filter(
      (event) => event.action === 'load_start',
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.changes).toEqual({
      load: {
        before: null,
        after: {
          id: 1,
          phaseYear: 2026,
          scope: {
            allPrograms: false,
            programIds: [2, 3],
            allResultTypes: false,
            resultTypeKeys: ['policy_change'],
          },
          round: 2,
          stepPosition: 3,
          earlyCells: [{ programId: 3, resultTypeKey: 'policy_change' }],
        },
      },
    });
    expect(writesOf(world).version).toBe(versionBefore + 1);
    expect(runs).toEqual([1]);
    // The readiness is the one feed read: no separate probe call.
    expect(feed.callsOf('list')).toHaveLength(1);
  });

  it('round-two-move-existing-only: with the Lead step in force, a cell with one result back and one waiting starts a round-2 load on the Lead step', async () => {
    const { world, items } = readyAndWaitingWorld();
    // RCC-R-1: the start gate counts the Lead window's candidates, core-commented only.
    world.coreCommentedCodes.add(2001);
    const { service, runs } = build({ world, items, now: AT_STEP_3 });

    const started = await service.start(ctx, 11, [SP02]);

    expect(started).toEqual({ id: 1, status: 'running' });
    expect(world.loads[0]).toMatchObject({
      round: 2,
      stepPosition: 3,
      earlyCells: [SP02],
    });
    expect(runs).toEqual([1]);
  });

  it('round-two-move-existing-only: with the Lead step in force, a cell with nothing back is still not ready, and nothing is written', async () => {
    const world = seedWorld();
    addRow(world, 2002, { programClarisaId: 2 });
    const items = [
      feedItem(2002, BEFORE_RETURN, { clarisaId: 2, code: 'SP02' }),
    ];
    const { service, runs } = build({ world, items, now: AT_STEP_3 });
    const before = writesOf(world);

    const error = (await refusal(
      service.start(ctx, 11, [SP02]),
    )) as EarlyCellsNotReadyError;

    expect(error.cells).toEqual([SP02]);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('A chosen cell is not ready: a cell with a waiting result, a cell with no candidate and a cell outside the scope are all named in order, and nothing is written', async () => {
    const { world, items } = readyAndWaitingWorld();
    const { service, runs } = build({ world, items });
    const before = writesOf(world);
    const outside = { programId: 99, resultTypeKey: 'policy_change' };
    const noCandidate = { programId: 3, resultTypeKey: 'other_type' };

    const error = (await refusal(
      service.start(ctx, 11, [SP03, SP02, noCandidate, outside]),
    )) as EarlyCellsNotReadyError;

    expect(error).toBeInstanceOf(EarlyCellsNotReadyError);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toEqual({
      code: 'EARLY_CELLS_NOT_READY',
      message: ERROR_CATALOG.EARLY_CELLS_NOT_READY.message,
      cells: [SP02, noCandidate, outside],
    });
    expect(world.loads).toEqual([]);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('a cell that is only `moved` (already taken early) is not ready, and nothing is written', async () => {
    const world = seedWorld();
    const round1 = addRow(world, 3001, { programClarisaId: 3 });
    addRow(world, 3001, {
      entryRound: 2,
      endedAt: null,
      endReason: null,
      activeKey: '1#3001',
      previousMembershipId: round1.id,
      movedEarlyAt: new Date('2026-11-26T09:00:00.000Z'),
    });
    const { service } = build({ world, items: [feedItem(3001, AFTER_RETURN)] });
    const before = writesOf(world);

    const error = (await refusal(
      service.start(ctx, 11, [SP03]),
    )) as EarlyCellsNotReadyError;

    expect(error.cells).toEqual([SP03]);
    expect(writesOf(world)).toEqual(before);
  });

  it.each([['step 1 is in force', AT_STEP_1]])(
    'Wrong moment: %s, the answer is 409 EARLY_STEP_NOT_PROGRAMS and nothing is written',
    async (_name, now) => {
      const { world, items } = readyAndWaitingWorld();
      const { service, runs } = build({ world, items, now });
      const before = writesOf(world);

      const error = await refusal(service.start(ctx, 11, [SP03]));

      expect(error).toBeInstanceOf(EarlyStepNotProgramsError);
      expect((error as EarlyStepNotProgramsError).getStatus()).toBe(409);
      expect((error as EarlyStepNotProgramsError).getResponse()).toEqual({
        code: 'EARLY_STEP_NOT_PROGRAMS',
        message: ERROR_CATALOG.EARLY_STEP_NOT_PROGRAMS.message,
      });
      expect(world.loads).toEqual([]);
      expect(runs).toEqual([]);
      expect(writesOf(world)).toEqual(before);
    },
  );

  it('Wrong moment: while the step-1 close has not reached every round-1 result the answer is LOAD_ROUND_ONE_OPEN with the count, and nothing is written', async () => {
    const { world, items } = readyAndWaitingWorld();
    addRow(world, 5001, {
      endedAt: null,
      endReason: null,
      activeKey: '1#5001',
    });
    addRow(world, 5002, {
      endedAt: null,
      endReason: null,
      activeKey: '1#5002',
    });
    const { service, runs } = build({ world, items });
    const before = writesOf(world);

    const error = (await refusal(
      service.start(ctx, 11, [SP03]),
    )) as LoadRoundOneOpenError;

    expect(error).toBeInstanceOf(LoadRoundOneOpenError);
    expect(error.getResponse()).toEqual({
      code: 'LOAD_ROUND_ONE_OPEN',
      message: ERROR_CATALOG.LOAD_ROUND_ONE_OPEN.message,
      count: 2,
    });
    expect(world.loads).toEqual([]);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('No Lead step: the answer is 409 EARLY_NO_LEAD_STEP and nothing is written', async () => {
    const { world, items } = readyAndWaitingWorld();
    dropLeadStep(world);
    const { service, runs } = build({ world, items });
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 11, [SP03]));

    expect(error).toBeInstanceOf(EarlyNoLeadStepError);
    expect((error as EarlyNoLeadStepError).getResponse()).toEqual({
      code: 'EARLY_NO_LEAD_STEP',
      message: ERROR_CATALOG.EARLY_NO_LEAD_STEP.message,
    });
    expect(world.loads).toEqual([]);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('a closed cycle is the existing CycleClosedError, nothing is written', async () => {
    const world = seedWorld();
    const { service } = build({ world });
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 31, [SP03]));

    expect(error).toBeInstanceOf(CycleClosedError);
    expect(writesOf(world)).toEqual(before);
  });

  it('a timeline that does not exist is the existing 404', async () => {
    const { service } = build();
    expect(await refusal(service.start(ctx, 999, [SP03]))).toBeInstanceOf(
      TimelineNotFoundError,
    );
  });

  it('order: the time gate is judged before the readiness, so a not-ready cell in the wrong step answers EARLY_STEP_NOT_PROGRAMS and the feed is never read', async () => {
    const { world, items } = readyAndWaitingWorld();
    const { service, feed } = build({ world, items, now: AT_STEP_1 });

    const error = await refusal(service.start(ctx, 11, [SP02]));

    expect(error).toBeInstanceOf(EarlyStepNotProgramsError);
    expect(feed.callsOf('list')).toEqual([]);
  });

  it('order: LOAD_ROUND_ONE_OPEN is judged before the readiness too', async () => {
    const { world, items } = readyAndWaitingWorld();
    addRow(world, 5001, {
      endedAt: null,
      endReason: null,
      activeKey: '1#5001',
    });
    const { service, feed } = build({ world, items });

    const error = await refusal(service.start(ctx, 11, [SP02]));

    expect(error).toBeInstanceOf(LoadRoundOneOpenError);
    expect(feed.callsOf('list')).toEqual([]);
  });

  it('Another load is running: the existing refusal, unchanged, and no second load or audit row', async () => {
    const { world, items } = readyAndWaitingWorld();
    const { service } = build({ world, items });
    await service.start(ctx, 11, [SP03]);
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 11, [SP03]));

    expect(error).toBeInstanceOf(LoadAlreadyRunningError);
    expect((error as LoadAlreadyRunningError).getResponse()).toEqual({
      code: 'LOADS_ALREADY_RUNNING',
      message: ERROR_CATALOG.LOADS_ALREADY_RUNNING.message,
    });
    expect(world.loads).toHaveLength(1);
    expect(writesOf(world)).toEqual(before);
  });

  it('Reporting down: 503 and nothing is written, no load row', async () => {
    const { world } = readyAndWaitingWorld();
    const feed = new FakeResultsFeed().script(
      'list',
      new FeedError('unavailable', 503),
    );
    const { service, runs } = build({ world, feed });
    const before = writesOf(world);

    const error = await refusal(service.start(ctx, 11, [SP03]));

    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect(runs).toEqual([]);
    expect(writesOf(world)).toEqual(before);
  });

  it('body {} is byte-identical to today: round 1, the step in force, no early_cells, and an audit payload with no earlyCells key (MAE-R-8)', async () => {
    const { world } = readyAndWaitingWorld();
    const feed = new FakeResultsFeed().script('list', pagedList([]));
    const { service, runs } = build({ world, feed });

    const started = await service.start(ctx, 11);

    expect(started).toEqual({ id: 1, status: 'running' });
    expect(world.loads[0]).toMatchObject({
      round: 1,
      stepPosition: 2,
      timelineStepId: 112,
      earlyCells: null,
    });
    const audit = world.admin.auditEvents.find(
      (event) => event.action === 'load_start',
    )!;
    expect(audit.changes).toEqual({
      load: {
        before: null,
        after: {
          id: 1,
          phaseYear: 2026,
          scope: {
            allPrograms: false,
            programIds: [2, 3],
            allResultTypes: false,
            resultTypeKeys: ['policy_change'],
          },
          round: 1,
          stepPosition: 2,
        },
      },
    });
    // The one-result probe, as before; the readiness read does not run.
    expect(feed.callsOf('list')).toEqual([
      { phaseYear: 2026, page: 1, pageSize: 1 },
    ]);
    expect(runs).toEqual([1]);
  });
});

describe('LoadsUnitOfWork.start with earlyCells (the gate is judged again under the lock)', () => {
  const command = (now: Date) => ({
    cycleId: 1,
    timelineId: 11,
    actorId: 9,
    requestId: 'req-1',
    now,
    earlyCells: [SP03],
  });

  it('step 2 in force with the Lead step present: inserts round 2 on step 3 with the cells', async () => {
    const { world, uow } = build();

    const result = await uow.start(command(AT_STEP_2));

    expect(result).toEqual({
      kind: 'started',
      loadId: 1,
      abandonedLoadIds: [],
    });
    expect(world.loads[0]).toMatchObject({
      round: 2,
      stepPosition: 3,
      timelineStepId: 113,
      earlyCells: [SP03],
    });
  });

  it.each([['step 1 is in force', AT_STEP_1]])(
    'early_step_not_programs when %s, nothing written',
    async (_name, now) => {
      const { world, uow } = build();
      const before = writesOf(world);

      const result = await uow.start(command(now));

      expect(result).toEqual({ kind: 'early_step_not_programs' });
      expect(writesOf(world)).toEqual(before);
    },
  );

  it('early_no_lead_step when the timeline lost its Lead step meanwhile, nothing written', async () => {
    const world = seedWorld();
    dropLeadStep(world);
    const { uow } = build({ world });
    const before = writesOf(world);

    expect(await uow.start(command(AT_STEP_2))).toEqual({
      kind: 'early_no_lead_step',
    });
    expect(writesOf(world)).toEqual(before);
  });

  it('round_one_open with the count when a round-1 result opened meanwhile, nothing written', async () => {
    const world = seedWorld();
    addRow(world, 5001, {
      endedAt: null,
      endReason: null,
      activeKey: '1#5001',
    });
    const { uow } = build({ world });
    const before = writesOf(world);

    expect(await uow.start(command(AT_STEP_2))).toEqual({
      kind: 'round_one_open',
      count: 1,
    });
    expect(writesOf(world)).toEqual(before);
  });

  it('already_running when a load of the cycle runs, nothing more written', async () => {
    const { world, uow } = build();
    await uow.start(command(AT_STEP_2));
    const before = writesOf(world);

    expect(await uow.start(command(AT_STEP_2))).toEqual({
      kind: 'already_running',
    });
    expect(writesOf(world)).toEqual(before);
  });
});
