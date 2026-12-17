// @akili-spec escalation/round-2

// The round-2 end rules (design 7, DD-5, FR-11, FR-12, FR-13): a thin mapping
// over the round-1 end rule in `assessment-rules.ts`, which stays unchanged.
// Pure; the inputs are core-field facts only, so a non-core comment can never
// change the outcome.
import type { CommentState } from '../database/drizzle/schema/assessment-comments.js';
import { RoleCode } from '../users/permissions.js';
import {
  endAfterValidation,
  endOnFinish,
  type CoreFieldState,
} from './assessment-rules.js';

/** The two facts of a configured field that `isActionable` reads. */
export interface ConfiguredField {
  visibility: string;
  isCore: boolean;
}

/**
 * @akili-spec changes/round-one-shared-assessment (FR-11, DD-8): how far the
 * Lead's round-2 review reaches. `core` (the default, and always the TPB's and
 * the PPU's) keeps the Assessed core fields; `all` is a result not finished in
 * round 1 and reaches every Assessed field.
 */
export type LeadScope = 'core' | 'all';

/**
 * FR-11 (changes/round-one-shared-assessment, DD-8): the scope of the Lead of a
 * round-2 membership, from how its previous membership ended. `all` only after
 * `not_finished`; every other result stays `core`.
 */
export function leadScopeOf(previousEndReason: string | null): LeadScope {
  return previousEndReason === 'not_finished' ? 'all' : 'core';
}

/**
 * FR-3: only an Assessed core field of the pinned version accepts a round-2 write; every other field is context.
 * With `scope = all` (FR-11) every Assessed field does.
 */
export function isActionable(
  field: ConfiguredField,
  scope: LeadScope = 'core',
): boolean {
  return field.visibility === 'assessed' && (scope === 'all' || field.isCore);
}

/** One core field of a round-2 assessment, as the end rule sees it. */
export interface RoundTwoCoreFact {
  key: string;
  /** Effectively green: stored validation, or carried green from round 1. */
  effectiveGreen: boolean;
  /** Carries an `escalate` Lead decision (on a round-1 comment or the Lead's own). */
  escalated: boolean;
}

/** FR-11: a grey core field without an `escalate` decision blocks Finish. */
export interface CoreUndecided {
  error: 'core_undecided';
  fieldKeys: readonly string[];
}

export type RoundTwoFinishOutcome =
  'quality_assessed' | 'escalated' | CoreUndecided;

export type RoundTwoWriteOutcome = 'quality_assessed' | 'none';

function toCoreStates(core: readonly RoundTwoCoreFact[]): CoreFieldState[] {
  return core.map((field) => ({
    key: field.key,
    validated: field.effectiveGreen,
    commented: field.escalated,
  }));
}

/** On Finish (FR-11, FR-12, FR-13): never `returned`; the round-1 `returned` is `escalated`. */
export function endRoundTwoOnFinish(
  core: readonly RoundTwoCoreFact[],
): RoundTwoFinishOutcome {
  const outcome = endOnFinish(toCoreStates(core));
  if (outcome === 'returned') return 'escalated';
  if (typeof outcome === 'object') {
    return { error: 'core_undecided', fieldKeys: outcome.fieldKeys };
  }
  return outcome;
}

/** After a write (FR-12): round > 1, so comments are not read. */
export function endRoundTwoAfterWrite(
  core: readonly RoundTwoCoreFact[],
): RoundTwoWriteOutcome {
  return endAfterValidation(toCoreStates(core));
}

/** The round-1 facts about one core field that decide a carried green (FR-7, DD-4). */
export interface RoundOneFacts {
  /** The previous membership's step-1 validation of the field is green. */
  green: boolean;
  /** A round-1 comment (not withdrawn, not deleted) is on the field. */
  commented: boolean;
  /** The field's key is in the membership's `changed_fields`. */
  changed: boolean;
}

/**
 * FR-7, DD-4: the stored validation wins; with none, a field starts green when
 * it was green in round 1, carries no round-1 comment and did not change.
 * Computed on read, never copied (no write on read).
 */
export function effectiveGreen(
  stored: boolean | undefined,
  roundOne: RoundOneFacts,
): boolean {
  return stored ?? (roundOne.green && !roundOne.commented && !roundOne.changed);
}

/** The green was carried: nothing is stored and the round-1 facts made it green. */
export function isCarriedGreen(
  stored: boolean | undefined,
  roundOne: RoundOneFacts,
): boolean {
  return stored === undefined && effectiveGreen(stored, roundOne);
}

