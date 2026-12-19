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
export const isStanding = (c: Pick<AssessmentComment, 'state'>): boolean => c.state !== 'withdrawn';

export const openComments = (f: Pick<AssessmentField, 'comments'>): readonly AssessmentComment[] => f.comments.filter(isStanding);

export const hasOpenComment = (f: Pick<AssessmentField, 'comments'>): boolean => f.comments.some(isStanding);

/**
 * Round 2: a live `escalate` on the field, on a round-1 comment of its thread or on the Lead's own comment (a
 * withdrawn comment carries none). It keeps the field grey and lets Finish end `escalated` (contract § 4.3).
 */
export const isEscalated = (f: Pick<AssessmentField, 'thread' | 'comments'>): boolean =>
  (f.thread ?? []).some((t) => t.decision?.decision === 'escalate') ||
  f.comments.some((c) => c.state !== 'withdrawn' && c.decision?.decision === 'escalate');

/**
 * QA-02 (a), round 2: a live `not_implemented` on a round-1 comment of the field's thread (the Lead never takes it on
 * its own comment). It keeps the field grey like an escalate, and the case goes to the PPU, not to the TPB.
 */
export const isNotImplemented = (f: Pick<AssessmentField, 'thread'>): boolean =>
  (f.thread ?? []).some((t) => t.decision?.decision === 'not_implemented');

/**
 * QA-02 (a): the Lead highlighted the field, by an escalate or a not-implemented. ONE rule for "grey, cannot turn
 * green, handled, no agree beside it" (the server's `escalatedFieldKeys`): every such check reads this, not
 * `isEscalated`, which only tells where the case goes (the TPB).
 */
export const isHighlighted = (f: Pick<AssessmentField, 'thread' | 'comments'>): boolean => isEscalated(f) || isNotImplemented(f);

/** Which highlight the words of the page name: an escalate wins (the result goes to the TPB first); null = none. */
export type HighlightKind = 'escalate' | 'not_implemented';
export const highlightOf = (f: Pick<AssessmentField, 'thread' | 'comments'>): HighlightKind | null =>
  isEscalated(f) ? 'escalate' : isNotImplemented(f) ? 'not_implemented' : null;

/**
 * The Lead's ruling on a thread item whoever reads it: `leadDecision` on a TPB's or a PPU's thread, the item's own
 * `decision` on the Lead's (and on the thread an Admin with no acting role reads). Null = none, or not a highlight.
 */
export function leadRulingOf(t: Pick<ThreadItem, 'decision' | 'leadDecision'>): HighlightKind | null {
  const kind = t.leadDecision?.decision ?? t.decision?.decision;
  return kind === 'escalate' || kind === 'not_implemented' ? kind : null;
}

/**
 * QA-02 (a): the Lead's highlights on these fields are not-implemented decisions and no escalate, so its `escalated`
 * end sent the result straight to the PPU and the TPB never covers it (front contract § 4: a TPB route is never read
 * from the status alone). Reads the Lead's ruling whoever the thread was built for (`leadRulingOf`), and the Lead's own
 * escalated comment.
 */
export function leadSentStraightToPpu(fields: readonly Pick<AssessmentField, 'thread' | 'comments'>[]): boolean {
  const rulings = fields.flatMap((f) => (f.thread ?? []).map(leadRulingOf));
  const ownEscalate = fields.some((f) => f.comments.some((c) => c.state !== 'withdrawn' && c.decision?.decision === 'escalate'));
  return rulings.includes('not_implemented') && !rulings.includes('escalate') && !ownEscalate;
}

/**
 * The ONE mark of a thread item still waiting for the reader's decision (lead-review-mg-feedback item 1): the mapper's
 * `pending` (the "to decide" counter, the thread opening by itself) and, for the Lead, the green that the server
 * refuses (`awaitsLeadDecision`) both read it. An accepted comment is decidable (escalate only) without its decision
 * being due, so `decisionRequired` decides; absent (a server before that change) it falls back to `decidable`, as
 * before. Never read `decidable` / `choices` for "undecided" elsewhere.
 */
export const isPendingItem = (t: Pick<ThreadItem, 'decidable' | 'decision' | 'decisionRequired'>): boolean =>
  (t.decisionRequired ?? t.decidable) && !t.decision;

