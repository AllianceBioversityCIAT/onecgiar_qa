// P2-3911: the generated SQL of the SP view reads. No database answers here:
// the builders are read through `toSQL()`; the fake in `test/support` pins the
// behavior over HTTP.
import { drizzle } from 'drizzle-orm/mysql2';
import type { DrizzleDB } from '../../database/drizzle/drizzle.module.js';
import { DrizzleSpViewStore } from './sp-view.store.js';

const store = new DrizzleSpViewStore(drizzle.mock() as unknown as DrizzleDB);

describe('DrizzleSpViewStore SQL (P2-3911)', () => {
  it('lists timelines of the active cycle: the official one, or one whose scope covers the program', () => {
    const { sql, params } = store.buildTimelinesQuery(7).toSQL();
    expect(sql).toContain('`cycles`.`status` = ?');
    expect(sql).toMatch(/`timelines`.`kind` = \?/);
    expect(sql).toMatch(/`timelines`.`all_programs` = \?/);
    expect(sql).toMatch(/exists \(select 1 from `timeline_programs`/i);
    expect(params).toEqual(
      expect.arrayContaining(['active', 'official', true, 7]),
    );
  });

  it('lists round-1 memberships of the program that the worklist would list', () => {
    const { sql, params } = store
      .buildResultsQuery({
        timelineId: 3,
        programId: 7,
        assessmentStepPosition: 1,
        commentsVisible: true,
      })
      .toSQL();
    // @akili-spec escalation/round-2-live-result-list (LRL-R-3): the owner is the
    // program of the LATEST membership of the code (the round-2 one when it exists,
    // else the row's own), not the row's program alone.
    expect(sql).toContain(
      'COALESCE((SELECT `latest`.`program_clarisa_id` FROM `timeline_results` AS `latest` WHERE `latest`.`timeline_id` = `timeline_results`.`timeline_id` AND `latest`.`result_code` = `timeline_results`.`result_code` AND `latest`.`entry_round` = 2 ORDER BY `latest`.`id` DESC LIMIT 1), `timeline_results`.`program_clarisa_id`) = ?',
    );
    // The stored Reporting state feeds the status (LRL-R-6).
    expect(sql).toContain('`timeline_results`.`reporting_state`');
    expect(sql).toMatch(/`timeline_results`.`entry_round` = \?/);
    expect(sql).toMatch(/`timeline_results`.`status` <> \?/);
    expect(sql).toMatch(/`timeline_results`.`end_reason` in \(\?, \?\)/);
    expect(params).toEqual(
      expect.arrayContaining([
        3,
        7,
        1,
        'not_in_qa',
        'released_qaed',
        'returned',
      ]),
    );
    // The correlated counts and the round-2 probe name every column with its table.
    expect(sql).toContain(
      "`assessment_comments`.`assessment_id` = `result_assessments`.`id` AND `assessment_comments`.`visible_to_program_at` IS NOT NULL AND `assessment_comments`.`deleted_at` IS NULL AND `assessment_comments`.`state` <> 'withdrawn'",
    );
    // DD-11: an answered clarification request reads `open`, in the answered count and in the clarification probe.
    const answeredProbe =
      "WHEN ? THEN CASE WHEN EXISTS (SELECT 1 FROM `comment_clarification_answers` WHERE `comment_clarification_answers`.`response_id` = (SELECT `sp_comment_responses`.`id` FROM `sp_comment_responses` WHERE `sp_comment_responses`.`comment_id` = `assessment_comments`.`id` ORDER BY `sp_comment_responses`.`id` DESC LIMIT 1)) THEN 'open' ELSE ? END";
    // Once in `hasClarificationThread` and once in the `answered` count.
    expect(sql.split(answeredProbe)).toHaveLength(3);
    // DD-11: the answered count reads the program-side state, not the stored review state.
    expect(sql).toContain(
      'ELSE `assessment_comments`.`state` END) IN (?, ?, ?)',
    );
    expect(sql).toContain(
      'CASE WHEN `assessment_comments`.`state` IN (?, ?, ?, ?, ?, ?) THEN COALESCE(CASE (SELECT `sp_comment_responses`.`kind`',
    );
    expect(params).toEqual(
      expect.arrayContaining([
        'accepted',
        'accepted_with_comment',
        'disagreed',
      ]),
    );
    // LNI-R-6: a not-implemented comment is a review state too, so it counts by the program's latest response.
    expect(params).toContain('not_implemented');
    expect(sql).toContain(
      '`round_two`.`timeline_id` = `timeline_results`.`timeline_id` AND `round_two`.`result_code` = `timeline_results`.`result_code` AND `round_two`.`entry_round` = 2',
    );
    // Never an assessor column, nor the Admin mark (admin/acts-as-reviewer R4).
    expect(sql).not.toMatch(
      /author_id|nickname|finished_by|`users`|acted_as_admin|finished_as_admin/,
    );
  });

  it('reads the owner of a result: the latest membership of the code, highest round first (LRL-R-3)', () => {
    // @akili-spec escalation/round-2-live-result-list (LRL-R-3)
    const { sql, params } = store.buildOwnerQuery(3, 5001).toSQL();
    expect(sql).toMatch(/`timeline_results`.`timeline_id` = \?/);
    expect(sql).toMatch(/`timeline_results`.`result_code` = \?/);
    expect(sql).toMatch(
      /order by `timeline_results`.`entry_round` desc, `timeline_results`.`id` desc limit \?/i,
    );
    expect(params).toEqual(expect.arrayContaining([3, 5001, 1]));
  });

  // @akili-spec changes/sp-view-filters-export (SVF-R-6, DD-4, JD-2)
  it('reads the lead center of the latest membership through one join, keyed on its read mark', () => {
    const { sql } = store
      .buildResultsQuery({
        timelineId: 3,
        programId: 7,
        assessmentStepPosition: 1,
        commentsVisible: true,
      })
      .toSQL();
    expect(sql).toContain(
      'left join `timeline_results` `latest_round` on (`latest_round`.`timeline_id` = `timeline_results`.`timeline_id` and `latest_round`.`result_code` = `timeline_results`.`result_code` and `latest_round`.`entry_round` = ?)',
    );
    for (const column of ['lead_center_id', 'lead_center_label']) {
      expect(sql).toContain(
        `CASE WHEN \`latest_round\`.\`lead_center_read_at\` IS NOT NULL THEN \`latest_round\`.\`${column}\` ELSE \`timeline_results\`.\`${column}\` END`,
      );
    }
    expect(sql.match(/^select/gi)).toHaveLength(1);
  });

  it('counts nothing before the programs step starts', () => {
    const { sql } = store
      .buildResultsQuery({
        timelineId: 3,
        programId: 7,
        assessmentStepPosition: 1,
        commentsVisible: false,
      })
      .toSQL();
    expect(sql).not.toContain('visible_to_program_at');
  });

  it('reads only visible, non-withdrawn comments, without their author or the Admin mark', () => {
    const { sql } = store.buildVisibleCommentsQuery(5).toSQL();
    expect(sql).toMatch(/`visible_to_program_at` is not null/);
    expect(sql).toMatch(/`state` <> \?/);
    expect(sql).not.toMatch(/author_id|nickname|`users`|acted_as_admin/);
  });
});

describe('DrizzleSpViewStore.buildExportCommentsQuery (SVF-R-8, every round)', () => {
  const { sql, params } = store
    .buildExportCommentsQuery(7, [4512, 4513], 1)
    .toSQL();
  const selected = sql
    .slice(sql.indexOf('select') + 6, sql.indexOf(' from '))
    .split(/,\s*(?=`|nullif)/)
    .map((x) => x.trim());

  it('selects the comment, its round and step, the answer and the Lead and TPB decisions, and no author', () => {
    expect(selected).toEqual([
      '`assessment_comments`.`id`',
      '`result_assessments`.`timeline_result_id`',
      '`timeline_results`.`result_code`',
      '`timeline_results`.`entry_round`',
      '`assessment_comments`.`step_position`',
      '`assessment_comments`.`acted_as_admin`',
      '`assessment_comments`.`field_key`',
      '`assessment_comments`.`body`',
      '`assessment_comments`.`state`',
      '`assessment_comments`.`created_at`',
      '`sp_comment_responses`.`kind`',
      '`sp_comment_responses`.`body`',
      '`sp_comment_responses`.`responder_name`',
      '`sp_comment_responses`.`created_at`',
      '`comment_clarification_answers`.`body`',
      '`lead_decision`.`decision`',
      "nullif(`lead_decision`.`body`, '')",
      '`tpb_decision`.`decision`',
      "nullif(`tpb_decision`.`body`, '')",
    ]);
  });

  it('never names a user, nickname, email or author column', () => {
    expect(sql).not.toMatch(/users|nickname|email|author_id|decided_by/i);
  });

  it('reads every membership of the codes in the timeline, live comments only, and assessors comments once visible', () => {
    expect(sql).toContain('`timeline_results`.`timeline_id` = ?');
    expect(sql).toContain('`timeline_results`.`result_code` in (?, ?)');
    expect(sql).toContain(
      '(`assessment_comments`.`step_position` <> ? or `assessment_comments`.`visible_to_program_at` is not null)',
    );
    expect(sql).toContain('`assessment_comments`.`deleted_at` is null');
    expect(sql).toContain('`assessment_comments`.`state` <> ?');
    expect(sql).not.toMatch(/`entry_round` = \?/);
    expect(params).toEqual(
      expect.arrayContaining([7, 4512, 4513, 1, 'withdrawn']),
    );
  });

  it('joins the Lead and TPB decisions by role', () => {
    expect(sql).toMatch(
      /left join `comment_decisions` `lead_decision` on \(`lead_decision`.`comment_id` = `assessment_comments`.`id` and `lead_decision`.`role_code` = \?\)/,
    );
    expect(sql).toMatch(/left join `comment_decisions` `tpb_decision`/);
    expect(params).toEqual(expect.arrayContaining(['LEAD_ASSESSOR', 'TPB']));
  });

  it('joins the answer by the latest response id, never by the comment', () => {
    expect(sql).toMatch(
      /left join `comment_clarification_answers` on `comment_clarification_answers`.`response_id` = `sp_comment_responses`.`id`/i,
    );
    expect(sql).not.toMatch(
      /`comment_clarification_answers`.`comment_id` = `assessment_comments`.`id`/,
    );
    expect(sql).toMatch(/max\(`latest_response`.`id`\)/i);
  });
});
