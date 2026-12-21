// @akili-spec assessment/step-1-assessment
import { sql } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { drizzle } from 'drizzle-orm/mysql2';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { ListWorklistQuery } from './dto/worklist.query.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { statusSqlCase } from './qa-status.js';
import { resolveAccess, type WorklistAccess } from './scope.js';
import {
  DrizzleWorklistStore,
  type WorklistPageCriteria,
  type WorklistScope,
  currentStepAudienceSql,
} from './worklist.store.js';

// The generated SQL of the Drizzle adapter (design 7.2, 7.3). No database
// answers here: the builders are read through `toSQL()`, so the spec pins what
// the statements say, and the fake in `test/support` pins the behavior.

const store = new DrizzleWorklistStore(drizzle.mock() as unknown as DrizzleDB);

function assessorAccess(): WorklistAccess {
  return resolveAccess(
    {
      assignments: [
        {
          roleCode: 'ASSESSOR',
          roleIsActive: true,
          isActive: true,
          revokedAt: null,
          resultTypeKey: 'policy_change',
          programId: null,
        },
      ],
      programScope: [1, 2],
      exclusions: [],
    },
    ['ASSESSOR'],
    false,
  );
}

function scope(overrides: Partial<WorklistScope> = {}): WorklistScope {
  return {
    timelineId: 7,
    userId: 10,
    access: assessorAccess(),
    assessmentStepPosition: 1,
    roundTwoStepPositions: [],
    clarificationWindowOpen: false,
    hideAutoValidated: true,
    ...overrides,
  };
}

function criteria(
  overrides: Partial<WorklistPageCriteria> = {},
): WorklistPageCriteria {
  return {
    ...scope(),
    filters: {
      statuses: [],
      programIds: [],
      resultTypeKeys: [],
      kpTypeKeys: [],
      meliaOnly: false,
      origins: [],
      leadPending: [],
      assessorIds: [],
      q: null,
    },
    sort: { key: 'code', dir: 'asc', programOrder: [], resultTypeOrder: [] },
    after: null,
    take: 26,
    ...overrides,
  };
}

const pageSql = (c: WorklistPageCriteria) => store.buildPageQuery(c).toSQL();
/** The statement's own text with the page's select list cut away. */
const whereOf = (text: string) => text.slice(text.indexOf(' where '));
/** The EXISTS sub-select of the clarification thread, which binds a parameter and so reads differently from a literal. */
const THREAD =
  /exists \(select 1 from `assessment_comments` where \(`assessment_comments`\.`assessment_id` = `result_assessments`\.`id` and `assessment_comments`\.`state` = \?\)\)/g;
const normalized = (text: string) => text.replace(THREAD, 'THREAD');

/** The CASE the statements must carry: the output of `statusSqlCase` on the same columns. */
const expectedCase = new MySqlDialect().sqlToQuery(
  statusSqlCase({
    membershipStatus: timelineResults.status,
    endReason: timelineResults.endReason,
    reportingState: timelineResults.reportingState,
    assessmentStatus: resultAssessments.status,
    hasClarificationThread: sql.raw('THREAD'),
    // P2-3916 (DD-T3): the audience of the joined assessment's step.
    currentStep: currentStepAudienceSql(resultAssessments.stepPosition),
    // P2-3917 (DD-P5): the scope of these statements has step 5 not closed.
    ppuStepClosed: sql.raw('0'),
    // @akili-spec changes/round-one-shared-assessment (design 7.6): the two new inputs, as literal SQL.
    roundOneUnfinished: sql.raw(
      '(`timeline_results`.`round_one_unfinished_at` IS NOT NULL)',
    ),
    signedOff: sql.raw(
      'EXISTS (SELECT 1 FROM `assessment_reviewers` `rev_signed` WHERE `rev_signed`.`assessment_id` = `result_assessments`.`id` AND `rev_signed`.`signed_at` IS NOT NULL)',
    ),
  }),
).sql;

