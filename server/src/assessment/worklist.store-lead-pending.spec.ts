// @akili-spec changes/lead-round-two-worklist-counts (LWC-R-1, LWC-R-2, LWC-NFR-1, LWC-NFR-2, design 2, 5, 7, DD-1..DD-8, DD-11, DD-12)
import { drizzle } from 'drizzle-orm/mysql2';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import {
  DrizzleWorklistStore,
  leadRowStatusSql,
  type WorklistPageCriteria,
  type WorklistScope,
} from './worklist.store.js';

// The page statement gains three per-row columns and the counters statement three
// summed columns that count the Lead's pending comments (design 2). No database
// answers here (the org forbids one): the rule is pinned as SQL text read through
// `toSQL()`, one `it` per condition of the design's counting rule, each anchored on
// the new `lp_*` aliases or on the new column names, never on a token the
// statements already held. Each pin reads ONE column's expression, cut out of the
// select list, so a clause of another column cannot satisfy it.

const store = new DrizzleWorklistStore(drizzle.mock() as unknown as DrizzleDB);

type LeadStepState = WorklistScope['leadStepState'];

const access = {
  reviewerRows: [],
  admin: true,
  disabledRoles: [],
} as WorklistScope['access'];

function scope(leadStepState: LeadStepState): WorklistScope {
  return {
    timelineId: 7,
    userId: 10,
    access,
    assessmentStepPosition: 1,
    roundTwoStepPositions: [3, 4, 5],
    clarificationWindowOpen: false,
    hideAutoValidated: false,
    ...(leadStepState === undefined ? {} : { leadStepState }),
  };
}

function pageText(leadStepState: LeadStepState): string {
  const criteria = {
    ...scope(leadStepState),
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
  } as unknown as WorklistPageCriteria;
  return store.buildPageQuery(criteria).toSQL().sql;
}

function countText(leadStepState: LeadStepState): string {
  return store.buildCountQuery(scope(leadStepState)).toSQL().sql;
}

const ROUND_TWO = 'CASE WHEN `timeline_results`.`entry_round` = 2';

// Whole fragments of the design's rule, written out once as expected text (the
// spec, not the builders, is their source): a pin on these breaks when the
// fragment is reordered, negated or re-keyed, which a "the token appears" check
// cannot see.
const LEAD_STEP =
  "(SELECT `lead_step`.`position` FROM `timeline_steps` `lead_step` WHERE `lead_step`.`timeline_id` = `timeline_results`.`timeline_id` AND `lead_step`.`audience` = 'lead_assessors')";
/** The status of the membership's own Lead row (DD-8). */
const LEAD_ROW_STATUS = `(SELECT \`lead_row\`.\`status\` FROM \`result_assessments\` \`lead_row\` WHERE \`lead_row\`.\`timeline_result_id\` = \`timeline_results\`.\`id\` AND \`lead_row\`.\`step_position\` = ${LEAD_STEP})`;
/** The Lead review finished: its row exists and is not pending (S-1, Q-6). */
const LEAD_FINISHED = `(${LEAD_ROW_STATUS} IS NOT NULL AND ${LEAD_ROW_STATUS} <> 'pending')`;
/** The Lead approved the comment's field in the Lead assessment (Q-1, P-6). */
const FIELD_APPROVED = `EXISTS (SELECT 1 FROM \`assessment_field_validations\` \`lp_val\` INNER JOIN \`result_assessments\` \`lp_vrow\` ON \`lp_vrow\`.\`id\` = \`lp_val\`.\`assessment_id\` WHERE \`lp_vrow\`.\`timeline_result_id\` = \`timeline_results\`.\`id\` AND \`lp_vrow\`.\`step_position\` = ${LEAD_STEP} AND \`lp_val\`.\`field_key\` = \`assessment_comments\`.\`field_key\` AND \`lp_val\`.\`validated\` = 1)`;
/** The field-config version the review page reads: the Lead row's pinned number, else the cycle's latest (P-4). */
const FIELD_CONFIG_ROUTE = `\`lp_fcv\`.\`number\` = COALESCE((SELECT \`lp_vlead\`.\`field_config_version\` FROM \`result_assessments\` \`lp_vlead\` WHERE \`lp_vlead\`.\`timeline_result_id\` = \`timeline_results\`.\`id\` AND \`lp_vlead\`.\`step_position\` = ${LEAD_STEP}), (SELECT MAX(\`lp_fcv_max\`.\`number\`) FROM \`field_config_versions\` \`lp_fcv_max\` WHERE \`lp_fcv_max\`.\`cycle_id\` = \`timeline_results\`.\`cycle_id\`))`;

