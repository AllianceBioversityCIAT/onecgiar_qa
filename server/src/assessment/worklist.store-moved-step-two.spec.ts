// @akili-spec changes/move-ahead-early-step-two (MAS-R-4, MAS-R-8; design 7.3, DD-5, P-12)
import { sql } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { STATUS_RULES, statusSqlCase, type StatusRule } from './qa-status.js';
import { resolveAccess, type WorklistAccess } from './scope.js';
import {
  DrizzleWorklistStore,
  type WorklistPageCriteria,
  type WorklistScope,
} from './worklist.store.js';

// The per-row SQL of the program-side readers of the worklist: the QA stage
// (`programsStepStarted` = the timeline flag OR the row's own stamp, P-12) and
// the clarification window that keeps an ended membership listed (`scope.ts:353`
// / `worklist.service.ts:394`, DD-5). No database answers here: the builders are
// read through `toSQL()`; the behavior over a stored row is pinned over HTTP
// (`test/sp-moved-step-two.e2e-spec.ts`) and by the fake's own spec.

const store = new DrizzleWorklistStore(drizzle.mock() as unknown as DrizzleDB);
const STAMP = '`timeline_results`.`moved_to_step_two_at` IS NOT NULL';
const LIFT_STAMP = '`timeline_results`.`moved_to_step_two_at` is not null';

const access = (): WorklistAccess =>
  resolveAccess(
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
      programScope: [1],
      exclusions: [],
    },
    ['ASSESSOR'],
    false,
  );
const scope = (over: Partial<WorklistScope> = {}): WorklistScope => ({
  timelineId: 7,
  userId: 10,
  access: access(),
  assessmentStepPosition: 1,
  roundTwoStepPositions: [],
  clarificationWindowOpen: false,
  hideAutoValidated: false,
  ...over,
});
const page = (over: Partial<WorklistScope> = {}): WorklistPageCriteria => ({
  ...scope(over),
  filters: {
    statuses: [],
    programIds: [],
    resultTypeKeys: [],
    kpTypeKeys: [],
    meliaOnly: false,
    origins: [],
    assessorIds: [],
    leadPending: [],
    q: null,
  },
  sort: { key: 'code', dir: 'asc', programOrder: [], resultTypeOrder: [] },
  after: null,
  take: 26,
});
/** The page statement's text; these scopes leave programsStepStarted out, so the stamp can only come from the clarification lift. */
const whereOf = (over: Partial<WorklistScope>) =>
  store.buildPageQuery(page(over)).toSQL().sql;
/** The branch(es) of the status CASE that end in `assessed` on a returned assessment (the F-034 row). */
const assessedBranch = (text: string) =>
  [...text.matchAll(/WHEN ((?:(?!WHEN ).)*?) THEN 'assessed'/g)]
    .map((match) => match[1] ?? '')
    .find((branch) => branch.includes("= 'returned'")) ?? '';

describe("the QA stage reads the row's own stamp (P-12)", () => {
  it('the Assessed-on-a-returned-assessment branch needs the row NOT stamped and the flag 0: the stamp is bound per row, before the flag', () => {
    const text = store
      .buildCountQuery(scope({ programsStepStarted: false }))
      .toSQL().sql;

    expect(assessedBranch(text)).toMatch(
      new RegExp(`\\(${STAMP.replace(/[`.]/g, '\\$&')}\\) = 0 AND 0 = 0$`),
    );
  });

  it('with the flag left out the branch never matches (1 = 0), stamped or not: the SP view still never reads Assessed', () => {
    const text = store
      .buildCountQuery(scope({ programsStepStarted: undefined }))
      .toSQL().sql;

    expect(assessedBranch(text)).toMatch(/ AND 1 = 0$/);
  });

  it('the page, the counters and the sort read the same stamp expression', () => {
    expect(
      store.buildPageQuery(page({ programsStepStarted: false })).toSQL().sql,
    ).toContain(STAMP);
    expect(
      store.buildCountQuery(scope({ programsStepStarted: false })).toSQL().sql,
    ).toContain(STAMP);
    expect(
      store
        .buildPageQuery({
          ...page({ programsStepStarted: false }),
          sort: {
            key: 'status',
            dir: 'asc',
            programOrder: [],
            resultTypeOrder: [],
          },
        })
        .toSQL().sql,
    ).toContain(STAMP);
  });
});

describe('statusSqlCase with the stamp column (qa-status.ts, P-12)', () => {
  const render = (moved: boolean) =>
    new MySqlDialect().sqlToQuery(
      statusSqlCase({
        membershipStatus: sql.raw('MS'),
        endReason: sql.raw('ER'),
        assessmentStatus: sql.raw('AS'),
        hasClarificationThread: sql.raw('HC'),
        programsStepStarted: sql.raw('FLAG'),
        ...(moved ? { programsStepMoved: sql.raw('MOVED') } : {}),
      }),
    ).sql;

  it('the rule that names not started (the F-034 Assessed row) reads "stamp is 0 AND flag is 0" when the stamp column is bound, and the flag alone when it is not', () => {
    expect(assessedBranch(render(true))).toMatch(/MOVED = 0 AND FLAG = 0$/);
    expect(assessedBranch(render(false))).toMatch(/ AND FLAG = 0$/);
    expect(assessedBranch(render(false))).not.toContain('MOVED');
  });

  it('a rule that names started reads "flag OR stamp" (no row of the table does today; the SQL must still agree with the TS input)', () => {
    const extra: StatusRule = {
      status: 'returned_to_program',
      programsStepStarted: true,
    };
    (STATUS_RULES as StatusRule[]).unshift(extra);
    try {
      expect(render(true)).toContain('(FLAG = 1 OR MOVED = 1)');
      expect(render(false)).toContain('FLAG = 1');
      expect(render(false)).not.toContain('MOVED');
    } finally {
      (STATUS_RULES as StatusRule[]).shift();
    }
  });
});

describe('the clarification window per row (scope.ts:353 / worklist.service.ts:394)', () => {
  const CLARIFICATION = '`assessment_comments`.`author_id` = ?';

  it('the timeline window open: every row can be lifted, and the stamp is not asked', () => {
    const where = whereOf({
      clarificationWindowOpen: true,
      clarificationWindowEarly: true,
    });

    expect(where).toContain(CLARIFICATION);
    expect(where).not.toContain(LIFT_STAMP);
  });

  it('only the early window (step 2 upcoming): the lift is limited to the rows stamped moved', () => {
    const where = whereOf({
      clarificationWindowOpen: false,
      clarificationWindowEarly: true,
    });

    expect(where).toContain(CLARIFICATION);
    expect(where).toContain(LIFT_STAMP);
  });

  it('no window at all (step 2 closed or step 1): no lift, as today', () => {
    for (const over of [
      { clarificationWindowOpen: false, clarificationWindowEarly: false },
      { clarificationWindowOpen: false },
    ]) {
      const where = whereOf(over);
      expect(where).not.toContain(CLARIFICATION);
      expect(where).not.toContain(LIFT_STAMP);
    }
  });
});
