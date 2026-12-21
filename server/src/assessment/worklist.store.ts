// @akili-spec assessment/step-1-assessment
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  like,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type {
  TimelineStepState,
  TimelineViewStep,
} from '../admin-config/timelines/timeline-view.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { assessmentComments } from '../database/drizzle/schema/assessment-comments.js';
import { assessmentReviewers } from '../database/drizzle/schema/assessment-reviewers.js';
import { cycles } from '../database/drizzle/schema/cycles.js';
import {
  resultAssessments,
  type ResultAssessmentStatus,
} from '../database/drizzle/schema/result-assessments.js';
import { roles } from '../database/drizzle/schema/roles.js';
import { timelineSteps } from '../database/drizzle/schema/timeline-steps.js';
import { timelineUsers } from '../database/drizzle/schema/timeline-users.js';
import {
  timelineResults,
  type TimelineResultEndReason,
  type TimelineResultStatus,
} from '../database/drizzle/schema/timeline-results.js';
import {
  timelines,
  type TimelineKind,
} from '../database/drizzle/schema/timelines.js';
import { users } from '../database/drizzle/schema/users.js';
import { statusSqlCase, type QaStatus } from './qa-status.js';
import {
  leadAcceptedChangedSql,
  leadAcceptedUnchangedPendingSql,
  leadDecidedSql,
  leadDisagreedPendingSql,
  leadPendingSumSql,
  type LeadPendingContext,
} from './lead-pending.sql.js';
import { programStateSql } from './program-side-state.sql.js';
import { RoleCode } from '../users/permissions.js';
import type { CurrentStepPositions } from './role-steps.js';
import type { ReviewerRow, WorklistAccess } from './scope.js';
import { ANSWERED_STATES } from './sp-view/sp-view.store.js';

// Port of the worklist reads (design 7.3, FR-1, FR-3..FR-7, FR-19, NFR-1). Three
// methods, one statement each, whatever the page or the size.

export const WORKLIST_STORE = Symbol('WORKLIST_STORE');

export const WORKLIST_SORT_KEYS = [
  'code',
  'title',
  'program',
  'resultType',
  'comments',
  'answered',
  'assessedBy',
  'status',
  'leadPending',
] as const;
export type WorklistSortKey = (typeof WORKLIST_SORT_KEYS)[number];
export type SortDirection = 'asc' | 'desc';

/**
 * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-3, DD-12): the values
 * of the `leadPending` filter. `none` = a round-2 row with nothing left to decide.
 */
export const LEAD_PENDING_FILTERS = [
  'disagreed',
  'accepted_unchanged',
  'none',
] as const;
export type LeadPendingFilter = (typeof LEAD_PENDING_FILTERS)[number];

/** Sorts whose value is a number (a count, a code or a rank in the catalog's label order). */
export const NUMERIC_SORT_KEYS: readonly WorklistSortKey[] = [
  'code',
  'program',
  'resultType',
  'comments',
  'answered',
  'leadPending',
];

export interface WorklistStep extends TimelineViewStep {
  name: string;
}

/** A timeline of the active cycle with the caller's own active role rows on it. */
export interface WorklistTimeline {
  id: number;
  cycleId: number;
  name: string;
  kind: TimelineKind;
  /** Steps ordered by position. */
  steps: WorklistStep[];
  /** Role codes of the caller's ACTIVE `timeline_users` rows of this timeline. */
  roleCodes: string[];
  /**
   * changes/move-ahead-early (DD-6, design 7.4): the timeline holds at least one
   * membership with `moved_early_at` set. Read in the timelines statement
   * itself (no new statement); absent reads `false`.
   */
  movedEarly?: boolean;
  /**
   * changes/round-two-sync-guard (DD-3, design 5): the timeline holds at least
   * one round-2 membership of any state, whatever the caller scope. Read in the
   * timelines statement itself (no new statement); absent reads `false`.
   */
  roundTwoHasResults?: boolean;
}

/** What every worklist statement is scoped by (FR-1, FR-4, FR-19). */
export interface WorklistScope {
  timelineId: number;
  userId: number;
  access: WorklistAccess;
  /** Position of the `assessors` step: the assessment that feeds the status of a round-1 membership; `null` when the timeline has none. */
  assessmentStepPosition: number | null;
  /** Positions of the round-2 steps in order: a round-2 membership reads the latest assessment among them, else the first (DD-3). */
  roundTwoStepPositions: readonly number[];
  /** FR-19: step 2 is open, so a clarification the user wrote keeps an ended membership listed. */
  clarificationWindowOpen: boolean;
  /**
   * @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): step 2 is
   * `upcoming` or in progress, so the clarification window is open for the rows
   * stamped `moved_to_step_two_at` (per row, in SQL). Absent = false = today's
   * rule (only `clarificationWindowOpen` lifts).
   */
  clarificationWindowEarly?: boolean;
  /** FR-4 (amended by F-010): true when a status filter is set and does not name Auto-validated; the counters always pass false. */
  hideAutoValidated: boolean;
  /** P2-3917 (DD-P5): the timeline's `ppu` step is closed (Unresolved); judged in TS once per request. Absent = false. */
  ppuStepClosed?: boolean;
  /** F-034: the timeline's `programs` step has started (Assessed until then); judged in TS once per request. Absent = no Assessed row matches. */
  programsStepStarted?: boolean;
  /**
   * @akili-spec changes/lead-round-two-worklist-counts (DD-11): the timeline's
   * `lead_assessors` step state for this request, judged in TS once
   * (`audienceStepState`). Rendered into the Lead pending SQL as text, never bound.
   * `null` = no Lead step; absent reads like `null`: decisions not possible.
   */
  leadStepState?: TimelineStepState | null;
}

export interface WorklistFilters {
  statuses: readonly QaStatus[];
  programIds: readonly number[];
  resultTypeKeys: readonly string[];
  /** changes/worklist-kp-type-melia (KPM-R-4): KP type keys; empty = no filter. A row without a key (non-KP, unknown type) never matches. */
  kpTypeKeys: readonly string[];
  /** changes/worklist-kp-type-melia (KPM-R-5): only KP rows whose MELIA flag is true. */
  meliaOnly: boolean;
  /** changes/result-origin-new-updated (DD-2, DD-3): `new` = `is_replicated` 0, `updated` = 1; empty = no predicate. Required so a missed caller fails the build. */
  origins: readonly ('new' | 'updated')[];
  /**
   * @akili-spec changes/worklist-assessor-filter (WAF-R-1, DD-1): user ids; a row
   * matches when its `assessedBy` holds one of them. Deduplicated; empty = no
   * predicate. Required so a missed caller fails the build.
   */
  assessorIds: readonly number[];
  /**
   * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-3): OR of the chosen
   * kinds, AND with every other filter; empty = no predicate. Required so a missed
   * caller fails the build.
   */
  leadPending: readonly LeadPendingFilter[];
  /** @akili-spec changes/lead-unsent-escalation-warning (LUE-R-3): only rows `leadUnsentSql` matches. Absent = no predicate. */
  unsentOnly?: boolean;
  /** Trimmed, never empty: result code prefix or title substring. */
  q: string | null;
}

