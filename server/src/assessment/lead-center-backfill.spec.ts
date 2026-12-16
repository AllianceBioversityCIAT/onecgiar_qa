// @akili-spec changes/sp-view-filters-export
import { Logger } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/mysql2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import {
  DrizzleLeadCenterBackfillStore,
  LEAD_CENTER_BACKFILL_PAGE_SIZE,
  LeadCenterBackfill,
  type LeadCenterBackfillStore,
  type LeadCenterValues,
  type UnreadMembership,
} from './lead-center-backfill.js';

// Lead center backfill (SVF-R-5, design 7.2, DD-2). The relational side is a
// fake whose conditional update READS the statement of the real adapter: the
// `lead_center_read_at IS NULL` guard applies only when the generated SQL
// carries it. The snapshot fake answers ONLY the key without its prefix
// (JD-3), so a read by the whole column finds nothing.

const realStore = new DrizzleLeadCenterBackfillStore(
  drizzle.mock() as unknown as DrizzleDB,
);

interface Row extends UnreadMembership {
  readAt: Date | null;
  center: LeadCenterValues;
}

const NONE: LeadCenterValues = { leadCenterId: null, leadCenterLabel: null };

class FakeStore implements LeadCenterBackfillStore {
  readonly rows: Row[] = [];
  readonly pageCalls: Array<{ afterId: number; limit: number }> = [];

  constructor(count: number) {
    for (let id = 1; id <= count; id++) {
      this.rows.push({
        id,
        resultCode: 1000 + id,
        snapshotSk: `SNAP#2026#000001#00000001#${String(id).padStart(10, '0')}`,
        readAt: null,
        center: NONE,
      });
    }
  }

  unreadAfter(afterId: number, limit: number) {
    this.pageCalls.push({ afterId, limit });
    return Promise.resolve(
      this.rows
        .filter((r) => r.readAt === null && r.id > afterId)
        .sort((a, b) => a.id - b.id)
        .slice(0, limit)
        .map(({ id, resultCode, snapshotSk }) => ({
          id,
          resultCode,
          snapshotSk,
        })),
    );
  }

  setIfUnread(id: number, values: LeadCenterValues) {
    const { sql } = realStore.buildUpdate(id, values, new Date()).toSQL();
    const guarded = sql.includes('`lead_center_read_at` is null');
    const row = this.rows.find((r) => r.id === id);
    if (!row || (guarded && row.readAt !== null)) return Promise.resolve(false);
    row.readAt = new Date();
    row.center = values;
    return Promise.resolve(true);
  }
}

class FakeSnapshots {
  readonly gets: Array<{ resultCode: number; sk: string }> = [];
  readonly missing = new Set<number>();
  readonly throwing = new Set<number>();
  /** Result codes whose snapshot has a lead center. */
  readonly withCenter = new Map<number, string>();
  onGet: ((resultCode: number) => Promise<void> | void) | null = null;

  constructor(private readonly store: FakeStore) {}