describe('DrizzleWorklistStore SQL', () => {
  it('lists only memberships not ended, or ended by release or return (design 7.2)', () => {
    const { sql: text, params } = pageSql(criteria());
    expect(text).toContain('`timeline_results`.`ended_at` is null');
    expect(text).toContain('`timeline_results`.`end_reason` in (?, ?)');
    expect(params).toEqual(
      expect.arrayContaining(['released_qaed', 'returned']),
    );
  });

  it('carries the status CASE of statusSqlCase() in the page and in the counters', () => {
    expect(expectedCase).toContain("THEN 'returned_to_program'");
    expect(normalized(pageSql(criteria()).sql)).toContain(expectedCase);
    expect(normalized(store.buildCountQuery(scope()).toSQL().sql)).toContain(
      expectedCase,
    );
  });

  it('binds the step-2 flag of the scope into the Assessed branch, and never matches it when left out (F-034)', () => {
    // The F-034 branch is the one on a returned assessment; the other `assessed` row is the round-1 sign-off.
    const assessed = (flag?: boolean) =>
      [
        ...store
          .buildCountQuery(scope({ programsStepStarted: flag }))
          .toSQL()
          .sql.matchAll(/WHEN ((?:(?!WHEN ).)*?) THEN 'assessed'/g),
      ]
        .map((match) => match[1] ?? '')
        .find((branch) => branch.includes("= 'returned'")) ?? '';
    expect(assessed(false)).toMatch(/ AND 0 = 0$/);
    expect(assessed(true)).toMatch(/ AND 1 = 0$/);
    expect(assessed(undefined)).toMatch(/ AND 1 = 0$/);
  });

  it('scopes by timeline, reviewer round, result types and programs of the row', () => {
    const { sql: text, params } = pageSql(criteria());
    const where = whereOf(text);
    expect(where).toContain('`timeline_results`.`timeline_id` = ?');
    expect(where).toContain('`timeline_results`.`entry_round` = ?');
    expect(where).toContain('`timeline_results`.`result_type_key` in (?)');
    expect(where).toContain(
      '`timeline_results`.`program_clarisa_id` in (?, ?)',
    );
    expect(params).toEqual(
      expect.arrayContaining([7, 1, 'policy_change', 1, 2]),
    );
  });

  it('scopes an admin by "not not_in_qa" alone, and a caller with no row by nothing', () => {
    const adminWhere = whereOf(
      pageSql(
        criteria({
          access: { reviewerRows: [], admin: true, disabledRoles: [] },
        }),
      ).sql,
    );
    expect(adminWhere).toContain('`timeline_results`.`status` <> ?');
    // The join's current-step CASE reads `entry_round`; the SCOPE predicate on it is what an admin lacks.
    expect(adminWhere).not.toContain('`entry_round` = ?');

    const noneWhere = whereOf(
      pageSql(
        criteria({
          access: { reviewerRows: [], admin: false, disabledRoles: [] },
        }),
      ).sql,
    );
    expect(noneWhere).toContain('1 = 0');
  });

  it('hides auto-validated in the page and in the counters unless the filter names it', () => {
    const hide = "<> 'auto_validated'";
    expect(pageSql(criteria()).sql).toContain(hide);
    expect(store.buildCountQuery(scope()).toSQL().sql).toContain(hide);
    const shown = scope({ hideAutoValidated: false });
    expect(store.buildCountQuery(shown).toSQL().sql).not.toContain(hide);
    expect(pageSql(criteria({ hideAutoValidated: false })).sql).not.toContain(
      hide,
    );
  });

  it('lifts the ended filter for the clarification window only, through a comment the user wrote', () => {
    expect(pageSql(criteria()).sql).not.toContain(
      '`assessment_comments`.`author_id`',
    );
    const open = pageSql(criteria({ clarificationWindowOpen: true }));
    expect(open.sql).toContain('`assessment_comments`.`author_id` = ?');
    expect(open.params).toContain(10);
    // An admin without a reviewer row never gets the lift (T-3 `listedFor`).
    const adminOpen = pageSql(
      criteria({
        clarificationWindowOpen: true,
        access: { reviewerRows: [], admin: true, disabledRoles: [] },
      }),
    );
    expect(adminOpen.sql).not.toContain('`assessment_comments`.`author_id`');
  });

  it('selects the Updated flag as an expression, never the changed keys, and no name or email', () => {
    const text = pageSql(criteria()).sql;
    expect(text).toContain(
      'JSON_LENGTH(`timeline_results`.`changed_fields`) > 0',
    );
    // The bare column never rides the select list. The Lead pending counts read it as the
    // first argument of JSON_CONTAINS (changes/lead-round-two-worklist-counts), a test, not a value.
    expect(text).not.toMatch(
      /(?<!JSON_CONTAINS\()`timeline_results`\.`changed_fields`,/,
    );
    expect(text).toContain('`users`.`nickname`');
    expect(text).not.toContain('`users`.`email`');
    expect(text).not.toContain('`users`.`first_name`');
    expect(text).not.toContain('`users`.`last_name`');
  });

  it('orders by FIELD over the catalog order for a program sort, ties by result code then id, and pages by keyset', () => {
    const { sql: text, params } = pageSql(
      criteria({
        sort: {
          key: 'program',
          dir: 'desc',
          programOrder: [3, 5, 1],
          resultTypeOrder: [],
        },
        after: { value: 2, resultCode: 5100, membershipId: 77 },
      }),
    );
    expect(text).toContain(
      'FIELD(`timeline_results`.`program_clarisa_id`, ?, ?, ?)',
    );
    expect(text).toMatch(
      /order by FIELD\([^)]*\) desc, `timeline_results`\.`result_code` asc, `timeline_results`\.`id` asc limit \?$/,
    );
    expect(text).toContain(') < ?');
    expect(text).toContain('`timeline_results`.`result_code` > ?');
    expect(text).toContain('`timeline_results`.`id` > ?');
    expect(params).toEqual(expect.arrayContaining([3, 5, 1, 2, 5100, 77, 26]));
  });

  it('excludes the program ids a reviewer row excludes when its scope is "all"', () => {
    const access = resolveAccess(
      {
        assignments: [
          {
            roleCode: 'ASSESSOR',
            roleIsActive: true,
            isActive: true,
            revokedAt: null,
            resultTypeKey: 'policy_change',
            programId: null,
          },
        ],
        programScope: [],
        exclusions: [
          { programId: 4, status: 'active' },
          { programId: 9, status: 'active' },
          { programId: 6, status: 'removed' },
        ],
      },
      ['ASSESSOR'],
      false,
    );
    const { sql: text, params } = pageSql(criteria({ access }));
    expect(whereOf(text)).toContain(
      '`timeline_results`.`program_clarisa_id` not in (?, ?)',
    );
    expect(params).toEqual(expect.arrayContaining([4, 9]));
    // Only the ACTIVE exclusions bind: a removed one (6) does not.
    expect(params).not.toContain(6);
  });

  describe('findTimelines (FR-1, FR-3)', () => {
    const timelinesSql = (timelineId?: number) =>
      store.buildTimelinesQuery(10, timelineId).toSQL();

    it('inner-joins the cycles table on status = active, so a draft or closed cycle never lists', () => {
      const { sql: text, params } = timelinesSql();
      expect(text).toContain('inner join `cycles` on');
      expect(text).toContain('`cycles`.`status` = ?');
      expect(text).toContain('`cycles`.`id` = `timelines`.`cycle_id`');
      expect(params).toContain('active');
    });

    it('takes only ACTIVE assignments of the caller inside the timeline_users join, not in the where', () => {
      const { sql: text, params } = timelinesSql();
      const join = text.slice(
        text.indexOf('left join `timeline_users` on'),
        text.indexOf('left join `roles`'),
      );
      expect(join).toContain('`timeline_users`.`user_id` = ?');
      expect(join).toContain('`timeline_users`.`removed_at` is null');
      expect(params).toContain(10);
    });

    it('narrows to one timeline when asked, and to none otherwise', () => {
      expect(timelinesSql().sql).not.toContain('`timelines`.`id` = ?');
      expect(timelinesSql(7).sql).toContain('`timelines`.`id` = ?');
      expect(timelinesSql(7).params).toContain(7);
    });

    // changes/round-two-sync-guard (RSG-R-5, DD-3): whole timeline, round 2 only, no caller scope.
    it('carries one EXISTS over the timeline round-2 memberships, in the same statement', () => {
      const { sql: text } = timelinesSql();
      const exists = /exists \(select 1 from [^)]*`entry_round`[^)]*\)\)/.exec(
        text,
      )?.[0];
      expect(exists).toBeDefined();
      expect(text).toMatch(
        /`timeline_results`\.`timeline_id` = `timelines`\.`id` and `timeline_results`\.`entry_round` = \?/,
      );
      expect(exists).not.toContain('`timeline_users`');
      expect(exists).not.toContain('`user_id`');
      expect(timelinesSql().params).toContain(2);
      // Still one statement: the EXISTS rides the timelines select.
      expect(text.match(/\bselect\b/g)!.length).toBe(3);
    });

    it.each([
      [1, true],
      [0, false],
      [undefined, false],
    ])(
      'a timelines row with roundTwoHasResults %s maps to timeline.roundTwoHasResults %s',
      async (raw, expected) => {
        const adapter = new DrizzleWorklistStore(
          drizzle.mock() as unknown as DrizzleDB,
        );
        vi.spyOn(adapter, 'buildTimelinesQuery').mockReturnValue([
          {
            id: 1,
            cycleId: 1,
            name: 'T',
            kind: 'official',
            position: 1,
            stepName: 'S',
            audience: 'assessors',
            opensAt: '2026-01-01T00:00',
            closesAt: '2026-01-02T00:00',
            roleCode: 'ASSESSOR',
            movedEarly: 0,
            roundTwoHasResults: raw,
          },
        ] as unknown as ReturnType<
          DrizzleWorklistStore['buildTimelinesQuery']
        >);
        const [timeline] = await adapter.findTimelines(10);
        expect(timeline!.roundTwoHasResults).toBe(expected);
      },
    );
  });

  it('binds search text with LIKE metacharacters escaped', () => {
    const { sql: text, params } = pageSql(
      criteria({
        filters: {
          statuses: ['pending'],
          programIds: [],
          resultTypeKeys: [],
          kpTypeKeys: [],
          meliaOnly: false,
          origins: [],
          leadPending: [],
          assessorIds: [],
          q: '50%_x',
        },
      }),
    );
    expect(text).toContain(
      'CAST(`timeline_results`.`result_code` AS CHAR) LIKE ?',
    );
    expect(text).toContain('`timeline_results`.`title` like ?');
    expect(params).toEqual(
      expect.arrayContaining(['50\\%\\_x%', '%50\\%\\_x%', 'pending']),
    );
  });

  it('groups the counters by the status CASE in one statement, ignoring the page filters', () => {
    const { sql: text } = store.buildCountQuery(scope()).toSQL();
    // Also by the assessment's status, so a sign-off Assessed (pending) is told from the returned one (design 7.6).
    expect(text).toMatch(/group by status_key, `result_assessments`.`status`$/);
    expect(text).toContain('COUNT(*)');
    expect(text).not.toContain('FIELD(');
    expect(text).not.toContain(' like ?');
  });
});