export interface WorklistPageCriteria extends WorklistScope {
  filters: WorklistFilters;
  sort: {
    key: WorklistSortKey;
    dir: SortDirection;
    /** Program ids in name order: the rank behind `ORDER BY FIELD(...)` (an id outside it ranks 0). */
    programOrder: readonly number[];
    /** Result type keys in label order. */
    resultTypeOrder: readonly string[];
  };
  /**
   * Keyset: strictly after this (sort value, result code, membership id) in the
   * page order. The id breaks the tie of one result code held in two rounds.
   */
  after: {
    value: string | number;
    resultCode: number;
    membershipId: number;
  } | null;
  take: number;
}

/** One reviewer of a worklist row: a user, by nickname, with the Admin mark when they acted as a QA Admin. */
export interface WorklistReviewer {
  userId: number;
  nickname: string | null;
  asAdmin: boolean;
}

/** @akili-spec changes/worklist-assessor-filter (WAF-R-2): one user who appears in `assessedBy` of a row in scope. */
export interface WorklistAssessor {
  id: number;
  nickname: string | null;
}

/** One membership as the list shows it. `updated` is a boolean on purpose: the changed keys never leave the store (DD-11). */
export interface WorklistRecord {
  membershipId: number;
  resultCode: number;
  title: string | null;
  updated: boolean;
  programId: number;
  resultTypeKey: string;
  round: number;
  membershipStatus: TimelineResultStatus;
  ended: boolean;
  endReason: TimelineResultEndReason | null;
  /** P2-3916 (DD-T2): the Lead's step-3 assessment ended `escalated` (a TPB row covers the membership). */
  leadEscalated: boolean;
  /** P2-3917 (DD-P4): the TPB's step-4 assessment ended `escalated` (a PPU row covers the membership). */
  tpbEscalated: boolean;
  /** changes/lead-not-implemented-highlight (LNI-R-3): no step-4 row and a step-5 row (the PPU row covers, the TPB row does not). */
  ppuStraight: boolean;
  /** changes/move-ahead-early (DD-6): the membership's `moved_early_at` is set; absent reads `false`. */
  movedEarly?: boolean;
  /** changes/worklist-kp-type-melia (KPM-R-3): the stored KP facts; absent reads `null` (non-KP, or not stored). */
  kpType?: string | null;
  kpTypeKey?: string | null;
  kpIsMelia?: boolean | null;
  kpGroup?: string | null;
  /** changes/result-origin-new-updated (DD-2): `timeline_results.is_replicated`; absent or `null` = unknown. */
  isReplicated?: boolean | null;
  /** Non-withdrawn comments of the assessment. */
  comments: number;
  /** P2-3911: non-withdrawn comments in `accepted`, `accepted_with_comment` or `disagreed`. */
  answeredBySp: number;
  /**
   * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-1, DD-1): the
   * Lead's comments of a round-2 row by kind (0 on any other row); absent = 0.
   */
  leadDisagreed?: number;
  leadAcceptedUnchanged?: number;
  leadAcceptedChanged?: number;
  /** @akili-spec changes/lead-unsent-escalation-warning (LUE-R-2): `leadUnsentSql` holds; absent = false. */
  leadUnsent?: boolean;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-5, design 7.10): who is
   * "Assessed by". Round 1: the reviewers of the step-1 assessment in order of
   * first action. Round 2: the finisher of the current assessment, as before.
   */
  assessedBy: WorklistReviewer[];
  status: QaStatus | null;
  /** The value the sort ordered by; the cursor carries the last one. */
  sortValue: string | number;
}

/**
 * changes/worklist-kp-type-melia (KPM-R-6, design 7.4): one raw group of the
 * KP types in scope: a key with one stored spelling of its label and how many
 * listed memberships carry that exact spelling (case-exact). The service picks
 * the label (most frequent, then code order) and sorts.
 */
export interface WorklistKpTypeCount {
  typeKey: string;
  type: string;
  count: number;
}

export interface WorklistStatusCount {
  status: QaStatus | null;
  /**
   * The status of the assessment the count read (`null` = no row): it tells a
   * round-1 sign-off `assessed` (assessment still `pending`) from the F-034
   * `assessed` (ended `returned`), design 7.6.
   */
  assessmentStatus?: ResultAssessmentStatus | null;
  count: number;
  /**
   * @akili-spec changes/lead-round-two-counts (DD-1, design 7): of the group's
   * memberships, those whose Lead row ended `quality_assessed` / `escalated`,
   * and those still waiting for the Lead (round 2, open, pending, no finished
   * Lead row). Absent = 0.
   */
  leadValidated?: number;
  leadEscalated?: number;
  leadNotYet?: number;
  /** @akili-spec changes/lead-unsent-escalation-warning (LUE-R-1): memberships `leadUnsentSql` matches. Absent = 0. */
  leadUnsent?: number;
  /**
   * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-2, DD-1): the
   * Lead's comment counts summed over the group's round-2 memberships. The
   * service adds `total` (disagreed + accepted unchanged + decided, design 7).
   * Absent = 0.
   */
  leadDisagreedPending?: number;
  leadAcceptedUnchangedPending?: number;
  leadDecided?: number;
}

export interface WorklistStore {
  /**
   * One statement: the active cycle's timelines with their steps and the
   * caller's active role codes on each (`timelineId` narrows it to one).
   */
  findTimelines(
    userId: number,
    timelineId?: number,
  ): Promise<WorklistTimeline[]>;
  /** One statement: the page (`take` rows) with filters, order and keyset applied. */
  findPage(criteria: WorklistPageCriteria): Promise<WorklistRecord[]>;
  /** One statement: memberships of the scope grouped by QA status, filters ignored. */
  countByStatus(scope: WorklistScope): Promise<WorklistStatusCount[]>;
  /**
   * changes/worklist-kp-type-melia (KPM-R-6): one statement: the KP types of the
   * memberships the scope lists (filters ignored), grouped by key and stored
   * label. Rows without a type key are never grouped.
   */
  kpTypes(scope: WorklistScope): Promise<WorklistKpTypeCount[]>;
  /**
   * @akili-spec changes/worklist-assessor-filter (WAF-R-2): the users in
   * `assessedBy` of the rows of the scope, once each, in no particular order.
   * Two statements (round-1 reviewers, round-2 finishers).
   */
  findAssessors(scope: WorklistScope): Promise<WorklistAssessor[]>;
}

// ---- Drizzle adapter -------------------------------------------------------

type WorklistDb = Pick<DrizzleDB, 'select' | 'selectDistinct'>;

