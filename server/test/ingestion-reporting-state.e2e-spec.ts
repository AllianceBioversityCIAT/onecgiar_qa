// @akili-spec escalation/round-2-live-result-list
import { Logger } from '@nestjs/common';
import { FakeResultsFeed } from './support/fake-results-feed.js';
import { FakeSnapshotStore } from './support/fake-snapshot-store.js';
import {
  InMemoryLoadsDatabase,
  InMemoryLoadsTransactions,
} from './support/in-memory-loads.js';
import type { FieldCatalogSource } from '../src/admin-config/field-config/field-catalog.ports.js';
import type { RomeMinute } from '../src/admin-config/rome-date.js';
import type { TimelineLoad } from '../src/database/drizzle/schema/timeline-loads.js';
import type { TimelineResult } from '../src/database/drizzle/schema/timeline-results.js';
import { DEFAULT_KP_RULES } from '../src/ingestion/kp-classifier.js';
import { LoadRunner } from '../src/ingestion/load-runner.js';
import { LoadsUnitOfWork } from '../src/ingestion/loads.unit-of-work.js';
import { ReportingStateCheck } from '../src/ingestion/reporting-state.check.js';
import type { FeedDetailsQuery } from '../src/ingestion/results-feed.port.js';

// LRL-R-5 end to end over the in-memory loads world: a REAL LoadRunner and a
// REAL ReportingStateCheck, a stub feed. Scenario "Deleted and unsubmitted":
// result 10193 is soft-deleted in Reporting (`not_found`), 10182 is in Editing
// (`not_submitted`), both returned and not resubmitted. Scenario "Reporting
// down": the load still completes and no state is touched.

const NOW = new Date('2026-11-30T08:00:00.000Z');
const minute = (value: string) => value as RomeMinute;
const OLD_CHECK = new Date('2026-11-20T08:00:00.000Z');

const membership = (
  id: number,
  resultId: number,
  extra: Partial<TimelineResult>,
): TimelineResult => ({
  id,
  cycleId: 1,
  timelineId: 11,
  loadId: 1,
  resultCode: resultId + 4000,
  resultId,
  phaseYear: 2026,
  programClarisaId: 3,
  resultTypeKey: 'policy_change',
  status: 'pending',
  kpGroup: null,
  awaitsStep: null,
  movedToStepTwoAt: null,
  stepTwoMoveId: null,
  snapshotSk: 'SNAP#x',
  snapshotHash: 'a'.repeat(64),
  catalogVersion: '2026.30',
  createdAt: new Date('2026-11-05T08:00:00.000Z'),
  endedAt: null,
  endReason: null,
  activeKey: null,
  entryRound: 1,
  previousMembershipId: null,
  changedFields: null,
  title: null,
  reportingState: null,
  reportingCheckedAt: null,
  roundOneUnfinishedAt: null,
  roundOneUnreviewedKeys: null,
  ...extra,
});
const returned = (
  id: number,
  resultId: number,
  extra: Partial<TimelineResult> = {},
) =>
  membership(id, resultId, {
    endedAt: new Date('2026-11-12T08:00:00.000Z'),
    endReason: 'returned',
    ...extra,
  });

function buildWorld() {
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
  });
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
  world.admin.steps.push(
    {
      id: 111,
      timelineId: 11,
      position: 1,
      name: 'Step 1',
      audience: 'assessors',
      opensAt: minute('2026-11-02T09:00'),
      closesAt: minute('2026-11-13T17:30'),
      round: 1,
      requiresLoad: true,
    },
    {
      id: 112,
      timelineId: 11,
      position: 2,
      name: 'Step 2',
      audience: 'assessors',
      opensAt: minute('2026-11-24T09:00'),
      closesAt: minute('2026-12-10T17:30'),
      round: 2,
      requiresLoad: true,
    },
  );
  const load = (id: number, round: number, status: 'completed' | 'running') =>
    ({
      id,
      cycleId: 1,
      timelineId: 11,
      timelineStepId: round === 1 ? 111 : 112,
      stepPosition: round,
      round,
      phaseYear: 2026,
      scope: {
        allPrograms: true,
        programIds: [],
        allResultTypes: true,
        resultTypeKeys: [],
      },
      status,
      runningKey: status === 'running' ? 1 : null,
      total: null,
      processed: 0,
      summary: null,
      failureReason: null,
      startedBy: 9,
      startedAt: NOW,
      heartbeatAt: NOW,
      finishedAt: status === 'completed' ? NOW : null,
      requestId: `req-${id}`,
    }) as TimelineLoad;
  world.loads.push(load(1, 1, 'completed'), load(2, 2, 'running'));
  world.results.push(
    returned(1, 6193), // 10193: deleted in Reporting
    returned(2, 6182), // 10182: not submitted
    returned(3, 6150, {
      reportingState: 'removed',
      reportingCheckedAt: OLD_CHECK,
    }), // 10150: served again, state must clear
    returned(4, 6179, {
      reportingState: 'not_submitted',
      reportingCheckedAt: OLD_CHECK,
    }), // 10179: was not_submitted, then re-submitted: has a round-2 sibling
    membership(5, 6179, { entryRound: 2, loadId: 2 }),
    returned(6, 6160, {
      reportingState: 'removed',
      reportingCheckedAt: OLD_CHECK,
    }), // 10160: other_phase, left as it was
  );
  return world;
}

