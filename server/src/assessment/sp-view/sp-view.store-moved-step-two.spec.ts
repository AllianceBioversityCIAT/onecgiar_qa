// @akili-spec changes/move-ahead-early-step-two (MAS-R-4, MAS-R-8; design 7.3, DD-5, P-13)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../../database/drizzle/drizzle.module.js';
import { DrizzleSpViewStore, type SpResultsCriteria } from './sp-view.store.js';

// sp-view.service.ts:260: the listing's `commentsVisible` SQL flag, per row.
// The counts stay the comments with `visible_to_program_at` set (P-13); what
// moves is WHICH rows may count them: every row once the programs step started,
// else only the rows stamped `moved_to_step_two_at` while it is upcoming.
// Behavior over a stored row: `test/sp-moved-step-two.e2e-spec.ts`.

const store = new DrizzleSpViewStore(drizzle.mock() as unknown as DrizzleDB);
const criteria = (over: Partial<SpResultsCriteria>): SpResultsCriteria => ({
  timelineId: 3,
  programId: 7,
  assessmentStepPosition: 1,
  commentsVisible: false,
  ...over,
});
const sqlOf = (over: Partial<SpResultsCriteria>) =>
  store.buildResultsQuery(criteria(over)).toSQL().sql;
const COUNT = 'SELECT COUNT(*) FROM `assessment_comments`';
const STAMPED_ONLY =
  '(CASE WHEN `timeline_results`.`moved_to_step_two_at` IS NOT NULL THEN (SELECT COUNT(*) FROM `assessment_comments`';

describe('SP results: the comment counts per row', () => {
  it('the programs step started: every row counts (today), and the stamp is not asked', () => {
    const text = sqlOf({ commentsVisible: true, movedCommentsVisible: true });

    expect(text).toContain(COUNT);
    expect(text).not.toContain('moved_to_step_two_at');
  });

  it('the programs step is upcoming: only a row stamped moved counts, both for comments and for answered', () => {
    const text = sqlOf({ commentsVisible: false, movedCommentsVisible: true });

    expect(text.split(STAMPED_ONLY)).toHaveLength(3); // two counts, each behind the stamp
    expect(text).toContain('ELSE 0 END)');
  });

  it('no visibility at all (step 1 with no early window): zero for every row, no count, no stamp: today', () => {
    for (const over of [
      { commentsVisible: false },
      { commentsVisible: false, movedCommentsVisible: false },
    ]) {
      const text = sqlOf(over);
      expect(text).not.toContain(COUNT);
      expect(text).not.toContain('moved_to_step_two_at');
    }
  });

  it('the counts still require the comment to have been made visible to the program (P-13)', () => {
    expect(
      sqlOf({ commentsVisible: false, movedCommentsVisible: true }),
    ).toContain('`assessment_comments`.`visible_to_program_at` IS NOT NULL');
  });
});