const t = timelineResults;
const a = resultAssessments;
/** @akili-spec escalation/round-2-live-result-list (LRL-R-1): a later membership of the same result, inside the `NOT EXISTS`. */
const later = alias(timelineResults, 'later');
/** The membership table or its `later` alias: the scope SQL reads either. */
type MembershipTable = typeof t | typeof later;
/** @akili-spec escalation/round-2-live-result-list (LRL-R-2): the assessments of a row's chain, inside the count sub-selects. */
const chainAssessments = alias(resultAssessments, 'chain_a');

/**
 * changes/result-origin-new-updated (DD-3): the predicate over the SET of origins.
 * `new` = `is_replicated` 0, `updated` = 1, both = known (0 or 1); an unknown
 * (NULL) row matches no origin, and an empty set adds nothing.
 */
function originWhere(origins: readonly ('new' | 'updated')[]): SQL | undefined {
  const wantsNew = origins.includes('new');
  const wantsUpdated = origins.includes('updated');
  if (wantsNew && wantsUpdated) return sql`${t.isReplicated} in (0, 1)`;
  if (wantsNew) return sql`${t.isReplicated} = 0`;
  if (wantsUpdated) return sql`${t.isReplicated} = 1`;
  return undefined;
}

/** `%`, `_` and `\` are LIKE metacharacters (MySQL's default escape is `\`). */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

function valueList(values: readonly (string | number)[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql.raw(', '),
  );
}

/** `FIELD(column, ids in label order)`: the rank behind a sort by a catalog label (design 7.3); 0 for a value the catalog lacks. */
function fieldRank(column: SQL, order: readonly (string | number)[]): SQL {
  return order.length === 0
    ? sql`0`
    : sql`FIELD(${column}, ${valueList(order)})`;
}

const FALSE_SQL = sql.raw('1 = 0');

/**
 * DD-3 as SQL, the twin of `currentStepPosition` (`role-steps.ts`): the step
 * whose assessment a membership reads. Round 1 reads the `assessors` step;
 * round 2 reads the highest of its round-2 steps that holds a row, else the
 * first of them. Position 0 never exists (positions are 1 to 5): no step, no
 * assessment. Shared by the worklist join and the membership read.
 */
export function currentStepSql(steps: CurrentStepPositions): SQL {
  const first = steps.roundTwoStepPositions[0] ?? 0;
  const held =
    steps.roundTwoStepPositions.length === 0
      ? sql`NULL`
      : sql`(SELECT MAX(${sql.identifier('cur')}.${sql.identifier('step_position')}) FROM ${sql.identifier('result_assessments')} ${sql.identifier('cur')} WHERE ${sql.identifier('cur')}.${sql.identifier('timeline_result_id')} = ${t.id} AND ${sql.identifier('cur')}.${sql.identifier('step_position')} IN (${valueList(steps.roundTwoStepPositions)}))`;
  return sql`CASE WHEN ${t.entryRound} <= 1 THEN ${steps.assessmentStepPosition ?? 0} ELSE COALESCE(${held}, ${first}) END`;
}

const id = (name: string) => sql.identifier(name);

/**
 * @akili-spec changes/round-one-shared-assessment (FR-2, design 7.6): the
 * assessment holds a sign-off, as a 1 or 0 for `statusSqlCase`. Literals only:
 * nothing is bound. Reads the primary key of `assessment_reviewers`.
 */
export function signedOffSql(assessmentId: SQLWrapper): SQL {
  const r = id('rev_signed');
  return sql`EXISTS (SELECT 1 FROM ${id('assessment_reviewers')} ${r} WHERE ${r}.${id('assessment_id')} = ${assessmentId} AND ${r}.${id('signed_at')} IS NOT NULL)`;
}

/**
 * @akili-spec changes/round-one-shared-assessment (design 7.10): the nickname of
 * the FIRST reviewer of a round-1 assessment (`first_at`, then user id), the value
 * the `assessedBy` sort orders by. NULL when the assessment has no reviewer row.
 */
export function firstReviewerNicknameSql(assessmentId: SQLWrapper): SQL {
  const r = id('rev_first');
  const u = id('rev_first_user');
  return sql`(SELECT ${u}.${id('nickname')} FROM ${id('assessment_reviewers')} ${r} INNER JOIN ${id('users')} ${u} ON ${u}.${id('id')} = ${r}.${id('user_id')} WHERE ${r}.${id('assessment_id')} = ${assessmentId} ORDER BY ${r}.${id('first_at')} ASC, ${r}.${id('user_id')} ASC LIMIT 1)`;
}

/**
 * P2-3916 (DD-T2), the SQL twin of `MembershipFacts.leadEscalated`: the
 * membership holds a `result_assessments` row at its timeline's
 * `lead_assessors` step, ended `escalated`. Literals only: nothing is bound.
 */
export function leadEscalatedSql(m: MembershipTable = t): SQL {
  return stepEscalatedSql('lead_assessors', 'lead_esc', m);
}

/**
 * P2-3917 (DD-P4), the SQL twin of `MembershipFacts.tpbEscalated`: the
 * membership's step-4 (TPB) row ended `escalated`.
 */
export function tpbEscalatedSql(m: MembershipTable = t): SQL {
  return stepEscalatedSql('tpb', 'tpb_esc', m);
}

/**
 * changes/lead-not-implemented-highlight (LNI-R-3, design 7.2), the SQL twin of
 * `MembershipFacts.ppuStraight`: the membership holds no row at its timeline's
 * `tpb` step and a row at its `ppu` step. Literals only: nothing is bound.
 */
export function ppuStraightSql(m: MembershipTable = t): SQL {
  return sql`(${stepRowExistsSql('tpb', 'str_tpb', m, true)} AND ${stepRowExistsSql('ppu', 'str_ppu', m, false)})`;
}

/** The membership holds (or, `negate`, holds no) `result_assessments` row at its timeline's `audience` step, whatever its status. Literals only. */
function stepRowExistsSql(
  audience: 'tpb' | 'ppu',
  alias: string,
  m: MembershipTable,
  negate: boolean,
): SQL {
  const la = id(alias);
  const ls = id(`${alias}_step`);
  return sql`${sql.raw(negate ? 'NOT ' : '')}EXISTS (SELECT 1 FROM ${id('result_assessments')} ${la} INNER JOIN ${id('timeline_steps')} ${ls} ON ${ls}.${id('timeline_id')} = ${m.timelineId} AND ${ls}.${id('position')} = ${la}.${id('step_position')} WHERE ${la}.${id('timeline_result_id')} = ${m.id} AND ${ls}.${id('audience')} = ${sql.raw(`'${audience}'`)})`;
}

