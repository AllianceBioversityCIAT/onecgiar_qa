// @akili-spec changes/move-ahead-early-step-two
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { DrizzleStepTwoMoveStore } from './step-two-move.store.js';

// The generated SQL of the step-1 readiness reads (T-3; design 7.1; MAS-R-1,
// MAS-NFR-4; DD-3): each `build*` is read through `toSQL()`, and
// `findCandidates` runs on the REAL Drizzle adapter over a recording client, so
// the statement count is the adapter's own, not a fake's constant. What the
// statements do against real MySQL is out of this spec's reach (no local DB).

const db = drizzle.mock() as unknown as DrizzleDB;
const store = new DrizzleStepTwoMoveStore(db);

/** The open round-1 condition the close shares (`openRoundOne`). */
const OPEN_ROUND_ONE = [
  '`timeline_results`.`status` = ?',
  '`timeline_results`.`ended_at` is null',
  '`timeline_results`.`entry_round` = ?',
  '`timeline_results`.`round_one_unfinished_at` is null',
  '(`result_assessments`.`id` is null or `result_assessments`.`status` = ?)',
];

const TIMELINE_ID = 7;
const STEP_ONE = '`result_assessments`.`step_position` = ?';

describe('the candidate reads carry the timeline and the open round-1 condition (MAS-R-1, MAS-NFR-4)', () => {
  const reads = {
    buildCandidates: store.buildCandidates(TIMELINE_ID).toSQL(),
    buildReviewers: store.buildReviewers(TIMELINE_ID).toSQL(),
    buildValidations: store.buildValidations(TIMELINE_ID).toSQL(),
    buildLiveCommentedKeys: store.buildLiveCommentedKeys(TIMELINE_ID).toSQL(),
  };

  for (const [name, { sql: text, params }] of Object.entries(reads)) {
    it(`${name}: filters on the timeline id`, () => {
      expect(text).toContain('`timeline_results`.`timeline_id` = ?');
      expect(params).toContain(TIMELINE_ID);
    });

    it(`${name}: reads step 1 and only open round-1 results (pending, not ended, round 1, not marked, assessment pending or absent)`, () => {
      expect(text).toContain(STEP_ONE);
      for (const condition of OPEN_ROUND_ONE) {
        expect(text).toContain(condition);
      }
      // step position 1, the timeline, then pending / round 1 / pending.
      expect(params).toEqual(
        expect.arrayContaining([1, TIMELINE_ID, 'pending']),
      );
      expect(params.filter((p) => p === 1).length).toBeGreaterThanOrEqual(2);
    });
  }

  it('buildReviewers: takes EVERY reviewer row, an Admin acting as Assessor included (DD-3): no as_admin predicate', () => {
    expect(reads.buildReviewers.sql).not.toContain('as_admin');
    expect(reads.buildReviewers.sql).not.toContain('asAdmin');
  });

  it('buildReviewers: reads the signed and last-change minutes of the reviewer rows', () => {
    expect(reads.buildReviewers.sql).toContain(
      '`assessment_reviewers`.`signed_at`',
    );
    expect(reads.buildReviewers.sql).toContain(
      '`assessment_reviewers`.`last_change_at`',
    );
  });

  it('buildLiveCommentedKeys: leaves out withdrawn comments and deleted ones', () => {
    const { sql: text, params } = reads.buildLiveCommentedKeys;
    expect(text).toContain('`assessment_comments`.`state` <> ?');
    expect(text).toContain('`assessment_comments`.`deleted_at` is null');
    expect(params).toContain('withdrawn');
  });

  it('buildCandidates: pins the version row in the same statement, with no query per row', () => {
    expect(reads.buildCandidates.sql).toContain(
      'left join `field_config_versions` on (`field_config_versions`.`cycle_id` = `timeline_results`.`cycle_id` and `field_config_versions`.`number` = `result_assessments`.`field_config_version`)',
    );
  });
});

describe('the moved cells read (MAS-R-1)', () => {
  const { sql: text, params } = store.buildMovedCells(TIMELINE_ID).toSQL();

  it('filters on the timeline, round-1 entry and a move stamp', () => {
    expect(text).toContain('`timeline_results`.`timeline_id` = ?');
    expect(text).toContain('`timeline_results`.`entry_round` = ?');
    expect(text).toContain('`timeline_results`.`moved_to_step_two_at` is not null');
    expect(params).toEqual([TIMELINE_ID, 1]);
  });

  it('counts per program and result type in one grouped statement', () => {
    expect(text).toContain('count(*)');
    expect(text).toContain(
      'group by `timeline_results`.`program_clarisa_id`, `timeline_results`.`result_type_key`',
    );
  });
});

describe('findCandidates statement count (MAS-NFR-4)', () => {
  /**
   * The Drizzle adapter over a client that records each statement and answers
   * `candidates` open results. Rows are positional, as the driver returns them
   * (`rowsAsArray`), in the select order of each builder.
   */
  const recording = (candidates: number) => {
    const statements: string[] = [];
    const rowsFor = (sql: string): unknown[][] => {
      const ids = Array.from({ length: candidates }, (_, i) => i + 1);
      if (sql.includes('from `assessment_reviewers`')) {
        return ids.map((id) => [100 + id, null, null]);
      }
      if (sql.includes('from `assessment_field_validations`')) {
        return ids.map((id) => [100 + id, 'general.title', 1]);
      }
      if (sql.includes('from `assessment_comments`')) {
        return ids.map((id) => [100 + id, 'general.title']);
      }
      // The candidates: membership, program, type, cycle, assessment, version, version id.
      return ids.map((id) => [id, 3, 'knowledge_product', 1, 100 + id, 1, 1]);
    };
    const client = {
      query: (query: { sql: string }) => {
        statements.push(query.sql);
        return Promise.resolve([rowsFor(query.sql)]);
      },
    };
    const adapter = new DrizzleStepTwoMoveStore(
      drizzle({ client } as never) as unknown as DrizzleDB,
    );
    return { adapter, statements };
  };

  it('runs the same number of statements for 1 candidate as for 50, and at most four', async () => {
    const few = recording(1);
    const many = recording(50);

    const fewRows = await few.adapter.findCandidates(TIMELINE_ID);
    const manyRows = await many.adapter.findCandidates(TIMELINE_ID);

    expect(fewRows).toHaveLength(1);
    expect(manyRows).toHaveLength(50);
    expect(many.statements.length).toBe(few.statements.length);
    expect(many.statements.length).toBeLessThanOrEqual(4);
    // And the rows are grouped back onto their candidates.
    expect(manyRows[49]?.assessment?.id).toBe(150);
    expect(manyRows[49]?.validations.get('general.title')).toBe(true);
    expect(manyRows[49]?.liveCommentedKeys).toEqual(['general.title']);
  });

  it('reads only the candidate statement when there is no candidate', async () => {
    const none = recording(0);
    expect(await none.adapter.findCandidates(TIMELINE_ID)).toEqual([]);
    expect(none.statements).toHaveLength(1);
  });
});