/**
 * Round 2 (Lead): a round-1 comment of the field's thread is still pending (`isPendingItem`). The server refuses a
 * green write naming such a field, the whole request (409 `ASSESSMENT_CORE_COMMENT_UNDECIDED`, FR-8 *none*), so no
 * green write may send it.
 */
export const awaitsLeadDecision = (f: Pick<AssessmentField, 'thread'>): boolean => (f.thread ?? []).some(isPendingItem);

/** Round 2 (Lead): the green is round 1's, unchanged, because the Lead stored nothing. */
export const isCarried = (f: Pick<AssessmentField, 'mode' | 'validated' | 'effectiveValidated' | 'carried'>): boolean =>
  isAssessed(f) && isGreen(f) && f.carried === true;

/** The states of a case the PPU still has to close: the TPB sided with the assessor, or (QA-02 a) the Lead marked it not implemented. */
const isPpuCaseState = (state: ThreadItem['state']): boolean => state === 'tpb_sided_assessor' || state === 'not_implemented';

/**
 * The items a TPB or a PPU judges. TPB: the escalated comments (also once decided or finished); a not-implemented
 * comment is never the TPB's (context only, QA-02 a). PPU: the cases, the items the TPB sided with the assessor on or
 * the Lead marked not implemented (also once Done).
 */
export function isCase(t: ThreadItem, mode: ReviewerMode): boolean {
  if (mode === 'ppu') return isPpuCaseState(t.state) || t.state === 'done' || t.decision?.decision === 'ppu_done';
  return t.state === 'escalated' || t.state === 'tpb_sided_program' || t.state === 'tpb_sided_assessor' || (!!t.decision && isTpbKind(t.decision.decision));
}

/** Still waiting for the caller: an escalated item with no TPB decision; a case not Done. */
export function isOpenCase(t: ThreadItem, mode: ReviewerMode): boolean {
  if (mode === 'ppu') return isPpuCaseState(t.state) && t.decision?.decision !== 'ppu_done';
  return t.state === 'escalated' && !t.decision;
}

/** Who reads the field and in which round (`view.round`; absent on a step-1 server = round 1). */
export interface FieldReader {
  readonly round?: 1 | 2;
  readonly mode: ReviewerMode;
  /**
   * How far Finish reaches (read only by `blocksFinish`, never by a show rule). `all`: every Assessed field the page shows
   * blocks Finish, not only the core ones. Absent = `core`. Two readers carry `all`:
   * - Round 2, Lead (FR-11, DD-8): a result not finished in round 1, every Assessed field the page offers (the server's
   *   `actionable`).
   * - Round 1 with step 1 not known to be closed (changes/round-one-finish-all-fields, DD-3): the server's sign-off asks
   *   every Assessed field the page draws and looks at no role, so the mapper (`toReviewVm`) passes `all` whoever reads.
   * The TPB and the PPU never read it (core only, round 2).
   */
  readonly scope?: LeadScope;
}

/** The field is part of the reader's review: an Assessed core field, or any Assessed field in the `all` scope. */
export const inScope = (f: Pick<AssessmentField, 'mode' | 'core'>, scope: LeadScope | undefined): boolean =>
  isAssessed(f) && (f.core || scope === 'all');

/** The mark the card draws beside the field (FR-9, FR-23: icon and accessible name, never color alone). */
export type FieldMark = 'validated' | 'not_validated' | 'commented';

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
   * Lead), green or highlighted (escalated or not implemented); the TPB / PPU, no escalated item or case left undecided on it. Only meaningful when
   * `assessed`.
   */
  readonly handled: boolean;
  /**
   * The Theory of Change "N reviewed": round 1 (the assessor) reads `handled`; round 2 and the TPB / PPU count the
   * green only (287de34 kept that on purpose). NOT `handled` in round 2: an escalated (or not-implemented) ToC field
   * is neither reviewed nor pending there (reported, T1).
   */
  readonly tocReviewed: boolean;
  /**
   * Finish is refused while this field stays so: an Assessed field of the reader's `scope` that is not `handled`: a core
   * field with the `core` scope (round 2's `endRoundTwoOnFinish`), any Assessed field with `all` (the round-1 sign-off's
   * `unreviewedKeys`, the Lead's `all` scope). The PPU has no Finish: never. The mapper decides which fields reach here
   * (hidden ones are not built), so a hidden empty optional field is never counted.
   */
  readonly blocksFinish: boolean;
  /** The mark the card draws: null on a field that is not assessed; a commented field carries the comment mark only (F-029). */
  readonly mark: FieldMark | null;
  /**
   * F-033: hidden when its value is empty (the caller judges the value): Reporting does not require it for this result
   * (`required: false`; absent = always shown), it is not an Assessed core field, it carries no comment (any,
   * withdrawn too) nor round-1 thread, and Reporting did not change it (`changedInReporting`, see `staysOnPage`).
   */
  readonly hiddenWhenEmpty: boolean;
}

