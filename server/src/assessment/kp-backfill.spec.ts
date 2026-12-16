// @akili-spec changes/worklist-kp-type-melia
import { Logger } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/mysql2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import type { KpFields } from '../ingestion/kp-classifier.js';
import type {
  ResultSnapshotRecord,
  SnapshotStore,
} from '../ingestion/snapshot-store.port.js';
import {
  DrizzleKpBackfillStore,
  KP_BACKFILL_PAGE_SIZE,
  KpBackfill,
  type KpBackfillStore,
  type UnfilledKpMembership,
} from './kp-backfill.js';

// KP backfill (KPM-R-2, design 7.3, DD-5). The relational side is a fake whose
// conditional update READS the statement of the real adapter: each guard (KP
// rule, and each of the three NULL checks) is applied only when the generated
// SQL carries it, so dropping a clause from the code turns a runner test red,
// not only the SQL test.

const ROWS = 120;

interface Row extends UnfilledKpMembership {
  resultTypeKey: string;
  kpType: string | null;
  kpTypeKey: string | null;
  kpIsMelia: boolean | null;
}

const realStore = new DrizzleKpBackfillStore(
  drizzle.mock() as unknown as DrizzleDB,
);

class FakeMembershipStore implements KpBackfillStore {
  readonly rows: Row[] = [];
  readonly pageCalls: Array<{ afterId: number; limit: number }> = [];
  updatesApplied = 0;

  constructor(count: number) {
    for (let id = 1; id <= count; id++) {
      this.rows.push({
        id,
        resultCode: 1000 + id,
        snapshotSk: `SNAP#2026#000001#00000001#${String(id).padStart(10, '0')}`,
        resultTypeKey: 'knowledge_product',
        kpType: null,
        kpTypeKey: null,
        kpIsMelia: null,
      });
    }
  }

  private static unfilled(r: Row) {
    return r.kpType === null && r.kpTypeKey === null && r.kpIsMelia === null;
  }

  unfilledAfter(afterId: number, limit: number) {
    this.pageCalls.push({ afterId, limit });
    return Promise.resolve(
      this.rows
        .filter(
          (r) =>
            r.resultTypeKey === 'knowledge_product' &&
            FakeMembershipStore.unfilled(r) &&
            r.id > afterId,
        )
        .sort((a, b) => a.id - b.id)
        .slice(0, limit)
        .map(({ id, resultCode, snapshotSk }) => ({
          id,
          resultCode,
          snapshotSk,
        })),
    );
  }

  setIfUnfilled(id: number, fields: KpFields) {
    // Each guard exists only if the real adapter's statement says so.
    const { sql } = realStore.buildUpdate(id, fields).toSQL();
    const row = this.rows.find((r) => r.id === id);
    if (!row) return Promise.resolve(false);
    if (
      sql.includes('`result_type_key` = ?') &&
      row.resultTypeKey !== 'knowledge_product'
    ) {
      return Promise.resolve(false);
    }
    if (sql.includes('`kp_type` is null') && row.kpType !== null) {
      return Promise.resolve(false);
    }
    if (sql.includes('`kp_type_key` is null') && row.kpTypeKey !== null) {
      return Promise.resolve(false);
    }
    if (sql.includes('`kp_is_melia` is null') && row.kpIsMelia !== null) {
      return Promise.resolve(false);
    }
    row.kpType = fields.kpType;
    row.kpTypeKey = fields.kpTypeKey;
    row.kpIsMelia = fields.kpIsMelia;
    this.updatesApplied++;
    return Promise.resolve(true);
  }
}

class FakeSnapshots {
  readonly gets: Array<{ resultCode: number; sk: string }> = [];
  readonly missing = new Set<number>();
  /** Runs while a read is in flight, to model another writer or a stop request. */
  onGet: ((resultCode: number) => Promise<void> | void) | null = null;
  /** The snapshot values per result code; the default is a journal article that is not MELIA. */
  values: (resultCode: number) => Record<string, unknown> = () => ({
    'knowledge_product.type': 'Journal Article',
    'knowledge_product.is_melia': false,
  });

