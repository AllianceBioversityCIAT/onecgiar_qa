// @akili-spec bugfix/round-two-type-change-updated
import { Logger } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/mysql2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { typeChangeFields } from '../ingestion/load-rules.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import {
  DrizzleTypeChangeBackfillStore,
  TYPE_CHANGE_BACKFILL_PAGE_SIZE,
  TypeChangeBackfill,
  type MarkerOnlyMembership,
  type TypeChangeBackfillStore,
} from './type-change-backfill.js';

// Type change backfill (FR-3, DD-3). The relational side is a fake whose
// conditional write READS the statement of the real adapter (`buildWrite`):
// the marker-only guard applies only when the generated SQL carries it.

const realStore = new DrizzleTypeChangeBackfillStore(
  drizzle.mock() as unknown as DrizzleDB,
);

const MARKER = ['result_type_key'];
const LENGTH_GUARD = 'JSON_LENGTH(`timeline_results`.`changed_fields`) = 1';
const CONTAINS_GUARD =
  'JSON_CONTAINS(`timeline_results`.`changed_fields`, \'"result_type_key"\')';

interface Row extends MarkerOnlyMembership {
  changed: string[];
}

class FakeStore implements TypeChangeBackfillStore {
  readonly rows: Row[] = [];
  readonly pageCalls: Array<{ afterId: number; limit: number }> = [];
  /** Runs before a write: lets a test play the load that rewrote the row. */
  beforeWrite: ((id: number) => void) | null = null;
  readonly writes: Array<{ id: number; fields: string[] }> = [];

  constructor(count: number) {
    for (let id = 1; id <= count; id++) {
      const n = String(id).padStart(10, '0');
      this.rows.push({
        id,
        resultCode: 1000 + id,
        snapshotSk: `SNAP#2026#000002#00000001#${n}`,
        previousSnapshotSk: `SNAP#2026#000001#00000001#${n}`,
        changed: [...MARKER],
      });
    }
  }

  markerOnlyAfter(afterId: number, limit: number) {
    this.pageCalls.push({ afterId, limit });
    return Promise.resolve(
      this.rows
        .filter((r) => r.changed.length === 1 && r.id > afterId)
        .sort((a, b) => a.id - b.id)
        .slice(0, limit)
        .map((r) => ({
          id: r.id,
          resultCode: r.resultCode,
          snapshotSk: r.snapshotSk,
          previousSnapshotSk: r.previousSnapshotSk,
        })),
    );
  }

  setIfMarkerOnly(id: number, fields: string[]) {
    const { sql } = realStore.buildWrite(id, fields).toSQL();
    const guarded = sql.includes(LENGTH_GUARD) && sql.includes(CONTAINS_GUARD);
    this.beforeWrite?.(id);
    const row = this.rows.find((r) => r.id === id);
    if (!row) return Promise.resolve(false);
    const markerOnly = row.changed.length === 1 && row.changed[0] === MARKER[0];
    if (guarded && !markerOnly) return Promise.resolve(false);
    row.changed = fields;
    this.writes.push({ id, fields });
    return Promise.resolve(true);
  }
}

class FakeSnapshots {
  readonly gets: Array<{ resultCode: number; sk: string }> = [];
  readonly throwing = new Set<string>();
  readonly nullFor = new Set<string>();
  readonly malformedFor = new Map<string, unknown>();
  readonly previousValues = new Map<number, Record<string, unknown>>();
  readonly currentValues = new Map<number, Record<string, unknown>>();

  constructor(private readonly store: FakeStore) {}

  get(resultCode: number, sk: string) {
    this.gets.push({ resultCode, sk });
    const row = this.store.rows.find((r) => r.resultCode === resultCode)!;
    const isPrevious = sk === row.previousSnapshotSk.replace(/^SNAP#/, '');
    const which = isPrevious ? 'previous' : 'current';
    if (this.throwing.has(`${resultCode}:${which}`))
      return Promise.reject(new Error('dynamo down: SECRET-VALUE'));
    if (this.nullFor.has(`${resultCode}:${which}`))
      return Promise.resolve(null);
    if (this.malformedFor.has(`${resultCode}:${which}`))
      return Promise.resolve({
        resultCode,
        values: this.malformedFor.get(`${resultCode}:${which}`),
      } as unknown as ResultSnapshotRecord);
    const values = (isPrevious ? this.previousValues : this.currentValues).get(
      resultCode,
    ) ?? { 'general.result_type': isPrevious ? 1 : 8 };
    return Promise.resolve({
      resultCode,
      values,
    } as unknown as ResultSnapshotRecord);
  }
}

function build(count = 3) {
  const store = new FakeStore(count);
  const snapshots = new FakeSnapshots(store);
  const backfill = new TypeChangeBackfill(
    store,
    snapshots as unknown as SnapshotStore,
  );
  return { store, snapshots, backfill };
}

const quiet = () => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
};

