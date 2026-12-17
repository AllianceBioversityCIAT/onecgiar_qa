// @akili-spec assessment/step-1-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleAssessmentStore,
  type MembershipCriteria,
} from './assessment.store.js';
import { resolveAccess, type WorklistAccess } from './scope.js';

// The generated SQL of the Drizzle adapter of the assessment reads (design
// 7.4, FR-1, FR-2). No database answers here: the builders are read through
// `toSQL()`, so this spec pins what the statements SAY (the timeline and code
// predicates, the scope, the round, the assessment join, the order and the
// limit), and the fake in `test/support` pins the behavior. T-7 shipped the
// same hole: a store with no SQL spec and a fake that was looser than it.

const store = new DrizzleAssessmentStore(
  drizzle.mock() as unknown as DrizzleDB,
);

function reviewerAccess(): WorklistAccess {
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
      programScope: [3, 4],
      exclusions: [],
    },
    ['ASSESSOR'],
    false,
  );
}

const adminAccess = (): WorklistAccess => ({
  reviewerRows: [],
  admin: true,
  disabledRoles: [],
});

function criteria(
  overrides: Partial<MembershipCriteria> = {},
): MembershipCriteria {
  return {
    timelineId: 7,
    resultCode: 5001,
    access: reviewerAccess(),
    round: null,
    assessmentStepPosition: 1,
    roundTwoStepPositions: [],
    ...overrides,
  };
}

const membershipSql = (c: MembershipCriteria) =>
  store.buildMembershipQuery(c).toSQL();
const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = to === '' ? text.length : text.indexOf(to, start);
  return text.slice(start, end < 0 ? text.length : end);
};
/** The WHERE of the statement, up to its ORDER BY. */
const whereOf = (text: string) => between(text, ' where ', ' order by ');
const count = (text: string, part: string) => text.split(part).length - 1;

const TIMELINE = '`timeline_results`.`timeline_id` = ?';
const CODE = '`timeline_results`.`result_code` = ?';
const ROUND = '`timeline_results`.`entry_round` = ?';