export type DecisionChoice =
  | 'agree_program'
  | 'escalate'
  | 'not_implemented';

/** The comment a Lead may decide on: a round-1 comment, or the Lead's own round-2 one. */
export interface DecidableComment {
  origin: 'round_one' | 'lead_round_two';
  state: CommentState;
  /** `deleted_at` is set (FR-10). */
  deleted: boolean;
}

// @akili-spec changes/lead-review-mg-feedback (DD-1): two lists. A *required* comment must be decided before its field can be validated; an *optional* one (accepted by the program) the Lead may only escalate, and it never blocks.
const REQUIRED_DECISION_STATES: readonly CommentState[] = [
  'disagreed',
  'open',
  'clarification_requested',
];
// @akili-spec changes/lead-review-mg-feedback (LRM-R-1)
const OPTIONAL_DECISION_STATES: readonly CommentState[] = [
  'accepted',
  'accepted_with_comment',
];

/** LRM-R-2, LRM-R-4: a comment in this state must be decided; an accepted one never is required. */
export function isDecisionRequired(state: CommentState): boolean {
  return REQUIRED_DECISION_STATES.includes(state);
}

/**
 * Design 7: what the caller may decide on a comment; empty = not decidable.
 * Only a Lead decides. A round-1 comment in `disagreed`, `open` or
 * `clarification_requested` takes both choices; one the program accepted
 * (`accepted`, `accepted_with_comment`) takes `escalate` on a core field only
 * (LRM-R-1); the Lead's own round-2 comment
 * takes `escalate` only while it is `open` (none once withdrawn or moved by the end); anything else, none. The field must be actionable.
 * @akili-spec changes/lead-not-implemented-highlight (LNI-R-1, DD-6): an accepted core comment also takes `not_implemented` when the timeline has a PPU step (`timelineHasPpuStep`); without one the Lead may only escalate.
 * `escalate` is offered on a core field only, whatever the scope (design 7.7, amended 2026-12-09).
 */
export function isDecidable(
  comment: DecidableComment,
  field: ConfiguredField,
  role: string | null,
  scope: LeadScope = 'core',
  timelineHasPpuStep: boolean,
): readonly DecisionChoice[] {
  if (role !== RoleCode.LEAD_ASSESSOR) return [];
  if (comment.deleted || !isActionable(field, scope)) return [];
  if (comment.origin === 'lead_round_two') {
    // `open` only: the end moves a decided own comment to `escalated`, and a withdrawn one has left.
    return comment.state === 'open' && field.isCore ? ['escalate'] : [];
  }
  if (OPTIONAL_DECISION_STATES.includes(comment.state)) {
    // LRM-R-1: escalate only, on a core field in any scope; there is nothing to agree with (DD-2).
    if (!field.isCore) return [];
    return timelineHasPpuStep ? ['escalate', 'not_implemented'] : ['escalate'];
  }
  if (!isDecisionRequired(comment.state)) return [];
  // Escalation stays core-only (design 7.7): the TPB and the PPU act on core fields only, so an escalated non-core field would reach nobody.
  return field.isCore ? ['agree_program', 'escalate'] : ['agree_program'];
}

/**
 * FR-8 (HITL O-1): the core fields among `fieldKeys` that carry a live round-1
 * comment the Lead must decide (`disagreed`, `open`, `clarification_requested`)
 * with no live decision yet. An accepted comment never counts (LRM-R-2). `comments` are the live (not withdrawn, not
 * deleted) comments of the round-1 assessment; `decidedCommentIds` those with a
 * decision. Sorted ascending; empty = nothing blocks. `fieldKeys` are the
 * caller's own targets, already cut to the Lead's scope (FR-11), so every key
 * counts as actionable here whatever its `isCore`.
 */
export function undecidedCommentFields(
  comments: readonly { id: number; fieldKey: string; state: CommentState }[],
  decidedCommentIds: ReadonlySet<number>,
  fieldKeys: ReadonlySet<string>,
): string[] {
  const core: ConfiguredField = { visibility: 'assessed', isCore: true };
  const blocked = new Set<string>();
  for (const comment of comments) {
    if (!fieldKeys.has(comment.fieldKey)) continue;
    if (decidedCommentIds.has(comment.id)) continue;
    if (!isDecisionRequired(comment.state)) continue;
    const choices = isDecidable(
      { origin: 'round_one', state: comment.state, deleted: false },
      core,
      RoleCode.LEAD_ASSESSOR,
      'core',
      false, // only required states reach here, and they never offer not_implemented
    );
    if (choices.length > 0) blocked.add(comment.fieldKey);
  }
  return [...blocked].sort();
}

