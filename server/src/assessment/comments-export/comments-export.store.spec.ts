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
    expect(text.match(/\bselect\b/gi)).toHaveLength(3); // the statement + 2 scalar MAX(id) subqueries
    expect(text).toContain(
      '`result_assessments`.`timeline_result_id` in (?, ?)',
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

  it('step 3 filters on the comment step; step 2 is the step-1 comments the program saw', () => {
    const three = store.buildRowsQuery([1], { step: 3 }).toSQL();
    expect(normalized(three.sql)).toContain(
      '`assessment_comments`.`step_position` = ?',
    );
    expect(three.params).toContain(3);
    const two = store.buildRowsQuery([1], { step: 2 }).toSQL();
    expect(normalized(two.sql)).toContain(
      '`assessment_comments`.`visible_to_program_at` is not null',
    );
    expect(two.params).toContain(1);
    expect(two.params).not.toContain(2);
  });

  it('joins the three later decisions by role', () => {
    const { params } = store.buildRowsQuery([1], {}).toSQL();
    expect(params).toEqual(
      expect.arrayContaining(['LEAD_ASSESSOR', 'TPB', 'PPU']),
    );
  });
});
