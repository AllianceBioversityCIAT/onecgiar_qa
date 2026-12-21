// @akili-spec changes/lead-round-two-worklist-counts (LWC-R-1, LWC-R-2, LWC-NFR-1, LWC-NFR-2, design 2, 7, DD-1..DD-8, DD-11)
// The Lead's round-2 comment counts as SQL, the twin of what the Lead's review
// page counts "to decide" (design 2.1). One place for the rule: the page columns,
// the counters sums, and (T-3) the filter and the sort all read these builders.
// Pure builders over the outer membership `timeline_results`; literals only,
// nothing of the request is bound (the step state is rendered as SQL text, like
// `leadEscalatedSql`). `programStateSql()` binds its own constants and is reused
// as is. `assessment_comments` is never aliased: `programStateSql()` names it
// unaliased (design 7, RA-3).
import { sql, type SQL } from 'drizzle-orm';
import type { TimelineStepState } from '../admin-config/timelines/timeline-view.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { programStateSql } from './program-side-state.sql.js';

const t = timelineResults;
const id = (name: string) => sql.identifier(name);
const lit = (text: string) => sql.raw(`'${text}'`);
const comment = (column: string) =>
  sql`${id('assessment_comments')}.${id(column)}`;

/**
 * What the builders need from the worklist store, passed in so this file never
 * imports the store (it imports these builders).
 */
export interface LeadPendingContext {
  /**
   * The timeline's `lead_assessors` step state for the request
   * (`audienceStepState`, DD-11). `null` (no Lead step) and `undefined` (absent)
   * read "decisions not possible" (RB-3).
   */
  stepState: TimelineStepState | null | undefined;
  /** `leadStepSql()`: the position of the membership's timeline Lead step. */
  leadStep: SQL;
  /** `leadRowStatusSql()`: the status of the membership's own Lead row, NULL = none (DD-8). */
  leadRowStatus: SQL;
}

const all = (...parts: SQL[]): SQL =>
  sql`(${sql.join(parts, sql.raw(' AND '))})`;
const any = (...parts: SQL[]): SQL =>
  sql`(${sql.join(parts, sql.raw(' OR '))})`;

/** The comments of the thread of the round-2 row: its previous membership's assessment, live (design 2, DD-2, P-12). */
function thread(): SQL {
  // Assumption: this IN-list equals the page's `prevA` join (assessment.store.ts:885-889) while a round-1 membership holds one assessment.
  const p = id('lp_prev');
  return sql`${comment('assessment_id')} IN (SELECT ${p}.${id('id')} FROM ${id('result_assessments')} ${p} WHERE ${p}.${id('timeline_result_id')} = ${t.previousMembershipId}) AND ${comment('withdrawn_at')} IS NULL AND ${comment('deleted_at')} IS NULL`;
}

/** The program state of the comment, read like the SP view and the worklist (DD-3). */
function stateIn(states: readonly string[]): SQL {
  return sql`${programStateSql()} IN (${sql.raw(states.map((s) => `'${s}'`).join(', '))})`;
}

const DISAGREED_STATES = ['disagreed', 'open', 'clarification_requested'];
const ACCEPTED_STATES = ['accepted', 'accepted_with_comment'];

/**
 * The comment's field is an Assessed field of the field-config version the review
 * page reads (P-4): the Lead row's pinned number, else the cycle's latest, for
 * the row's result type; `core` adds the flag the caller asks for.
 */
