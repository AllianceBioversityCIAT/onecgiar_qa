// @akili-spec assessment/step-1-assessment
import type { AssessmentComment, AssessmentField, DecisionKind, LeadScope, ThreadItem } from '../api/assessment.models';

/*
 * T1 (bug trend, 3-dic-2026): the one place that says what a field of an assessment IS for the reader: green,
 * commented, escalated, handled, counted, blocking Finish, the mark the card draws, hidden when empty. F-009, F-029,
 * F-033, F-034 and P2-4138 came from rebuilding this rule in each surface. Pure: no injection, no clock. Every Review
 * surface (mapper, page, store, AI hook) reads these predicates; none rebuilds them.
 */

/**
 * Who reads the page, which decides what it offers: the round-1 assessor, the Lead (step 3), the TPB (step 4,
 * P2-3916) or the PPU (step 5, P2-3917).
 */
export type ReviewerMode = 'assessor' | 'lead' | 'tpb' | 'ppu';

/** The TPB and the PPU judge the escalation: no check, no comment, no delete; decisions only (P2-3916 § 2, P2-3917 § 2). */
export const isJudge = (mode: ReviewerMode): mode is 'tpb' | 'ppu' => mode === 'tpb' || mode === 'ppu';

export const isTpbKind = (kind: DecisionKind): boolean => kind === 'tpb_agree_program' || kind === 'tpb_agree_assessor';

/** The field takes a mark, a comment or a decision (the configuration assesses it). */
export const isAssessed = (f: Pick<AssessmentField, 'mode'>): boolean => f.mode === 'assessed';

/**
 * The green mark of a field (round-2 contract § 3): the stored mark, else the green carried from round 1. A round-1
 * view sends `effectiveValidated` equal to `validated`, or not at all (step-1 server): then the stored mark.
 * `validated` itself stays the stored row; every check, count and finish outcome reads this.
 */
export const isGreen = (f: Pick<AssessmentField, 'validated' | 'effectiveValidated'>): boolean => f.effectiveValidated ?? f.validated;

/** The comments that still stand (a withdrawn one says nothing any more). */
export const openComments = (f: Pick<AssessmentField, 'comments'>): readonly AssessmentComment[] =>
  f.comments.filter((c) => c.state !== 'withdrawn');

export const hasOpenComment = (f: Pick<AssessmentField, 'comments'>): boolean => f.comments.some((c) => c.state !== 'withdrawn');

/**
 * Round 2: a live `escalate` on the field, on a round-1 comment of its thread or on the Lead's own comment (a
 * withdrawn comment carries none). It keeps the field grey and lets Finish end `escalated` (contract § 4.3).
 */
export const isEscalated = (f: Pick<AssessmentField, 'thread' | 'comments'>): boolean =>
  (f.thread ?? []).some((t) => t.decision?.decision === 'escalate') ||
  f.comments.some((c) => c.state !== 'withdrawn' && c.decision?.decision === 'escalate');

/** Round 2 (Lead): the green is round 1's, unchanged, because the Lead stored nothing. */
export const isCarried = (f: Pick<AssessmentField, 'mode' | 'validated' | 'effectiveValidated' | 'carried'>): boolean =>
  isAssessed(f) && isGreen(f) && f.carried === true;

/**
 * The items a TPB or a PPU judges. TPB: the escalated comments (also once decided or finished). PPU: the cases, the
 * items the TPB sided with the assessor on (also once Done).
 */
export function isCase(t: ThreadItem, mode: ReviewerMode): boolean {
  if (mode === 'ppu') return t.state === 'tpb_sided_assessor' || t.state === 'done' || t.decision?.decision === 'ppu_done';
  return t.state === 'escalated' || t.state === 'tpb_sided_program' || t.state === 'tpb_sided_assessor' || (!!t.decision && isTpbKind(t.decision.decision));
}

/** Still waiting for the caller: an escalated item with no TPB decision; a case not Done. */
export function isOpenCase(t: ThreadItem, mode: ReviewerMode): boolean {
  if (mode === 'ppu') return t.state === 'tpb_sided_assessor' && t.decision?.decision !== 'ppu_done';
  return t.state === 'escalated' && !t.decision;
}

/** Who reads the field and in which round (`view.round`; absent on a step-1 server = round 1). */
export interface FieldReader {
  readonly round?: 1 | 2;
  readonly mode: ReviewerMode;
  /**
   * Round 2, Lead (FR-11, DD-8): how far the review reaches. `all` = a result not finished in round 1: every Assessed
   * field the page offers (the server's `actionable`) blocks Finish, not only the core ones. Absent = `core`. The TPB
   * and the PPU never read it (core only).
   */
  readonly scope?: LeadScope;
}

