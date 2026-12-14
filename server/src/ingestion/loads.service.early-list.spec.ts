// @akili-spec changes/move-ahead-early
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
import type { TimelineLoad } from '../database/drizzle/schema/timeline-loads.js';
import { DEFAULT_KP_RULES } from './kp-classifier.js';
import { LoadsService } from './loads.service.js';
import { LoadsUnitOfWork } from './loads.unit-of-work.js';

// MAE-R-7 (design 6.3, DD-8): an early load is listed and read with
// `early: { cells }`; a normal load keeps EXACTLY today's keys (no `early: null`,
// no `early: undefined` that a serializer could print). Expected values are
// literals.

const ctx: AdminConfigContext = { actorId: 9, requestId: 'req-1' };
const minute = (value: string) => value as RomeMinute;
const NOW = new Date('2026-12-08T08:00:00.000Z');
const STARTED = new Date('2026-12-02T09:30:00.000Z');

beforeEach(() => {
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {});
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const CELLS = [
  { programId: 3, resultTypeKey: 'policy_change' },
  { programId: 9, resultTypeKey: 'innovation_development' },
];

function loadRow(id: number, over: Partial<TimelineLoad>): TimelineLoad {
  return {
    id,
    cycleId: 1,
    timelineId: 11,
    timelineStepId: 111,
    stepPosition: 1,
    round: 1,
    phaseYear: 2026,
    scope: {
      allPrograms: true,
      programIds: [],
      allResultTypes: true,
      resultTypeKeys: [],
    },
    status: 'completed',
    runningKey: null,
    total: 12,
    processed: 12,
    summary: null,
    failureReason: null,
    startedBy: 9,
    startedAt: STARTED,
    heartbeatAt: STARTED,
    finishedAt: new Date('2026-12-02T09:31:00.000Z'),
    requestId: `req-${id}`,
    earlyCells: null,
    ...over,
  };
}

function build(loads: TimelineLoad[]) {
  const world = new InMemoryLoadsDatabase();
  const created = new Date('2026-10-01T09:00:00.000Z');
  world.admin.cycles.push({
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
  } satisfies Cycle);
  world.admin.timelines.push({
    id: 11,
    cycleId: 1,
    name: 'December testing batch',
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
  world.admin.steps.push({
    id: 111,
    timelineId: 11,
    position: 1,
    name: 'Step 1',
    audience: 'assessors',
    opensAt: minute('2026-11-02T09:00'),
    closesAt: minute('2026-12-18T17:30'),
    round: 1,
    requiresLoad: true,
  });
  world.loads.push(...loads);
  const clock = new FakeClock(NOW);
  const service = new LoadsService(
    new LoadsUnitOfWork(new InMemoryLoadsTransactions(world)),
    world.store,
    world.admin.timelineStore,
    new FakeResultsFeed(),
    DEFAULT_KP_RULES,
    { run: () => undefined },
    clock.now,
  );
  return service;
}

const NORMAL_KEYS = [
  'failureReason',
  'finishedAt',
  'id',
  'processed',
  'round',
  'startedAt',
  'startedBy',
  'status',
  'stepPosition',
  'total',
];

describe('load list and detail carry early only on an early load (MAE-R-7, DD-8)', () => {
  it("a normal load lists with exactly today's keys: no early key at all", async () => {
    const service = build([loadRow(1, {})]);

    const [item] = await service.list(ctx, 11);

    expect(Object.keys(item!).sort()).toEqual(NORMAL_KEYS);
    expect(item).not.toHaveProperty('early');
    expect(JSON.parse(JSON.stringify(item))).not.toHaveProperty('early');
  });

  it("a normal load read by id has today's keys plus the summary, no early key", async () => {
    const service = build([loadRow(1, {})]);

    const detail = await service.get(ctx, 11, 1);

    expect(Object.keys(detail).sort()).toEqual(
      [...NORMAL_KEYS, 'summary'].sort(),
    );
    expect(detail).not.toHaveProperty('early');
  });

  it('an early load lists with its cells, round 2 and step 3, and the starter', async () => {
    const service = build([
      loadRow(1, {}),
      loadRow(2, {
        timelineStepId: 113,
        stepPosition: 3,
        round: 2,
        total: 9,
        processed: 9,
        earlyCells: CELLS,
      }),
    ]);

    const items = await service.list(ctx, 11);

    // Newest first: the early move is the second load of the timeline.
    expect(items.map((item) => item.id)).toEqual([2, 1]);
    // The example `GET loads` item of an early move (front contract, T-7).
    expect(JSON.parse(JSON.stringify(items[0]))).toEqual({
      id: 2,
      status: 'completed',
      total: 9,
      processed: 9,
      startedAt: '2026-12-02T09:30:00.000Z',
      finishedAt: '2026-12-02T09:31:00.000Z',
      startedBy: { id: 9, nickname: null },
      failureReason: null,
      round: 2,
      stepPosition: 3,
      early: {
        cells: [
          { programId: 3, resultTypeKey: 'policy_change' },
          { programId: 9, resultTypeKey: 'innovation_development' },
        ],
      },
    });
    expect(items[1]).not.toHaveProperty('early');
  });

  it('an early load read by id carries early and its summary', async () => {
    const service = build([
      loadRow(2, { round: 2, stepPosition: 3, earlyCells: CELLS }),
    ]);

    const detail = await service.get(ctx, 11, 2);

    expect(detail.early).toEqual({ cells: CELLS });
    expect(detail).toHaveProperty('summary');
  });
});
