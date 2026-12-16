// @akili-spec changes/reopen-step-one
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleStepReopenWriteStore,
  REOPEN_BATCH_SIZE,
} from './step-reopen.store.js';

// The generated SQL of the step-1 reopen (T-4; design 5 *Rows written*, 7
// *Guarded un-end*, *Releases*; DD-10, DD-12; P-5): no database answers, each
// builder is read through `toSQL()`. What the statements DO against real MySQL
// (the CHECK, the derived-table UPDATE, the collision) is the skip-gated
// `step-reopen.mysql.spec.ts`.

const db = drizzle.mock() as unknown as DrizzleDB;
const store = new DrizzleStepReopenWriteStore(db, () => new Date());

describe('the guarded un-end (DD-12)', () => {
  const { sql: text, params } = store
    .buildUnend({ membershipId: 7, cycleId: 3, resultCode: 4242 })
    .toSQL();

  it('clears the end, the Reporting state, its check time, the mark and the unreviewed keys, all together', () => {
    for (const column of [
      '`ended_at` = ?',
      '`end_reason` = ?',
      '`reporting_state` = ?',
      '`reporting_checked_at` = ?',
      '`round_one_unfinished_at` = ?',
      '`round_one_unreviewed_keys` = ?',
    ]) {
      expect(text).toContain(column);
    }
  });

  it('matches only a membership that was ended `returned`', () => {
    expect(text).toContain('`timeline_results`.`end_reason` = ?');
    expect(params).toContain('returned');
  });

  it('reads the table it writes through a DERIVED table that GROUP BY keeps from merging (MySQL error 1093)', () => {
    expect(text).toContain(
      'not exists (select 1 from (select `id` from `timeline_results` where `cycle_id` = ? and `result_code` = ? and `ended_at` is null and `id` <> ? group by `id`) as `live`)',
    );
    // The subquery never names the target table directly.
    expect(text).not.toMatch(/not exists \(select 1 from `timeline_results`/);
    expect(params.slice(-3)).toEqual([3, 4242, 7]);
  });
});

describe('the writes of a batch', () => {
  it('resets every column of chk_result_assessments_finished, and finished_as_admin with them (P-5)', () => {
    const { sql: text, params } = store.buildResetAssessments([1, 2]).toSQL();
    for (const column of [
      '`status` = ?',
      '`finished_at` = ?',
      '`finished_by` = ?',
      '`ended_by_system` = ?',
      '`finished_as_admin` = ?',
    ]) {
      expect(text).toContain(column);
    }
    expect(params).toEqual(['pending', null, null, false, false, 1, 2]);
  });

  it('hides the comments of the given assessments only (DD-10)', () => {
    const { sql: text, params } = store.buildHideComments([5, 6]).toSQL();
    expect(text).toContain('`visible_to_program_at` = ?');
    expect(text).toContain('`assessment_comments`.`assessment_id` in (?, ?)');
    expect(text).toContain('`visible_to_program_at` is not null');
    expect(params).toEqual([null, 5, 6]);
  });

  it('cancels a pending or refused release that is not superseded, with the reopen id', () => {
    const { sql: text, params } = store.buildCancelReleases([5], 12).toSQL();
    expect(text).toContain('`assessment_releases`.`status` in (?, ?)');
    expect(text).toContain('`superseded_at` is null');
    expect(params).toEqual(['cancelled', 12, 5, 'pending', 'refused']);
  });

  it('supersedes only a sent not_qaed release, never a qaed one', () => {
    const at = new Date('2026-03-21T09:00:00Z');
    const { sql: text, params } = store
      .buildSupersedeReleases([5], 12, at)
      .toSQL();
    expect(text).toContain('`superseded_at` = ?');
    expect(text).toContain('`assessment_releases`.`status` = ?');
    expect(text).toContain('`assessment_releases`.`outcome` = ?');
    expect(params).toContain('sent');
    expect(params).toContain('not_qaed');
  });

  it('clears the not-finished mark of a membership that is not ended', () => {
    const { sql: text } = store.buildClearUnfinished([1]).toSQL();
    expect(text).toContain('`round_one_unfinished_at` = ?');
    expect(text).toContain('`ended_at` is null');
  });

  it('locks the assessments in id order, FOR UPDATE', () => {
    const { sql: text } = store.buildAssessmentLock([9, 3]).toSQL();
    expect(text).toContain('order by `result_assessments`.`id` asc');
    expect(text).toMatch(/for update$/);
  });

  it('locks the LIVE releases of the assessments, FOR UPDATE in id order, and reads the attempts the re-lock decision needs (option A-prime)', () => {
    const { sql: text, params } = store.buildReleaseLock([9, 3]).toSQL();
    expect(text).toContain('`assessment_releases`.`assessment_id` in (?, ?)');
    expect(text).toContain('`assessment_releases`.`superseded_at` is null');
    expect(text).toContain('`assessment_releases`.`status` <> ?');
    expect(text).toContain('`attempts`');
    expect(text).toContain('order by `assessment_releases`.`id` asc');
    expect(text).toMatch(/for update$/);
    expect(params).toEqual([9, 3, 'cancelled']);
  });

  it('locks the cycle FOR SHARE and the timeline FOR UPDATE', () => {
    expect(store.buildCycleLock(1).toSQL().sql).toMatch(/for share$/);
    expect(store.buildTimelineLock(1).toSQL().sql).toMatch(/for update$/);
  });

  it('batches by 200', () => {
    expect(REOPEN_BATCH_SIZE).toBe(200);
  });
});

describe('the selection (design 7 *Selection*)', () => {
  const { sql: text, params } = store.buildCandidates(4).toSQL();

  it('reads round-1 memberships with a mark, a system end or an Admin end, in id order', () => {
    expect(text).toContain('`timeline_results`.`entry_round` = ?');
    expect(text).toContain('`round_one_unfinished_at` is not null');
    expect(text).toContain('`result_assessments`.`ended_by_system` = ?');
    expect(text).toContain('`result_assessments`.`finished_as_admin` = ?');
    expect(text).toContain('order by `timeline_results`.`id` asc');
    expect(params).toContain(4);
  });

  // @akili-spec changes/reopen-step-one P-24
  it('reads moved_to_step_two_at so the rules can exclude a result moved early (P-24)', () => {
    expect(text).toContain('`timeline_results`.`moved_to_step_two_at`');
  });

  it('joins the LIVE release only: not cancelled, not superseded (DD-7)', () => {
    expect(text).toContain('`assessment_releases`.`superseded_at` is null');
    expect(text).toContain('`assessment_releases`.`status` <> ?');
  });

  it('does not compare any Rome minute in SQL (P-16)', () => {
    expect(text).not.toContain('finished_at` >');
    expect(text).not.toContain('finished_at` <');
  });
});

describe('round two (P-20)', () => {
  it('counts a round-2 load that did not fail', () => {
    const { sql: text, params } = store.buildRoundTwoLoad(4).toSQL();
    expect(text).toContain('`timeline_loads`.`round` > ?');
    expect(text).toContain('`timeline_loads`.`status` <> ?');
    expect(params).toEqual([4, 1, 'failed', 1]);
  });

  it('counts a membership entered in round 2 or ended not_finished by the carry', () => {
    const { sql: text } = store.buildRoundTwoMembership(4).toSQL();
    expect(text).toContain('`timeline_results`.`entry_round` > ?');
    expect(text).toContain('`timeline_results`.`end_reason` = ?');
  });
});

describe('a program has responded (P-25, T-12)', () => {
  const { sql: text, params } = store.buildProgramResponses(4).toSQL();

  it('reads sp_comment_responses and joins response -> comment -> step assessment -> membership', () => {
    expect(text).toContain('from `sp_comment_responses`');
    expect(text).toContain(
      'join `assessment_comments` on `sp_comment_responses`.`comment_id` = `assessment_comments`.`id`',
    );
    expect(text).toContain(
      'join `result_assessments` on `assessment_comments`.`assessment_id` = `result_assessments`.`id`',
    );
    expect(text).toContain(
      'join `timeline_results` on `result_assessments`.`timeline_result_id` = `timeline_results`.`id`',
    );
  });

  it('filters by the timeline of the membership, and stops at the first row', () => {
    expect(text).toContain('where `timeline_results`.`timeline_id` = ?');
    expect(text).toMatch(/limit \?$/);
    expect(params).toEqual([4, 1]);
  });

  it('does not narrow by step, round or deleted comment: any response of the timeline counts', () => {
    for (const narrowing of [
      'step_position',
      'entry_round',
      'deleted_at',
      'withdrawn_at',
      '`round`',
    ]) {
      expect(text).not.toContain(narrowing);
    }
  });
});

describe('a collision never fails the reopen (DD-12)', () => {
  /** A write db whose UPDATE rejects with the given error. */
  const failing = (error: unknown) =>
    new DrizzleStepReopenWriteStore(
      {
        update: () => ({
          set: () => ({ where: () => Promise.reject(error) }),
        }),
      } as unknown as DrizzleDB,
      () => new Date(),
    );
  const target = { membershipId: 7, cycleId: 3, resultCode: 4242 };

  it('a duplicate key from a concurrent load is counted as active elsewhere, also when the driver wraps it', async () => {
    const direct = Object.assign(new Error('Duplicate entry'), {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
    });
    const wrapped = new Error('Failed query', { cause: direct });
    await expect(failing(direct).unendMembership(target)).resolves.toBe(
      'active_elsewhere',
    );
    await expect(failing(wrapped).unendMembership(target)).resolves.toBe(
      'active_elsewhere',
    );
  });

  it('any other database error still fails the transaction', async () => {
    await expect(
      failing(new Error('connection lost')).unendMembership(target),
    ).rejects.toThrow('connection lost');
  });
});