/** The membership holds a row at its timeline's `audience` step, ended `escalated`. Literals only: nothing is bound. */
function stepEscalatedSql(
  audience: 'lead_assessors' | 'tpb',
  alias: string,
  m: MembershipTable = t,
): SQL {
  const la = id(alias);
  const ls = id(`${alias}_step`);
  return sql`EXISTS (SELECT 1 FROM ${id('result_assessments')} ${la} INNER JOIN ${id('timeline_steps')} ${ls} ON ${ls}.${id('timeline_id')} = ${m.timelineId} AND ${ls}.${id('position')} = ${la}.${id('step_position')} WHERE ${la}.${id('timeline_result_id')} = ${m.id} AND ${ls}.${id('audience')} = ${sql.raw(`'${audience}'`)} AND ${la}.${id('status')} = ${sql.raw("'escalated'")})`;
}

/** P2-3916: the position of the membership's timeline `lead_assessors` step (unique per timeline), NULL when it has none. */
export function leadStepSql(): SQL {
  const ls = id('lead_step');
  return sql`(SELECT ${ls}.${id('position')} FROM ${id('timeline_steps')} ${ls} WHERE ${ls}.${id('timeline_id')} = ${t.timelineId} AND ${ls}.${id('audience')} = ${sql.raw("'lead_assessors'")})`;
}

/**
 * @akili-spec changes/lead-round-two-counts (DD-1, design 7): the status of the
 * membership's own row at its timeline's `lead_assessors` step, whatever the
 * current step (NULL = no row). One row at most (unique per membership and step).
 * Literals only: nothing is bound.
 */
export function leadRowStatusSql(): SQL {
  const lr = id('lead_row');
  return sql`(SELECT ${lr}.${id('status')} FROM ${id('result_assessments')} ${lr} WHERE ${lr}.${id('timeline_result_id')} = ${t.id} AND ${lr}.${id('step_position')} = ${leadStepSql()})`;
}

/**
 * @akili-spec changes/lead-unsent-escalation-warning (LUE-R-1): true when the
 * Lead escalated at least one live comment of a round-2 membership and has not
 * finished (the Lead row is still `pending`), so the TPB does not see it yet
 * (`leadEscalatedSql` reads the Lead row's END). Open and pending memberships
 * only. A decision is live as `hasLiveEscalate` reads it: the comment is not
 * withdrawn and not deleted. Literals only: nothing is bound.
 */
export function leadUnsentSql(): SQL {
  const d = id('lu_d');
  const la = id('lu_a');
  const c = id('lu_c');
  const raw = (text: string) => sql.raw(`'${text}'`);
  const escalate = sql`EXISTS (SELECT 1 FROM ${id('comment_decisions')} ${d} INNER JOIN ${id('result_assessments')} ${la} ON ${la}.${id('id')} = ${d}.${id('assessment_id')} INNER JOIN ${id('assessment_comments')} ${c} ON ${c}.${id('id')} = ${d}.${id('comment_id')} WHERE ${la}.${id('timeline_result_id')} = ${t.id} AND ${la}.${id('step_position')} = ${leadStepSql()} AND ${la}.${id('status')} = ${raw('pending')} AND ${d}.${id('role_code')} = ${raw('LEAD_ASSESSOR')} AND ${d}.${id('decision')} = ${raw('escalate')} AND ${c}.${id('state')} <> ${raw('withdrawn')} AND ${c}.${id('deleted_at')} IS NULL)`;
  return sql`(${t.entryRound} = 2 AND ${t.status} = ${raw('pending')} AND ${t.endedAt} IS NULL AND ${escalate})`;
}

/**
 * @akili-spec changes/lead-round-two-counts (DD-1, DD-5): 1 when the membership
 * falls in the Lead `bucket`, else 0, for a `SUM` over the counters groups.
 * Round 1 gives none; a finished Lead row keeps its bucket whatever happened
 * later; no finished Lead row is `not_yet` only while the membership is open
 * and pending (never worded as a `<>` on Auto-validated, P-13).
 */
function leadBucketSumSql(bucket: 'validated' | 'escalated' | 'not_yet'): SQL {
  const row = leadRowStatusSql();
  const round2 = sql`${t.entryRound} = 2`;
  const raw = (text: string) => sql.raw(`'${text}'`);
  const matches =
    bucket === 'validated'
      ? sql`${row} = ${raw('quality_assessed')}`
      : bucket === 'escalated'
        ? sql`${row} = ${raw('escalated')}`
        : sql`(${row} IS NULL OR ${row} NOT IN (${raw('quality_assessed')}, ${raw('escalated')})) AND ${t.endedAt} IS NULL AND ${t.status} = ${raw('pending')}`;
  return sql`SUM(CASE WHEN ${round2} AND ${matches} THEN 1 ELSE 0 END)`;
}

/**
 * @akili-spec changes/lead-round-two-worklist-counts (DD-1, DD-8, DD-11): what the
 * Lead pending builders (`lead-pending.sql.ts`) read from this store: the step
 * literal of the request, the Lead step position and the membership's Lead row
 * status. Passed in, so the builders never import the store.
 */
function leadPendingContext(
  scope: Pick<WorklistScope, 'leadStepState'>,
): LeadPendingContext {
  return {
    stepState: scope.leadStepState,
    leadStep: leadStepSql(),
    leadRowStatus: leadRowStatusSql(),
  };
}

/** P2-3917: the position of the membership's timeline `tpb` step (unique per timeline), NULL when it has none. */
export function tpbStepSql(): SQL {
  const ls = id('tpb_step');
  return sql`(SELECT ${ls}.${id('position')} FROM ${id('timeline_steps')} ${ls} WHERE ${ls}.${id('timeline_id')} = ${t.timelineId} AND ${ls}.${id('audience')} = ${sql.raw("'tpb'")})`;
}

/** changes/lead-not-implemented-highlight (P-11): the position of the membership's timeline `ppu` step (unique per timeline), NULL when it has none. */
export function ppuStepSql(): SQL {
  const ls = id('ppu_step');
  return sql`(SELECT ${ls}.${id('position')} FROM ${id('timeline_steps')} ${ls} WHERE ${ls}.${id('timeline_id')} = ${t.timelineId} AND ${ls}.${id('audience')} = ${sql.raw("'ppu'")})`;
}

/**
 * P2-3916 (DD-T3): the audience of the step the joined assessment row belongs
 * to, NULL when there is no row: the fifth input of `statusSqlCase`.
 */
export function currentStepAudienceSql(stepPosition: SQLWrapper): SQL {
  const cs = id('cur_step');
  return sql`(SELECT ${cs}.${id('audience')} FROM ${id('timeline_steps')} ${cs} WHERE ${cs}.${id('timeline_id')} = ${t.timelineId} AND ${cs}.${id('position')} = ${stepPosition})`;
}