// DD-3 (P2-3912): the page and the counters join the assessment of the membership's CURRENT step,
// one definition (`currentStepSql`) in both statements, so the status filter and the count agree.
describe('DrizzleWorklistStore current-step join (DD-3)', () => {
  const CURRENT =
    '`result_assessments`.`step_position` = CASE WHEN `timeline_results`.`entry_round` <= 1 THEN ? ELSE COALESCE((SELECT MAX(`cur`.`step_position`) FROM `result_assessments` `cur` WHERE `cur`.`timeline_result_id` = `timeline_results`.`id` AND `cur`.`step_position` IN (?, ?, ?)), ?) END';
  const withSteps = {
    assessmentStepPosition: 1,
    roundTwoStepPositions: [3, 4, 5],
  };

  it('reads the round-1 step for round 1 and the latest round-2 step that holds a row, else the first, in the page and in the counters', () => {
    const page = pageSql(criteria(withSteps));
    const count = store.buildCountQuery(scope(withSteps)).toSQL();
    expect(page.sql).toContain(CURRENT);
    expect(count.sql).toContain(CURRENT);
    for (const params of [page.params, count.params]) {
      // The select list binds its own values first; the join's run is contiguous.
      expect(params.join('|')).toContain('1|3|4|5|3');
    }
  });

  it('falls back to step 0 (no assessment) for a round with no step in the timeline', () => {
    const page = pageSql(
      criteria({ assessmentStepPosition: null, roundTwoStepPositions: [] }),
    );
    expect(page.sql).toContain('COALESCE(NULL, ?)');
    expect(page.params.join('|')).toContain('0|0');
  });
});