/** Done for the reader (see `FieldState.handled`). */
export function isHandled(f: AssessmentField, reader: FieldReader): boolean {
  if (isJudge(reader.mode)) return !(f.thread ?? []).some((t) => isOpenCase(t, reader.mode));
  if (reader.round === 2) return isGreen(f) || isHighlighted(f);
  return isGreen(f) || hasOpenComment(f);
}

/** The mark the card draws (see `FieldState.mark`); it does not depend on the reader. */
export function fieldMark(f: AssessmentField): FieldMark | null {
  if (!isAssessed(f)) return null;
  return hasOpenComment(f) ? 'commented' : isGreen(f) ? 'validated' : 'not_validated';
}

/**
 * A field no hiding rule may take off the page (F-033's empty rule and the ToC Yes/No share it, so they cannot drift):
 * an Assessed core field (Finish needs it reachable), one carrying a comment (any, withdrawn too) or a round-1 thread,
 * and one Reporting changed (`changedInReporting`). The last one matters in round 1 (reopen-step-one FR-6): after a
 * re-lock the tag can sit on ANY field, also an empty optional one the program has just filled in Reporting, and the
 * tag with its current value is what the assessor has to see. Round 2 sends the tag on actionable fields only.
 */
const staysOnPage = (f: AssessmentField): boolean =>
  (isAssessed(f) && f.core) || f.comments.length > 0 || !!f.thread?.length || !!f.changedInReporting;

/** F-033: hidden when its value is empty (see `FieldState.hiddenWhenEmpty`); it does not depend on the reader. */
export const isHiddenWhenEmpty = (f: AssessmentField): boolean => f.required === false && !staysOnPage(f);

/** The answer of the result's one `toc.planned_result` Yes/No: `null` when empty or not recognised (nothing is hidden). */
export type PlannedBranch = 'yes' | 'no' | null;

/** The key of the ToC Yes/No every other ToC question hangs from (Santi, 10-dic-2026: one answer per result). */
export const PLANNED_RESULT_KEY = 'toc.planned_result';

/**
 * The ToC questions each answer drops: `Yes` drops the No-branch ones (financial resources, narrative), `No` drops the
 * entries. `contributors.science_programs` carries its own Yes/No per program: never here.
 */
const HIDDEN_ON: Readonly<Record<'yes' | 'no', readonly string[]>> = {
  yes: ['toc.program_invested_financial_resources', 'toc.narrative'],
  no: ['toc.entries'],
};

/** Reads the raw `toc.planned_result` value (`true`, `"Yes"`, `1`, `"1"`, `"no"`, `false`, `0`…); anything else is `null`. */
export function plannedBranch(value: unknown): PlannedBranch {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : value;
  if (v === true || v === 1 || v === 'true' || v === 'yes' || v === '1') return 'yes';
  if (v === false || v === 0 || v === 'false' || v === 'no' || v === '0') return 'no';
  return null;
}

/**
 * The field does not apply on the answer of `toc.planned_result` (`Yes` drops the No-branch questions, `No` drops the
 * entries). Same exemptions as `isHiddenWhenEmpty` (`staysOnPage`): never an Assessed core field (Finish needs it
 * reachable: the server asks the configuration's core fields whatever this answer is), never one carrying a comment (any,
 * withdrawn too) or a round-1 thread, and never one Reporting changed. It does not look at the value.
 */
export const isHiddenByPlannedResult = (f: AssessmentField, branch: PlannedBranch): boolean =>
  branch !== null && HIDDEN_ON[branch].includes(f.key) && !staysOnPage(f);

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
    hiddenWhenEmpty: isHiddenWhenEmpty(f),
  };
}