/** One reviewer row as SQL, the same test as `rowCovers` plus the reviewed statuses (`scope.ts`). */
function reviewerRowCondition(
  row: ReviewerRow,
  m: MembershipTable = t,
): SQL | undefined {
  const types =
    row.resultTypes === 'all'
      ? undefined
      : row.resultTypes.length === 0
        ? FALSE_SQL
        : inArray(m.resultTypeKey, [...row.resultTypes]);
  const programs =
    row.programs.mode === 'all'
      ? row.programs.excluded.length === 0
        ? undefined
        : notInArray(m.programClarisaId, [...row.programs.excluded])
      : row.programs.ids.length === 0
        ? FALSE_SQL
        : inArray(m.programClarisaId, [...row.programs.ids]);
  return and(
    eq(m.entryRound, row.round),
    inArray(m.status, ['pending', 'auto_validated']),
    types,
    programs,
    row.role === RoleCode.TPB
      ? and(leadEscalatedSql(m), sql`NOT ${ppuStraightSql(m)}`)
      : undefined,
    row.role === RoleCode.PPU
      ? or(tpbEscalatedSql(m), ppuStraightSql(m))
      : undefined,
  );
}

/** `inScope`: ADMIN reads every membership but `not_in_qa`; a reviewer needs a covering row. */
export function scopeCondition(
  access: WorklistAccess,
  m: MembershipTable = t,
): SQL {
  if (access.admin) return ne(m.status, 'not_in_qa');
  const rows = access.reviewerRows
    .map((row) => reviewerRowCondition(row, m))
    .filter((condition): condition is SQL => condition !== undefined);
  return rows.length === 0 ? FALSE_SQL : (or(...rows) ?? FALSE_SQL);
}

/** A membership that is not ended, or ended by release or return: the ones the list shows (design 7.2). */
function endedListed(m: MembershipTable): SQL | undefined {
  return or(
    isNull(m.endedAt),
    inArray(m.endReason, ['released_qaed', 'returned']),
  );
}

/** Drizzle adapter of `WorklistStore`: read-only, three statements (design 7.3). */
@Injectable()
export class DrizzleWorklistStore implements WorklistStore {
  constructor(@Inject(DRIZZLE) private readonly db: WorklistDb) {}

  /** The timelines statement; public so a spec can read its SQL. */
  buildTimelinesQuery(userId: number, timelineId?: number) {
    // One join: the active cycle's timelines, their steps and the caller's active role rows.
    return this.db
      .select({
        id: timelines.id,
        cycleId: timelines.cycleId,
        name: timelines.name,
        kind: timelines.kind,
        position: timelineSteps.position,
        stepName: timelineSteps.name,
        audience: timelineSteps.audience,
        opensAt: timelineSteps.opensAt,
        closesAt: timelineSteps.closesAt,
        roleCode: roles.code,
        // changes/move-ahead-early (DD-6): does the timeline hold a membership moved early? One EXISTS in the same statement.
        movedEarly: exists(
          this.db
            .select({ one: sql`1` })
            .from(t)
            .where(
              and(eq(t.timelineId, timelines.id), isNotNull(t.movedEarlyAt)),
            ),
        ),
        // changes/round-two-sync-guard (DD-3): does the timeline hold any round-2 membership? Whole timeline, no caller scope.
        roundTwoHasResults: exists(
          this.db
            .select({ one: sql`1` })
            .from(t)
            .where(and(eq(t.timelineId, timelines.id), eq(t.entryRound, 2))),
        ),
      })
      .from(timelines)
      .innerJoin(
        cycles,
        and(eq(cycles.id, timelines.cycleId), eq(cycles.status, 'active')),
      )
      .innerJoin(timelineSteps, eq(timelineSteps.timelineId, timelines.id))
      .leftJoin(
        timelineUsers,
        and(
          eq(timelineUsers.timelineId, timelines.id),
          eq(timelineUsers.userId, userId),
          isNull(timelineUsers.removedAt),
        ),
      )
      .leftJoin(roles, eq(roles.id, timelineUsers.roleId))
      .where(
        timelineId === undefined ? undefined : eq(timelines.id, timelineId),
      )
      .orderBy(asc(timelines.id), asc(timelineSteps.position));
  }

  async findTimelines(
    userId: number,
    timelineId?: number,
  ): Promise<WorklistTimeline[]> {
    const rows = await this.buildTimelinesQuery(userId, timelineId);
    const byId = new Map<number, WorklistTimeline>();
    for (const row of rows) {
      let timeline = byId.get(row.id);
      if (timeline === undefined) {
        timeline = {
          id: row.id,
          cycleId: row.cycleId,
          name: row.name,
          kind: row.kind,
          steps: [],
          roleCodes: [],
          movedEarly: Number(row.movedEarly) === 1,
          roundTwoHasResults: Number(row.roundTwoHasResults) === 1,
        };
        byId.set(row.id, timeline);
      }
      if (!timeline.steps.some((step) => step.position === row.position)) {
        timeline.steps.push({
          position: row.position,
          name: row.stepName,
          audience: row.audience,
          opensAt: row.opensAt,
          closesAt: row.closesAt,
        });
      }
      if (row.roleCode !== null && !timeline.roleCodes.includes(row.roleCode)) {
        timeline.roleCodes.push(row.roleCode);
      }
    }
    return [...byId.values()];
  }

  /** The QA status of the joined row: the one `CASE` of DD-4. */
  private statusCase(
    scope: Pick<WorklistScope, 'ppuStepClosed' | 'programsStepStarted'>,
  ): SQL {
    return statusSqlCase({
      membershipStatus: t.status,
      endReason: t.endReason,
      // @akili-spec escalation/round-2-live-result-list (LRL-R-6)
      reportingState: t.reportingState,
      assessmentStatus: a.status,
      currentStep: currentStepAudienceSql(a.stepPosition),
      ppuStepClosed: sql.raw(scope.ppuStepClosed === true ? '1' : '0'),
      // @akili-spec changes/round-one-shared-assessment (FR-9, FR-2, design 7.6)
      roundOneUnfinished: sql`(${t.roundOneUnfinishedAt} IS NOT NULL)`,
      signedOff: signedOffSql(a.id),
      programsStepStarted:
        scope.programsStepStarted === undefined
          ? undefined
          : sql.raw(scope.programsStepStarted ? '1' : '0'),
      // @akili-spec changes/move-ahead-early-step-two (P-12): the row's own stamp also reads as started.
      programsStepMoved: sql`(${t.movedToStepTwoAt} IS NOT NULL)`,
      hasClarificationThread: exists(
        this.db
          .select({ one: sql`1` })
          .from(assessmentComments)
          .where(
            and(
              eq(assessmentComments.assessmentId, a.id),
              eq(assessmentComments.state, 'clarification_requested'),
            ),
          ),
      ),
    });
  }