async function runLoad(options: { rejectSelect?: boolean } = {}): Promise<{
  world: InMemoryLoadsDatabase;
  feed: FakeResultsFeed;
  status: () => TimelineLoad['status'];
}> {
  const world = buildWorld();
  if (options.rejectSelect) {
    world.store.findReportingCheckable = () =>
      Promise.reject(new Error('store down'));
  }
  const feed = new FakeResultsFeed();
  feed.script('list', {
    phase: 2026,
    page: 1,
    pageSize: 200,
    total: 0,
    breakdown: { byProgram: [], byResultType: [] },
    items: [],
  });
  feed.script('details', (q: FeedDetailsQuery) => ({
    phase: q.phaseYear,
    catalogVersion: '2026.30',
    results: q.resultIds
      .filter((id) => ![6193, 6182, 6160].includes(id))
      .map((id) => ({
        resultId: id,
        resultCode: id + 4000,
        resultTypeKey: 'policy_change',
        values: {},
      })),
    notEligible: [
      { resultId: 6193, reason: 'not_found' },
      { resultId: 6182, reason: 'not_submitted' },
      { resultId: 6160, reason: 'other_phase' },
    ],
  }));
  const catalogs = {
    forYear: vi.fn(async () => ({ catalogVersion: '2026.30' }) as never),
    refresh: vi.fn(async () => ({ catalogVersion: '2026.30' }) as never),
  } satisfies FieldCatalogSource;
  const runner = new LoadRunner(
    new LoadsUnitOfWork(new InMemoryLoadsTransactions(world)),
    world.store,
    feed,
    new FakeSnapshotStore(),
    catalogs,
    DEFAULT_KP_RULES,
    () => new Date(),
    undefined,
    undefined,
    new ReportingStateCheck(world.store, feed, () => new Date()),
  );
  runner.run(2);
  for (let i = 0; i < 3000 && world.loads[1]!.status === 'running'; i++) {
    await vi.advanceTimersByTimeAsync(0);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { world, feed, status: () => world.loads[1]!.status };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'Date',
    ],
  });
  vi.setSystemTime(NOW);
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const byId = (world: InMemoryLoadsDatabase, id: number) =>
  world.results.find((r) => r.id === id)!;

describe('a round-2 load checks the returned, not resubmitted results (LRL-R-5)', () => {
  it('writes removed, not_submitted, clears a served result, leaves other_phase and a round-2 sibling alone', async () => {
    const { world, feed, status } = await runLoad();

    expect(status()).toBe('completed');
    expect(byId(world, 1).reportingState).toBe('removed');
    expect(byId(world, 1).reportingCheckedAt).toEqual(NOW);
    expect(byId(world, 2).reportingState).toBe('not_submitted');
    expect(byId(world, 2).reportingCheckedAt).toEqual(NOW);
    expect(byId(world, 3).reportingState).toBeNull();
    expect(byId(world, 3).reportingCheckedAt).toEqual(NOW);
    // other_phase: state and check time as they were (DD-5).
    expect(byId(world, 6).reportingState).toBe('removed');
    expect(byId(world, 6).reportingCheckedAt).toEqual(OLD_CHECK);
    // Comes back (D-3): the state of the membership with a round-2 sibling is
    // cleared, its check time stays, and Reporting is never asked about it.
    expect(byId(world, 4).reportingState).toBeNull();
    expect(byId(world, 4).reportingCheckedAt).toEqual(OLD_CHECK);
    expect(byId(world, 5).reportingCheckedAt).toBeNull();
    expect(feed.callsOf('details')).toEqual([
      { phaseYear: 2026, resultIds: [6193, 6182, 6150, 6160] },
    ]);
  });

  it('the load is completed even when the check throws, and no state is touched', async () => {
    const { world, status } = await runLoad({ rejectSelect: true });

    expect(status()).toBe('completed');
    expect(byId(world, 1).reportingState).toBeNull();
    expect(byId(world, 2).reportingState).toBeNull();
    expect(byId(world, 3).reportingState).toBe('removed');
    expect(byId(world, 3).reportingCheckedAt).toEqual(OLD_CHECK);
    // The clear needs no Reporting call, so it still ran.
    expect(byId(world, 4).reportingState).toBeNull();
  });
});