afterEach(() => vi.restoreAllMocks());

describe('DrizzleTypeChangeBackfillStore SQL (FR-3)', () => {
  it('pages marker-only round-2 rows with a previous, in id order, by 50', () => {
    const { sql, params } = realStore.buildPage(7, 50).toSQL();
    expect(sql).toContain('`entry_round` = ?');
    expect(params).toContain(2);
    expect(sql).toContain(
      '`timeline_results`.`previous_membership_id` is not null',
    );
    expect(sql).toContain(LENGTH_GUARD);
    expect(sql).toContain(CONTAINS_GUARD);
    expect(sql).toContain('`timeline_results`.`id` > ?');
    expect(sql).toMatch(/order by `\w+`\.`id` asc/);
    expect(sql).toMatch(/limit \?/);
    expect(params).toContain(7);
    expect(params).toContain(50);
    expect(TYPE_CHANGE_BACKFILL_PAGE_SIZE).toBe(50);
  });

  it('writes only while the row is still marker-only', () => {
    const { sql } = realStore.buildWrite(5, ['result_type_key', 'a.b']).toSQL();
    expect(sql).toContain('update `timeline_results` set `changed_fields` = ?');
    expect(sql).toContain('`timeline_results`.`id` = ?');
    expect(sql).toContain(LENGTH_GUARD);
    expect(sql).toContain(CONTAINS_GUARD);
  });
});

