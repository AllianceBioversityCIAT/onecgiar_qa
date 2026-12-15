// @akili-spec escalation/round-2-live-result-list
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleLoadsStore } from './loads.store.js';

// The generated SQL of the Reporting-state check (design 5, 7.5, LRL-R-5). No
// MySQL answers here (no test database): the builders are read through
// `toSQL()`, so the spec pins what each statement SAYS. The selection must never
// pick a membership that has a round-2 sibling, and the write must touch only
// round-1 memberships ended `returned`.

const store = new DrizzleLoadsStore(drizzle.mock() as unknown as DrizzleDB);
const AT = new Date('2026-11-30T10:00:00Z');

describe('the Reporting-state check statements (design 7.5)', () => {
  it('selects the round-1 memberships of the timeline ended returned with no round-2 membership of the same code', () => {
    const { sql: text, params } = store.buildReportingCheckable(11).toSQL();
    expect(text).toMatch(/^select `id`, `result_id` from `timeline_results` /);
    expect(text).toContain(
      'where (`timeline_results`.`timeline_id` = ? and `timeline_results`.`entry_round` = ? and `timeline_results`.`end_reason` = ? and not exists (select 1 from `timeline_results` `round_two` where (`round_two`.`timeline_id` = `timeline_results`.`timeline_id` and `round_two`.`result_code` = `timeline_results`.`result_code` and `round_two`.`entry_round` = ?)))',
    );
    expect(text).toMatch(/order by `timeline_results`.`id`$/);
    expect(params).toEqual([11, 1, 'returned', 2]);
  });

  it('writes state and check time of a lot in ONE update, guarded to round-1 returned rows with no round-2 sibling', () => {
    const { sql: text, params } = store
      .buildWriteReportingStates(
        [
          { id: 7, state: 'removed' },
          { id: 8, state: 'not_submitted' },
          { id: 9, state: null },
        ],
        AT,
      )
      .toSQL();
    expect(text).toMatch(/^update `timeline_results` set /);
    expect(text).toContain(
      '`reporting_state` = CASE `timeline_results`.`id` WHEN ? THEN ? WHEN ? THEN ? WHEN ? THEN ? END, `reporting_checked_at` = ?',
    );
    // The guards sit in a derived table: MySQL refuses a subquery on the table an UPDATE changes (1093).
    expect(text).toContain(
      'where `timeline_results`.`id` in (select `id` from (select `id`, `result_id` from `timeline_results` where (`timeline_results`.`id` in (?, ?, ?) and `timeline_results`.`entry_round` = ? and `timeline_results`.`end_reason` = ? and not exists (select 1 from `timeline_results` `round_two` where (`round_two`.`timeline_id` = `timeline_results`.`timeline_id` and `round_two`.`result_code` = `timeline_results`.`result_code` and `round_two`.`entry_round` = ?)))) as `eligible`)',
    );
    expect(params).toEqual([
      7,
      'removed',
      8,
      'not_submitted',
      9,
      null,
      '2026-11-30 10:00:00.000',
      7,
      8,
      9,
      1,
      'returned',
      2,
    ]);
  });

  it('clears the state of round-1 rows that now have a round-2 sibling in ONE update, without touching the check time (D-3)', () => {
    const { sql: text, params } = store.buildClearReportingStates(11).toSQL();
    expect(text).toMatch(
      /^update `timeline_results` set `reporting_state` = \? where /,
    );
    expect(text).not.toContain('reporting_checked_at');
    expect(text).toContain(
      'where `timeline_results`.`id` in (select `id` from (select `id` from `timeline_results` where (`timeline_results`.`timeline_id` = ? and `timeline_results`.`entry_round` = ? and `timeline_results`.`reporting_state` is not null and exists (select 1 from `timeline_results` `round_two` where (`round_two`.`timeline_id` = `timeline_results`.`timeline_id` and `round_two`.`result_code` = `timeline_results`.`result_code` and `round_two`.`entry_round` = ?)))) as `eligible`)',
    );
    expect(params).toEqual([null, 11, 1, 2]);
  });
});

describe('the sweeper timeline selection (design 7.6, D-6)', () => {
  it('picks timelines of the ACTIVE cycle with a completed round-2 load OR a last step closed before now, and nothing else', () => {
    const { sql: text, params } = store
      .buildReportingSweepTimelines('2026-11-30T11:05' as never)
      .toSQL();
    expect(text).toMatch(
      /^select `timelines`.`id`, `cycles`.`year` from `timelines` inner join `cycles` on `cycles`.`id` = `timelines`.`cycle_id` where /,
    );
    expect(text).toContain('`cycles`.`status` = ?');
    // Round 2, completed: a round-2 load of the timeline.
    expect(text).toContain(
      'exists (select 1 from `timeline_loads` where (`timeline_loads`.`timeline_id` = `timelines`.`id` and `timeline_loads`.`round` = ? and `timeline_loads`.`status` = ? and `timeline_loads`.`early_cells` is null))',
    );
    // Closed: the LAST step's closes_at is before now (Rome wall clock, database form).
    expect(text).toContain(
      '(select max(`timeline_steps`.`closes_at`) from `timeline_steps` where `timeline_steps`.`timeline_id` = `timelines`.`id`) < ?',
    );
    // Either condition, never the cycle alone: an open timeline with no round-2 load is out.
    expect(text).toMatch(/and \(exists \(.*\) or \(select max/);
    expect(text).toMatch(/order by `timelines`.`id`$/);
    expect(params).toEqual(['active', 2, 'completed', '2026-11-30 11:05:00']);
  });
});