describe('DrizzleAssessmentStore.buildMembershipQuery', () => {
  it('reads one row: the latest round of the (timeline, code) pair inside the scope, ordered and limited by the statement', () => {
    const { sql: text, params } = membershipSql(criteria());
    expect(text).toContain(
      ' order by `timeline_results`.`entry_round` desc limit ?',
    );
    // The limit is the last parameter.
    expect(params[params.length - 1]).toBe(1);
  });

  it('is bound to the timeline asked for, and to the result code asked for', () => {
    const { sql: text, params } = membershipSql(criteria());
    const where = whereOf(text);
    // Dropping the timeline predicate leaks a result across timelines.
    expect(where).toContain(TIMELINE);
    expect(where).toContain(CODE);
    // The join binds first (the round-1 step, then the round-2 default: 1 and 0 with no round-2 step), then the timeline and the code.
    expect(params.slice(0, 4)).toEqual([1, 0, 7, 5001]);
    expect(membershipSql(criteria({ timelineId: 8 })).params[2]).toBe(8);
    expect(membershipSql(criteria({ resultCode: 5002 })).params[3]).toBe(5002);
  });

  it('scopes a reviewer by the worklist condition: the row round, the granted result type and the program scope', () => {
    const { sql: text, params } = membershipSql(criteria());
    const where = whereOf(text);
    expect(where).toContain(ROUND);
    expect(where).toContain('`timeline_results`.`result_type_key` in (?)');
    expect(where).toContain(
      '`timeline_results`.`program_clarisa_id` in (?, ?)',
    );
    expect(params).toEqual(
      expect.arrayContaining([7, 5001, 'policy_change', 3, 4]),
    );
  });

  // F-036: a reviewer may hold two rounds of one result (a Lead: round 1 as Assessor, round 2 as Lead).
  it('puts the round a reviewer asked for first inside its scope, never as a filter: a round outside the scope reads as no round', () => {
    const own = membershipSql(criteria({ round: null }));
    const asked = membershipSql(criteria({ round: 1 }));
    // The WHERE is the scope alone (only the row round of the reviewer row), the same as with no round.
    expect(count(whereOf(asked.sql), ROUND)).toBe(1);
    expect(whereOf(asked.sql)).toBe(whereOf(own.sql));
    expect(asked.sql).toContain(
      ' order by (`timeline_results`.`entry_round` = ?) desc, `timeline_results`.`entry_round` desc limit ?',
    );
    // The asked round is bound right before the limit.
    expect(asked.params.slice(-2)).toEqual([1, 1]);
    expect(asked.params.slice(0, -2)).toEqual(own.params.slice(0, -1));
    // No round: the latest round inside the scope, as before.
    expect(own.sql).toContain(
      ' order by `timeline_results`.`entry_round` desc limit ?',
    );
  });

  it('scopes an ADMIN by "not not_in_qa" alone, with no round when none is asked for', () => {
    const { sql: text, params } = membershipSql(
      criteria({ access: adminAccess() }),
    );
    const where = whereOf(text);
    expect(where).toContain('`timeline_results`.`status` <> ?');
    expect(params).toEqual([1, 0, 7, 5001, 'not_in_qa', 1]);
    expect(where).not.toContain('`entry_round`');
    expect(where).not.toContain('result_type_key');
    expect(where).toContain(TIMELINE);
    expect(where).toContain(CODE);
  });

  it('filters an ADMIN by the round asked for, and only an ADMIN', () => {
    const { sql: text, params } = membershipSql(
      criteria({ access: adminAccess(), round: 2 }),
    );
    const where = whereOf(text);
    expect(count(where, ROUND)).toBe(1);
    expect(params).toEqual([1, 0, 7, 5001, 'not_in_qa', 2, 1]);
  });

  // DD-3: the join reads the membership's CURRENT step: round 1 the assessors step, round 2 the latest
  // existing assessment among its round-2 steps, else the first.
  it("joins the assessment of the membership's current step (DD-3), and reads zero when the timeline has no step", () => {
    const withSteps = membershipSql(
      criteria({ assessmentStepPosition: 2, roundTwoStepPositions: [3, 4, 5] }),
    );
    const join = between(
      withSteps.sql,
      ' left join `result_assessments`',
      ' left join `users`',
    );
    expect(join).toContain(
      '`result_assessments`.`timeline_result_id` = `timeline_results`.`id`',
    );
    expect(join).toContain(
      '`result_assessments`.`step_position` = CASE WHEN `timeline_results`.`entry_round` <= 1 THEN ? ELSE COALESCE((SELECT MAX(`cur`.`step_position`) FROM `result_assessments` `cur` WHERE `cur`.`timeline_result_id` = `timeline_results`.`id` AND `cur`.`step_position` IN (?, ?, ?)), ?) END',
    );
    // Round-1 step, the three round-2 steps, then the first of them as the default.
    expect(withSteps.params.slice(0, 5)).toEqual([2, 3, 4, 5, 3]);

    // Position 0 never exists (positions are 1 to 5): no step, no assessment.
    const noStep = membershipSql(
      criteria({ assessmentStepPosition: null, roundTwoStepPositions: [] }),
    );
    expect(noStep.params.slice(0, 2)).toEqual([0, 0]);
  });

  it('joins the cycle for the catalog year, who finished the assessment, and the row of the version the assessment pinned', () => {
    const { sql: text } = membershipSql(criteria());
    expect(text).toContain(
      ' inner join `cycles` on `cycles`.`id` = `timeline_results`.`cycle_id`',
    );
    expect(text).toContain(
      ' left join `users` on `users`.`id` = `result_assessments`.`finished_by`',
    );
    // The pinned NUMBER becomes the version row by (cycle, number): one statement, no `listVersions`.
    const join = between(text, ' left join `field_config_versions`', ' where ');
    expect(join).toContain(
      '`field_config_versions`.`cycle_id` = `timeline_results`.`cycle_id`',
    );
    expect(join).toContain(
      '`field_config_versions`.`number` = `result_assessments`.`field_config_version`',
    );
    expect(text).toContain('`field_config_versions`.`id`');
  });

  // F-064: the previous membership's snapshot key rides on the JOIN that already exists.
  it('selects the previous membership snapshot_sk with no new JOIN (NFR-2)', () => {
    const { sql: text } = membershipSql(criteria());
    expect(text).toContain('`prev_membership`.`snapshot_sk`');
    expect(count(text, ' join `timeline_results` `prev_membership`')).toBe(1);
    // 12 + the step-5 row (changes/lead-not-implemented-highlight, P-11): one LEFT JOIN, no extra statement.
    expect(count(text, ' join ')).toBe(13);
  });

  it('is one SELECT, which never writes', () => {
    const { sql: text } = membershipSql(criteria());
    expect(text.startsWith('select ')).toBe(true);
    expect(text).not.toMatch(/\b(insert|update|delete)\b/i);
  });
});

