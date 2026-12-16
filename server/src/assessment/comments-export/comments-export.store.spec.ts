import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../../database/drizzle/drizzle.module.js';
import { DrizzleCommentsExportStore } from './comments-export.store.js';

// F-061: the page statement of the export, read through `toSQL()` (no
// database answers here; the e2e fake pins the behavior).

const store = new DrizzleCommentsExportStore(
  drizzle.mock() as unknown as DrizzleDB,
);
const normalized = (text: string) => text.replace(/\s+/g, ' ');

describe('DrizzleCommentsExportStore (F-061)', () => {
  it('is ONE statement over the page memberships, with no email column', () => {
    const { sql, params } = store.buildRowsQuery([11, 12], {}).toSQL();
    const text = normalized(sql);
    expect(text.match(/\bselect\b/gi)).toHaveLength(2); // the statement + the latest-response MAX(id) subquery
    expect(text).toContain('`listed_row`.`id` in (?, ?)');
    // LRL-R-2: a round-2 row also reads its round-1 membership's comments.
    expect(text).toContain(
      'inner join `timeline_results` `listed_row` on (`listed_row`.`id` = `result_assessments`.`timeline_result_id` or `listed_row`.`previous_membership_id` = `result_assessments`.`timeline_result_id`)',
    );
    expect(params).toEqual(expect.arrayContaining([11, 12]));
    expect(text).not.toMatch(/email/i);
  });

  it('hides withdrawn and deleted comments unless asked', () => {
    const hidden = normalized(store.buildRowsQuery([1], {}).toSQL().sql);
    expect(hidden).toContain('`assessment_comments`.`withdrawn_at` is null');
    expect(hidden).toContain('`assessment_comments`.`deleted_at` is null');
    const shown = normalized(
      store.buildRowsQuery([1], { includeDeleted: true }).toSQL().sql,
    );
    expect(shown).not.toContain('`withdrawn_at` is null');
    expect(shown).not.toContain('`deleted_at` is null');
  });

  it('a step filters on the comment step only: step 2 is NOT assumed to be Programs', () => {
    const three = store.buildRowsQuery([1], { step: 3 }).toSQL();
    expect(normalized(three.sql)).toContain(
      '`assessment_comments`.`step_position` = ?',
    );
    expect(three.params).toContain(3);
    // A timeline with a gap ([assessors, lead_assessors]): step 2 is the Lead step.
    const two = store.buildRowsQuery([1], { step: 2 }).toSQL();
    expect(normalized(two.sql)).not.toContain('`visible_to_program_at`');
    expect(two.params).toContain(2);
  });

  it('programsView reads the comments of the assessment step that the program saw', () => {
    const seen = store
      .buildRowsQuery([1], { step: 1, programsView: true })
      .toSQL();
    expect(normalized(seen.sql)).toContain(
      '`assessment_comments`.`visible_to_program_at` is not null',
    );
    expect(seen.params).toContain(1);
  });

  it('the clarification answer is the one to the latest response (unique response_id), not the latest by comment', () => {
    const text = normalized(store.buildRowsQuery([1], {}).toSQL().sql);
    expect(text).toContain(
      '`comment_clarification_answers`.`response_id` = `sp_comment_responses`.`id`',
    );
    expect(text).not.toContain('latest_answer');
  });

  it("reads the Lead's and the TPB's decision bodies through NULLIF(body, '') (LRM-R-6)", () => {
    const text = normalized(store.buildRowsQuery([1], {}).toSQL().sql);
    expect(text).toContain("nullif(`lead_decision`.`body`, '')");
    expect(text).toContain("nullif(`tpb_decision`.`body`, '')");
  });

  it('joins the three later decisions by role', () => {
    const { params } = store.buildRowsQuery([1], {}).toSQL();
    expect(params).toEqual(
      expect.arrayContaining(['LEAD_ASSESSOR', 'TPB', 'PPU']),
    );
  });
});
