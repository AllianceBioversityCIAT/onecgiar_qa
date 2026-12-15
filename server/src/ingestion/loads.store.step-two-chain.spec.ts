// @akili-spec changes/move-ahead-early-step-two
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleLoadsStore } from './loads.store.js';

// The generated SQL of the two statements of the chain to step 3 (MAS-R-6,
// design 7.5, P-17). No MySQL answers here (no test database): the builders
// are read through `toSQL()`, so the spec pins what each statement SAYS; the
// in-memory fake of the other specs would not prove the Drizzle adapter.

const store = new DrizzleLoadsStore(drizzle.mock() as unknown as DrizzleDB);

describe('the open round-1 count (P-17)', () => {
  const OPEN_CLAUSES = [
    '`timeline_results`.`timeline_id` = ?',
    '`timeline_results`.`status` = ?',
    '`timeline_results`.`ended_at` is null',
    '`timeline_results`.`entry_round` = ?',
    '`timeline_results`.`round_one_unfinished_at` is null',
    '(`result_assessments`.`id` is null or `result_assessments`.`status` = ?)',
  ];

  it('without cells it stays timeline-wide, exactly as before', () => {
    const { sql: text, params } = store.buildOpenRoundOne(11).toSQL();
    for (const clause of OPEN_CLAUSES) expect(text).toContain(clause);
    expect(text).not.toContain('program_clarisa_id');
    expect(text).not.toContain('result_type_key');
    expect(params).toEqual([1, 11, 'pending', 1, 'pending']);
  });

  it('with the chosen cells it counts those cells only, one program and type pair each', () => {
    const { sql: text, params } = store
      .buildOpenRoundOne(11, [
        { programId: 3, resultTypeKey: 'policy_change' },
        { programId: 2, resultTypeKey: 'knowledge_product' },
      ])
      .toSQL();
    for (const clause of OPEN_CLAUSES) expect(text).toContain(clause);
    expect(text).toContain(
      'and ((`timeline_results`.`program_clarisa_id` = ? and `timeline_results`.`result_type_key` = ?) or (`timeline_results`.`program_clarisa_id` = ? and `timeline_results`.`result_type_key` = ?))',
    );
    expect(params).toEqual([
      1,
      11,
      'pending',
      1,
      'pending',
      3,
      'policy_change',
      2,
      'knowledge_product',
    ]);
  });
});

describe('the round-1 stamps per cell (design 7.5)', () => {
  it('counts the pending round-1 memberships of one timeline per cell, and how many carry the stamp', () => {
    const { sql: text, params } = store.buildRoundOneStampsByCell(11).toSQL();
    expect(text).toContain('count(*)');
    expect(text).toContain('count(`moved_to_step_two_at`)');
    expect(text).toContain(
      '`timeline_results`.`timeline_id` = ? and `timeline_results`.`entry_round` = ? and `timeline_results`.`status` = ?',
    );
    expect(text).toMatch(
      /group by `timeline_results`.`program_clarisa_id`, `timeline_results`.`result_type_key`$/,
    );
    // Never `ended_at`: it is set only when Reporting acknowledges (P-23).
    expect(text).not.toContain('ended_at');
    expect(params).toEqual([11, 1, 'pending']);
  });
});
