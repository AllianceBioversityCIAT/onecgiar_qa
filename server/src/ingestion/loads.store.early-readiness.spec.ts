// @akili-spec changes/move-ahead-early
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleLoadsStore } from './loads.store.js';

// The generated SQL of the two early-readiness reads (move-ahead-early design
// 7.1). No MySQL answers here (no test database): the builders are read through
// `toSQL()`, so the spec pins what each statement SAYS.

const store = new DrizzleLoadsStore(drizzle.mock() as unknown as DrizzleDB);

describe('the early-readiness statements (design 7.1)', () => {
  it('picks the codes of round-1 rows ended returned with no round-2 row here, or still open and marked, scoped to one timeline', () => {
    const { sql: text, params } = store.buildEarlyCandidateCodes(11).toSQL();
    expect(text).toMatch(
      /^select `result_code` from `timeline_results` where /,
    );
    expect(text).toContain(
      '`timeline_results`.`timeline_id` = ? and `timeline_results`.`entry_round` = ?',
    );
    expect(text).toContain(
      '(`timeline_results`.`end_reason` = ? and not exists (select 1 from `timeline_results` `round_two` where (`round_two`.`timeline_id` = `timeline_results`.`timeline_id` and `round_two`.`result_code` = `timeline_results`.`result_code` and `round_two`.`entry_round` = ?)))',
    );
    expect(text).toContain(
      '(`timeline_results`.`ended_at` is null and `timeline_results`.`round_one_unfinished_at` is not null)',
    );
    expect(text).toMatch(/group by `timeline_results`.`result_code`/);
    expect(params).toEqual([11, 1, 'returned', 2]);
  });

  it('reads the moved round-2 rows of one timeline as the cell of their previous membership', () => {
    const { sql: text, params } = store.buildMovedEarlyCells(11).toSQL();
    expect(text).toContain(
      'coalesce(`previous`.`program_clarisa_id`, `timeline_results`.`program_clarisa_id`)',
    );
    expect(text).toContain(
      'left join `timeline_results` `previous` on `previous`.`id` = `timeline_results`.`previous_membership_id`',
    );
    expect(text).toContain(
      '`timeline_results`.`timeline_id` = ? and `timeline_results`.`entry_round` = ? and `timeline_results`.`moved_early_at` is not null',
    );
    expect(params).toEqual([11, 2]);
  });
});