  /** The membership is listed (design 7.2): in scope, and not ended unless released or returned; FR-19 lifts that for the author of a clarification. */
  private listedCondition(scope: WorklistScope): SQL | undefined {
    const ended = endedListed(t);
    const covering = scope.access.reviewerRows
      .map((row) => reviewerRowCondition(row))
      .filter((condition): condition is SQL => condition !== undefined);
    // changes/move-ahead-early-step-two (DD-5): the window is the timeline's
    // (every row) or, while step 2 is upcoming, only the rows stamped moved.
    const windowOpen: SQL | undefined | null = scope.clarificationWindowOpen
      ? undefined
      : scope.clarificationWindowEarly === true
        ? isNotNull(t.movedToStepTwoAt)
        : null;
    const lift =
      windowOpen !== null && covering.length > 0
        ? and(
            or(...covering),
            windowOpen,
            exists(
              this.db
                .select({ one: sql`1` })
                .from(assessmentComments)
                .innerJoin(
                  resultAssessments,
                  eq(resultAssessments.id, assessmentComments.assessmentId),
                )
                .where(
                  and(
                    eq(resultAssessments.timelineResultId, t.id),
                    eq(assessmentComments.authorId, scope.userId),
                    eq(assessmentComments.state, 'clarification_requested'),
                  ),
                ),
            ),
          )
        : undefined;
    return and(scopeCondition(scope.access), or(ended, lift));
  }

  /**
   * @akili-spec escalation/round-2-live-result-list (LRL-R-1, LRL-R-7, D-7, DD-1)
   * One live row per result code: a membership is not a row when a later one of
   * the same (timeline, code) is in the CALLER'S scope too (the same scope SQL, on
   * the later membership), whatever its own end (design 7.1): a code whose round 2
   * ended `timeline_closed` is not listed, like any membership ended at the close.
   * An assessor, whose scope admits round 1 only, finds no such later membership
   * and keeps its round-1 row.
   */
  private latestInScope(scope: WorklistScope): SQL {
    return sql`NOT EXISTS (${this.db
      .select({ one: sql`1` })
      .from(later)
      .where(
        and(
          eq(later.timelineId, t.timelineId),
          eq(later.resultCode, t.resultCode),
          gt(later.entryRound, t.entryRound),
          scopeCondition(scope.access, later),
        ),
      )})`;
  }

  private scopeWhere(scope: WorklistScope): SQL | undefined {
    return and(
      eq(t.timelineId, scope.timelineId),
      this.listedCondition(scope),
      this.latestInScope(scope),
      scope.hideAutoValidated
        ? sql`COALESCE(${this.statusCase(scope)}, '') <> 'auto_validated'`
        : undefined,
    );
  }

  /**
   * @akili-spec escalation/round-2-live-result-list (LRL-R-2)
   * The comments of a row's chain: every assessment, at every step, of the row's
   * membership and of its `previous_membership_id` (design 7.2).
   */
  private chainComments(...conditions: SQL[]): SQL<number> {
    return sql<number>`(${this.db
      .select({ n: sql`COUNT(*)` })
      .from(assessmentComments)
      .innerJoin(
        chainAssessments,
        eq(chainAssessments.id, assessmentComments.assessmentId),
      )
      .where(
        and(
          or(
            eq(chainAssessments.timelineResultId, t.id),
            eq(chainAssessments.timelineResultId, t.previousMembershipId),
          ),
          ...conditions,
        ),
      )})`;
  }

  private commentCount(): SQL<number> {
    return this.chainComments(
      ne(assessmentComments.state, 'withdrawn'),
      isNull(assessmentComments.deletedAt) as SQL,
    );
  }

  /**
   * P2-3911 + FR-2 (bugfix/round-2-review-labels): the comments the program answered
   * (accepted, accepted with a comment, disagreed), by the state the PROGRAM reads: a
   * later Lead, TPB or PPU decision does not take the answer away. Same rule as the SP view.
   */
  private answeredCount(): SQL<number> {
    return this.chainComments(
      isNull(assessmentComments.deletedAt) as SQL,
      sql`${programStateSql()} IN (${sql.join(
        ANSWERED_STATES.map((state) => sql`${state}`),
        sql.raw(', '),
      )})`,
    );
  }

  private sortExpression(
    sort: WorklistPageCriteria['sort'],
    scope: Pick<
      WorklistScope,
      'ppuStepClosed' | 'programsStepStarted' | 'leadStepState'
    >,
  ): SQL {
    switch (sort.key) {
      case 'code':
        return sql`${t.resultCode}`;
      case 'title':
        return sql`COALESCE(${t.title}, '')`;
      case 'program':
        return fieldRank(sql`${t.programClarisaId}`, sort.programOrder);
      case 'resultType':
        return fieldRank(sql`${t.resultTypeKey}`, sort.resultTypeOrder);
      case 'comments':
        return this.commentCount();
      case 'answered':
        // Comments answered by the Science Program (P2-3911).
        return this.answeredCount();
      case 'assessedBy':
        // Design 7.10: round 1 sorts by the FIRST reviewer's nickname, the one the row lists first;
        // a round-2 row keeps its finisher (the reviewers table holds round-1 assessments only).
        return sql`CASE WHEN ${t.entryRound} <= 1 THEN COALESCE(${firstReviewerNicknameSql(a.id)}, '') ELSE COALESCE(${users.nickname}, '') END`;
      case 'status':
        return sql`COALESCE(${this.statusCase(scope)}, '')`;
      case 'leadPending':
        // changes/lead-round-two-worklist-counts (LWC-R-4, DD-12): disagreed + accepted unchanged pending; a round-1 row reads 0.
        return leadPendingSumSql(leadPendingContext(scope));
    }
  }

  /**
   * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-3, DD-12): the chosen
   * kinds as one OR. A select alias cannot be read in WHERE, so each kind repeats
   * the builder expression. `none` also names `entry_round = 2`: a round-1 row
   * counts 0 too and is not "nothing left to decide".
   */
  private leadPendingWhere(
    kinds: readonly LeadPendingFilter[],
    scope: Pick<WorklistScope, 'leadStepState'>,
  ): SQL | undefined {
    if (kinds.length === 0) return undefined;
    const lead = leadPendingContext(scope);
    const parts = [...new Set(kinds)].map((kind) => {
      switch (kind) {
        case 'disagreed':
          return sql`${leadDisagreedPendingSql(lead)} > 0`;
        case 'accepted_unchanged':
          return sql`${leadAcceptedUnchangedPendingSql(lead)} > 0`;
        case 'none':
          return sql`(${t.entryRound} = 2 AND ${leadPendingSumSql(lead)} = 0)`;
      }
    });
    return or(...parts);
  }

  /**
   * @akili-spec changes/worklist-assessor-filter (WAF-R-1, DD-1): the row's
   * `assessedBy` in SQL, on the assessment joined at the current step: round 1 =
   * a reviewer row of it, round 2 = its finisher. No assessment matches nothing.
   */
  private assessorWhere(ids: readonly number[]): SQL | undefined {
    if (ids.length === 0) return undefined;
    const list = [...ids];
    const reviewed = this.db
      .select({ one: sql`1` })
      .from(assessmentReviewers)
      .where(
        and(
          eq(assessmentReviewers.assessmentId, a.id),
          inArray(assessmentReviewers.userId, list),
        ),
      );
    return sql`CASE WHEN ${t.entryRound} <= 1 THEN EXISTS (${reviewed}) ELSE ${inArray(a.finishedBy, list)} END`;
  }