function assessedField(ctx: LeadPendingContext, core: SQL | null): SQL {
  const item = id('lp_item');
  const fcv = id('lp_fcv');
  const maxFcv = id('lp_fcv_max');
  const vlead = id('lp_vlead');
  const pinned = sql`(SELECT ${vlead}.${id('field_config_version')} FROM ${id('result_assessments')} ${vlead} WHERE ${vlead}.${id('timeline_result_id')} = ${t.id} AND ${vlead}.${id('step_position')} = ${ctx.leadStep})`;
  const latest = sql`(SELECT MAX(${maxFcv}.${id('number')}) FROM ${id('field_config_versions')} ${maxFcv} WHERE ${maxFcv}.${id('cycle_id')} = ${t.cycleId})`;
  const base = [
    sql`${fcv}.${id('cycle_id')} = ${t.cycleId}`,
    sql`${fcv}.${id('number')} = COALESCE(${pinned}, ${latest})`,
    sql`${item}.${id('result_type_key')} = ${t.resultTypeKey}`,
    sql`${item}.${id('field_key')} = ${comment('field_key')}`,
    sql`${item}.${id('visibility')} = ${lit('assessed')}`,
  ];
  return sql`EXISTS (SELECT 1 FROM ${id('field_config_version_items')} ${item} INNER JOIN ${id('field_config_versions')} ${fcv} ON ${fcv}.${id('id')} = ${item}.${id('version_id')} WHERE ${sql.join(core === null ? base : [...base, core], sql.raw(' AND '))})`;
}

const isCore = sql`${id('lp_item')}.${id('is_core')} = 1`;

/** Lead scope `all` (P-13): the previous membership ended `not_finished`. */
const scopeAll = sql`EXISTS (SELECT 1 FROM ${id('timeline_results')} ${id('lp_pm')} WHERE ${id('lp_pm')}.${id('id')} = ${t.previousMembershipId} AND ${id('lp_pm')}.${id('end_reason')} = ${lit('not_finished')})`;

/** Actionable field = assessed AND (core OR Lead scope `all`) (DD-4). */
const actionableField = (ctx: LeadPendingContext) =>
  assessedField(ctx, sql`(${isCore} OR ${scopeAll})`);
/** A core assessed field: the accepted kinds are core-only (DD-4). */
const coreField = (ctx: LeadPendingContext) => assessedField(ctx, isCore);

/** The field key is among the membership's `changed_fields`; NULL = unchanged (DD-5). */
const changed = (isChanged: boolean): SQL =>
  sql`COALESCE(JSON_CONTAINS(${t.changedFields}, JSON_QUOTE(${comment('field_key')})), 0) = ${sql.raw(isChanged ? '1' : '0')}`;

/** A Lead decision on the comment: one row per comment and role (P-2). */
const leadDecided = sql`EXISTS (SELECT 1 FROM ${id('comment_decisions')} ${id('lp_dec')} WHERE ${id('lp_dec')}.${id('comment_id')} = ${comment('id')} AND ${id('lp_dec')}.${id('role_code')} = ${lit('LEAD_ASSESSOR')})`;

/** The Lead approved the comment's field in the Lead assessment (Q-1, P-6). */
const fieldApproved = (ctx: LeadPendingContext) =>
  sql`EXISTS (SELECT 1 FROM ${id('assessment_field_validations')} ${id('lp_val')} INNER JOIN ${id('result_assessments')} ${id('lp_vrow')} ON ${id('lp_vrow')}.${id('id')} = ${id('lp_val')}.${id('assessment_id')} WHERE ${id('lp_vrow')}.${id('timeline_result_id')} = ${t.id} AND ${id('lp_vrow')}.${id('step_position')} = ${ctx.leadStep} AND ${id('lp_val')}.${id('field_key')} = ${comment('field_key')} AND ${id('lp_val')}.${id('validated')} = 1)`;

/** The Lead review finished: its row exists and is not `pending` (S-1, Q-6). */
const leadFinished = (ctx: LeadPendingContext) =>
  sql`(${ctx.leadRowStatus} IS NOT NULL AND ${ctx.leadRowStatus} <> ${lit('pending')})`;

/**
 * Decisions possible (DD-6, DD-11, P-14): the Lead step is open by date, or not
 * open yet and the membership was moved early; the membership is `pending`; the
 * Lead row is absent or `pending`. `ended_at` is not read, like `writeDecision`.
 * Closed, or no Lead step, reads "not possible". A membership level fact: no
 * comment column in it.
 */