/** How many times `part` occurs in `text`. */
const occurrences = (text: string, part: string) => text.split(part).length - 1;

/** The expression of the select column `alias`, from its own `CASE WHEN <entry_round = 2>` to its `as` clause. */
function column(text: string, alias: string): string {
  const end = text.indexOf(`as \`${alias}\``);
  expect(end, `column ${alias} is selected`).toBeGreaterThan(-1);
  const start = text.lastIndexOf(ROUND_TWO, end);
  expect(start, `column ${alias} starts at the round-2 gate`).toBeGreaterThan(
    -1,
  );
  return text.slice(start, end).trimEnd();
}

const PAGE_COLUMNS = [
  'leadDisagreed',
  'leadAcceptedUnchanged',
  'leadAcceptedChanged',
] as const;
const COUNT_COLUMNS = [
  'leadDisagreedPending',
  'leadAcceptedUnchangedPending',
  'leadDecided',
] as const;

// The step state is an optional rest argument: an explicit `undefined` (no literal in the scope) must stay distinct from "not given" (in_progress).
const pageColumn = (
  alias: (typeof PAGE_COLUMNS)[number],
  ...state: [LeadStepState?]
) => column(pageText(state.length === 0 ? 'in_progress' : state[0]), alias);
const countColumn = (
  alias: (typeof COUNT_COLUMNS)[number],
  ...state: [LeadStepState?]
) => column(countText(state.length === 0 ? 'in_progress' : state[0]), alias);

describe('lead pending kinds: the thread (design 2, DD-2)', () => {
  it('reads the comments of the previous membership assessment, joined on previous_membership_id, with no step or timeline filter (page and counters)', () => {
    for (const col of [
      ...PAGE_COLUMNS.map((a) => pageColumn(a)),
      ...COUNT_COLUMNS.map((a) => countColumn(a)),
    ]) {
      expect(col).toContain(
        '`lp_prev`.`timeline_result_id` = `timeline_results`.`previous_membership_id`',
      );
      expect(col).toMatch(
        /`assessment_comments`\.`assessment_id` in \(select `lp_prev`\.`id`/i,
      );
      expect(col).not.toMatch(/`lp_prev`\.`(timeline_id|step_position)`/);
    }
  });

  it('leaves out withdrawn and deleted comments', () => {
    for (const col of [
      ...PAGE_COLUMNS.map((a) => pageColumn(a)),
      ...COUNT_COLUMNS.map((a) => countColumn(a)),
    ]) {
      expect(col).toContain('`assessment_comments`.`withdrawn_at` IS NULL');
      expect(col).toContain('`assessment_comments`.`deleted_at` IS NULL');
    }
  });

  it('gates every column on round 2: other rows read 0 (per comment: a COUNT, not a field count)', () => {
    for (const col of [
      ...PAGE_COLUMNS.map((a) => pageColumn(a)),
      ...COUNT_COLUMNS.map((a) => countColumn(a)),
    ]) {
      expect(col.startsWith(ROUND_TWO)).toBe(true);
      expect(col).toContain('THEN (SELECT COUNT(*) FROM `assessment_comments`');
      expect(col).toMatch(/ELSE 0 END\)?$/);
    }
  });
});