// P2-3911: the comments the Science Program answered.
describe('DrizzleWorklistStore answeredBySp (P2-3911)', () => {
  // @akili-spec escalation/round-2-live-result-list (LRL-R-2): the count reads the row's chain.
  const ANSWERED =
    "(select COUNT(*) from `assessment_comments` inner join `result_assessments` `chain_a` on `chain_a`.`id` = `assessment_comments`.`assessment_id` where ((`chain_a`.`timeline_result_id` = `timeline_results`.`id` or `chain_a`.`timeline_result_id` = `timeline_results`.`previous_membership_id`) and `assessment_comments`.`deleted_at` is null and (CASE WHEN `assessment_comments`.`state` IN (?, ?, ?, ?, ?, ?) THEN COALESCE(CASE (SELECT `sp_comment_responses`.`kind` FROM `sp_comment_responses` WHERE `sp_comment_responses`.`comment_id` = `assessment_comments`.`id` ORDER BY `sp_comment_responses`.`id` DESC LIMIT 1) WHEN ? THEN ? WHEN ? THEN ? WHEN ? THEN ? WHEN ? THEN CASE WHEN EXISTS (SELECT 1 FROM `comment_clarification_answers` WHERE `comment_clarification_answers`.`response_id` = (SELECT `sp_comment_responses`.`id` FROM `sp_comment_responses` WHERE `sp_comment_responses`.`comment_id` = `assessment_comments`.`id` ORDER BY `sp_comment_responses`.`id` DESC LIMIT 1)) THEN 'open' ELSE ? END END, 'open') ELSE `assessment_comments`.`state` END) IN (?, ?, ?)))";

  it('counts accepted, accepted-with-comment and disagreed comments of the row', () => {
    const { sql: text, params } = pageSql(criteria());
    expect(text).toContain(ANSWERED);
    expect(params).toEqual(
      expect.arrayContaining([
        'accepted',
        'accepted_with_comment',
        'disagreed',
      ]),
    );
  });

  // @akili-spec bugfix/round-2-review-labels (FR-2, DD-1): the program-side state, not the raw one.
  it('reads the program-side state: a review state reads the kind of its latest response', () => {
    const { params } = pageSql(criteria());
    const joined = params.join('|');
    // The review-state branch, then the kind -> state map of the latest response.
    expect(joined).toContain(
      'escalated|lead_sided_program|tpb_sided_program|tpb_sided_assessor|done|not_implemented|accept|accepted|accept_with_comment|accepted_with_comment|disagree|disagreed|request_clarification|clarification_requested',
    );
    // The answered states close the expression.
    expect(joined).toContain(
      'clarification_requested|accepted|accepted_with_comment|disagreed',
    );
  });

  it('does not filter on the raw comment state', () => {
    const { sql: text } = pageSql(criteria());
    expect(text).not.toContain('`assessment_comments`.`state` in (?, ?, ?)');
  });

  it('sorts by that count', () => {
    const { sql: text } = pageSql(
      criteria({
        sort: {
          key: 'answered',
          dir: 'desc',
          programOrder: [],
          resultTypeOrder: [],
        },
      }),
    );
    expect(text).toContain(`order by (${ANSWERED}) desc`);
  });
});