  private filterWhere(criteria: WorklistPageCriteria): Array<SQL | undefined> {
    const { filters } = criteria;
    const q = filters.q;
    return [
      filters.statuses.length > 0
        ? sql`${this.statusCase(criteria)} IN (${valueList(filters.statuses)})`
        : undefined,
      filters.programIds.length > 0
        ? inArray(t.programClarisaId, [...filters.programIds])
        : undefined,
      filters.resultTypeKeys.length > 0
        ? inArray(t.resultTypeKey, [...filters.resultTypeKeys])
        : undefined,
      filters.kpTypeKeys.length > 0
        ? inArray(t.kpTypeKey, [...filters.kpTypeKeys])
        : undefined,
      filters.meliaOnly ? eq(t.kpIsMelia, true) : undefined,
      originWhere(filters.origins),
      this.assessorWhere(filters.assessorIds),
      this.leadPendingWhere(filters.leadPending, criteria),
      filters.unsentOnly === true ? leadUnsentSql() : undefined,
      q === null
        ? undefined
        : or(
            sql`CAST(${t.resultCode} AS CHAR) LIKE ${`${escapeLike(q)}%`}`,
            like(t.title, `%${escapeLike(q)}%`),
          ),
    ];
  }

  /** Strictly after (sort value, result code) in the page order: the value by direction, the code always ascending. */
  private keysetWhere(criteria: WorklistPageCriteria): SQL | undefined {
    const { after, sort } = criteria;
    if (after === null) return undefined;
    const expression = this.sortExpression(sort, criteria);
    const beyond =
      sort.dir === 'asc'
        ? sql`${expression} > ${after.value}`
        : sql`${expression} < ${after.value}`;
    const sameValue = sql`${expression} = ${after.value}`;
    return or(
      beyond,
      and(sameValue, sql`${t.resultCode} > ${after.resultCode}`),
      and(
        sameValue,
        sql`${t.resultCode} = ${after.resultCode}`,
        sql`${t.id} > ${after.membershipId}`,
      ),
    );
  }

