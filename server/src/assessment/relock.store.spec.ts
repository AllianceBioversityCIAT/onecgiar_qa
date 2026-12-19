// @akili-spec changes/reopen-step-one
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleRelockStore, DrizzleRelockWriteStore } from './relock.store.js';

// The generated SQL of the re-lock outbox (reopen-step-one T-6; FR-5, FR-6,
// NFR-1). No database answers: the builders are read through `toSQL()`, so this
// pins what each statement SAYS. The lease condition and the status of each
// claim kind are what keep two dispatchers from calling Reporting twice for one
// result, and a drop of either is silent on a fake that models them in code.

const mock = drizzle.mock() as unknown as DrizzleDB;
const reads = new DrizzleRelockStore(mock);
const writes = new DrizzleRelockWriteStore(mock);
const NOW = new Date('2026-12-15T10:00:00Z');
/** The farthest a release send in flight can have put its lease: now + the lease + the tolerance. */
const HORIZON = new Date(NOW.getTime() + 90_000);
const LEASE_OR_NULL =
  '(`assessment_relocks`.`lease_until` is null or `assessment_relocks`.`lease_until` < ?)';

describe('the claim', () => {
  it('an intake claim takes only pending rows, a check claim only taken rows with no check, both with a null or past lease', () => {
    const intake = reads
      .buildDueSelect(NOW, 'intake', 2026, 50, HORIZON)
      .toSQL();
    expect(intake.sql).toContain('`assessment_relocks`.`status` = ?');
    expect(intake.sql).not.toContain('changes_checked_at');
    expect(intake.sql).toContain(LEASE_OR_NULL);
    expect(intake.sql).toMatch(/limit \? for update skip locked$/);
    expect(intake.params.slice(0, 2)).toEqual([
      'pending',
      '2026-12-15 10:00:00.000',
    ]);
    const check = reads.buildDueSelect(NOW, 'check', 2026, 50, HORIZON).toSQL();
    expect(check.sql).toContain(
      '`assessment_relocks`.`changes_checked_at` is null',
    );
    expect(check.params).toEqual([
      'taken',
      '2026-12-15 10:00:00.000',
      2026,
      50,
    ]);
  });

  it('an intake claim skips a result whose reopen cancelled a release that can still be in flight: same reopen and result, lease in (now, horizon]; the check claim and the lease UPDATE do not carry it', () => {
    const inFlight =
      'not exists (select 1 from `assessment_releases` where (`assessment_releases`.`timeline_result_id` = `assessment_relocks`.`timeline_result_id` and `assessment_releases`.`reopen_id` = `assessment_relocks`.`reopen_id` and `assessment_releases`.`status` = ? and `assessment_releases`.`lease_until` > ? and `assessment_releases`.`lease_until` <= ?))';
    const years = reads.buildDueYears(NOW, 'intake', HORIZON).toSQL();
    const select = reads
      .buildDueSelect(NOW, 'intake', 2026, 50, HORIZON)
      .toSQL();
    expect(years.sql).toContain(inFlight);
    expect(select.sql).toContain(inFlight);
    expect(select.params).toEqual([
      'pending',
      '2026-12-15 10:00:00.000',
      'cancelled',
      '2026-12-15 10:00:00.000',
      '2026-12-15 10:01:30.000',
      2026,
      50,
    ]);
    expect(
      reads.buildDueSelect(NOW, 'check', 2026, 50, HORIZON).toSQL().sql,
    ).not.toContain('assessment_releases');
    expect(
      reads
        .buildClaimUpdate([7], NOW, 'intake', new Date(NOW.getTime() + 60_000))
        .toSQL().sql,
    ).not.toContain('assessment_releases');
  });

  it('leases with ONE conditional UPDATE that re-checks the kind and the lease, and counts the attempt', () => {
    const { sql: text } = reads
      .buildClaimUpdate([7, 8], NOW, 'intake', new Date(NOW.getTime() + 60_000))
      .toSQL();
    expect(text).toMatch(/^update `assessment_relocks` set /);
    expect(text).toContain(
      '`attempts` = least(`assessment_relocks`.`attempts` + 1, 255)',
    );
    expect(text).toContain('`assessment_relocks`.`id` in (?, ?)');
    expect(text).toContain('`assessment_relocks`.`status` = ?');
    expect(text).toContain(LEASE_OR_NULL);
  });

  it('the back-off is fenced by the claim attempt and only touches live rows', () => {
    const { sql: text, params } = reads.buildDefer([7], NOW, 2).toSQL();
    expect(text).toContain('`assessment_relocks`.`status` in (?, ?)');
    expect(text).toContain('`assessment_relocks`.`attempts` = ?');
    expect(params.slice(-3)).toEqual(['pending', 'taken', 2]);
  });
});