  get(resultCode: number, sk: string) {
    this.gets.push({ resultCode, sk });
    return (async () => {
      await this.onGet?.(resultCode);
      const row = this.store.rows.find((r) => r.resultCode === resultCode);
      // Only the suffix key exists: the whole column value is a miss.
      if (!row || sk !== row.snapshotSk.replace(/^SNAP#/, '')) return null;
      if (this.throwing.has(resultCode)) throw new Error('dynamo down');
      if (this.missing.has(resultCode)) return null;
      const code = this.withCenter.get(resultCode);
      return {
        resultCode,
        values: code ? { 'contributors.lead_center': code } : {},
        labels: code ? { centers: { [code]: `Center ${code}` } } : undefined,
      } as unknown as ResultSnapshotRecord;
    })();
  }
}

function build(count = 4) {
  const store = new FakeStore(count);
  const snapshots = new FakeSnapshots(store);
  const backfill = new LeadCenterBackfill(
    store,
    snapshots as unknown as SnapshotStore,
  );
  return { store, snapshots, backfill };
}

/** Rows 1..4: a center, no center, a missing snapshot, a thrown read. */
function buildMixed() {
  const ctx = build(4);
  ctx.snapshots.withCenter.set(1001, 'CIAT');
  ctx.snapshots.missing.add(1003);
  ctx.snapshots.throwing.add(1004);
  return ctx;
}

afterEach(() => vi.restoreAllMocks());

describe('LeadCenterBackfill (SVF-R-5, DD-2)', () => {
  it('pages by 50', () => {
    expect(LEAD_CENTER_BACKFILL_PAGE_SIZE).toBe(50);
  });

  it('counts a center, no center, a missing snapshot and a thrown read, reading each snapshot by the key after the prefix', async () => {
    const { store, snapshots, backfill } = buildMixed();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const result = await backfill.run();

    expect(result).toEqual({ scanned: 4, filled: 1, empty: 2, failed: 1 });
    expect(snapshots.gets[0]).toEqual({
      resultCode: 1001,
      sk: '2026#000001#00000001#0000000001',
    });
    expect(store.rows[0].center).toEqual({
      leadCenterId: 'CIAT',
      leadCenterLabel: 'Center CIAT',
    });
    // No center and a missing snapshot are both marked read, with no center.
    expect(store.rows[1].readAt).not.toBeNull();
    expect(store.rows[1].center).toEqual(NONE);
    expect(store.rows[2].readAt).not.toBeNull();
    expect(store.rows[2].center).toEqual(NONE);
  });

  it('leaves a thrown read unread, warns with the id only, and a second run reads only that row', async () => {
    const { store, snapshots, backfill } = buildMixed();
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    await backfill.run();

    expect(store.rows[3].readAt).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(warn.mock.calls[0]);
    expect(line).toContain('lead_center_backfill_read_failed');
    expect(line).toContain('"id":4');
    expect(line).not.toContain('dynamo down');

    snapshots.gets.length = 0;
    const second = await backfill.run();

    expect(snapshots.gets).toHaveLength(1);
    expect(snapshots.gets[0].resultCode).toBe(1004);
    expect(second).toEqual({ scanned: 1, filled: 0, empty: 0, failed: 1 });
  });

  it('counts a row the load read meanwhile and does not overwrite it', async () => {
    const { store, snapshots, backfill } = build(2);
    snapshots.withCenter.set(1001, 'CIAT').set(1002, 'IITA');
    snapshots.onGet = (resultCode) => {
      if (resultCode === 1002) {
        store.rows[1].readAt = new Date();
        store.rows[1].center = { leadCenterId: 'WON', leadCenterLabel: null };
      }
    };

    const result = await backfill.run();

    expect(store.rows[1].center.leadCenterId).toBe('WON');
    expect(result).toEqual({ scanned: 2, filled: 1, empty: 1, failed: 0 });
  });

  it('resolves, and logs once, when the page query throws', async () => {
    const { store, backfill } = build(3);
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });
    vi.spyOn(Logger.prototype, 'log').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });
    store.unreadAfter = () =>
      Promise.reject(new Error('connect ECONNREFUSED secret-host'));

    expect(() => backfill.onApplicationBootstrap()).not.toThrow();
    await expect(backfill.whenDone()).resolves.toBeUndefined();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('lead_center_backfill');
    expect(lines[0]).not.toContain('secret-host');
  });

  it('resolves when the update throws, and the run ends there', async () => {
    const { store, snapshots, backfill } = build(3);
    snapshots.withCenter.set(1001, 'CIAT');
    const errors: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((...args) => {
      errors.push(JSON.stringify(args));
    });
    store.setIfUnread = () => Promise.reject(new Error('lock wait timeout'));

    backfill.onApplicationBootstrap();

    await expect(backfill.whenDone()).resolves.toBeUndefined();
    expect(snapshots.gets).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('lead_center_backfill');
    expect(errors[0]).not.toContain('lock wait timeout');
  });

  it('returns from the bootstrap hook before the store has answered', async () => {
    const { store, snapshots, backfill } = build(2);
    snapshots.withCenter.set(1001, 'CIAT');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const page = store.unreadAfter.bind(store);
    store.unreadAfter = async (afterId, limit) => {
      await gate;
      return page(afterId, limit);
    };
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const returned = backfill.onApplicationBootstrap();

    expect(returned).toBeUndefined();
    expect(snapshots.gets).toHaveLength(0);
    release();
    await backfill.whenDone();
    expect(snapshots.gets).toHaveLength(2);
    expect(store.rows.every((r) => r.readAt !== null)).toBe(true);
  });

  it('shutdown stops after the row in hand and resolves once the run ended', async () => {
    const { store, snapshots, backfill } = build(5);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    snapshots.onGet = (resultCode) => (resultCode === 1002 ? gate : undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    backfill.onApplicationBootstrap();
    await vi.waitFor(() => expect(snapshots.gets).toHaveLength(2));

    const shutdown = backfill.beforeApplicationShutdown();
    release();
    await expect(shutdown).resolves.toBeUndefined();

    expect(snapshots.gets).toHaveLength(2);
    expect(store.rows.filter((r) => r.readAt === null)).toHaveLength(3);
  });
});

describe('DrizzleLeadCenterBackfillStore statements (DD-2)', () => {
  it('reads unread rows after a cursor, in id order, 50 at a time', () => {
    const { sql, params } = realStore.buildPage(40, 50).toSQL();

    expect(sql).toContain(
      '`timeline_results`.`lead_center_read_at` is null and `timeline_results`.`id` > ?',
    );
    expect(sql).toContain('order by `timeline_results`.`id`');
    expect(sql).toContain('limit ?');
    expect(params).toEqual([40, 50]);
  });

  it('updates one row by id and only while it is still unread', () => {
    const readAt = new Date('2026-12-15T10:00:00Z');
    const { sql, params } = realStore
      .buildUpdate(7, { leadCenterId: 'CIAT', leadCenterLabel: 'CIAT' }, readAt)
      .toSQL();

    expect(sql).toContain(
      'where (`timeline_results`.`id` = ? and `timeline_results`.`lead_center_read_at` is null)',
    );
    expect(sql).toContain('`lead_center_id` = ?');
    expect(sql).toContain('`lead_center_label` = ?');
    expect(sql).toContain('`lead_center_read_at` = ?');
    expect(params).toHaveLength(4);
    expect(params[3]).toBe(7);
  });
});