  get(resultCode: number, sk: string) {
    this.gets.push({ resultCode, sk });
    return (async () => {
      await this.onGet?.(resultCode);
      if (this.missing.has(resultCode)) return null;
      return {
        resultCode,
        values: this.values(resultCode),
      } as unknown as ResultSnapshotRecord;
    })();
  }
}

function build(count = ROWS) {
  const store = new FakeMembershipStore(count);
  const snapshots = new FakeSnapshots();
  const backfill = new KpBackfill(store, snapshots as unknown as SnapshotStore);
  return { store, snapshots, backfill };
}

afterEach(() => vi.restoreAllMocks());

describe('KpBackfill (KPM-R-2, DD-5)', () => {
  it('uses a fixture larger than one page, or the paging would never be exercised', () => {
    expect(KP_BACKFILL_PAGE_SIZE).toBe(50);
    expect(ROWS).toBeGreaterThan(KP_BACKFILL_PAGE_SIZE);
  });

  it('fills all 120 rows over 3 pages of 50 from their snapshot, reading each by the part of its key after the prefix', async () => {
    const { store, snapshots, backfill } = build();

    const result = await backfill.run();

    expect(result).toEqual({ scanned: 120, filled: 120, missing: 0 });
    expect(
      store.rows.every(
        (r) =>
          r.kpType === 'Journal Article' &&
          r.kpTypeKey === 'journal_article' &&
          r.kpIsMelia === false,
      ),
    ).toBe(true);
    expect(store.pageCalls).toEqual([
      { afterId: 0, limit: 50 },
      { afterId: 50, limit: 50 },
      { afterId: 100, limit: 50 },
    ]);
    expect(snapshots.gets[0]).toEqual({
      resultCode: 1001,
      sk: '2026#000001#00000001#0000000001',
    });
  });

  it('fills a MELIA-only snapshot and a type-only snapshot', async () => {
    const { store, snapshots, backfill } = build(2);
    snapshots.values = (resultCode) =>
      resultCode === 1001
        ? { 'knowledge_product.is_melia': true }
        : { 'knowledge_product.type': 'Working Paper' };

    const result = await backfill.run();

    expect(result).toEqual({ scanned: 2, filled: 2, missing: 0 });
    expect(store.rows[0]).toMatchObject({
      kpType: null,
      kpTypeKey: null,
      kpIsMelia: true,
    });
    expect(store.rows[1]).toMatchObject({
      kpType: 'Working Paper',
      kpTypeKey: 'working_paper',
      kpIsMelia: null,
    });
  });

  it('leaves null where the snapshot is missing and continues with the rest', async () => {
    const { store, snapshots, backfill } = build();
    snapshots.missing.add(1007).add(1060);

    const result = await backfill.run();

    expect(result).toEqual({ scanned: 120, filled: 118, missing: 2 });
    expect(store.rows[6].kpTypeKey).toBeNull();
    expect(store.rows[59].kpTypeKey).toBeNull();
    expect(store.rows[119].kpTypeKey).toBe('journal_article');
  });

  it('counts a snapshot that yields all-null fields as missing and writes nothing for it', async () => {
    const { store, snapshots, backfill } = build(3);
    snapshots.values = (resultCode) =>
      resultCode === 1002
        ? { 'knowledge_product.type': '   ', 'knowledge_product.is_melia': 'x' }
        : { 'knowledge_product.type': 'Dataset' };

    const result = await backfill.run();

    expect(result).toEqual({ scanned: 3, filled: 2, missing: 1 });
    expect(store.updatesApplied).toBe(2);
    expect(store.rows[1]).toMatchObject({
      kpType: null,
      kpTypeKey: null,
      kpIsMelia: null,
    });
  });

  it('does not count a row whose conditional update changed nothing, and never overwrites a value written meanwhile', async () => {
    const { store, snapshots, backfill } = build();
    snapshots.onGet = async (resultCode) => {
      // Row 77 gets only its MELIA value from a load, after the page was read.
      if (resultCode === 1077) store.rows[76].kpIsMelia = true;
      await Promise.resolve();
    };

    const result = await backfill.run();

    expect(store.rows[76]).toMatchObject({
      kpType: null,
      kpTypeKey: null,
      kpIsMelia: true,
    });
    expect(result).toEqual({ scanned: 120, filled: 119, missing: 1 });
  });

  it('never fills a row that is not a KP', async () => {
    const { store, backfill } = build(3);
    store.rows[1].resultTypeKey = 'innovation_development';

    const result = await backfill.run();

    expect(result).toEqual({ scanned: 2, filled: 2, missing: 0 });
    expect(store.rows[1].kpType).toBeNull();
    // The write guards the KP rule itself, not only the page read.
    expect(await store.setIfUnfilled(2, kpFields())).toBe(false);
  });

  it('touches 0 rows on a second run', async () => {
    const { store, backfill } = build();
    await backfill.run();
    const applied = store.updatesApplied;
    store.pageCalls.length = 0;

    const second = await backfill.run();

    expect(second).toEqual({ scanned: 0, filled: 0, missing: 0 });
    expect(store.updatesApplied).toBe(applied);
    expect(store.pageCalls).toEqual([{ afterId: 0, limit: 50 }]);
  });

  it('returns from the bootstrap hook before the work ends', async () => {
    const { store, snapshots, backfill } = build();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    snapshots.onGet = () => gate;
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const returned = backfill.onApplicationBootstrap();

    expect(returned).toBeUndefined();
    expect(store.updatesApplied).toBe(0);
    release();
    await backfill.whenDone();
    expect(store.updatesApplied).toBe(120);
  });

  it.each([
    ['inside a page, after the row in hand', 1005, 5],
    ['at the end of a page, before the next page is read', 1050, 50],
  ])(
    'stops %s when shutdown is requested mid-run, and shutdown resolves only after the run ended',
    async (_where, stopAt, scanned) => {
      const { store, snapshots, backfill } = build();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      snapshots.onGet = (resultCode) =>
        resultCode === stopAt ? gate : undefined;
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      backfill.onApplicationBootstrap();
      await vi.waitFor(() => expect(snapshots.gets).toHaveLength(scanned));

      const shutdown = backfill.beforeApplicationShutdown();
      let resolved = false;
      void shutdown.then(() => (resolved = true));
      await Promise.resolve();
      expect(resolved).toBe(false);
      release();
      await expect(shutdown).resolves.toBeUndefined();

      // The row in hand was finished; no row and no page after it was started.
      expect(snapshots.gets).toHaveLength(scanned);
      expect(store.updatesApplied).toBe(scanned);
      expect(store.pageCalls).toEqual([{ afterId: 0, limit: 50 }]);
    },
  );

  it('shutdown resolves at once when no run was started', async () => {
    const { backfill } = build(3);

    await expect(backfill.beforeApplicationShutdown()).resolves.toBeUndefined();
  });

  it('logs a failure with the error class name only, never its message or a type, and never throws it into the bootstrap', async () => {
    class ProbeFailure extends Error {
      constructor(message: string) {
        super(message);
        this.name = 'ProbeFailure';
      }
    }
    const { store, backfill } = build(3);
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });
    vi.spyOn(Logger.prototype, 'log').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });
    store.unfilledAfter = () =>
      Promise.reject(
        new ProbeFailure('connect ECONNREFUSED secret-host Journal Article'),
      );

    expect(() => backfill.onApplicationBootstrap()).not.toThrow();
    await expect(backfill.whenDone()).resolves.toBeUndefined();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('assessment_kp_backfill');
    expect(lines[0]).toContain('ProbeFailure');
    expect(lines[0]).not.toContain('secret-host');
    expect(lines[0]).not.toContain('ECONNREFUSED');
    expect(lines[0]).not.toContain('Journal Article');
  });

  it('reports the counts reached before a snapshot read failed, with the class name only', async () => {
    class ProbeFailure extends Error {
      constructor(message: string) {
        super(message);
        this.name = 'ProbeFailure';
      }
    }
    const { store, snapshots, backfill } = build();
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });
    vi.spyOn(Logger.prototype, 'log').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });
    snapshots.onGet = (resultCode) => {
      if (resultCode === 1055) {
        throw new ProbeFailure(
          'connect ECONNREFUSED secret-host Journal Article',
        );
      }
    };

    backfill.onApplicationBootstrap();
    await expect(backfill.whenDone()).resolves.toBeUndefined();

    // Rows 1..54 were written before row 55's read failed: they are reported.
    expect(store.updatesApplied).toBe(54);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"event":"assessment_kp_backfill"');
    expect(lines[0]).toContain('"outcome":"failed"');
    expect(lines[0]).toContain('"scanned":55');
    expect(lines[0]).toContain('"filled":54');
    expect(lines[0]).toContain('"missing":0');
    expect(lines[0]).toContain('ProbeFailure');
    expect(lines[0]).not.toContain('secret-host');
    expect(lines[0]).not.toContain('ECONNREFUSED');
    expect(lines[0]).not.toContain('Journal Article');
  });

  it('logs counts only after a successful run', async () => {
    const { backfill } = build(3);
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((...args) => {
      lines.push(JSON.stringify(args));
    });

    backfill.onApplicationBootstrap();
    await backfill.whenDone();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"event":"assessment_kp_backfill"');
    expect(lines[0]).toContain('"scanned":3');
    expect(lines[0]).toContain('"filled":3');
    expect(lines[0]).toContain('"missing":0');
    expect(lines[0]).not.toContain('Journal Article');
    expect(lines[0]).not.toContain('journal_article');
  });
});

