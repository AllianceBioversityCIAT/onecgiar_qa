// @akili-spec changes/lead-unsent-escalation-warning (LUE-R-1, LUE-R-2, LUE-R-3)
import { drizzle } from 'drizzle-orm/mysql2';
import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import {
  DrizzleWorklistStore,
  type WorklistPageCriteria,
  type WorklistScope,
} from './worklist.store.js';

// "Escalated by the Lead, not sent to the TPB": a round-2 membership, open and
// pending, whose Lead row is still `pending` and holds a live `escalate`
// decision. No database answers here (the org forbids one): the rule is pinned
// as SQL text read through `toSQL()`, anchored on the new `lu_*` aliases.

const store = new DrizzleWorklistStore(drizzle.mock() as unknown as DrizzleDB);

const scope: WorklistScope = {
  timelineId: 7,
  userId: 10,
  access: { reviewerRows: [], admin: true, disabledRoles: [] },
  assessmentStepPosition: 1,
  roundTwoStepPositions: [3, 4, 5],
  clarificationWindowOpen: false,
  hideAutoValidated: false,
};

function pageQuery(unsentOnly?: boolean) {
  const criteria = {
    ...scope,
    filters: {
      statuses: [],
      programIds: [],
      resultTypeKeys: [],
      kpTypeKeys: [],
      meliaOnly: false,
      origins: [],
      assessorIds: [],
      leadPending: [],
      ...(unsentOnly === undefined ? {} : { unsentOnly }),
      q: null,
    },
    sort: { key: 'code', dir: 'asc', programOrder: [], resultTypeOrder: [] },
    after: null,
    take: 26,
  } as unknown as WorklistPageCriteria;
  return store.buildPageQuery(criteria).toSQL();
}

const pageText = (unsentOnly?: boolean) => pageQuery(unsentOnly).sql;

const LEAD_STEP =
  "(SELECT `lead_step`.`position` FROM `timeline_steps` `lead_step` WHERE `lead_step`.`timeline_id` = `timeline_results`.`timeline_id` AND `lead_step`.`audience` = 'lead_assessors')";

const ESCALATE_EXISTS = `EXISTS (SELECT 1 FROM \`comment_decisions\` \`lu_d\` INNER JOIN \`result_assessments\` \`lu_a\` ON \`lu_a\`.\`id\` = \`lu_d\`.\`assessment_id\` INNER JOIN \`assessment_comments\` \`lu_c\` ON \`lu_c\`.\`id\` = \`lu_d\`.\`comment_id\` WHERE \`lu_a\`.\`timeline_result_id\` = \`timeline_results\`.\`id\` AND \`lu_a\`.\`step_position\` = ${LEAD_STEP} AND \`lu_a\`.\`status\` = 'pending' AND \`lu_d\`.\`role_code\` = 'LEAD_ASSESSOR' AND \`lu_d\`.\`decision\` = 'escalate' AND \`lu_c\`.\`state\` <> 'withdrawn' AND \`lu_c\`.\`deleted_at\` IS NULL)`;

const MEMBERSHIP_OPEN =
  "`timeline_results`.`entry_round` = 2 AND `timeline_results`.`status` = 'pending' AND `timeline_results`.`ended_at` IS NULL AND ";

const RULE = `(${MEMBERSHIP_OPEN}${ESCALATE_EXISTS})`;

describe('leadUnsentSql (LUE-R-1)', () => {
  it('reads a live escalate decision of the Lead on the Lead row of the membership, still pending', () => {
    expect(pageText()).toContain(ESCALATE_EXISTS);
  });

  it('holds only for an open, pending round-2 membership', () => {
    expect(pageText()).toContain(RULE);
  });

  it('binds nothing of the request', () => {
    // The filter adds the rule a second time and not one parameter.
    expect(pageQuery(true).params).toEqual(pageQuery(false).params);
  });
});

describe('worklist statements (LUE-R-1, LUE-R-2, LUE-R-3)', () => {
  it('the page selects the row flag', () => {
    expect(pageText()).toContain(`${RULE},`);
  });

  it('the counters sum the rule per group as `leadUnsent`', () => {
    const text = store.buildCountQuery(scope).toSQL().sql;
    expect(text).toContain(
      `SUM(CASE WHEN ${RULE} THEN 1 ELSE 0 END) as \`leadUnsent\``,
    );
  });

  it('the `unsentOnly` filter adds the rule to the WHERE; absent or false adds nothing', () => {
    const count = (text: string) => text.split(RULE).length - 1;
    // Once in the select list without the filter, twice with it.
    expect(count(pageText())).toBe(1);
    expect(count(pageText(false))).toBe(1);
    expect(count(pageText(true))).toBe(2);
  });
});