describe('TypeChangeBackfill (FR-3, N-4)', () => {
  it('writes typeChangeFields(previous, current) for a repaired row', async () => {
    const { store, snapshots, backfill } = build(1);
    const previous = { 'general.result_type': 1, 'a.b': 'x' };
    const current = { 'general.result_type': 8, 'a.b': 'y' };
    snapshots.previousValues.set(1001, previous);
    snapshots.currentValues.set(1001, current);
    quiet();

    const result = await backfill.run();

    expect(result).toEqual({
      scanned: 1,
      repaired: 1,
      still_marker: 0,
      failed: 0,
    });
    const expected = typeChangeFields(previous, current);
    expect(expected.length).toBeGreaterThan(1);
    expect(store.writes).toEqual([{ id: 1, fields: expected }]);
    // Previous is read by the previous membership's key, without its prefix.
    expect(snapshots.gets.map((g) => g.sk)).toContain(
      '2026#000001#00000001#0000000001',
    );
    expect(snapshots.gets.map((g) => g.sk)).toContain(
      '2026#000002#00000001#0000000001',
    );
  });

  it('skips the write of a row still marker-only after the recompute and counts it', async () => {
    const { store, snapshots, backfill } = build(1);
    snapshots.previousValues.set(1001, {});
    snapshots.currentValues.set(1001, {});
    quiet();

    const result = await backfill.run();

    expect(result).toEqual({
      scanned: 1,
      repaired: 0,
      still_marker: 1,
      failed: 0,
    });
    expect(store.writes).toEqual([]);
  });

  it('leaves a row unchanged and counts it failed when the read throws, logging the id only', async () => {
    const { store, snapshots, backfill } = build(1);
    snapshots.throwing.add('1001:previous');
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const result = await backfill.run();

    expect(result.failed).toBe(1);
    expect(result.repaired).toBe(0);
    expect(store.writes).toEqual([]);
    expect(store.rows[0].changed).toEqual(MARKER);
    expect(warn).toHaveBeenCalledWith({
      event: 'type_change_backfill_failed',
      id: 1,
    });
  });

  it.each(['previous', 'current'])(
    'N-4: a null %s snapshot leaves the row unchanged and counts it failed',
    async (which) => {
      const { store, snapshots, backfill } = build(1);
      snapshots.nullFor.add(`1001:${which}`);
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

      const result = await backfill.run();

      expect(result).toEqual({
        scanned: 1,
        repaired: 0,
        still_marker: 0,
        failed: 1,
      });
      expect(store.writes).toEqual([]);
      expect(store.rows[0].changed).toEqual(MARKER);
      expect(warn).toHaveBeenCalledWith({
        event: 'type_change_backfill_failed',
        id: 1,
      });
    },
  );

  // @akili-spec bugfix/round-two-type-change-updated
  it.each([
    ['previous', ['x']],
    ['previous', 'text'],
    ['previous', null],
    ['current', ['x']],
    ['current', 'text'],
    ['current', null],
  ])(
    'a %s snapshot whose values is %j counts the row failed and the run goes on to the next row',
    async (which, bad) => {
      const { store, snapshots, backfill } = build(2);
      snapshots.malformedFor.set(`1001:${which}`, bad);
      snapshots.previousValues.set(1002, {
        'general.result_type': 1,
        'a.b': 'x',
      });
      snapshots.currentValues.set(1002, {
        'general.result_type': 8,
        'a.b': 'y',
      });
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      const log = vi
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => undefined);

      backfill.onApplicationBootstrap();
      await backfill.whenDone();

      expect(store.rows[0].changed).toEqual(MARKER);
      expect(store.writes).toEqual([
        { id: 2, fields: ['result_type_key', 'a.b', 'general.result_type'] },
      ]);
      expect(warn).toHaveBeenCalledWith({
        event: 'type_change_backfill_failed',
        id: 1,
      });
      expect(log).toHaveBeenCalledWith({
        event: 'type_change_backfill_done',
        scanned: 2,
        repaired: 1,
        still_marker: 0,
        failed: 1,
      });
    },
  );

  it('counts nothing as repaired when a load rewrote the row before the write', async () => {
    const { store, snapshots, backfill } = build(1);
    snapshots.previousValues.set(1001, {
      'general.result_type': 1,
      'a.b': 'x',
    });
    snapshots.currentValues.set(1001, { 'general.result_type': 8, 'a.b': 'y' });
    // The load rewrote the row first: the list is no longer the marker alone.
    store.beforeWrite = (id) => {
      store.rows.find((r) => r.id === id)!.changed = [
        'result_type_key',
        'a.b',
        'c.d',
      ];
    };
    quiet();

    const result = await backfill.run();

    expect(result.repaired).toBe(0);
    expect(result.still_marker).toBe(0);
    expect(store.writes).toEqual([]);
    expect(store.rows[0].changed).toEqual(['result_type_key', 'a.b', 'c.d']);
  });

  it('logs the end of the run with counts only, under type_change_backfill_done', async () => {
    const { snapshots, backfill } = build(2);
    snapshots.nullFor.add('1002:current');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    backfill.onApplicationBootstrap();
    await backfill.whenDone();

    expect(log).toHaveBeenCalledTimes(1);
    const entry = log.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(entry).sort()).toEqual([
      'event',
      'failed',
      'repaired',
      'scanned',
      'still_marker',
    ]);
    expect(entry.event).toBe('type_change_backfill_done');
    expect(entry).toMatchObject({ scanned: 2, failed: 1 });
  });

  it('pages by 50 from the last id read', async () => {
    const { store, backfill } = build(51);
    quiet();
    await backfill.run();
    expect(store.pageCalls[0]).toEqual({ afterId: 0, limit: 50 });
    expect(store.pageCalls[1]).toEqual({ afterId: 50, limit: 50 });
  });

  it('never rejects and logs only the class name when the page read fails', async () => {
    const { store, backfill } = build(1);
    store.markerOnlyAfter = () => Promise.reject(new TypeError('SECRET-VALUE'));
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    backfill.onApplicationBootstrap();
    await expect(backfill.whenDone()).resolves.toBeUndefined();

    expect(JSON.stringify(error.mock.calls)).not.toContain('SECRET-VALUE');
    expect(error.mock.calls[0][0]).toMatchObject({ error: 'TypeError' });
  });

  it('stops after the row in hand on shutdown', async () => {
    const { snapshots, backfill } = build(3);
    quiet();
    const origGet = snapshots.get.bind(snapshots);
    let calls = 0;
    snapshots.get = (rc: number, sk: string) => {
      if (++calls === 1) void backfill.beforeApplicationShutdown();
      return origGet(rc, sk);
    };
    const result = await backfill.run();
    expect(result.scanned).toBe(1);
  });
});