describe('superseded and unsettled', () => {
  it('a pending row is stale when the membership ended or the result has a later sent release no reopen superseded', () => {
    const { sql: text } = reads.buildStale([7]).toSQL();
    expect(text).toContain('`timeline_results`.`ended_at` is not null');
    expect(text).toMatch(
      /exists \(select 1 from `assessment_releases` where `assessment_releases`\.`timeline_result_id` = `assessment_relocks`\.`timeline_result_id` and `assessment_releases`\.`status` = 'sent' and `assessment_releases`\.`superseded_at` is null\)/,
    );
    expect(text).toContain('`assessment_relocks`.`status` = ?');
  });

  it('a reopen is unsettled while it has no settled_at and no pending re-lock', () => {
    const { sql: text } = reads.buildUnsettled().toSQL();
    expect(text).toContain('`timeline_reopens`.`settled_at` is null');
    expect(text).toMatch(
      /not exists \(select 1 from `assessment_relocks` where `assessment_relocks`\.`reopen_id` = `timeline_reopens`\.`id` and `assessment_relocks`\.`status` = 'pending'\)/,
    );
  });
});

describe('the round-1 view read', () => {
  it('asks for a taken re-lock of the membership with ONE select ... limit 1', () => {
    const { sql: text, params } = reads.buildHasTaken(7).toSQL();
    expect(text).toMatch(
      /^select 1 from `assessment_relocks` where \(`assessment_relocks`\.`timeline_result_id` = \? and `assessment_relocks`\.`status` = \?\) limit \?$/,
    );
    expect(params).toEqual([7, 'taken', 1]);
  });
});

describe('the writes of one transaction', () => {
  it('settles with ONE UPDATE conditional on pending, which frees the lease', () => {
    const { sql: text, params } = writes
      .buildSettle({
        id: 7,
        status: 'taken',
        reason: null,
        changesChecked: false,
        at: NOW,
      })
      .toSQL();
    expect(text).toMatch(/^update `assessment_relocks` set /);
    expect(text).toContain('`lease_until` = ?');
    expect(text).toContain('`assessment_relocks`.`id` = ?');
    expect(text).toContain('`assessment_relocks`.`status` = ?');
    expect(params.slice(-2)).toEqual([7, 'pending']);
    // No check date when changes are still to be looked for.
    expect(params).toContain(null);
  });

  it('locks the reopen row FOR UPDATE, and writes the settled counts only while settled_at is NULL', () => {
    expect(writes.buildReopenLock(3).toSQL().sql).toMatch(/for update$/);
    const { sql: text } = writes
      .buildSettleReopen(
        3,
        { relocked: 1, notRelocked: 0, relockSuperseded: 0 },
        NOW,
      )
      .toSQL();
    expect(text).toContain('`timeline_reopens`.`settled_at` is null');
  });
});

// round-one-finish-all-fields T-2 (RFA-NFR-2, DD-7): the sign-off reads whether
// the membership took a re-lock from the transaction handle, with the statement
// of the read store.
describe('hasTakenRelock on the transaction handle', () => {
  const handle = (taken: boolean) => {
    const statements: { sql: string; values?: unknown[] }[] = [];
    const client = {
      query: (query: { sql: string; values?: unknown[] }) => {
        statements.push(query);
        return Promise.resolve([taken ? [[1]] : []]);
      },
    };
    return {
      db: drizzle({ client } as never) as unknown as DrizzleDB,
      statements,
    };
  };

  it.each([true, false])(
    'answers %s from its own handle, like the read store',
    async (taken) => {
      const tx = handle(taken);
      const pool = handle(taken);
      const inTx = await new DrizzleRelockWriteStore(tx.db).hasTakenRelock(70);
      const onPool = await new DrizzleRelockStore(pool.db).hasTakenRelock(70);

      expect(inTx).toBe(taken);
      expect(inTx).toBe(onPool);
      expect(tx.statements).toHaveLength(1);
      expect(tx.statements[0]?.sql).toBe(pool.statements[0]?.sql);
      expect(tx.statements[0]?.sql).toContain('from `assessment_relocks`');
    },
  );
});
