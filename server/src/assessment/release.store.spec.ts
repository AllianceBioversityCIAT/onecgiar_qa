// @akili-spec assessment/step-1-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleReleaseStore,
  DrizzleReleaseWriteStore,
} from './release.store.js';

// The generated SQL of the release outbox (T-12; design 5, 7.6; FR-18, NFR-3).
// No database answers: the builders are read through `toSQL()`, so this spec
// pins what each statement SAYS. The lease condition of the claim is what keeps
// two dispatchers from sending the same row, and a drop of it is silent on a
// fake that models the lease in code.

const mock = drizzle.mock() as unknown as DrizzleDB;
const reads = new DrizzleReleaseStore(mock);
const writes = new DrizzleReleaseWriteStore(mock);
const NOW = new Date('2026-11-13T10:00:00Z');
const LEASE = new Date('2026-11-13T10:01:00Z');

describe('the claim (design 7.6 step 1)', () => {
  it('lists the due phase years, the one with the oldest due row first, without a lock', () => {
    const { sql: text, params } = reads.buildDueYears(NOW).toSQL();
    expect(text).toMatch(
      /^select `phase_year` from `assessment_releases` where /,
    );
    expect(text).toContain('group by `assessment_releases`.`phase_year`');
    expect(text).toContain('order by min(`assessment_releases`.`id`)');
    expect(text).not.toContain('for update');
    expect(params).toEqual(['pending', '2026-11-13 10:00:00.000', 10]);
  });

  it('reads the due ids of that one year FOR UPDATE SKIP LOCKED: pending, with a null or a past lease, oldest first, at most the limit', () => {
    const { sql: text, params } = reads.buildDueSelect(NOW, 50, 2026).toSQL();
    expect(text).toMatch(
      /^select `id`, `result_id` from `assessment_releases` where /,
    );
    expect(text).toContain('`assessment_releases`.`status` = ?');
    expect(text).toContain(
      '(`assessment_releases`.`lease_until` is null or `assessment_releases`.`lease_until` < ?)',
    );
    expect(text).toContain('`assessment_releases`.`phase_year` = ?');
    expect(text).toContain('order by `assessment_releases`.`id`');
    expect(text).toMatch(/limit \? for update skip locked$/);
    expect(params).toEqual(['pending', '2026-11-13 10:00:00.000', 2026, 50]);
  });

  it("leases with ONE conditional UPDATE: status = 'pending' AND the lease null or past, and counts the attempt", () => {
    const { sql: text, params } = reads
      .buildClaimUpdate([7, 8], NOW, LEASE)
      .toSQL();
    expect(text).toMatch(/^update `assessment_releases` set /);
    expect(text).toContain('`lease_until` = ?');
    expect(text).toContain(
      '`attempts` = least(`assessment_releases`.`attempts` + 1, 255)',
    );
    expect(text).toContain('`assessment_releases`.`id` in (?, ?)');
    expect(text).toContain('`assessment_releases`.`status` = ?');
    expect(text).toContain(
      '(`assessment_releases`.`lease_until` is null or `assessment_releases`.`lease_until` < ?)',
    );
    expect(params).toEqual([
      '2026-11-13 10:01:00.000',
      7,
      8,
      'pending',
      '2026-11-13 10:00:00.000',
    ]);
  });

  it('the retry (ignoreBackoff) also takes a lease later than a send in flight could put it, and never a skipped id', () => {
    const beyond = new Date('2026-11-13T10:01:30Z');
    const due = reads.buildDueSelect(NOW, 50, 2026, beyond, [3, 4]).toSQL();
    expect(due.sql).toContain(
      '(`assessment_releases`.`lease_until` is null or `assessment_releases`.`lease_until` < ? or `assessment_releases`.`lease_until` > ?)',
    );
    expect(due.sql).toContain('`assessment_releases`.`id` not in (?, ?)');
    expect(due.params).toEqual([
      'pending',
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:01:30.000',
      2026,
      3,
      4,
      50,
    ]);
    const years = reads.buildDueYears(NOW, beyond, [3]).toSQL();
    expect(years.sql).toContain('`assessment_releases`.`lease_until` > ?');
    expect(years.sql).toContain('`assessment_releases`.`id` not in (?)');
    const update = reads.buildClaimUpdate([7], NOW, LEASE, beyond).toSQL();
    expect(update.sql).toContain('`assessment_releases`.`lease_until` > ?');
  });

  it('the plain claim never reads a lease in the future, with or without skipped ids', () => {
    for (const text of [
      reads.buildDueSelect(NOW, 50, 2026).toSQL().sql,
      reads.buildDueYears(NOW).toSQL().sql,
      reads.buildClaimUpdate([7], NOW, LEASE).toSQL().sql,
    ]) {
      expect(text).not.toContain('`lease_until` > ?');
      expect(text).not.toContain('not in');
    }
  });

  // @akili-spec changes/reopen-step-one
  it('leaves a result with a pending re-lock out of the year list and the due select, so a later release waits for it (DD-14, S-1)', () => {
    const noPendingRelock =
      /not exists \(select 1 from `assessment_relocks` where .*`assessment_relocks`\.`timeline_result_id` = `assessment_releases`\.`timeline_result_id`.*`assessment_relocks`\.`status` = 'pending'/;
    expect(reads.buildDueYears(NOW).toSQL().sql).toMatch(noPendingRelock);
    expect(reads.buildDueSelect(NOW, 50, 2026).toSQL().sql).toMatch(
      noPendingRelock,
    );
  });

  // @akili-spec changes/reopen-step-one
  it('a cancelled row is never due: the claim reads status = ? with only pending bound', () => {
    for (const { sql: text, params } of [
      reads.buildDueYears(NOW).toSQL(),
      reads.buildDueSelect(NOW, 50, 2026).toSQL(),
      reads.buildClaimUpdate([7], NOW, LEASE).toSQL(),
    ]) {
      expect(text).toContain('`assessment_releases`.`status` = ?');
      expect(params).toContain('pending');
      expect(params).not.toContain('cancelled');
    }
  });

  it('reads the leased rows back with the timeline of each membership, by id', () => {
    const { sql: text } = reads.buildLeasedRows([7, 8]).toSQL();
    expect(text).toContain('from `assessment_releases`');
    expect(text).toContain('join `timeline_results`');
    expect(text).toContain('`timeline_results`.`timeline_id`');
    expect(text).toContain('`assessment_releases`.`id` in (?, ?)');
    expect(text).not.toContain('for update');
  });
});

/** The claim's transaction body with its four statements scripted: what each one answers, in the order the loop asks. */
class ScriptedClaim extends DrizzleReleaseStore {
  readonly asked: string[] = [];
  constructor(
    private readonly years: number[],
    private readonly lockable: Record<
      number,
      Array<{ id: number; resultId: number }>
    >,
  ) {
    super(mock);
  }
  buildDueYears() {
    this.asked.push('years');
    return Promise.resolve(
      this.years.map((phaseYear) => ({ phaseYear })),
    ) as never;
  }
  buildDueSelect(_now: Date, _limit: number, phaseYear: number) {
    this.asked.push(`select ${phaseYear}`);
    return Promise.resolve(this.lockable[phaseYear] ?? []) as never;
  }
  buildClaimUpdate(ids: readonly number[]) {
    this.asked.push(`update ${ids.join(',')}`);
    return Promise.resolve([{ affectedRows: ids.length }]) as never;
  }
  buildLeasedRows(ids: readonly number[]) {
    this.asked.push(`read ${ids.join(',')}`);
    return Promise.resolve(ids.map((id) => ({ id, phaseYear: 2026 }))) as never;
  }
}

describe('the claim loop over the due years (T-14)', () => {
  it('passes over a year whose rows another dispatcher holds and claims the next one', async () => {
    const claim = new ScriptedClaim([2025, 2026], {
      2025: [],
      2026: [
        { id: 7, resultId: 70 },
        { id: 8, resultId: 70 },
        { id: 9, resultId: 90 },
      ],
    });

    const rows = await claim.claimInTransaction(() => NOW, 60_000, 50);

    // The duplicate result id 70 is dropped after the read: ids 7 and 9.
    expect(claim.asked).toEqual([
      'years',
      'select 2025',
      'select 2026',
      'update 7,9',
      'read 7,9',
    ]);
    expect(rows.map((row) => row.id)).toEqual([7, 9]);
    // The lease is measured from the clock read inside the claim, and every row carries it.
    expect(
      rows.every((row) => row.leaseUntil.getTime() === NOW.getTime() + 60_000),
    ).toBe(true);
  });

  it('claims nothing, and writes nothing, when every due year is held', async () => {
    const claim = new ScriptedClaim([2025, 2026], {});
    expect(await claim.claimInTransaction(() => NOW, 60_000, 50)).toEqual([]);
    expect(claim.asked).toEqual(['years', 'select 2025', 'select 2026']);
  });

  it('reads the clock once, inside the transaction, after the connection was handed over', async () => {
    const reads: string[] = [];
    const claim = new ScriptedClaim([], {});
    await claim.claimInTransaction(
      () => {
        reads.push(`clock after ${claim.asked.join(',') || 'nothing'}`);
        return NOW;
      },
      60_000,
      50,
    );
    expect(reads).toEqual(['clock after nothing']);
  });
});

describe('the ack (design 7.6 step 3, design 5)', () => {
  it('locks the assessment row FOR UPDATE by id', () => {
    const { sql: text, params } = writes.buildAssessmentLock(70).toSQL();
    expect(text).toMatch(
      /^select `id`, `finished_by` from `result_assessments` where `result_assessments`.`id` = \? limit \? for update$/,
    );
    expect(params).toEqual([70, 1]);
  });

  it('settles with ONE conditional UPDATE that matches only while the row is pending, so a row another dispatcher acknowledged is not written twice', () => {
    const { sql: text, params } = writes
      .buildSettle({ id: 7, status: 'sent', reason: 'not_in_qa', at: NOW })
      .toSQL();
    expect(text).toMatch(/^update `assessment_releases` set /);
    expect(text).toContain('`status` = ?, `reason` = ?, `sent_at` = ?');
    expect(text).toContain(
      'where (`assessment_releases`.`id` = ? and `assessment_releases`.`status` = ?)',
    );
    expect(params).toEqual([
      'sent',
      'not_in_qa',
      '2026-11-13 10:00:00.000',
      7,
      'pending',
    ]);
  });

  // @akili-spec changes/reopen-step-one
  it('settles a cancelled row with ONE conditional UPDATE that matches only while it is cancelled, and sets sent_at and superseded_at', () => {
    const { sql: text, params } = writes
      .buildSettleCancelled(7, 'not_in_qa', NOW)
      .toSQL();
    expect(text).toMatch(/^update `assessment_releases` set /);
    expect(text).toContain(
      'where (`assessment_releases`.`id` = ? and `assessment_releases`.`status` = ?)',
    );
    expect(params).toEqual([
      'sent',
      'not_in_qa',
      '2026-11-13 10:00:00.000',
      '2026-11-13 10:00:00.000',
      7,
      'cancelled',
    ]);
  });

  // @akili-spec changes/reopen-step-one
  it('reads the actor of the latest END audit row, never the reopen row, newest first', () => {
    const { sql: text, params } = writes.buildLastEndActor(5).toSQL();
    expect(text).toMatch(/^select `actor_id` from `assessment_audit_events` /);
    expect(text).toContain(
      'order by `assessment_audit_events`.`created_at` desc, `assessment_audit_events`.`id` desc limit ?',
    );
    expect(params).toEqual([
      5,
      'end_quality_assessed',
      'end_returned',
      'end_escalated',
      'close_quality_assessed',
      'close_returned',
      'release_as_is',
      1,
    ]);
    expect(params).not.toContain('reopen');
  });

  // @akili-spec changes/reopen-step-one
  it('queues the re-lock pending for not_qaed and answered (not_taken, with its reason) for a qaed release', () => {
    const base = {
      reopenId: 3,
      timelineResultId: 11,
      resultId: 9011,
      phaseYear: 2026,
      at: NOW,
    };
    const pending = writes
      .buildRelockInsert({ ...base, status: 'pending', reason: null })
      .toSQL();
    expect(pending.sql).toMatch(/^insert into `assessment_relocks` /);
    expect(pending.params).toContain('pending');
    expect(pending.params).not.toContain('not_taken');
    const answered = writes
      .buildRelockInsert({
        ...base,
        status: 'not_taken',
        reason: 'qaed_in_reporting',
      })
      .toSQL();
    expect(answered.params).toEqual(
      expect.arrayContaining(['not_taken', 'qaed_in_reporting']),
    );
  });

  // @akili-spec changes/reopen-step-one
  it('a re-lock the reopen already queued is not inserted twice (option A-prime), and a qaed ack turns only a still-pending one into not_taken', () => {
    const relock = {
      reopenId: 3,
      timelineResultId: 11,
      resultId: 9011,
      phaseYear: 2026,
      status: 'not_taken' as const,
      reason: 'qaed_in_reporting',
      at: NOW,
    };
    expect(writes.buildRelockInsert(relock).toSQL().sql).toContain(
      'on duplicate key update `id` = `id`',
    );
    const { sql: text, params } = writes.buildRelockQaed(relock).toSQL();
    expect(text).toMatch(/^update `assessment_relocks` set /);
    expect(text).toContain('`assessment_relocks`.`reopen_id` = ?');
    expect(text).toContain('`assessment_relocks`.`timeline_result_id` = ?');
    expect(text).toContain('`assessment_relocks`.`status` = ?');
    expect(params.slice(-3)).toEqual([3, 11, 'pending']);
    expect(params).toEqual(
      expect.arrayContaining(['not_taken', 'qaed_in_reporting']),
    );
  });

  // @akili-spec changes/reopen-step-one
  it('clears settled_counts and settled_at of one reopen by id', () => {
    const { sql: text, params } = writes.buildClearSettled(3).toSQL();
    expect(text).toMatch(
      /^update `timeline_reopens` set `settled_counts` = \?, `settled_at` = \? where `timeline_reopens`\.`id` = \?$/,
    );
    expect(params).toEqual([null, null, 3]);
  });

  it('keeps sent_at null for a refusal', () => {
    const { params } = writes
      .buildSettle({
        id: 7,
        status: 'refused',
        reason: 'not_submitted',
        at: NOW,
      })
      .toSQL();
    expect(params.slice(0, 3)).toEqual(['refused', 'not_submitted', null]);
  });
});

describe('the admin list (design 6)', () => {
  it('lists one status with the timeline name and the result code, oldest first, capped', () => {
    const { sql: text, params } = reads.buildList('refused').toSQL();
    expect(text).toContain('from `assessment_releases`');
    expect(text).toContain('join `timeline_results`');
    expect(text).toContain('join `timelines`');
    expect(text).toContain('`assessment_releases`.`status` = ?');
    expect(text).toContain('order by `assessment_releases`.`id`');
    expect(params).toEqual(['refused', 500]);
  });
});

describe('the backoff and the stuck read (P2-3910 bug)', () => {
  it('defers with ONE conditional UPDATE: only the given ids, only while pending, touching the lease alone', () => {
    const { sql: text, params } = reads
      .buildDefer([7, 8], new Date('2026-11-13T10:02:00Z'), 2)
      .toSQL();
    expect(text).toMatch(
      /^update `assessment_releases` set `lease_until` = \? where /,
    );
    expect(text).toContain('`assessment_releases`.`id` in (?, ?)');
    expect(text).toContain('`assessment_releases`.`status` = ?');
    // Fenced by the claim's attempts; the column is never written.
    expect(text).toContain('`assessment_releases`.`attempts` = ?');
    expect(params).toEqual(['2026-11-13 10:02:00.000', 7, 8, 'pending', 2]);
  });

  it('reads the stuck rows: pending, attempts at or above the threshold, ids and counts only', () => {
    const { sql: text, params } = reads.buildStuck(10).toSQL();
    expect(text).toMatch(
      /^select `id`, `attempts` from `assessment_releases` where /,
    );
    expect(text).toContain('`assessment_releases`.`status` = ?');
    expect(text).toContain('`assessment_releases`.`attempts` >= ?');
    expect(params).toEqual(['pending', 10, 500]);
  });

  it('does not run a statement for an empty defer', async () => {
    let ran = false;
    class Spy extends DrizzleReleaseStore {
      buildDefer() {
        ran = true;
        return Promise.resolve() as never;
      }
    }
    await new Spy(mock).deferUntil([], NOW);
    expect(ran).toBe(false);
  });
});
