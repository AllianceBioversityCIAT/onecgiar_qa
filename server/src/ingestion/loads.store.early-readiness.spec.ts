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

  // @akili-spec changes/round-two-core-comments-only (RCC-R-1, design 6.1)
  describe('with coreCommentsOnly (the Lead window)', () => {
    const on = () =>
      store.buildEarlyCandidateCodes(11, { coreCommentsOnly: true }).toSQL();
    const CARRIED = '(`timeline_results`.`ended_at` is null and';
    const returnedBranch = (text: string) =>
      text.slice(
        text.indexOf('`timeline_results`.`end_reason` = ?'),
        text.indexOf(CARRIED),
      );

    it("option off or absent: the statement is today's, byte for byte", () => {
      const today = store.buildEarlyCandidateCodes(11).toSQL();
      const off = store
        .buildEarlyCandidateCodes(11, { coreCommentsOnly: false })
        .toSQL();
      expect(off).toEqual(today);
      expect(today.sql).not.toContain('assessment_comments');
      expect(today.sql).not.toContain('field_config_version_items');
    });

    it('adds an EXISTS over the live round-1 comments to the returned branch, and only there', () => {
      const { sql: text, params } = on();
      const returned = returnedBranch(text);
      expect(returned).toContain('exists (select 1 from `assessment_comments`');
      expect(returned).toContain('`assessment_comments`.`round` = ?');
      expect(returned).toContain('`assessment_comments`.`deleted_at` is null');
      expect(returned).toContain('`assessment_comments`.`state` <> ?');
      // The carried branch (open and marked) is untouched (DD-3).
      const carried = text.slice(text.indexOf(CARRIED));
      expect(carried).not.toContain('exists');
      expect(carried).not.toContain('assessment_comments');
      expect(params).toEqual([
        11,
        1,
        'returned',
        2,
        1,
        'withdrawn',
        'assessed',
        true,
      ]);
    });

    it('pins the comment to the round-1 membership through its assessment', () => {
      const returned = returnedBranch(on().sql);
      expect(returned).toContain(
        'join `result_assessments` on `result_assessments`.`id` = `assessment_comments`.`assessment_id`',
      );
      expect(returned).toContain(
        '`result_assessments`.`timeline_result_id` = `timeline_results`.`id`',
      );
    });

    it('reads core from the PINNED version: (cycle of the row, number of the assessment), never the latest', () => {
      const returned = returnedBranch(on().sql);
      expect(returned).toContain(
        'join `field_config_versions` on (`field_config_versions`.`cycle_id` = `timeline_results`.`cycle_id` and `field_config_versions`.`number` = `result_assessments`.`field_config_version`)',
      );
      expect(returned).toContain(
        'join `field_config_version_items` on `field_config_version_items`.`version_id` = `field_config_versions`.`id`',
      );
    });

    it("matches the item of the row's type and the comment's field, assessed and core", () => {
      const returned = returnedBranch(on().sql);
      expect(returned).toContain(
        '`field_config_version_items`.`result_type_key` = `timeline_results`.`result_type_key`',
      );
      expect(returned).toContain(
        '`field_config_version_items`.`field_key` = `assessment_comments`.`field_key`',
      );
      expect(returned).toContain(
        '`field_config_version_items`.`visibility` = ?',
      );
      expect(returned).toContain('`field_config_version_items`.`is_core` = ?');
    });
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
