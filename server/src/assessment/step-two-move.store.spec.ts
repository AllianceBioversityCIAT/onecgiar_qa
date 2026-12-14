// @akili-spec changes/move-ahead-early-step-two
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleStepTwoMoveStore,
  DrizzleStepTwoMoveWriteStore,
} from './step-two-move.store.js';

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

// T-4: the statements of the move itself (design 7.2, 6.3; MAS-R-2, MAS-R-5,
// MAS-R-7). The Drizzle adapter over a mock client: each `build*` is read
// through `toSQL()`. What they do against real MySQL is out of this spec's
// reach (no local DB); the semantics are pinned on the in-memory world.

describe('the move writes (T-4)', () => {
  const write = new DrizzleStepTwoMoveWriteStore(db);
  const cells = [
    { programId: 2, resultTypeKey: 'knowledge_product' },
    { programId: 3, resultTypeKey: 'innovation_development' },
  ];

  it('buildTimelineLock: the timeline row FOR UPDATE (every assessor write takes it FOR SHARE, so they wait)', () => {
    const { sql: text, params } = write.buildTimelineLock(TIMELINE_ID).toSQL();
    expect(text).toContain('from `timelines`');
    expect(text).toContain('`timelines`.`id` = ?');
    expect(text).toMatch(/for update$/);
    expect(params).toEqual([TIMELINE_ID, 1]);
  });

  describe('buildCandidatesOfCells', () => {
    const { sql: text, params } = write
      .buildCandidatesOfCells(TIMELINE_ID, cells)
      .toSQL();

    it('filters on the timeline and the open round-1 condition of step 1', () => {
      expect(text).toContain('`timeline_results`.`timeline_id` = ?');
      expect(text).toContain(STEP_ONE);
      for (const condition of OPEN_ROUND_ONE) expect(text).toContain(condition);
      expect(params).toEqual(
        expect.arrayContaining([1, TIMELINE_ID, 'pending']),
      );
    });

    it('filters on the chosen cells ONLY: one program-and-type pair per cell, joined by or', () => {
      expect(text).toContain(
        '((`timeline_results`.`program_clarisa_id` = ? and `timeline_results`.`result_type_key` = ?) or (`timeline_results`.`program_clarisa_id` = ? and `timeline_results`.`result_type_key` = ?))',
      );
      expect(params).toEqual(
        expect.arrayContaining([
          2,
          'knowledge_product',
          3,
          'innovation_development',
        ]),
      );
    });

    it('reads what the end needs (result id, phase year) and orders by membership id', () => {
      expect(text).toContain('`timeline_results`.`result_id`');
      expect(text).toContain('`timeline_results`.`phase_year`');
      expect(text).toMatch(/order by `timeline_results`\.`id` asc$/);
    });

    it('does not lock rows itself: the assessment and the membership are locked one by one, in that order, by the ports the close uses', () => {
      expect(text).not.toContain('for update');
      expect(text).not.toContain('for share');
    });
  });

  it('buildStampMoved: stamps the time and the move id on the given memberships only, and only where not stamped yet', () => {
    const { sql: text, params } = write
      .buildStampMoved([4, 5], 12, new Date('2026-12-05T10:00:00Z'))
      .toSQL();
    expect(text).toContain('update `timeline_results` set');
    expect(text).toContain('`moved_to_step_two_at` = ?');
    expect(text).toContain('`step_two_move_id` = ?');
    expect(text).toContain(
      'where (`timeline_results`.`id` in (?, ?) and `timeline_results`.`moved_to_step_two_at` is null)',
    );
    expect(params).toEqual(expect.arrayContaining([12, 4, 5]));
  });

  it('buildInsertMove: one row of the append-only table with who, when, the cells, the counts and the request', () => {
    const { sql: text, params } = write
      .buildInsertMove({
        timelineId: TIMELINE_ID,
        cells,
        counts: { returned: 1, qualityAssessed: 2 },
        movedBy: 77,
        movedAt: new Date('2026-12-05T10:00:00Z'),
        requestId: 'req-1',
      })
      .toSQL();
    expect(text).toContain('insert into `step_two_moves`');
    for (const column of [
      'timeline_id',
      'cells',
      'counts',
      'moved_by',
      'moved_at',
      'request_id',
    ]) {
      expect(text).toContain(`\`${column}\``);
    }
    expect(params).toEqual(expect.arrayContaining([TIMELINE_ID, 77, 'req-1']));
  });

  it('lockTimeline runs two statements: the lock, then the cycle status and steps', async () => {
    const statements: string[] = [];
    const client = {
      query: (query: { sql: string }) => {
        statements.push(query.sql);
        return Promise.resolve([
          query.sql.endsWith('for update') ? [[TIMELINE_ID]] : [],
        ]);
      },
    };
    const adapter = new DrizzleStepTwoMoveWriteStore(
      drizzle({ client } as never) as unknown as DrizzleDB,
    );

    await adapter.lockTimeline(TIMELINE_ID);

    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/for update$/);
    expect(statements[1]).toContain('from `timelines`');
    expect(statements[1]).not.toContain('for update');
  });
});

describe('the history read (MAS-R-7)', () => {
  const { sql: text, params } = store.buildMoves(TIMELINE_ID).toSQL();

  it('reads this timeline only, with who moved it', () => {
    expect(text).toContain('from `step_two_moves`');
    expect(text).toContain('inner join `users` on');
    expect(text).toContain('`step_two_moves`.`timeline_id` = ?');
    expect(params).toEqual([TIMELINE_ID]);
  });

  it('orders newest first, the id breaking a tie in the same second', () => {
    expect(text).toMatch(
      /order by `step_two_moves`\.`moved_at` desc, `step_two_moves`\.`id` desc$/,
    );
  });
});
