// @akili-spec changes/round-one-shared-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { RomeMinute } from '../admin-config/rome-date.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  CLOSE_PAGE_SIZE,
  DrizzleStepCloseStore,
  DrizzleStepCloseWriteStore,
} from './step-close.store.js';

// The generated SQL of the step-1 close (T-5; design 7.3; FR-6, FR-7, NFR-2):
// no database answers, each builder is read through `toSQL()`. What the
// statements DO against real MySQL is the skip-gated integration spec
// (`step-close.mysql.spec.ts`).

const db = drizzle.mock() as unknown as DrizzleDB;
const store = new DrizzleStepCloseStore(db);
const writes = new DrizzleStepCloseWriteStore(db);
const NOW = '2026-04-01T00:00' as RomeMinute;
const AT = new Date('2026-04-01T00:00:07Z');

describe('the due timelines statement (design 7.3 step 1)', () => {
  const { sql: text, params } = store.buildDueTimelines(NOW).toSQL();

  it('reads the active cycle, and step 1 as the assessors step at position 1', () => {
    expect(text).toContain('`cycles`.`status` = ?');
    expect(text).toContain(
      '`timeline_steps`.`position` = ? and `timeline_steps`.`audience` = ?',
    );
    expect(params.slice(0, 3)).toEqual([1, 'assessors', 'active']);
  });

  it('compares the closing minute strictly before the Rome minute, as a datetime string', () => {
    expect(text).toContain('`timeline_steps`.`closes_at` < ?');
    expect(params[3]).toBe('2026-04-01 00:00:00');
  });

  it('asks for an open round-1 membership: pending, not ended, round 1, not marked, and no ended step-1 assessment', () => {
    expect(text).toContain('exists (select 1 from `timeline_results`');
    for (const condition of [
      '`timeline_results`.`status` = ?',
      '`timeline_results`.`ended_at` is null',
      '`timeline_results`.`entry_round` = ?',
      '`timeline_results`.`round_one_unfinished_at` is null',
      '(`result_assessments`.`id` is null or `result_assessments`.`status` = ?)',
    ]) {
      expect(text).toContain(condition);
    }
    expect(params.slice(4)).toEqual([1, 'pending', 1, 'pending']);
  });

  it('does NOT filter on the close marker: a load during step 2 adds round-1 memberships after a close (P-17)', () => {
    expect(text).not.toContain('timeline_step_jobs');
  });
});

describe('the keyset page of open memberships (design 7.3 step 2)', () => {
  const { sql: text, params } = store
    .buildOpenMemberships(7, 400, CLOSE_PAGE_SIZE)
    .toSQL();

  it('walks by id above the cursor, ascending, one page at a time', () => {
    expect(text).toContain('`timeline_results`.`id` > ?');
    expect(text).toContain('order by `timeline_results`.`id` asc limit ?');
    expect(params).toEqual([1, 7, 400, 'pending', 1, 'pending', 200]);
  });

  it('reads only pending memberships, so an auto_validated or not_in_qa one is never touched', () => {
    expect(text).toContain('`timeline_results`.`status` = ?');
    expect(params).toContain('pending');
  });

  it('shares the open-membership condition with the due query: the same five conditions', () => {
    for (const condition of [
      '`timeline_results`.`ended_at` is null',
      '`timeline_results`.`entry_round` = ?',
      '`timeline_results`.`round_one_unfinished_at` is null',
      '(`result_assessments`.`id` is null or `result_assessments`.`status` = ?)',
    ]) {
      expect(text).toContain(condition);
    }
  });

  it('joins the pinned version row in the same statement, with no extra query per row', () => {
    expect(text).toContain(
      'left join `field_config_versions` on (`field_config_versions`.`cycle_id` = `timeline_results`.`cycle_id` and `field_config_versions`.`number` = `result_assessments`.`field_config_version`)',
    );
  });
});

describe('the run-once marker (design 7.3 step 3, FR-7)', () => {
  it('is an INSERT IGNORE of the close job, so the UNIQUE key makes a second run a no-op', () => {
    const { sql: text, params } = store
      .buildRecordClose({
        timelineId: 7,
        stepPosition: 1,
        counts: { returned: 2, failed: 0 },
        at: AT,
      })
      .toSQL();
    expect(text.startsWith('insert ignore into `timeline_step_jobs`')).toBe(
      true,
    );
    expect(params.slice(0, 5)).toEqual([
      7,
      1,
      'close',
      '2026-04-01 00:00:07.000',
      '{"returned":2,"failed":0}',
    ]);
  });

  // @akili-spec changes/reopen-step-one
  it('selects the row only while step 1 is still closed at the marker minute, the due list condition (DD-13)', () => {
    const { sql: text, params } = store
      .buildRecordClose({
        timelineId: 7,
        stepPosition: 1,
        counts: { returned: 2, failed: 0 },
        at: AT,
      })
      .toSQL();
    expect(text).toContain('from `timeline_steps` where');
    expect(text).toContain('`timeline_steps`.`closes_at` < ?');
    // The Rome minute of 00:00:07Z on 1 April is 02:00 (CEST).
    expect(params.slice(5)).toEqual([7, 1, 'assessors', '2026-04-01 02:00:00']);
  });
});

