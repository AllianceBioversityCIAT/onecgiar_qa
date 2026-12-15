// @akili-spec changes/move-ahead-early
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import { InMemoryLoadsDatabase } from '../../test/support/in-memory-loads.js';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import type { Cycle } from '../database/drizzle/schema/cycles.js';
import type { TimelineLoad } from '../database/drizzle/schema/timeline-loads.js';
import { DrizzleLoadsStore } from './loads.store.js';

// The Reporting-state sweep never selects a timeline through an EARLY round-2
// load (move-ahead-early design 7.3, DD-9, P-15): the selection would mark the
// waiting results of the cells the early move left alone `not_submitted`, and
// the SP view makes such rows read-only. Two seams: the SQL the real adapter
// sends (no MySQL answers here, so `toSQL()` pins what it says) and the
// in-memory store that the sweeper and e2e suites run over.

const minute = (value: string) => value as RomeMinute;
const BEFORE_LAST_CLOSE = minute('2026-11-30T11:05');
const AFTER_LAST_CLOSE = minute('2026-12-20T09:00');

describe('the sweeper timeline selection ignores early loads (DD-9)', () => {
  const store = new DrizzleLoadsStore(drizzle.mock() as unknown as DrizzleDB);

  it('the round-2 exists also requires early_cells IS NULL, and the last-step arm is as before', () => {
    const { sql: text, params } = store
      .buildReportingSweepTimelines(BEFORE_LAST_CLOSE)
      .toSQL();
    expect(text).toContain(
      'exists (select 1 from `timeline_loads` where (`timeline_loads`.`timeline_id` = `timelines`.`id` and `timeline_loads`.`round` = ? and `timeline_loads`.`status` = ? and `timeline_loads`.`early_cells` is null))',
    );
    expect(text).toContain(
      '(select max(`timeline_steps`.`closes_at`) from `timeline_steps` where `timeline_steps`.`timeline_id` = `timelines`.`id`) < ?',
    );
    // `IS NULL` binds no parameter: the same four as before.
    expect(params).toEqual(['active', 2, 'completed', '2026-11-30 11:05:00']);
  });
});

function world(loads: Array<Partial<TimelineLoad>>) {
  const db = new InMemoryLoadsDatabase();
  const created = new Date('2026-10-01T09:00:00.000Z');
  db.admin.cycles.push({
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
  db.admin.timelines.push({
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
  db.admin.steps.push({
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
  loads.forEach((over, index) =>
    db.loads.push({
      id: index + 1,
      cycleId: 1,
      timelineId: 11,
      timelineStepId: 111,
      stepPosition: 1,
      round: 2,
      phaseYear: 2026,
      scope: {
        allPrograms: true,
        programIds: [],
        allResultTypes: true,
        resultTypeKeys: [],
      },
      status: 'completed',
      runningKey: null,
      total: 0,
      processed: 0,
      summary: null,
      failureReason: null,
      startedBy: 9,
      startedAt: created,
      heartbeatAt: created,
      finishedAt: created,
      requestId: `req-${index + 1}`,
      earlyCells: null,
      ...over,
    }),
  );
  return db;
}

const EARLY = [{ programId: 3, resultTypeKey: 'policy_change' }];
const selected = async (db: InMemoryLoadsDatabase, now: RomeMinute) =>
  (await db.store.findReportingSweepTimelines(now)).map((t) => t.timelineId);

describe('the in-memory sweep selection mirrors it (the store the sweeper suites run over)', () => {
  it('a timeline with only an early completed round-2 load is not selected while its last step is open', async () => {
    const db = world([{ earlyCells: EARLY }]);
    expect(await selected(db, BEFORE_LAST_CLOSE)).toEqual([]);
  });

  it('a timeline with an early and a normal completed round-2 load is selected', async () => {
    const db = world([{ earlyCells: EARLY }, { earlyCells: null }]);
    expect(await selected(db, BEFORE_LAST_CLOSE)).toEqual([11]);
  });

  it('a timeline past its last step is selected with only an early load, and with none', async () => {
    expect(
      await selected(world([{ earlyCells: EARLY }]), AFTER_LAST_CLOSE),
    ).toEqual([11]);
    expect(await selected(world([]), AFTER_LAST_CLOSE)).toEqual([11]);
  });
});