describe('DrizzleAssessmentStore.buildValidationsQuery', () => {
  it('reads the validations of one assessment and nothing else', () => {
    const { sql: text, params } = store.buildValidationsQuery(70).toSQL();
    expect(text).toBe(
      'select `field_key`, `validated` from `assessment_field_validations` where `assessment_field_validations`.`assessment_id` = ?',
    );
    expect(params).toEqual([70]);
  });
});

describe('DrizzleAssessmentStore.buildCommentsQuery', () => {
  it('reads the comments of one assessment with the nickname of the author only, oldest first', () => {
    const { sql: text, params } = store.buildCommentsQuery(70).toSQL();
    expect(params).toEqual([70]);
    // FR-10: a deleted comment is in no list.
    expect(whereOf(text)).toBe(
      ' where (`assessment_comments`.`assessment_id` = ? and `assessment_comments`.`deleted_at` is null)',
    );
    expect(text).toContain(
      ' inner join `users` on `users`.`id` = `assessment_comments`.`author_id`',
    );
    expect(text).toContain(
      ' order by `assessment_comments`.`created_at` asc, `assessment_comments`.`id` asc',
    );
    // The author is shown by nickname (FR-11): no other column of `users` is selected.
    expect(text).toContain('`users`.`nickname`');
    expect(text).not.toContain('`users`.`email`');
    expect(text).not.toContain('`users`.`first_name`');
    expect(text).not.toContain('`users`.`last_name`');
  });
});

describe('the comment context statement (withdraw and the replay reader)', () => {
  it('reads the comment, its author nickname, its assessment and membership in ONE statement, by the comment id', () => {
    const { sql: text, params } = store.buildCommentContextQuery(700).toSQL();
    expect(text).toContain('from `assessment_comments`');
    expect(text).toContain(
      'inner join `users` on `users`.`id` = `assessment_comments`.`author_id`',
    );
    expect(text).toContain(
      'inner join `result_assessments` on `result_assessments`.`id` = `assessment_comments`.`assessment_id`',
    );
    expect(text).toContain(
      'inner join `timeline_results` on `timeline_results`.`id` = `result_assessments`.`timeline_result_id`',
    );
    expect(text).toContain('where `assessment_comments`.`id` = ?');
    expect(text).toContain(' limit ?');
    expect(text).not.toContain('for update');
    expect(text).not.toContain('for share');
    // The author is shown by nickname only.
    expect(text).not.toContain('`email`');
    expect(params).toEqual([700, 1]);
  });
});

describe('the round-2 additions to the membership statement (escalation/round-2 T-6)', () => {
  it('reads the previous membership id, the changed fields and the previous assessment in the same SELECT, binding nothing new', () => {
    const { sql: text, params } = membershipSql(criteria());
    expect(text).toContain('`timeline_results`.`previous_membership_id`');
    expect(text).toContain('`timeline_results`.`changed_fields`');
    expect(text).toContain('`prev_assessment`.`id`');
    expect(text).toContain(
      ' left join `result_assessments` `prev_assessment` on `prev_assessment`.`timeline_result_id` = `timeline_results`.`previous_membership_id`',
    );
    // Same parameters as before the join: round-1 step, round-2 default, timeline, code.
    expect(params.slice(0, 4)).toEqual([1, 0, 7, 5001]);
    expect(text.startsWith('select ')).toBe(true);
  });

  // escalation/round-2-live-result-list (LRL-R-4): an earlier round of this membership is a round-1 row of ITS timeline.
  it("reads the previous membership's timeline and entry round from the joined row, binding nothing new", () => {
    const { sql: text, params } = membershipSql(criteria());
    expect(text).toContain('`prev_membership`.`timeline_id`');
    expect(text).toContain('`prev_membership`.`entry_round`');
    // One join of the previous row, the one FR-11 already had: no new statement, no new parameter.
    expect(text.match(/`timeline_results` `prev_membership`/g)).toHaveLength(1);
    expect(params.slice(0, 4)).toEqual([1, 0, 7, 5001]);
  });
});