  /** The page statement; public so a spec can read its SQL. */
  buildPageQuery(criteria: WorklistPageCriteria) {
    const expression = this.sortExpression(criteria.sort, criteria);
    const order =
      criteria.sort.dir === 'asc' ? asc(expression) : desc(expression);
    const lead = leadPendingContext(criteria);
    return this.db
      .select({
        membershipId: t.id,
        resultCode: t.resultCode,
        title: t.title,
        // DD-11: a boolean only; `changed_fields` itself is never selected.
        updated: sql<number>`COALESCE(${t.entryRound} = 2 AND JSON_LENGTH(${t.changedFields}) > 0, 0)`,
        programId: t.programClarisaId,
        resultTypeKey: t.resultTypeKey,
        round: t.entryRound,
        membershipStatus: t.status,
        endedAt: t.endedAt,
        endReason: t.endReason,
        leadEscalated: sql<number>`${leadEscalatedSql()}`,
        tpbEscalated: sql<number>`${tpbEscalatedSql()}`,
        ppuStraight: sql<number>`${ppuStraightSql()}`,
        // changes/move-ahead-early (DD-6)
        movedEarly: sql<number>`(${t.movedEarlyAt} IS NOT NULL)`,
        // changes/worklist-kp-type-melia (KPM-R-3)
        kpType: t.kpType,
        kpTypeKey: t.kpTypeKey,
        kpIsMelia: t.kpIsMelia,
        kpGroup: t.kpGroup,
        // changes/result-origin-new-updated (DD-7): the boolean column itself, so NULL stays NULL.
        isReplicated: t.isReplicated,
        comments: this.commentCount(),
        answeredBySp: this.answeredCount(),
        // changes/lead-round-two-worklist-counts (DD-1, DD-12): the Lead's pending comments of a round-2 row, 0 elsewhere.
        leadDisagreed: sql<
          string | number
        >`${leadDisagreedPendingSql(lead)}`.as('leadDisagreed'),
        leadAcceptedUnchanged: sql<
          string | number
        >`${leadAcceptedUnchangedPendingSql(lead)}`.as('leadAcceptedUnchanged'),
        leadAcceptedChanged: sql<
          string | number
        >`${leadAcceptedChangedSql(lead)}`.as('leadAcceptedChanged'),
        // changes/lead-unsent-escalation-warning (LUE-R-2)
        leadUnsent: sql<number>`${leadUnsentSql()}`,
        assessmentId: a.id,
        // The finisher: "Assessed by" of a round-2 row (round 1 reads the reviewers statement).
        finisherId: users.id,
        finisherNickname: users.nickname,
        finisherAsAdmin: a.finishedAsAdmin,
        status: sql<QaStatus | null>`${this.statusCase(criteria)}`,
        sortValue: sql<string | number>`${expression}`,
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, currentStepSql(criteria)),
        ),
      )
      .leftJoin(users, eq(users.id, a.finishedBy))
      .where(
        and(
          this.scopeWhere(criteria),
          ...this.filterWhere(criteria),
          this.keysetWhere(criteria),
        ),
      )
      .orderBy(order, asc(t.resultCode), asc(t.id))
      .limit(criteria.take);
  }

  /**
   * @akili-spec changes/round-one-shared-assessment (design 7.10, QAS-PERF-1):
   * the reviewers of every round-1 assessment of the page, in ONE statement
   * (the index on assessment and first action), whatever the page size.
   */
  buildReviewersQuery(assessmentIds: readonly number[]) {
    return this.db
      .select({
        assessmentId: assessmentReviewers.assessmentId,
        userId: assessmentReviewers.userId,
        nickname: users.nickname,
        asAdmin: assessmentReviewers.asAdmin,
      })
      .from(assessmentReviewers)
      .innerJoin(users, eq(users.id, assessmentReviewers.userId))
      .where(inArray(assessmentReviewers.assessmentId, [...assessmentIds]))
      .orderBy(
        asc(assessmentReviewers.assessmentId),
        asc(assessmentReviewers.firstAt),
        asc(assessmentReviewers.userId),
      );
  }

  /** The counters statement; public so a spec can read its SQL. */
  buildCountQuery(scope: WorklistScope) {
    const lead = leadPendingContext(scope);
    return this.db
      .select({
        status: sql<QaStatus | null>`${this.statusCase(scope)}`.as(
          'status_key',
        ),
        assessmentStatus: a.status,
        count: sql<number>`COUNT(*)`,
        // changes/lead-round-two-counts: the Lead's round-2 buckets, summed per group (DD-5: no group column).
        leadValidated: sql<
          string | number
        >`${leadBucketSumSql('validated')}`.as('leadValidated'),
        leadEscalated: sql<
          string | number
        >`${leadBucketSumSql('escalated')}`.as('leadEscalated'),
        leadNotYet: sql<string | number>`${leadBucketSumSql('not_yet')}`.as(
          'leadNotYet',
        ),
        // changes/lead-unsent-escalation-warning (LUE-R-1)
        leadUnsent: sql<
          string | number
        >`SUM(CASE WHEN ${leadUnsentSql()} THEN 1 ELSE 0 END)`.as('leadUnsent'),
        // changes/lead-round-two-worklist-counts (LWC-R-2, DD-1): the Lead's comment counts, summed per group (aggregates, not group columns).
        leadDisagreedPending: sql<
          string | number
        >`SUM(${leadDisagreedPendingSql(lead)})`.as('leadDisagreedPending'),
        leadAcceptedUnchangedPending: sql<
          string | number
        >`SUM(${leadAcceptedUnchangedPendingSql(lead)})`.as(
          'leadAcceptedUnchangedPending',
        ),
        leadDecided: sql<string | number>`SUM(${leadDecidedSql(lead)})`.as(
          'leadDecided',
        ),
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, currentStepSql(scope)),
        ),
      )
      .where(this.scopeWhere(scope))
      .groupBy(sql`status_key`, a.status);
  }

  /** The KP types statement (design 7.4); public so a spec can read its SQL. */
  buildKpTypesQuery(scope: WorklistScope) {
    return this.db
      .select({
        typeKey: t.kpTypeKey,
        type: t.kpType,
        count: sql<number>`COUNT(*)`,
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, currentStepSql(scope)),
        ),
      )
      .where(and(this.scopeWhere(scope), isNotNull(t.kpTypeKey)))
      .groupBy(t.kpTypeKey, t.kpType);
  }

  /**
   * @akili-spec changes/worklist-assessor-filter (WAF-R-2): the round-1 reviewers
   * of the scope's rows, on the assessment joined at the current step.
   */
  buildRoundOneAssessorsQuery(scope: WorklistScope) {
    return this.db
      .selectDistinct({ id: users.id, nickname: users.nickname })
      .from(t)
      .innerJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, currentStepSql(scope)),
        ),
      )
      .innerJoin(
        assessmentReviewers,
        eq(assessmentReviewers.assessmentId, a.id),
      )
      .innerJoin(users, eq(users.id, assessmentReviewers.userId))
      .where(and(this.scopeWhere(scope), sql`${t.entryRound} <= 1`));
  }

  /** @akili-spec changes/worklist-assessor-filter (WAF-R-2): the round-2 finishers of the scope's rows. */
  buildRoundTwoAssessorsQuery(scope: WorklistScope) {
    return this.db
      .selectDistinct({ id: users.id, nickname: users.nickname })
      .from(t)
      .innerJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, currentStepSql(scope)),
        ),
      )
      .innerJoin(users, eq(users.id, a.finishedBy))
      .where(and(this.scopeWhere(scope), sql`${t.entryRound} > 1`));
  }

  async findAssessors(scope: WorklistScope): Promise<WorklistAssessor[]> {
    const [roundOne, roundTwo] = await Promise.all([
      this.buildRoundOneAssessorsQuery(scope),
      this.buildRoundTwoAssessorsQuery(scope),
    ]);
    const byId = new Map<number, WorklistAssessor>();
    for (const user of [...roundOne, ...roundTwo]) byId.set(user.id, user);
    return [...byId.values()];
  }

  async findPage(criteria: WorklistPageCriteria): Promise<WorklistRecord[]> {
    const rows = await this.buildPageQuery(criteria);
    const numeric = NUMERIC_SORT_KEYS.includes(criteria.sort.key);
    // One grouped read for the whole page; none when no row is a round-1 assessment.
    const roundOneIds = rows
      .filter((row) => row.round <= 1 && row.assessmentId !== null)
      .map((row) => row.assessmentId as number);
    const reviewers = new Map<number, WorklistReviewer[]>();
    if (roundOneIds.length > 0) {
      for (const r of await this.buildReviewersQuery(roundOneIds)) {
        const list = reviewers.get(r.assessmentId) ?? [];
        list.push({
          userId: r.userId,
          nickname: r.nickname,
          asAdmin: Boolean(r.asAdmin),
        });
        reviewers.set(r.assessmentId, list);
      }
    }
    return rows.map((row) => ({
      membershipId: row.membershipId,
      resultCode: row.resultCode,
      title: row.title,
      updated: Number(row.updated) === 1,
      programId: row.programId,
      resultTypeKey: row.resultTypeKey,
      round: row.round,
      membershipStatus: row.membershipStatus,
      ended: row.endedAt !== null,
      endReason: row.endReason,
      leadEscalated: Number(row.leadEscalated) === 1,
      tpbEscalated: Number(row.tpbEscalated) === 1,
      ppuStraight: Number(row.ppuStraight) === 1,
      movedEarly: Number(row.movedEarly) === 1,
      kpType: row.kpType,
      kpTypeKey: row.kpTypeKey,
      kpIsMelia: row.kpIsMelia === null ? null : Boolean(row.kpIsMelia),
      kpGroup: row.kpGroup,
      isReplicated:
        row.isReplicated === null || row.isReplicated === undefined
          ? null
          : Boolean(row.isReplicated),
      comments: Number(row.comments),
      answeredBySp: Number(row.answeredBySp),
      leadDisagreed: Number(row.leadDisagreed),
      leadAcceptedUnchanged: Number(row.leadAcceptedUnchanged),
      leadAcceptedChanged: Number(row.leadAcceptedChanged),
      leadUnsent: Number(row.leadUnsent) === 1,
      assessedBy:
        row.round <= 1
          ? (reviewers.get(row.assessmentId ?? -1) ?? [])
          : row.finisherId === null
            ? []
            : [
                {
                  userId: row.finisherId,
                  nickname: row.finisherNickname,
                  asAdmin: row.finisherAsAdmin ?? false,
                },
              ],
      status: row.status,
      sortValue: numeric ? Number(row.sortValue) : String(row.sortValue ?? ''),
    }));
  }

  async countByStatus(scope: WorklistScope): Promise<WorklistStatusCount[]> {
    const rows = await this.buildCountQuery(scope);
    return rows.map((row) => ({
      status: row.status,
      assessmentStatus: row.assessmentStatus,
      count: Number(row.count),
      leadValidated: Number(row.leadValidated),
      leadEscalated: Number(row.leadEscalated),
      leadNotYet: Number(row.leadNotYet),
      leadUnsent: Number(row.leadUnsent),
      leadDisagreedPending: Number(row.leadDisagreedPending),
      leadAcceptedUnchangedPending: Number(row.leadAcceptedUnchangedPending),
      leadDecided: Number(row.leadDecided),
    }));
  }

  async kpTypes(scope: WorklistScope): Promise<WorklistKpTypeCount[]> {
    const rows = await this.buildKpTypesQuery(scope);
    return rows.flatMap((row) =>
      row.typeKey === null || row.type === null
        ? []
        : [{ typeKey: row.typeKey, type: row.type, count: Number(row.count) }],
    );
  }
}
