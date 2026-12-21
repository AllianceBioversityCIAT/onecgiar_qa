// @akili-spec assessment/step-1-assessment
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleAssessmentStore,
  DrizzleAssessmentWriteStore,
} from './assessment.store.js';

// The generated SQL of the assessment write side (design 5, 7.5; FR-10, FR-21).
// No database answers: the builders are read through `toSQL()`, so this spec
// pins what each statement SAYS. The locks are the contract of the lock order
// (timeline FOR SHARE, then the assessment FOR UPDATE), and a drop of one is
// silent on a fake.

const store = new DrizzleAssessmentWriteStore(
  drizzle.mock() as unknown as DrizzleDB,
);
const AT = new Date('2026-11-13T10:00:00Z');

describe('the locks of the lock order', () => {
  it('locks the timeline row FOR SHARE, one row, by id', () => {
    const { sql: text, params } = store.buildTimelineLock(7).toSQL();
    expect(text).toBe(
      'select `id` from `timelines` where `timelines`.`id` = ? limit ? for share',
    );
    expect(params).toEqual([7, 1]);
  });

  it('reads the steps of that timeline in position order (stable under the share lock)', () => {
    const { sql: text, params } = store.buildTimelineSteps(7).toSQL();
    expect(text).toContain('from `timeline_steps`');
    expect(text).toContain('where `timeline_steps`.`timeline_id` = ?');
    expect(text).toContain('order by `timeline_steps`.`position` asc');
    expect(text).not.toContain('for ');
    expect(params).toEqual([7]);
  });

  it('locks the assessment row of (membership, step) FOR UPDATE, one row, and reads its status and version', () => {
    const { sql: text, params } = store.buildAssessmentLock(70, 1).toSQL();
    expect(text).toContain(
      'where (`result_assessments`.`timeline_result_id` = ? and `result_assessments`.`step_position` = ?)',
    );
    expect(text).toMatch(/ limit \? for update$/);
    expect(text).toMatch(
      /^select `id`, `status`, `field_config_version`, \(select `timeline_results`\.`ended_at` is not null from `timeline_results` where `timeline_results`\.`id` = `result_assessments`\.`timeline_result_id`\), \(select `timeline_results`\.`moved_to_step_two_at` is not null from `timeline_results` where `timeline_results`\.`id` = `result_assessments`\.`timeline_result_id`\) from /,
    );
    // The membership's end is a scalar subquery of the select list: it adds no lock of its own.
    expect(text.match(/for update/g)).toHaveLength(1);
    expect(params).toEqual([70, 1, 1]);
  });
});

describe('the writes under the lock', () => {
  it('creates the assessment row with ON DUPLICATE KEY UPDATE on its own key: a second creator changes nothing', () => {
    const { sql: text, params } = store
      .buildEnsureAssessment({
        timelineResultId: 70,
        stepPosition: 1,
        roleCode: 'ASSESSOR',
        fieldConfigVersion: 3,
        createdBy: 10,
        at: AT,
      })
      .toSQL();
    expect(text).toMatch(/^insert into `result_assessments`/);
    expect(text).toContain('on duplicate key update `id` = `id`');
    // A duplicate must never move the status, the pinned version or the creator.
    const update = text.slice(text.indexOf('on duplicate key update'));
    expect(update).not.toContain('status');
    expect(update).not.toContain('field_config_version');
    expect(update).not.toContain('created_by');
    expect(params).toEqual(expect.arrayContaining([70, 1, 'ASSESSOR', 3, 10]));
  });

  it('upserts every changed validation in ONE statement, on its key, writing the flag, the time and the actor only', () => {
    const { sql: text, params } = store
      .buildUpsertValidations(
        70,
        [
          { fieldKey: 'general.title', validated: true },
          { fieldKey: 'general.description', validated: false },
        ],
        10,
        AT,
      )
      .toSQL();
    expect(text).toMatch(/^insert into `assessment_field_validations`/);
    expect(text).toContain(
      'on duplicate key update `validated` = values(`validated`), `updated_at` = values(`updated_at`), `updated_by` = values(`updated_by`)',
    );
    expect(text.match(/\(\?, \?, \?, \?, \?\)/g)).toHaveLength(2);
    expect(params).toEqual(
      expect.arrayContaining([70, 'general.title', 'general.description', 10]),
    );
  });

  it('appends an audit row with ids and keys only: no body and no value column', () => {
    const { sql: text, params } = store
      .buildInsertAudit({
        assessmentId: 70,
        actorId: 10,
        action: 'validate',
        fieldKeys: ['general.title'],
        commentId: null,
        requestId: 'req-1',
        at: AT,
      })
      .toSQL();
    expect(text).toMatch(/^insert into `assessment_audit_events`/);
    expect(text).not.toMatch(/\b(body|value)\b/);
    expect(text).not.toContain('on duplicate');
    expect(params).toEqual(
      expect.arrayContaining([70, 10, 'validate', 'req-1']),
    );
  });
});