// ---- Step 4: the Third-Party Broker (escalation/round-2-tpb) ----------------

export type TpbChoice = 'tpb_agree_program' | 'tpb_agree_assessor';

/** The two TPB decisions (P2-3916 AC5), in the order the front offers them. */
export const TPB_CHOICES: readonly TpbChoice[] = [
  'tpb_agree_program',
  'tpb_agree_assessor',
];

/**
 * FR-3: what a TPB may decide on a comment; empty = not decidable. Only an
 * `escalated` comment (a round-1 one or the Lead's own) that is not deleted,
 * on an actionable (core) field, takes the two TPB choices.
 */
export function isTpbDecidable(
  comment: { state: CommentState; deleted: boolean },
  field: ConfiguredField,
  role: string | null,
): readonly TpbChoice[] {
  if (role !== RoleCode.TPB) return [];
  if (comment.deleted || !isActionable(field, 'core')) return [];
  return comment.state === 'escalated' ? TPB_CHOICES : [];
}

/** One live escalated comment of a field, with the TPB's decision on it (`null` = none). */
export interface TpbItem {
  commentId: number;
  fieldKey: string;
  decision: string | null;
}

/**
 * FR-6, DD-T8: the step-4 green of a field from its escalated items. Green
 * when every item sides with the program; grey when one is undecided or sides
 * with the assessor. `null` when the field has no escalated item: the TPB
 * has nothing to say on it and its green is the step-3 one.
 */
export function tpbFieldGreen(
  items: readonly TpbItem[],
  hasLiveNi: boolean,
): boolean | null {
  // @akili-spec changes/lead-not-implemented-highlight (LNI-R-2): a live not_implemented case keeps the field grey, even with no escalated item.
  if (hasLiveNi) return false;
  if (items.length === 0) return null;
  return items.every((item) => item.decision === 'tpb_agree_program');
}

/** FR-8: the fields with an escalated item the TPB has not decided, sorted; empty = Finish may run. */
export function tpbUndecidedFields(items: readonly TpbItem[]): string[] {
  return [
    ...new Set(
      items.filter((item) => item.decision === null).map((i) => i.fieldKey),
    ),
  ].sort();
}

// ---- Step 5: the PPU (escalation/round-2-ppu) --------------------------------

export type PpuChoice = 'ppu_done';

/** The one PPU decision (P2-3917 AC4). */
export const PPU_CHOICES: readonly PpuChoice[] = ['ppu_done'];

/**
 * FR-3: what a PPU may decide on a comment; empty = not decidable. Only a
 * case (`tpb_sided_assessor`: the TPB sided with the assessor; or
 * `not_implemented`: the Lead sent it straight to the PPU) that is not
 * deleted, on an actionable (core) field, takes `ppu_done`.
 */
export function isPpuDecidable(
  comment: { state: CommentState; deleted: boolean },
  field: ConfiguredField,
  role: string | null,
): readonly PpuChoice[] {
  if (role !== RoleCode.PPU) return [];
  if (comment.deleted || !isActionable(field, 'core')) return [];
  // @akili-spec changes/lead-not-implemented-highlight (LNI-R-5)
  return comment.state === 'tpb_sided_assessor' ||
    comment.state === 'not_implemented'
    ? PPU_CHOICES
    : [];
}

/** One live PPU case of a field, with the PPU's decision on it (`null` = not Done). */
export interface PpuCase {
  commentId: number;
  fieldKey: string;
  decision: string | null;
}

/**
 * FR-6: the step-5 green of a field from its cases: green once every case on
 * it is Done. `null` when the field has no case: its green is the step-4 one.
 */
export function ppuFieldGreen(cases: readonly PpuCase[]): boolean | null {
  if (cases.length === 0) return null;
  return cases.every((item) => item.decision === 'ppu_done');
}

/** FR-6: the cases not Done yet; empty = no PPU case is pending. */
export function ppuOpenCases(cases: readonly PpuCase[]): PpuCase[] {
  return cases.filter((item) => item.decision !== 'ppu_done');
}

/**
 * FR-6 (AC7): the result ends Quality Assessed when no case is open and every
 * core field is effectively green. Never by itself: only after a Done.
 */
export function ppuEnds(
  cases: readonly PpuCase[],
  coreGreens: readonly boolean[],
): boolean {
  return ppuOpenCases(cases).length === 0 && coreGreens.every(Boolean);
}