// @akili-spec escalation/round-2-live-result-list (LRL-R-1, LRL-R-2, LRL-R-7, D-7, DD-1)
// One live row per result code: a membership is a row unless a later membership of the
// same (timeline, code) is admitted by the CALLER'S scope too. The row-level outcomes are
// checked on real data at the qatest HITL; here the statements are pinned by what they say.
describe('DrizzleWorklistStore one row per result code (LRL-R-1, LRL-R-7, DD-1)', () => {
  const adminAccess = (): WorklistAccess => ({
    reviewerRows: [],
    admin: true,
    disabledRoles: [],
  });
  const adminScope = () => scope({ access: adminAccess() });
  const adminCriteria = (overrides: Partial<WorklistPageCriteria> = {}) =>
    criteria({ access: adminAccess(), ...overrides });

  /** The later-membership predicate: same timeline and code, a later round, then the caller's scope. */
  const LATER_HEAD =
    'NOT EXISTS ((select 1 from `timeline_results` `later` where (`later`.`timeline_id` = `timeline_results`.`timeline_id` and `later`.`result_code` = `timeline_results`.`result_code` and `later`.`entry_round` > `timeline_results`.`entry_round` and ';
  const laterOf = (text: string): string => {
    const start = text.indexOf(LATER_HEAD);
    expect(start).toBeGreaterThan(-1);
    // The predicate is the balanced parenthesis opened at "not exists (".
    let depth = 0;
    for (let i = text.indexOf('(', start); i < text.length; i++) {
      if (text[i] === '(') depth++;
      if (text[i] === ')' && --depth === 0) return text.slice(start, i + 1);
    }
    throw new Error('unbalanced NOT EXISTS');
  };

  it('hides a membership with a later one the admin scope admits, in the page and in the counters (R-1 admin, R-7)', () => {
    for (const text of [
      pageSql(adminCriteria()).sql,
      store.buildCountQuery(adminScope()).toSQL().sql,
    ]) {
      const later = laterOf(whereOf(text));
      // The admin scope, evaluated on the later membership (DD-1: same scope SQL inside).
      expect(later).toContain('`later`.`status` <> ?');
    }
  });

  it('repeats the caller scope on the later membership, so an assessor (round 1 only) keeps its round-1 row (D-7)', () => {
    const page = pageSql(criteria());
    const later = laterOf(whereOf(page.sql));
    expect(later).toContain('`later`.`entry_round` = ?');
    expect(later).toContain('`later`.`result_type_key` in (?)');
    expect(later).toContain('`later`.`program_clarisa_id` in (?, ?)');
    // Never the outer row's columns for the scope: those would test the row itself.
    expect(later).not.toContain('`timeline_results`.`result_type_key`');
    const count = laterOf(store.buildCountQuery(scope()).toSQL().sql);
    expect(count).toContain('`later`.`entry_round` = ?');
  });

  it('keeps the escalation EXISTS of a Lead/TPB/PPU row bound to the later membership', () => {
    const tpb = resolveAccess(
      {
        assignments: [
          {
            roleCode: 'TPB',
            roleIsActive: true,
            isActive: true,
            revokedAt: null,
            resultTypeKey: null,
            programId: null,
          },
        ],
        programScope: [],
        exclusions: [],
      },
      ['TPB'],
      false,
    );
    const later = laterOf(whereOf(pageSql(criteria({ access: tpb })).sql));
    expect(later).toContain('`later`.`id`');
    expect(later).toContain('`later`.`timeline_id`');
    // Only the correlation head names the outer row; the scope after it reads `later`.
    const afterHead = later.slice(LATER_HEAD.length);
    expect(afterHead).not.toContain('`timeline_results`.`id`');
    expect(afterHead).not.toContain('`timeline_results`.`timeline_id`');
  });

  it('puts the predicate in the one WHERE the keyset shares, so paging neither repeats nor skips a code', () => {
    const paged = pageSql(
      adminCriteria({
        after: { value: 'x', resultCode: 10179, membershipId: 5 },
      }),
    );
    const where = whereOf(paged.sql);
    const at = where.indexOf(LATER_HEAD);
    expect(at).toBeGreaterThan(-1);
    // Before the keyset comparison, in the same statement: not a post-filter of the page.
    expect(at).toBeLessThan(
      where.indexOf('`timeline_results`.`result_code` > ?'),
    );
    expect(paged.sql.startsWith('select ')).toBe(true);
    expect(paged.sql.match(/limit \?$/)).not.toBeNull();
    expect(paged.sql).not.toContain('group by');
  });

  it('asks nothing of the later membership beyond the scope: one ended timeline_closed still hides the earlier row (design 7.1)', () => {
    const later = laterOf(whereOf(pageSql(adminCriteria()).sql));
    expect(later).not.toContain('`later`.`ended_at`');
    expect(later).not.toContain('`later`.`end_reason`');
  });
});