describe('lead pending kinds: program state and field facts (DD-3, DD-4, DD-5)', () => {
  it('classifies a comment by the program state (programStateSql), never the stored state, in both pending kinds and accepted changed', () => {
    for (const col of [
      pageColumn('leadDisagreed'),
      pageColumn('leadAcceptedUnchanged'),
      pageColumn('leadAcceptedChanged'),
    ]) {
      expect(col).toContain('`sp_comment_responses`.`kind`');
      expect(col).not.toMatch(/`assessment_comments`\.`state` IN \('/);
    }
  });

  it('disagreed counts the states disagreed, open and clarification_requested', () => {
    const col = pageColumn('leadDisagreed');
    expect(col).toContain(
      "IN ('disagreed', 'open', 'clarification_requested')",
    );
  });

  it('accepted kinds count the states accepted and accepted_with_comment', () => {
    for (const alias of [
      'leadAcceptedUnchanged',
      'leadAcceptedChanged',
    ] as const) {
      expect(pageColumn(alias)).toContain(
        "IN ('accepted', 'accepted_with_comment')",
      );
    }
  });

  it('reads assessed items of the row result type and field, in the membership cycle', () => {
    const col = pageColumn('leadDisagreed');
    expect(col).toContain("`lp_item`.`visibility` = 'assessed'");
    expect(col).toContain(
      '`lp_item`.`field_key` = `assessment_comments`.`field_key`',
    );
    expect(col).toContain(
      '`lp_item`.`result_type_key` = `timeline_results`.`result_type_key`',
    );
    expect(col).toContain(
      '`lp_fcv`.`cycle_id` = `timeline_results`.`cycle_id`',
    );
  });

  it('routes the field-config version as COALESCE(the Lead row pinned number, the cycle latest), the pinned one read from this membership own Lead row', () => {
    // Order matters (P-4, § 2.1 row 26): swapping the arguments makes every row read the latest version; matching the
    // pinned row on the previous membership reads another assessment's pin. Both break the whole composition below.
    for (const col of [
      ...PAGE_COLUMNS.map((a) => pageColumn(a)),
      ...COUNT_COLUMNS.map((a) => countColumn(a)),
    ]) {
      expect(col).toContain(FIELD_CONFIG_ROUTE);
      expect(col).not.toContain(
        '`lp_vlead`.`timeline_result_id` = `timeline_results`.`previous_membership_id`',
      );
    }
  });

  it('disagreed: actionable = assessed AND (core OR the previous membership ended not_finished)', () => {
    const col = pageColumn('leadDisagreed');
    expect(col).toContain(
      "(`lp_item`.`is_core` = 1 OR EXISTS (SELECT 1 FROM `timeline_results` `lp_pm` WHERE `lp_pm`.`id` = `timeline_results`.`previous_membership_id` AND `lp_pm`.`end_reason` = 'not_finished'))",
    );
  });

  it('accepted kinds are core-only: no not_finished widening', () => {
    for (const alias of [
      'leadAcceptedUnchanged',
      'leadAcceptedChanged',
    ] as const) {
      const col = pageColumn(alias);
      expect(col).toContain('`lp_item`.`is_core` = 1');
      expect(col).not.toContain('not_finished');
      expect(col).not.toContain('`lp_pm`');
    }
  });

  it('accepted unchanged: key NOT in changed_fields, NULL changed_fields reads unchanged', () => {
    const col = pageColumn('leadAcceptedUnchanged');
    expect(col).toContain(
      'COALESCE(JSON_CONTAINS(`timeline_results`.`changed_fields`, JSON_QUOTE(`assessment_comments`.`field_key`)), 0) = 0',
    );
    expect(pageColumn('leadDisagreed')).not.toContain('JSON_CONTAINS');
  });

  it('accepted changed: key IN changed_fields', () => {
    const col = pageColumn('leadAcceptedChanged');
    expect(col).toContain(
      'COALESCE(JSON_CONTAINS(`timeline_results`.`changed_fields`, JSON_QUOTE(`assessment_comments`.`field_key`)), 0) = 1',
    );
  });
});

describe('lead pending kinds: decisions and approvals (DD-7, P-2, P-6)', () => {
  it('a Lead decision is a comment_decisions row with role_code LEAD_ASSESSOR; the pending kinds exclude it', () => {
    for (const alias of PAGE_COLUMNS) {
      const col = pageColumn(alias);
      expect(col).toContain(
        "`lp_dec`.`comment_id` = `assessment_comments`.`id` AND `lp_dec`.`role_code` = 'LEAD_ASSESSOR'",
      );
      expect(col).toContain(
        'NOT EXISTS (SELECT 1 FROM `comment_decisions` `lp_dec`',
      );
    }
  });

  it('the Lead field validation (validated = 1) resolves only accepted unchanged', () => {
    const unchanged = pageColumn('leadAcceptedUnchanged');
    expect(unchanged).toContain('`lp_val`.`validated` = 1');
    expect(unchanged).toContain(
      '`lp_val`.`field_key` = `assessment_comments`.`field_key`',
    );
    expect(pageColumn('leadDisagreed')).not.toContain('`lp_val`');
    expect(pageColumn('leadAcceptedChanged')).not.toContain('`lp_val`');
    expect(countColumn('leadDecided')).toContain('`lp_val`.`validated` = 1');
  });

  it('accepted unchanged pending leaves out an approved field: the approval is negated, on the Lead own row and the comment field (Q-1)', () => {
    for (const col of [
      pageColumn('leadAcceptedUnchanged'),
      countColumn('leadAcceptedUnchangedPending'),
    ]) {
      expect(col).toContain(`AND NOT ${FIELD_APPROVED}`);
      expect(occurrences(col, FIELD_APPROVED)).toBe(1);
    }
  });

  it('the approval counts a comment as decided, not negated (Q-1)', () => {
    const col = countColumn('leadDecided');
    expect(col).toContain(`OR ${FIELD_APPROVED}`);
    expect(col).not.toContain(`NOT ${FIELD_APPROVED}`);
  });
});

describe('lead pending kinds: decisions possible (DD-6, DD-11)', () => {
  it('in_progress: membership pending, Lead row absent or pending, no step-date test, no ended_at', () => {
    for (const alias of PAGE_COLUMNS) {
      const col = pageColumn(alias, 'in_progress');
      expect(col).toContain("`timeline_results`.`status` = 'pending'");
      expect(col).toMatch(
        /\(select `lead_row`\.`status` from `result_assessments` `lead_row`[^]*?\) IS NULL OR \(select `lead_row`\.`status`[^]*?\) = 'pending'\)/i,
      );
      expect(col).not.toContain('moved_early_at');
      expect(col).not.toContain('ended_at');
      expect(col).not.toContain('1 = 0');
    }
  });

  it('upcoming: possible only when the membership was moved early', () => {
    for (const alias of PAGE_COLUMNS) {
      const col = pageColumn(alias, 'upcoming');
      expect(col).toContain('`timeline_results`.`moved_early_at` IS NOT NULL');
      expect(col).not.toContain('ended_at');
      expect(col).not.toContain('1 = 0');
    }
  });

  it('closed and a timeline with no Lead step (null) read "not possible"; an absent literal reads null', () => {
    for (const state of ['closed', null, undefined] as const) {
      for (const alias of PAGE_COLUMNS) {
        const col = pageColumn(alias, state);
        expect(col).toContain('1 = 0');
        expect(col).not.toContain('moved_early_at');
      }
    }
  });

  it('counters: decided has no possible test (a decided comment stays decided)', () => {
    const decided = countColumn('leadDecided', 'closed');
    expect(decided).not.toContain('1 = 0');
    expect(decided).not.toContain("`timeline_results`.`status` = 'pending'");
    expect(decided).toContain("<> 'pending'");
    expect(decided).toContain('`lp_dec`');
  });

  it('a Lead-finished row counts its in-scope comments as decided (and so in the service total), in both kinds; the pending kinds never read it (S-1, Q-6, RA-1)', () => {
    // Each of the two in-scope kinds (disagreed, accepted unchanged) carries the finished test once.
    for (const state of ['in_progress', 'closed'] as const) {
      expect(
        occurrences(countColumn('leadDecided', state), LEAD_FINISHED),
        `leadDecided, ${state}`,
      ).toBe(2);
    }
    // A pending count is "decisions possible": the Lead row absent or pending, never the finished test.
    for (const col of [
      countColumn('leadDisagreedPending'),
      countColumn('leadAcceptedUnchangedPending'),
      pageColumn('leadDisagreed'),
      pageColumn('leadAcceptedUnchanged'),
      pageColumn('leadAcceptedChanged'),
    ]) {
      expect(col).not.toContain("<> 'pending'");
    }
  });
});

describe('lead pending kinds: the Lead row is reached by audience (DD-8)', () => {
  it('reads the Lead row through the timeline lead_assessors step, never the caller current-step join', () => {
    for (const col of [
      pageColumn('leadDisagreed'),
      pageColumn('leadAcceptedUnchanged'),
      countColumn('leadDecided'),
    ]) {
      expect(col).toContain("`lead_step`.`audience` = 'lead_assessors'");
      expect(col).toContain('`lead_row`.`timeline_result_id`');
      expect(col).not.toContain('`result_assessments`.`status`');
      expect(col).not.toContain('`result_assessments`.`id`');
    }
  });

  it('exports leadRowStatusSql (additive) with its text unchanged', () => {
    const { sql: text } = (drizzle.mock() as unknown as DrizzleDB)
      .select({ x: sql`${leadRowStatusSql()}` })
      .from(timelineResults)
      .toSQL();
    expect(text).toContain('`lead_row`.`status`');
    expect(text).toContain("`audience` = 'lead_assessors'");
  });
});

describe('lead pending counters statement (LWC-R-2, LWC-NFR-1)', () => {
  it('selects the three summed columns, each as SUM over the per-row expression', () => {
    const text = countText('in_progress');
    for (const alias of COUNT_COLUMNS) {
      expect(text).toMatch(new RegExp(`SUM\\(CASE WHEN [^]*?as \`${alias}\``));
    }
  });

  it('keeps the group-by exactly as it was: aggregates, not group columns', () => {
    expect(countText('in_progress')).toMatch(
      /group by status_key, `result_assessments`.`status`$/,
    );
  });

  it('adds no statement: the page and counters builders are one query each', () => {
    expect(pageText('in_progress').match(/^select /i)).not.toBeNull();
    expect(countText('in_progress').match(/^select /i)).not.toBeNull();
    // the thread subqueries sit inside the one statement, never a second top-level one
    expect(pageText('in_progress').split(';')).toHaveLength(1);
    expect(countText('in_progress').split(';')).toHaveLength(1);
  });
});

describe('lead pending mapping (LWC-R-1, LWC-R-2)', () => {
  it('maps the string counts MySQL returns for the three page columns into numbers', async () => {
    const mapped = new DrizzleWorklistStore(
      drizzle.mock() as unknown as DrizzleDB,
    );
    vi.spyOn(mapped, 'buildPageQuery').mockReturnValue([
      {
        membershipId: 1,
        resultCode: 1,
        round: 2,
        endedAt: null,
        updated: 0,
        leadEscalated: 0,
        tpbEscalated: 0,
        movedEarly: 0,
        comments: 0,
        answeredBySp: 0,
        assessmentId: null,
        finisherId: null,
        leadDisagreed: '2',
        leadAcceptedUnchanged: '1',
        leadAcceptedChanged: '3',
      },
    ] as unknown as ReturnType<DrizzleWorklistStore['buildPageQuery']>);
    const [record] = await mapped.findPage({
      ...scope('in_progress'),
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
    } as unknown as WorklistPageCriteria);
    expect(record).toMatchObject({
      leadDisagreed: 2,
      leadAcceptedUnchanged: 1,
      leadAcceptedChanged: 3,
    });
    expect(typeof record!.leadDisagreed).toBe('number');
  });
});

// LWC-R-3, LWC-R-4, DD-12: the filter and the sort read the same builders as the
// columns, repeated (a select alias cannot be read in WHERE).
describe('lead pending filter and sort (LWC-R-3, LWC-R-4, DD-12)', () => {
  type Kind = 'disagreed' | 'accepted_unchanged' | 'none';
  const pageWith = (
    kinds: Kind[],
    sort: { key: string; dir: 'asc' | 'desc' } = { key: 'code', dir: 'asc' },
    after: {
      value: number;
      resultCode: number;
      membershipId: number;
    } | null = null,
  ) =>
    store
      .buildPageQuery({
        ...scope('in_progress'),
        filters: {
          statuses: [],
          programIds: [],
          resultTypeKeys: [],
          kpTypeKeys: [],
          meliaOnly: false,
          origins: [],
          assessorIds: [],
          leadPending: kinds,
          q: null,
        },
        sort: { ...sort, programOrder: [], resultTypeOrder: [] },
        after,
        take: 26,
      } as unknown as WorklistPageCriteria)
      .toSQL().sql;
  const whereOf = (text: string) => text.slice(text.indexOf(' where '));
  const disagreed = () => pageColumn('leadDisagreed');
  const unchanged = () => pageColumn('leadAcceptedUnchanged');
  const SUM = () => `(${disagreed()} + ${unchanged()})`;
  const NONE = () =>
    `(\`timeline_results\`.\`entry_round\` = 2 AND ${SUM()} = 0)`;

  it('no kind: no predicate on the pending counts', () => {
    const where = whereOf(pageWith([]));
    expect(where).not.toContain(`${disagreed()} > 0`);
    expect(where).not.toContain(NONE());
  });

  it('disagreed: that count above 0; accepted_unchanged: that count above 0', () => {
    expect(whereOf(pageWith(['disagreed']))).toContain(`${disagreed()} > 0`);
    expect(whereOf(pageWith(['accepted_unchanged']))).toContain(
      `${unchanged()} > 0`,
    );
    expect(whereOf(pageWith(['disagreed']))).not.toContain(
      `${unchanged()} > 0`,
    );
  });

  it('none: a ROUND-2 row (entry_round = 2) whose two pending counts add to 0', () => {
    expect(whereOf(pageWith(['none']))).toContain(NONE());
  });

  it('several kinds are one OR group', () => {
    const where = whereOf(
      pageWith(['disagreed', 'accepted_unchanged', 'none']),
    );
    expect(where).toContain(
      `(${disagreed()} > 0 or ${unchanged()} > 0 or ${NONE()})`,
    );
  });

  it('sort leadPending: orders by the sum of the two pending counts', () => {
    const text = pageWith([], { key: 'leadPending', dir: 'desc' });
    expect(text).toContain(`order by ${SUM()} desc`);
  });

  it('the keyset predicate repeats the sum expression', () => {
    const text = pageWith(
      [],
      { key: 'leadPending', dir: 'asc' },
      {
        value: 3,
        resultCode: 5,
        membershipId: 9,
      },
    );
    expect(whereOf(text)).toContain(`${SUM()} > ?`);
  });
});