/** The field is part of the reader's review: an Assessed core field, or any Assessed field in the `all` scope. */
export const inScope = (f: Pick<AssessmentField, 'mode' | 'core'>, scope: LeadScope | undefined): boolean =>
  isAssessed(f) && (f.core || scope === 'all');

/**
 * The green/grey mark the card draws beside the field (FR-9, FR-23: icon and accessible name, never color alone). A comment
 * is NOT a third mark: it is its own chip beside this one (`FieldState.commented`), because a field can be approved and
 * commented at once (Santi, 10-dic-2026, F-009 / F-029).
 */
export type FieldMark = 'validated' | 'not_validated';

export interface FieldState {
  /** The configuration assesses the field (`mode` as the surface passes it: context fields arrive as `view`). */
  readonly assessed: boolean;
  /** An Assessed core field. */
  readonly core: boolean;
  /** The effective green (`isGreen`). */
  readonly green: boolean;
  /** Round 2: the green carried from round 1, unchanged. */
  readonly carried: boolean;
  /** Comments that still stand. */
  readonly openComments: number;
  /** Round 2: a live escalate on the field. */
  readonly escalated: boolean;
  /**
   * The field counts in the reader's progress at all: every Assessed field, except for the TPB / PPU, who count only
   * the fields carrying an escalated item / a case (the others are not theirs to judge).
   */
  readonly counted: boolean;
  /**
   * Done for the reader ("resolved", the opposite of "pending"): round 1, green or commented (F-009); round 2 (the
   * Lead), green or escalated; the TPB / PPU, no escalated item or case left undecided on it. Only meaningful when
   * `assessed`.
   */
  readonly handled: boolean;
  /**
   * The Theory of Change "N reviewed": round 1 (the assessor) reads `handled`; round 2 and the TPB / PPU count the
   * green only (287de34 kept that on purpose). NOT `handled` in round 2: an escalated ToC field is neither reviewed
   * nor pending there (reported, T1).
   */
  readonly tocReviewed: boolean;
  /**
   * Finish is refused while this field stays so (the server's `endOnFinish` / `endRoundTwoOnFinish`): a core field not
   * `handled`. The PPU has no Finish: never.
   */
  readonly blocksFinish: boolean;
  /** The green/grey mark the card draws: null on a field that is not assessed. Always shown, comment or not. */
  readonly mark: FieldMark | null;
  /** The "Commented" chip, shown beside the mark when an open comment stands on an assessed field (F-029, 10-dic). */
  readonly commented: boolean;
  /**
   * F-033: hidden when its value is empty (the caller judges the value): Reporting does not require it for this result
   * (`required: false`; absent = always shown), it is not an Assessed core field, and it carries no comment (any,
   * withdrawn too) nor round-1 thread.
   */
  readonly hiddenWhenEmpty: boolean;
}

/** Done for the reader (see `FieldState.handled`). */
export function isHandled(f: AssessmentField, reader: FieldReader): boolean {
  if (isJudge(reader.mode)) return !(f.thread ?? []).some((t) => isOpenCase(t, reader.mode));
  if (reader.round === 2) return isGreen(f) || isEscalated(f);
  return isGreen(f) || hasOpenComment(f);
}

/** The mark the card draws (see `FieldState.mark`); it does not depend on the reader. */
export function fieldMark(f: AssessmentField): FieldMark | null {
  if (!isAssessed(f)) return null;
  return isGreen(f) ? 'validated' : 'not_validated';
}

/** F-033: hidden when its value is empty (see `FieldState.hiddenWhenEmpty`); it does not depend on the reader. */
export const isHiddenWhenEmpty = (f: AssessmentField): boolean =>
  f.required === false && !(isAssessed(f) && f.core) && f.comments.length === 0 && !f.thread?.length;

/** The state of one field for one reader. The one rule every Review surface reads (T1). */
export function fieldState(f: AssessmentField, reader: FieldReader): FieldState {
  const assessed = isAssessed(f);
  const green = isGreen(f);
  const judge = isJudge(reader.mode);
  const handled = isHandled(f, reader);
  const core = assessed && f.core;
  return {
    assessed,
    core,
    green,
    carried: isCarried(f),
    openComments: openComments(f).length,
    escalated: isEscalated(f),
    counted: assessed && (!judge || (f.thread ?? []).some((t) => isCase(t, reader.mode))),
    handled,
    tocReviewed: judge || reader.round === 2 ? green : handled,
    // P-16: the scope decides which Assessed fields the server's finish checks (`isActionable(field, scope)`); the TPB's
    // own rule stays core-only (`mode` 'tpb' never carries `scope`).
    blocksFinish: reader.mode !== 'ppu' && inScope(f, reader.scope) && !handled,
    mark: fieldMark(f),
    commented: assessed && hasOpenComment(f),
    hiddenWhenEmpty: isHiddenWhenEmpty(f),
  };
}