describe('the comment writes (FR-11, FR-13, ADR-006)', () => {
  const comment = {
    assessmentId: 70,
    fieldKey: 'general.title',
    authorId: 10,
    stepPosition: 1,
    round: 1,
    body: 'Check the wording',
    valueCopy: { value: 'Old title' },
    valueTruncated: false,
    at: AT,
  };

  it('inserts the comment open, with the value copy, and never sets the program visibility or the withdraw time', () => {
    const { sql: text, params } = store.buildInsertComment(comment).toSQL();
    expect(text).toMatch(/^insert into `assessment_comments`/);
    for (const column of [
      'assessment_id',
      'field_key',
      'author_id',
      'step_position',
      'round',
      'body',
      'value_copy',
      'value_truncated',
      'created_at',
    ]) {
      expect(text).toContain(`\`${column}\``);
    }
    // `state`, `visible_to_program_at`, `withdrawn_at` and the round-two `deleted_at` and `deleted_by` take their column default;
    // `acted_as_admin` is always bound (false unless a QA Admin acts as the role, admin/acts-as-reviewer).
    expect(text).toContain(
      'values (default, ?, ?, ?, ?, ?, ?, ?, ?, default, default, default, default, default, ?, ?)',
    );
    expect(text).not.toContain('on duplicate');
    expect(params).toEqual(
      expect.arrayContaining([
        70,
        'general.title',
        10,
        'Check the wording',
        JSON.stringify({ value: 'Old title' }),
      ]),
    );
  });

  it('withdraws with ONE conditional UPDATE: it matches only while the comment is open, so the database decides a race', () => {
    const { sql: text, params } = store.buildWithdrawComment(700, AT).toSQL();
    expect(text).toMatch(/^update `assessment_comments` set /);
    expect(text).toContain('`state` = ?');
    expect(text).toContain('`withdrawn_at` = ?');
    expect(text).toContain(
      'where (`assessment_comments`.`id` = ? and `assessment_comments`.`state` = ? and `assessment_comments`.`deleted_at` is null)',
    );
    expect(params).toEqual([
      'withdrawn',
      '2026-11-13 10:00:00.000',
      700,
      'open',
    ]);
  });

  it('deletes with ONE conditional UPDATE: only while not deleted and with no program response, so the database decides a race (FR-10)', () => {
    const { sql: text, params } = store.buildDeleteComment(700, 20, AT).toSQL();
    expect(text).toMatch(/^update `assessment_comments` set /);
    expect(text).toContain('`deleted_at` = ?');
    expect(text).toContain('`deleted_by` = ?');
    expect(text).toContain('`assessment_comments`.`deleted_at` is null');
    expect(text).toContain(
      'NOT EXISTS (SELECT 1 FROM `sp_comment_responses` WHERE `sp_comment_responses`.`comment_id` = `assessment_comments`.`id`)',
    );
    expect(text).not.toContain('`state`');
    expect(params).toEqual(['2026-11-13 10:00:00.000', 20, 700]);
  });

  it('appends a comment event with ids and states only: no body, no value', () => {
    const { sql: text, params } = store
      .buildInsertCommentEvent({
        commentId: 700,
        actorId: 10,
        actorRole: 'ASSESSOR',
        fromState: 'open',
        toState: 'withdrawn',
        at: AT,
      })
      .toSQL();
    expect(text).toMatch(/^insert into `comment_events`/);
    expect(text).not.toMatch(/\b(body|value)\b/);
    expect(text).not.toContain('on duplicate');
    expect(params).toEqual(
      expect.arrayContaining([700, 10, 'ASSESSOR', 'open', 'withdrawn']),
    );
  });
});