function kpFields(): KpFields {
  return {
    kpType: 'Journal Article',
    kpTypeKey: 'journal_article',
    kpIsMelia: false,
  };
}

describe('DrizzleKpBackfillStore statements (DD-5)', () => {
  it('updates one row by id, only a KP, and only while all three values are null', () => {
    const { sql, params } = realStore.buildUpdate(7, kpFields()).toSQL();

    expect(sql).toContain(
      'update `timeline_results` set `kp_type` = ?, `kp_type_key` = ?, `kp_is_melia` = ?',
    );
    expect(sql).toContain('`timeline_results`.`id` = ?');
    expect(sql).toContain('`timeline_results`.`result_type_key` = ?');
    expect(sql).toContain('`timeline_results`.`kp_type` is null');
    expect(sql).toContain('`timeline_results`.`kp_type_key` is null');
    expect(sql).toContain('`timeline_results`.`kp_is_melia` is null');
    expect(params).toEqual([
      'Journal Article',
      'journal_article',
      false,
      7,
      'knowledge_product',
    ]);
  });

  it('reads KP rows with all three values null after a cursor, in id order, one page at a time', () => {
    const { sql, params } = realStore.buildPage(40, 50).toSQL();

    expect(sql).toContain('`timeline_results`.`result_type_key` = ?');
    expect(sql).toContain('`timeline_results`.`kp_type` is null');
    expect(sql).toContain('`timeline_results`.`kp_type_key` is null');
    expect(sql).toContain('`timeline_results`.`kp_is_melia` is null');
    expect(sql).toContain('`timeline_results`.`id` > ?');
    expect(sql).toContain('order by `timeline_results`.`id`');
    expect(sql).toContain('limit ?');
    expect(params).toEqual(['knowledge_product', 40, 50]);
  });
});