describe('the membership writes of one close transaction', () => {
  it('locks the membership row FOR UPDATE', () => {
    const { sql: text, params } = writes.buildMembershipLock(5).toSQL();
    expect(text).toMatch(/from `timeline_results` where .*for update$/);
    expect(params).toEqual([5, 1]);
  });

  it('keeps the unreviewed keys as JSON on the membership', () => {
    const { sql: text, params } = writes
      .buildKeepUnreviewedKeys(5, ['geo.scope', 'general.title'])
      .toSQL();
    expect(text).toContain(
      'update `timeline_results` set `round_one_unreviewed_keys` = ?',
    );
    expect(params).toEqual(['["geo.scope","general.title"]', 5]);
  });

  it('marks not finished only while it is still unmarked, pending and not ended', () => {
    const { sql: text, params } = writes
      .buildMarkUnfinished(5, ['geo.scope'], AT)
      .toSQL();
    expect(text).toContain(
      'set `round_one_unfinished_at` = ?, `round_one_unreviewed_keys` = ?',
    );
    expect(text).toContain(
      '`timeline_results`.`round_one_unfinished_at` is null',
    );
    expect(text).toContain('`timeline_results`.`ended_at` is null');
    expect(text).toContain('`timeline_results`.`status` = ?');
    expect(params).toEqual([
      '2026-04-01 00:00:07.000',
      '["geo.scope"]',
      5,
      'pending',
    ]);
  });
});

describe('the reminder timelines statement (design 7.4)', () => {
  const { sql: text, params } = store.buildReminderTimelines(NOW).toSQL();

  it('reads the active cycle and step 1 as the assessors step at position 1', () => {
    expect(text).toContain('`cycles`.`status` = ?');
    expect(text).toContain(
      '`timeline_steps`.`position` = ? and `timeline_steps`.`audience` = ?',
    );
    expect(params.slice(0, 3)).toEqual([1, 'assessors', 'active']);
  });

  it('asks for a step that is open now: opened, and not past the :59 of its closing minute', () => {
    expect(text).toContain('`timeline_steps`.`opens_at` <= ?');
    expect(text).toContain('`timeline_steps`.`closes_at` >= ?');
    expect(params.slice(3, 5)).toEqual(['2026-04-01 00:00:00', '2026-04-01 00:00:00']);
  });

  it('leaves out a timeline that has a reminder marker for step 1', () => {
    expect(text).toContain('not exists (select 1 from `timeline_step_jobs`');
    expect(text).toContain('`timeline_step_jobs`.`job` = ?');
    expect(params.slice(5)).toEqual([1, 'reminder']);
  });

  it('does not read the close marker or any membership: the reminder does not depend on the close', () => {
    expect(text).not.toContain('timeline_results');
    expect(text).not.toContain("'close'");
  });
});

describe('the reminder claim (design 7.4, judgment W-2)', () => {
  it('is an INSERT IGNORE of the reminder job with no counts, so the UNIQUE key makes a second claim a no-op', () => {
    const { sql: text, params } = store
      .buildClaimReminder({ timelineId: 7, stepPosition: 1, at: AT })
      .toSQL();
    expect(text.startsWith('insert ignore into `timeline_step_jobs`')).toBe(
      true,
    );
    expect(params).toEqual([7, 1, 'reminder', '2026-04-01 00:00:07.000', '{}']);
  });
});

describe('the reminder audience (design 7.4, judgment W-3)', () => {
  it('lists open round-1 results with no signed reviewer on the step-1 assessment: the open condition of the close plus a NOT EXISTS', () => {
    const { sql: text, params } = store.buildReminderResults(7).toSQL();
    for (const condition of [
      '`timeline_results`.`status` = ?',
      '`timeline_results`.`ended_at` is null',
      '`timeline_results`.`entry_round` = ?',
      '`timeline_results`.`round_one_unfinished_at` is null',
      '(`result_assessments`.`id` is null or `result_assessments`.`status` = ?)',
      'not exists (select 1 from `assessment_reviewers` where (`assessment_reviewers`.`assessment_id` = `result_assessments`.`id` and `assessment_reviewers`.`signed_at` is not null))',
    ]) {
      expect(text).toContain(condition);
    }
    expect(params).toEqual([1, 7, 'pending', 1, 'pending']);
    expect(text).toContain('order by `timeline_results`.`result_code` asc');
  });

  it('reads the active timeline assignments with the user and the role, never a removed one', () => {
    const { sql: text, params } = store.buildReminderPeople(7).toSQL();
    expect(text).toContain('`timeline_users`.`removed_at` is null');
    expect(text).toContain('from `timeline_users` inner join `users`');
    expect(params).toEqual([7]);
  });

  it('reads the grants, the program scope and the ACTIVE exclusions of all those users in one statement each, never per user', () => {
    const grants = store.buildReminderAssignments([3, 4]).toSQL();
    expect(grants.sql).toContain('`role_assignments`.`user_id` in (?, ?)');
    expect(grants.sql).toContain('`role_assignments`.`is_active` = ?');
    expect(grants.params).toEqual([3, 4, true]);
    const programs = store.buildReminderPrograms([3, 4]).toSQL();
    expect(programs.sql).toContain('`user_programs`.`user_id` in (?, ?)');
    const exclusions = store.buildReminderExclusions([3, 4]).toSQL();
    expect(exclusions.sql).toContain('`user_program_exclusions`.`status` = ?');
    expect(exclusions.params).toEqual([3, 4, 'active']);
  });
});