describe('round-2 decisions (escalation/round-2 T-7)', () => {
  it('locks the decided comment FOR UPDATE, one row, by id', () => {
    const { sql: text, params } = store.buildDecisionTargetLock(7001).toSQL();
    expect(text).toContain('from `assessment_comments`');
    expect(text).toContain('where `assessment_comments`.`id` = ?');
    expect(text).toMatch(/ limit \? for update$/);
    expect(params).toEqual([7001, 1]);
  });

  it('upserts a decision on (comment, role): the second replaces the decision, the text, who and when, and sets updated_at itself', () => {
    const { sql: text, params } = store
      .buildUpsertDecision({
        commentId: 7001,
        assessmentId: 1000,
        roleCode: 'LEAD_ASSESSOR',
        decision: 'agree_program',
        body: 'Matches the evidence',
        actorId: 20,
        at: AT,
      })
      .toSQL();
    expect(text).toMatch(/^insert into `comment_decisions`/);
    const update = text.slice(text.indexOf('on duplicate key update'));
    expect(update).toContain('`decision` = values(`decision`)');
    expect(update).toContain('`body` = values(`body`)');
    expect(update).toContain('`decided_by` = values(`decided_by`)');
    expect(update).toContain('`decided_at` = values(`decided_at`)');
    // The column has no ON UPDATE (T-3): the upsert must write it.
    expect(update).toContain('`updated_at` = values(`updated_at`)');
    // A replace never moves the assessment, the comment or the role.
    expect(update).not.toContain('assessment_id');
    expect(update).not.toContain('comment_id');
    expect(update).not.toContain('role_code');
    expect(params).toEqual(
      expect.arrayContaining([
        7001,
        1000,
        'LEAD_ASSESSOR',
        'agree_program',
        'Matches the evidence',
        20,
      ]),
    );
  });

  it('deletes the role decision of the comment, by both keys', () => {
    const { sql: text, params } = store
      .buildDeleteDecision(7001, 'LEAD_ASSESSOR')
      .toSQL();
    expect(text).toBe(
      'delete from `comment_decisions` where (`comment_decisions`.`comment_id` = ? and `comment_decisions`.`role_code` = ?)',
    );
    expect(params).toEqual([7001, 'LEAD_ASSESSOR']);
  });

  it('moves a comment state only from the state the end read: a conditional UPDATE', () => {
    const { sql: text, params } = store
      .buildSetCommentState(7001, 'disagreed', 'lead_sided_program')
      .toSQL();
    expect(text).toMatch(/^update `assessment_comments` set `state` = \?/);
    expect(text).toContain('`assessment_comments`.`id` = ?');
    expect(text).toContain('`assessment_comments`.`state` = ?');
    expect(params).toEqual(['lead_sided_program', 7001, 'disagreed']);
  });

  it('reads the decisions of an assessment with the field and state of each comment, by its assessment_id', () => {
    const { sql: text, params } = store.buildDecisions(1000).toSQL();
    expect(text).toContain(
      'from `comment_decisions` inner join `assessment_comments`',
    );
    expect(text).toContain('where `comment_decisions`.`assessment_id` = ?');
    expect(params).toEqual([1000]);
  });

  it('a deleted comment no longer counts as a comment of the field', () => {
    const { sql: text } = store.buildLiveCommentedFieldKeys(1).toSQL();
    expect(text).toContain('`assessment_comments`.`deleted_at` is null');
    expect(text).toContain('`assessment_comments`.`state` <> ?');
  });
});

// LRM-R-6 option A (design 7.4, DD-5): the CHECK `body IS NOT NULL OR decision =
// 'ppu_done'` refuses NULL for an agree, so the write seam stores `''` and every
// read maps it back to null. The in-memory store cannot see either half.
describe('empty agree: the write seam (LRM-R-6, DD-5)', () => {
  const upsert = (decision: string, body: string | null) =>
    store
      .buildUpsertDecision({
        commentId: 7001,
        assessmentId: 1000,
        roleCode: 'LEAD_ASSESSOR',
        decision,
        body,
        actorId: 20,
        at: AT,
      })
      .toSQL();

  it("inserts '' (never NULL) for an agree with no text, so the CHECK holds", () => {
    const { params } = upsert('agree_program', null);
    expect(params.slice(0, 5)).toEqual([
      7001,
      1000,
      'LEAD_ASSESSOR',
      'agree_program',
      '',
    ]);
  });

  it('keeps NULL for the PPU Done with no text (the CHECK allows it)', () => {
    const { params } = upsert('ppu_done', null);
    expect(params.slice(3, 5)).toEqual(['ppu_done', null]);
  });

  it('keeps an agree text as it is', () => {
    const { params } = upsert('agree_program', 'Matches the evidence');
    expect(params.slice(3, 5)).toEqual(['agree_program', 'Matches the evidence']);
  });

  it("reads the decision body through NULLIF(body, '')", () => {
    const { sql: text } = store.buildDecisions(1000).toSQL();
    expect(text).toContain("nullif(`comment_decisions`.`body`, '')");
    expect(text).not.toMatch(/select [^()]*`comment_decisions`\.`body`,/);
  });
});