describe('DrizzleAssessmentStore.buildRoundOneThreadQuery (round-2 NFR-1, design 7 Thread read)', () => {
  const threadSql = (assessmentId = 70, role = 'LEAD_ASSESSOR') =>
    store.buildRoundOneThreadQuery(assessmentId, role).toSQL();

  it('is ONE SELECT for the whole thread: a single statement, the same text for any assessment, nothing per comment', () => {
    const one = threadSql(70);
    const other = threadSql(71);
    expect(one.sql.startsWith('select ')).toBe(true);
    expect(one.sql).not.toContain(';');
    expect(one.sql).not.toMatch(/\b(insert|update|delete)\b/i);
    // The statement does not depend on the data: only its parameters change.
    expect(other.sql).toBe(one.sql);
    expect(one.params).toContain(70);
    expect(other.params).toContain(71);
    // The one subquery is the latest-response lookup, a scalar inside the same statement.
    expect(count(one.sql.toLowerCase(), 'select')).toBe(2);
  });

  it('keeps the comments of the previous assessment that are neither withdrawn nor deleted', () => {
    const { sql: text } = threadSql();
    const where = between(text, ' where ', ' order by ');
    expect(where).toContain('`assessment_comments`.`assessment_id` = ?');
    expect(where).toContain('`assessment_comments`.`withdrawn_at` is null');
    expect(where).toContain('`assessment_comments`.`deleted_at` is null');
  });

  it('joins the latest program response per comment OR a clarification request, its answer, and the decision of the role asked for', () => {
    const { sql: text, params } = threadSql(70, 'LEAD_ASSESSOR');
    const responses = between(
      text,
      ' left join `sp_comment_responses`',
      ' left join `comment_clarification_answers`',
    );
    expect(responses).toContain(
      '`sp_comment_responses`.`comment_id` = `assessment_comments`.`id`',
    );
    expect(responses).toContain('`sp_comment_responses`.`kind` = ?');
    expect(responses).toContain('MAX(`latest_response`.`id`)');
    expect(text).toContain(
      ' left join `comment_clarification_answers` on `comment_clarification_answers`.`response_id` = `sp_comment_responses`.`id`',
    );
    const decisions = between(
      text,
      ' left join `comment_decisions`',
      ' where ',
    );
    expect(decisions).toContain(
      '`comment_decisions`.`comment_id` = `assessment_comments`.`id`',
    );
    expect(decisions).toContain('`comment_decisions`.`role_code` = ?');
    expect(params).toEqual(
      expect.arrayContaining(['request_clarification', 'LEAD_ASSESSOR', 70]),
    );
  });

  it('is ordered by field, comment, then response, so the service groups in memory', () => {
    const { sql: text } = threadSql();
    expect(text).toContain(
      ' order by `assessment_comments`.`field_key` asc, `assessment_comments`.`created_at` asc, `assessment_comments`.`id` asc, `sp_comment_responses`.`id` asc',
    );
  });

  it('never selects a responder email (the QA view names the responder only)', () => {
    const { sql: text } = threadSql();
    expect(text).toContain('`responder_name`');
    expect(text).not.toContain('responder_email');
    expect(text).not.toContain('`email`');
  });
});

describe('empty agree: the read seam of the thread (LRM-R-6, DD-5)', () => {
  it("reads the decision body through NULLIF(body, '') so a stored '' shows as no text", () => {
    const { sql: text } = store
      .buildRoundOneThreadQuery(70, 'LEAD_ASSESSOR')
      .toSQL();
    expect(text).toContain("nullif(`comment_decisions`.`body`, '')");
  });
});