describe('DrizzleWorklistStore counts over the chain (LRL-R-2)', () => {
  const CHAIN =
    '(`chain_a`.`timeline_result_id` = `timeline_results`.`id` or `chain_a`.`timeline_result_id` = `timeline_results`.`previous_membership_id`)';
  const JOIN =
    'inner join `result_assessments` `chain_a` on `chain_a`.`id` = `assessment_comments`.`assessment_id`';

  /** Every `(select COUNT(*) from assessment_comments ...)` of the statement, balanced. */
  const countSubselects = (text: string): string[] => {
    const found: string[] = [];
    const head = '(select COUNT(*) from `assessment_comments`';
    for (
      let at = text.indexOf(head);
      at > -1;
      at = text.indexOf(head, at + 1)
    ) {
      let depth = 0;
      for (let i = at; i < text.length; i++) {
        if (text[i] === '(') depth++;
        if (text[i] === ')' && --depth === 0) {
          found.push(text.slice(at, i + 1));
          break;
        }
      }
    }
    return found;
  };

  it('counts comments of every assessment of the membership and of its previous membership, withdrawn and deleted excluded', () => {
    const { sql: text, params } = pageSql(criteria());
    const [comments] = countSubselects(text);
    expect(comments).toContain(JOIN);
    expect(comments).toContain(CHAIN);
    expect(comments).toContain('`assessment_comments`.`state` <> ?');
    expect(comments).toContain('`assessment_comments`.`deleted_at` is null');
    expect(params).toContain('withdrawn');
    // Not bound to the one assessment the row joins (that counts 6 or 2, never 8).
    expect(comments).not.toContain('= `result_assessments`.`id`');
  });

  it('counts the answered comments over the same chain', () => {
    const [, answered] = countSubselects(pageSql(criteria()).sql);
    expect(answered).toContain(JOIN);
    expect(answered).toContain(CHAIN);
    expect(answered).toContain('`sp_comment_responses`');
    expect(answered).toContain('`assessment_comments`.`deleted_at` is null');
    expect(answered).not.toContain(
      '`assessment_comments`.`state` in (?, ?, ?)',
    );
  });

  it('sorts by the chain count', () => {
    const { sql: text } = pageSql(
      criteria({
        sort: {
          key: 'comments',
          dir: 'desc',
          programOrder: [],
          resultTypeOrder: [],
        },
      }),
    );
    expect(text).toMatch(
      /order by \(\(select COUNT\(\*\)[^]*chain_a[^]*\) desc/,
    );
  });
});

// The new statuses travel through the existing filter (LRL-R-6, design 6).
describe('ListWorklistQuery status filter (design 6)', () => {
  it.each(['removed', 'removed_not_submitted'])(
    'accepts %s',
    async (status) => {
      const query = plainToInstance(ListWorklistQuery, { status });
      expect(await validate(query)).toEqual([]);
      expect(query.status).toEqual([status]);
    },
  );
});

// @akili-spec changes/round-one-shared-assessment (FR-5, design 7.10, QAS-PERF-1)
describe('DrizzleWorklistStore: the reviewers of a page', () => {
  it('reads the reviewers of every round-1 assessment of the page in ONE statement, ordered by first action', () => {
    const { sql: text, params } = store.buildReviewersQuery([5, 6, 7]).toSQL();
    expect(text).toContain('from `assessment_reviewers` inner join `users`');
    expect(text).toContain(
      '`assessment_reviewers`.`assessment_id` in (?, ?, ?)',
    );
    expect(text).toMatch(
      /order by `assessment_reviewers`\.`assessment_id` asc, `assessment_reviewers`\.`first_at` asc, `assessment_reviewers`\.`user_id` asc$/,
    );
    expect(params).toEqual([5, 6, 7]);
  });

  // The page mapping of the real adapter, with the two statements answered by stubs: one page row per case.
  describe('findPage assembles "Assessed by" from the grouped reviewers statement', () => {
    const pageRow = (
      membershipId: number,
      round: number,
      assessmentId: number | null,
      finisherId: number | null = null,
      finisherNickname: string | null = null,
    ) => ({
      membershipId,
      resultCode: membershipId,
      title: null,
      updated: 0,
      programId: 1,
      resultTypeKey: 'policy_change',
      round,
      membershipStatus: 'pending',
      endedAt: null,
      endReason: null,
      leadEscalated: 0,
      tpbEscalated: 0,
      comments: 0,
      answeredBySp: 0,
      assessmentId,
      finisherId,
      finisherNickname,
      finisherAsAdmin: null,
      status: 'pending',
      sortValue: 'x',
    });

    function adapterWith(
      rows: ReturnType<typeof pageRow>[],
      reviewerRows: Array<{
        assessmentId: number;
        userId: number;
        nickname: string | null;
        asAdmin: boolean | number;
      }>,
    ) {
      const adapter = new DrizzleWorklistStore(
        drizzle.mock() as unknown as DrizzleDB,
      );
      vi.spyOn(adapter, 'buildPageQuery').mockReturnValue(
        rows as unknown as ReturnType<DrizzleWorklistStore['buildPageQuery']>,
      );
      const reviewers = vi
        .spyOn(adapter, 'buildReviewersQuery')
        .mockReturnValue(
          reviewerRows as unknown as ReturnType<
            DrizzleWorklistStore['buildReviewersQuery']
          >,
        );
      return { adapter, reviewers };
    }

    it('a round-1 row lists its reviewers in the order the statement returns them, not its finisher', async () => {
      const { adapter, reviewers } = adapterWith(
        // The assessment ended with finisher 22, but two reviewers wrote: Zed (21) first, then Abe (22).
        [pageRow(1, 1, 601, 22, 'Abe'), pageRow(2, 1, 602)],
        [
          { assessmentId: 601, userId: 21, nickname: 'Zed', asAdmin: 0 },
          { assessmentId: 601, userId: 22, nickname: 'Abe', asAdmin: 1 },
        ],
      );
      const records = await adapter.findPage(criteria());
      expect(records.map((r) => r.assessedBy)).toEqual([
        [
          { userId: 21, nickname: 'Zed', asAdmin: false },
          { userId: 22, nickname: 'Abe', asAdmin: true },
        ],
        [],
      ]);
      // ONE grouped statement for the whole page, over the round-1 assessments.
      expect(reviewers).toHaveBeenCalledTimes(1);
      expect(reviewers).toHaveBeenCalledWith([601, 602]);
    });

    it('a round-2 row lists its finisher, and a page with no round-1 assessment runs no reviewers statement', async () => {
      const { adapter, reviewers } = adapterWith(
        [pageRow(3, 2, 603, 30, 'Lea'), pageRow(4, 2, null)],
        [],
      );
      const records = await adapter.findPage(criteria());
      expect(records.map((r) => r.assessedBy)).toEqual([
        [{ userId: 30, nickname: 'Lea', asAdmin: false }],
        [],
      ]);
      expect(reviewers).not.toHaveBeenCalled();
    });
  });

  it('the page selects the assessment id and the finisher, no per-row reviewer statement', () => {
    const { sql: text } = pageSql(criteria());
    // The reviewers come from the grouped statement above, not from a join that multiplies rows.
    expect(text).not.toContain('left join `assessment_reviewers`');
    expect(text).toContain('`result_assessments`.`id`');
  });

  it('sorts "Assessed by" by the FIRST reviewer of a round-1 row (first_at, then user id) and by the finisher of a round-2 row', () => {
    const { sql: text } = pageSql(
      criteria({
        sort: {
          key: 'assessedBy',
          dir: 'asc',
          programOrder: [],
          resultTypeOrder: [],
        },
      }),
    );
    expect(text).toContain(
      "CASE WHEN `timeline_results`.`entry_round` <= 1 THEN COALESCE((SELECT `rev_first_user`.`nickname` FROM `assessment_reviewers` `rev_first` INNER JOIN `users` `rev_first_user` ON `rev_first_user`.`id` = `rev_first`.`user_id` WHERE `rev_first`.`assessment_id` = `result_assessments`.`id` ORDER BY `rev_first`.`first_at` ASC, `rev_first`.`user_id` ASC LIMIT 1), '') ELSE COALESCE(`users`.`nickname`, '') END",
    );
  });

  it('the status CASE reads the sign-off from the reviewers table and the unfinished flag from the membership', () => {
    const { sql: text } = store.buildCountQuery(scope()).toSQL();
    expect(text).toContain(
      "(`timeline_results`.`round_one_unfinished_at` IS NOT NULL) = 1 THEN 'not_finished'",
    );
    expect(text).toContain(
      "EXISTS (SELECT 1 FROM `assessment_reviewers` `rev_signed` WHERE `rev_signed`.`assessment_id` = `result_assessments`.`id` AND `rev_signed`.`signed_at` IS NOT NULL) = 1 THEN 'assessed'",
    );
  });
});

// changes/worklist-kp-type-melia (KPM-R-4, KPM-R-5, KPM-R-6, design 7.4)
describe('DrizzleWorklistStore KP type and MELIA', () => {
  const withFilters = (kpTypeKeys: string[], meliaOnly: boolean) =>
    criteria({
      filters: {
        statuses: [],
        programIds: [],
        resultTypeKeys: [],
        kpTypeKeys,
        meliaOnly,
<<<<<<< HEAD
=======
        origins: [],
        leadPending: [],
>>>>>>> 6eaf6458 (✨ feat(results) [SPEC:changes/lead-round-two-worklist-counts]: filter and sort the worklist by the Lead's pending decisions)
        assessorIds: [],
        origins: [],
        q: null,
      },
    });

  it('filters by the listed keys with IN, NULL never matching', () => {
    const { sql: text, params } = pageSql(
      withFilters(['journal_article', 'working_paper'], false),
    );
    expect(whereOf(text)).toContain(
      '`timeline_results`.`kp_type_key` in (?, ?)',
    );
    expect(whereOf(text)).not.toContain('kp_type_key` is null');
    expect(params).toEqual(
      expect.arrayContaining(['journal_article', 'working_paper']),
    );
  });

  it('filters MELIA with an equality on the flag', () => {
    const { sql: text, params } = pageSql(withFilters([], true));
    expect(whereOf(text)).toContain('`timeline_results`.`kp_is_melia` = ?');
    expect(params).toContain(true);
  });

  it('adds neither predicate when both filters are empty', () => {
    const text = whereOf(pageSql(withFilters([], false)).sql);
    expect(text).not.toContain('kp_type_key');
    expect(text).not.toContain('kp_is_melia');
  });

  it('selects the four KP columns on the page', () => {
    const select = pageSql(withFilters([], false)).sql.split(' from ')[0];
    for (const column of [
      'kp_type',
      'kp_type_key',
      'kp_is_melia',
      'kp_group',
    ]) {
      expect(select).toContain(`\`timeline_results\`.\`${column}\``);
    }
  });

  it('lists the KP types over the scope predicate, grouped by key and label', () => {
    const { sql: text } = store.buildKpTypesQuery(scope()).toSQL();
    const count = store.buildCountQuery(scope()).toSQL().sql;
    expect(text).toContain('`timeline_results`.`kp_type_key`');
    expect(text).toContain('`timeline_results`.`kp_type_key` is not null');
    expect(text).toContain('left join `result_assessments`');
    expect(text).toContain('count(*)'.toUpperCase());
    // The scope predicate is the one the counters read (D1).
    const START = '(`timeline_results`.`timeline_id` = ?';
    const scopeOf = (statement: string, end: string) =>
      statement.slice(statement.indexOf(START), statement.lastIndexOf(end));
    expect(
      scopeOf(text, ' and `timeline_results`.`kp_type_key` is not null'),
    ).toBe(scopeOf(count, ' group by'));
    expect(text).toMatch(
      /group by `timeline_results`\.`kp_type_key`, `timeline_results`\.`kp_type`$/,
    );
  });
});

// @akili-spec changes/worklist-assessor-filter (WAF-R-1, WAF-R-2, WAF-NFR-2)
describe('assessor filter and findAssessors SQL (changes/worklist-assessor-filter)', () => {
  const withAssessors = (ids: number[]) =>
    criteria({
      filters: { ...criteria().filters, assessorIds: ids },
    });

  it('assessorIds: round 1 reads the reviewers of the joined assessment, round 2 its finisher, in one statement', () => {
    const { sql: text } = pageSql(withAssessors([7, 9]));
    expect(text).toContain(
      'CASE WHEN `timeline_results`.`entry_round` <= 1 THEN EXISTS ((select 1 from `assessment_reviewers` where (`assessment_reviewers`.`assessment_id` = `result_assessments`.`id` and `assessment_reviewers`.`user_id` in (?, ?)))) ELSE `result_assessments`.`finished_by` in (?, ?) END',
    );
  });

  it('no assessorIds: the predicate is absent', () => {
    const { sql: text } = pageSql(criteria());
    expect(text).not.toContain('`assessment_reviewers`.`user_id` in');
    expect(text).not.toContain('`result_assessments`.`finished_by` in');
  });

  it('the counters statement never carries the predicate', () => {
    const { sql: text } = store.buildCountQuery(scope()).toSQL();
    expect(text).not.toContain('`result_assessments`.`finished_by` in');
  });

  it('findAssessors round 1 reads assessment_reviewers of the current-step assessment under the scope condition', () => {
    const { sql: text } = store.buildRoundOneAssessorsQuery(scope()).toSQL();
    expect(text).toContain(
      'from `timeline_results` inner join `result_assessments`',
    );
    expect(text).toContain('inner join `assessment_reviewers`');
    expect(text).toContain(
      '`assessment_reviewers`.`assessment_id` = `result_assessments`.`id`',
    );
    expect(text).toContain('`timeline_results`.`timeline_id` = ?');
    expect(text).toContain('`timeline_results`.`entry_round` <= 1');
    expect(text).not.toContain('`result_assessments`.`finished_by`');
  });

  it('findAssessors round 2 reads finished_by of the current-step assessment under the scope condition', () => {
    const { sql: text } = store.buildRoundTwoAssessorsQuery(scope()).toSQL();
    expect(text).toContain('`users`.`id` = `result_assessments`.`finished_by`');
    expect(text).toContain('`timeline_results`.`timeline_id` = ?');
    expect(text).toContain('`timeline_results`.`entry_round` > 1');
    expect(text).not.toContain('inner join `assessment_reviewers`');
  });

  it('findAssessors hides Auto-validated only when the scope says so (the service passes false)', () => {
    const hide = "<> 'auto_validated'";
    const hidden = store.buildRoundOneAssessorsQuery(scope()).toSQL().sql;
    const shown = store
      .buildRoundOneAssessorsQuery(scope({ hideAutoValidated: false }))
      .toSQL().sql;
    expect(hidden).toContain(hide);
    expect(shown).not.toContain(hide);
  });
});
