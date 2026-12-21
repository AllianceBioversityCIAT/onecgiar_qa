// @akili-spec bugfix/round-two-type-change-updated (FR-2, NFR-1, design Backend 4, P-2, P-6, P-7, judgment N-6)
// A round-2 membership whose result type changed holds `changed_fields` =
// `['result_type_key', ...diff]` (T-1). Pins what every round-2 reader does with
// that list, with no production change: the view (`annotateForRound`), the
// service's carried green (`effectiveOf`) and the Lead's pending SQL.
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/mysql2';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  applicableFields,
  shapeCatalog,
  type FieldCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import {
  annotateForRound,
  buildAssessmentView,
  previousValuesOf,
  type RoundViewInput,
} from './assessment-view.js';
import { AssessmentService } from './assessment.service.js';
import {
  leadAcceptedChangedSql,
  leadAcceptedUnchangedPendingSql,
} from './lead-pending.sql.js';

const catalog: FieldCatalog = shapeCatalog(
  JSON.parse(
    readFileSync(
      new URL(
        '../admin-config/field-config/fixtures/reporting-qa-catalog-2026.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ),
);
const TYPE = 'policy_change';
const LEVEL = 'general.result_level';
const TITLE = 'general.title';
const OUTCOME_ID = 3;

/** What the loader stores on a type change (T-1): the marker, then the sorted diff. */
const CHANGED: readonly string[] = ['result_type_key', LEVEL];

const config = (): ConfigItem[] =>
  applicableFields(catalog, TYPE).map((f) => ({
    resultTypeKey: TYPE,
    fieldKey: f.key,
    visibility: [LEVEL, TITLE].includes(f.key) ? 'assessed' : 'view_only',
    isCore: [LEVEL, TITLE].includes(f.key),
    isAiInput: false,
  }));

const view = () =>
  buildAssessmentView({
    catalog,
    resultType: TYPE,
    config: config(),
    values: { [LEVEL]: 1, [TITLE]: 'T' },
    labels: undefined,
    validated: new Map(),
    comments: [],
  });

const input = (over: Partial<RoundViewInput> = {}): RoundViewInput => ({
  round: 2,
  role: 'LEAD_ASSESSOR',
  changedFields: CHANGED,
  stored: new Map(),
  roundOneGreens: new Set(),
  thread: [],
  userId: 9,
  ownDecisions: new Map(),
  ended: false,
  ...over,
});

const fieldsOf = (v: ReturnType<typeof annotateForRound>) =>
  Object.fromEntries(
    v.sections.flatMap((s) => s.fields.map((f) => [f.key, f] as const)),
  );

/** The earlier snapshot: Result level was Outcome (id 3), labels held for its list. */
const earlier = {
  values: { [LEVEL]: OUTCOME_ID },
  labels: { result_levels: { [String(OUTCOME_ID)]: 'Outcome' } },
};
const previousValues = previousValuesOf(earlier, CHANGED, (key) =>
  catalog.fields.find((f) => f.key === key)?.controlLists ?? [],
);

describe('type-changed membership: the view reader (FR-2)', () => {
  it('Updated and Before/Now: general.result_level reads updated and carries previous 3 (Outcome)', () => {
    const out = fieldsOf(
      annotateForRound(view(), input({ previousValues })),
    );
    expect(out[LEVEL]!.updated).toBe(true);
    expect(out[LEVEL]!.previous).toEqual({
      value: OUTCOME_ID,
      labels: { result_levels: { '3': 'Outcome' } },
      notApplicable: false,
    });
  });

  it('No carried green on a changed field: green and uncommented in round 1, and listed, is not carried', () => {
    const out = fieldsOf(
      annotateForRound(view(), input({ roundOneGreens: new Set([LEVEL]) })),
    );
    expect(out[LEVEL]).toMatchObject({
      effectiveValidated: false,
      carried: false,
    });
  });

  it('BUT a field green and uncommented in round 1 and NOT listed is still carried green', () => {
    const out = fieldsOf(
      annotateForRound(
        view(),
        input({ roundOneGreens: new Set([LEVEL, TITLE]) }),
      ),
    );
    expect(out[TITLE]).toMatchObject({
      updated: false,
      effectiveValidated: true,
      carried: true,
    });
  });
});

describe('type-changed membership: the service carried green (effectiveOf)', () => {
  // `effectiveOf` is private and reads `this` nowhere: call it with a stub store.
  const effectiveOf = (AssessmentService.prototype as unknown as {
    effectiveOf: (
      store: unknown,
      membership: unknown,
    ) => Promise<(key: string, stored: boolean | undefined) => boolean>;
  }).effectiveOf;
  const store = {
    findValidations: async () => [
      { fieldKey: LEVEL, validated: true },
      { fieldKey: TITLE, validated: true },
    ],
    findLiveCommentedFieldKeys: async () => [],
  };
  const membership = {
    round: 2,
    previousAssessmentId: 5,
    changedFields: CHANGED,
  };

  it('a listed round-1 green is not carried; an unlisted one is', async () => {
    const current = await effectiveOf.call(null, store, membership);
    expect(current(LEVEL, undefined)).toBe(false);
    expect(current(TITLE, undefined)).toBe(true);
  });
});

describe('type-changed membership: the Lead pending SQL (N-6)', () => {
  const ctx = {
    stepState: 'in_progress' as const,
    leadStep: sql.raw('3'),
    leadRowStatus: sql.raw('NULL'),
  };
  const text = (fragment: ReturnType<typeof leadAcceptedChangedSql>) =>
    (drizzle.mock() as unknown as DrizzleDB)
      .select({ x: sql`${fragment}` })
      .from(timelineResults)
      .toSQL().sql;

  it('reads a field key as changed when it is in the membership changed_fields list', () => {
    const changedText = text(leadAcceptedChangedSql(ctx));
    expect(changedText).toContain(
      'COALESCE(JSON_CONTAINS(`timeline_results`.`changed_fields`, JSON_QUOTE(`assessment_comments`.`field_key`)), 0) = 1',
    );
    const unchangedText = text(leadAcceptedUnchangedPendingSql(ctx));
    expect(unchangedText).toContain(
      'COALESCE(JSON_CONTAINS(`timeline_results`.`changed_fields`, JSON_QUOTE(`assessment_comments`.`field_key`)), 0) = 0',
    );
  });

  it('N-6: both counts are gated on entry_round = 2, so a round-1 row counts 0 whatever its previous', () => {
    for (const fragment of [
      leadAcceptedChangedSql(ctx),
      leadAcceptedUnchangedPendingSql(ctx),
    ]) {
      expect(text(fragment)).toMatch(
        /CASE WHEN \(?`timeline_results`\.`entry_round` = 2 AND /,
      );
    }
  });
});