// The sign-off reads under the lock (round-one-finish-all-fields T-2; RFA-NFR-2,
// RFA-R-1, design 6.1, DD-7). The write store answers these from ITS handle, the
// transaction of the unit of work, never from the pool: a read on the pool would
// see a different snapshot than the lock the Finish holds. Each handle here is a
// client that records its statements and answers from one seeded set of rows,
// positionally as the driver returns them (`rowsAsArray`), applying the two
// filters a statement states in its SQL.
describe('the sign-off reads run on the transaction handle (RFA-NFR-2, RFA-R-1)', () => {
  const comment = (
    id: number,
    state: string,
    deletedAt: string | null = null,
  ) => ({
    id,
    fieldKey: 'general.title',
    authorId: 10,
    nickname: 'Reviewer',
    actedAsAdmin: 0,
    body: `Comment ${id}`,
    state,
    stepPosition: 1,
    round: 1,
    valueCopy: JSON.stringify({ value: 'Old title' }),
    valueTruncated: 0,
    createdAt: `2026-12-18 10:0${id}:00`,
    withdrawnAt: state === 'withdrawn' ? '2026-12-18 11:00:00' : null,
    deletedAt,
  });
  // One open, one withdrawn (still listed), one deleted (never listed).
  const SEEDED = [
    comment(1, 'open'),
    comment(2, 'withdrawn'),
    comment(3, 'open', '2026-12-18 12:00:00'),
  ];

  const handle = () => {
    const statements: string[] = [];
    const client = {
      query: (query: { sql: string; values?: unknown[] }) => {
        statements.push(query.sql);
        if (query.sql.includes('from `assessment_comments`')) {
          const hidesDeleted = query.sql.includes(
            '`assessment_comments`.`deleted_at` is null',
          );
          const hidesWithdrawn = query.sql.includes(
            '`assessment_comments`.`state` <> ?',
          );
          return Promise.resolve([
            SEEDED.filter(
              (c) =>
                !(hidesDeleted && c.deletedAt !== null) &&
                !(hidesWithdrawn && c.state === 'withdrawn'),
            ).map((c) => [
              c.id,
              c.fieldKey,
              c.authorId,
              c.nickname,
              c.actedAsAdmin,
              c.body,
              c.state,
              c.stepPosition,
              c.round,
              c.valueCopy,
              c.valueTruncated,
              c.createdAt,
              c.withdrawnAt,
            ]),
          ]);
        }
        if (query.sql.includes('from `reporting_field_changes`')) {
          return Promise.resolve([[['general.title', '2026-12-17 09:00:00']]]);
        }
        return Promise.resolve([[]]);
      },
    };
    return {
      db: drizzle({ client } as never) as unknown as DrizzleDB,
      statements,
    };
  };

  it('reads the comments on its own handle: withdrawn ones included, deleted ones not, the same rows as the read store', async () => {
    const tx = handle();
    const pool = handle();
    const inTx = await new DrizzleAssessmentWriteStore(tx.db).findComments(7);
    const onPool = await new DrizzleAssessmentStore(pool.db).findComments(7);

    expect(tx.statements).toHaveLength(1);
    expect(pool.statements).toHaveLength(1);
    expect(inTx.map((c) => [c.id, c.state])).toEqual([
      [1, 'open'],
      [2, 'withdrawn'],
    ]);
    expect(inTx).toEqual(onPool);
  });

  it('reads the Reporting changes on its own handle, the same rows as the read store', async () => {
    const tx = handle();
    const pool = handle();
    const inTx = await new DrizzleAssessmentWriteStore(
      tx.db,
    ).findReportingChanges(70);
    const onPool = await new DrizzleAssessmentStore(
      pool.db,
    ).findReportingChanges(70);

    expect(tx.statements).toHaveLength(1);
    expect(inTx).toEqual([
      { fieldKey: 'general.title', detectedAt: new Date('2026-12-17T09:00:00Z') },
    ]);
    expect(inTx).toEqual(onPool);
  });
});