function decisionsPossible(ctx: LeadPendingContext): SQL {
  const step =
    ctx.stepState === 'in_progress'
      ? null
      : ctx.stepState === 'upcoming'
        ? sql`${t.movedEarlyAt} IS NOT NULL`
        : sql.raw('1 = 0');
  const parts = [
    sql`${t.status} = ${lit('pending')}`,
    sql`(${ctx.leadRowStatus} IS NULL OR ${ctx.leadRowStatus} = ${lit('pending')})`,
  ];
  return all(...(step === null ? parts : [step, ...parts]));
}

/** Disagreed, in scope: an actionable field and a program state that needs the Lead (P-3). */
const disagreedInScope = (ctx: LeadPendingContext) =>
  all(actionableField(ctx), stateIn(DISAGREED_STATES));
/** Accepted unchanged, in scope: a core field, accepted by the program, key not changed (P-5, P-8). */
const acceptedUnchangedInScope = (ctx: LeadPendingContext) =>
  all(coreField(ctx), stateIn(ACCEPTED_STATES), changed(false));

/** `COUNT` of the thread comments that satisfy `predicate`, on round-2 rows only, where `gate` holds. */
function countThread(predicate: SQL, gate?: SQL): SQL {
  const round2 = sql`${t.entryRound} = 2`;
  return sql`CASE WHEN ${gate === undefined ? round2 : sql`${round2} AND ${gate}`} THEN (SELECT COUNT(*) FROM ${id('assessment_comments')} WHERE ${thread()} AND ${predicate}) ELSE 0 END`;
}

/** Disagreed pending: in scope, decisions possible, not decided by the Lead (design 2). */
export function leadDisagreedPendingSql(ctx: LeadPendingContext): SQL {
  return countThread(
    all(disagreedInScope(ctx), sql`NOT ${leadDecided}`),
    decisionsPossible(ctx),
  );
}

/** Accepted unchanged pending: also not approved by the Lead (Q-1). */
export function leadAcceptedUnchangedPendingSql(ctx: LeadPendingContext): SQL {
  return countThread(
    all(
      acceptedUnchangedInScope(ctx),
      sql`NOT ${leadDecided}`,
      sql`NOT ${fieldApproved(ctx)}`,
    ),
    decisionsPossible(ctx),
  );
}

/** Accepted changed: a core accepted comment whose field changed, with no Lead decision, while decisions are possible. */
export function leadAcceptedChangedSql(ctx: LeadPendingContext): SQL {
  return countThread(
    all(
      coreField(ctx),
      stateIn(ACCEPTED_STATES),
      changed(true),
      sql`NOT ${leadDecided}`,
    ),
    decisionsPossible(ctx),
  );
}

/** The two pending kinds added, for the sort and the filter (T-3). */
export function leadPendingSumSql(ctx: LeadPendingContext): SQL {
  return sql`(${leadDisagreedPendingSql(ctx)} + ${leadAcceptedUnchangedPendingSql(ctx)})`;
}

/** Decided: in scope and no longer pending: decided by the Lead, approved (accepted unchanged), or the Lead finished (S-1, Q-1, Q-6). */
export function leadDecidedSql(ctx: LeadPendingContext): SQL {
  return countThread(
    any(
      all(disagreedInScope(ctx), any(leadDecided, leadFinished(ctx))),
      all(
        acceptedUnchangedInScope(ctx),
        any(leadDecided, fieldApproved(ctx), leadFinished(ctx)),
      ),
    ),
  );
}

/** Total: decided or pending. An in-scope comment on a row where decisions are not possible and the Lead has not finished is in neither (RA-1). */
export function leadTotalSql(ctx: LeadPendingContext): SQL {
  const possible = decisionsPossible(ctx);
  return countThread(
    any(
      all(disagreedInScope(ctx), any(leadDecided, leadFinished(ctx), possible)),
      all(
        acceptedUnchangedInScope(ctx),
        any(leadDecided, fieldApproved(ctx), leadFinished(ctx), possible),
      ),
    ),
  );
}
