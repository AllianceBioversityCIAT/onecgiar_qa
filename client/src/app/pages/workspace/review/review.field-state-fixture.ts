// @akili-spec assessment/step-1-assessment
// Test table (T1): field × reader × round × step state, with the state each one must have. Read by the domain spec
// (`core/domain/field-state.spec.ts`, against `fieldState`) and by the Review parity spec (`review.field-state.spec.ts`, against
// what `toReviewVm` draws and counts), so the function and the page cannot drift apart again.
import type { AssessmentField } from '../../../core/api/assessment.models';
import type { FieldMark, FieldReader } from '../../../core/domain/field-state';
import { comment, field } from './review.api-fixture';
import { threadItem } from './review.round2-fixture';

export interface FieldStateCase {
  readonly name: string;
  readonly reader: FieldReader;
  readonly field: AssessmentField;
  readonly expect: {
    readonly counted: boolean;
    readonly handled: boolean;
    readonly blocksFinish: boolean;
    readonly mark: FieldMark | null;
    readonly tocReviewed: boolean;
    readonly hiddenWhenEmpty: boolean;
  };
}

const at = '2026-11-30T10:00:00.000Z';
const core = (over: Partial<AssessmentField> = {}): AssessmentField => field({ key: 'general.title', label: 'Title of Result', core: true, ...over });
const open = comment({ fieldKey: 'general.title' });
const withdrawn = comment({ id: 2, fieldKey: 'general.title', state: 'withdrawn', withdrawnAt: at });
const escalate = { decision: 'escalate' as const, body: 'Goes to TPB.', decidedAt: at };
/** QA-02 (a): the Lead's "Not implemented" on an accepted comment (it goes to the PPU). */
const notImplemented = { decision: 'not_implemented' as const, body: 'Accepted, but the value is the same.', decidedAt: at };
/** The accepted round-1 comment that takes it: its decision is optional (`decisionRequired` false). */
const accepted = { state: 'accepted' as const, choices: ['escalate', 'not_implemented'] as const, decisionRequired: false };

// changes/round-one-finish-all-fields (DD-3): the page reads round 1 (step 1 open) with the `all` finish scope: the server's
// sign-off asks every shown Assessed field, core or not. Show rules do not read it, so the hiding rows keep their values.
const R1: FieldReader = { round: 1, mode: 'assessor', scope: 'all' };
const STEP1: FieldReader = { mode: 'assessor', scope: 'all' };
const LEAD: FieldReader = { round: 2, mode: 'lead' };
/** FR-11: a result not finished in round 1: every Assessed field is the Lead's. */
const LEAD_ALL: FieldReader = { round: 2, mode: 'lead', scope: 'all' };
const TPB: FieldReader = { round: 2, mode: 'tpb' };
const PPU: FieldReader = { round: 2, mode: 'ppu' };

const base = { counted: true, handled: false, blocksFinish: false, mark: 'not_validated' as FieldMark | null, tocReviewed: false, hiddenWhenEmpty: false };

export const FIELD_STATE_CASES: readonly FieldStateCase[] = [
  // ---- Round 1, the assessor (step 1) ----
  { name: 'R1 core grey, no comment: pending, blocks Finish', reader: R1, field: core(), expect: { ...base, blocksFinish: true } },
  { name: 'R1 core green: handled', reader: R1, field: core({ validated: true }), expect: { ...base, handled: true, mark: 'validated', tocReviewed: true } },
  {
    name: 'R1 core grey with an open comment: handled (F-009), comment mark only (F-029)',
    reader: R1,
    field: core({ comments: [open] }),
    expect: { ...base, handled: true, mark: 'commented', tocReviewed: true },
  },
  {
    name: 'R1 core green with an open comment: comment mark only (F-029)',
    reader: R1,
    field: core({ validated: true, comments: [open] }),
    expect: { ...base, handled: true, mark: 'commented', tocReviewed: true },
  },
  {
    name: 'R1 core grey with a withdrawn comment: pending again, blocks Finish (P2-4138)',
    reader: R1,
    field: core({ comments: [withdrawn] }),
    expect: { ...base, blocksFinish: true },
  },
  { name: 'R1 Assessed not core, grey: pending, blocks Finish (the round-1 sign-off asks every shown Assessed field)', reader: R1, field: core({ core: false }), expect: { ...base, blocksFinish: true } },
  {
    name: 'R1 view field: not counted, no mark',
    reader: R1,
    field: core({ mode: 'view', core: false }),
    expect: { ...base, counted: false, mark: null },
  },
  { name: 'step-1 server (no round): read as round 1', reader: STEP1, field: core({ comments: [open] }), expect: { ...base, handled: true, mark: 'commented', tocReviewed: true } },
  // ---- F-033: hidden when empty ----
  {
    // `blocksFinish` is the reader's rule on a field the caller built; a hidden field is never built (the page drops it, so nothing is named: see review.field-state.spec.ts, DD-5 rows).
    name: 'R1 empty field Reporting does not require: hidden when empty',
    reader: R1,
    field: core({ core: false, required: false, value: null }),
    expect: { ...base, blocksFinish: true, hiddenWhenEmpty: true },
  },
  {
    name: 'R1 empty core field Reporting does not require: never hidden (Finish needs it)',
    reader: R1,
    field: core({ required: false, value: null }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R1 empty optional field with a withdrawn comment: never hidden, and not reviewed: blocks Finish (J-9)',
    reader: R1,
    field: core({ core: false, required: false, value: null, comments: [withdrawn] }),
    expect: { ...base, blocksFinish: true },
  },
  // reopen-step-one FR-6 (T-10): the program changed the field in Reporting before the re-lock.
  {
    name: 'R1 empty optional field marked "Changed in Reporting Tool": never hidden (the tag and the current value must be seen), blocks Finish',
    reader: R1,
    field: core({ core: false, required: false, value: null, changedInReporting: { detectedAt: at, value: 'Filled in after the release' } }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R1 empty optional view field marked "Changed in Reporting Tool", Reporting down (no value): never hidden',
    reader: R1,
    field: core({ mode: 'view', core: false, required: false, value: null, changedInReporting: { detectedAt: at } }),
    expect: { ...base, counted: false, mark: null },
  },
  // ---- Round 2, the Lead (step 3) ----
  {
    name: 'R2 Lead, green carried from round 1: handled',
    reader: LEAD,
    field: core({ validated: false, effectiveValidated: true, carried: true }),
    expect: { ...base, handled: true, mark: 'validated', tocReviewed: true },
  },
  {
    name: 'R2 Lead, core grey with an undecided round-1 item: pending, blocks Finish',
    reader: LEAD,
    field: core({ effectiveValidated: false, thread: [threadItem()] }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R2 Lead, core grey escalated: handled, but not "reviewed" in the ToC (reported, T1)',
    reader: LEAD,
    field: core({ effectiveValidated: false, thread: [threadItem({ decision: escalate })] }),
    expect: { ...base, handled: true, tocReviewed: false },
  },
  {
    name: 'R2 Lead, core grey with its own open comment, no escalate: pending (a comment does not handle it in round 2)',
    reader: LEAD,
    field: core({ effectiveValidated: false, comments: [comment({ fieldKey: 'general.title', round: 2, decidable: true, choices: ['escalate'], decision: null })] }),
    expect: { ...base, blocksFinish: true, mark: 'commented' },
  },
  {
    name: 'R2 Lead, own escalated comment withdrawn: the escalate goes with it',
    reader: LEAD,
    field: core({ effectiveValidated: false, comments: [comment({ fieldKey: 'general.title', round: 2, state: 'withdrawn', withdrawnAt: at, decision: escalate })] }),
    expect: { ...base, blocksFinish: true },
  },
  // QA-02 (a): a live not-implemented highlights the field exactly like an escalate.
  {
    name: 'R2 Lead, core grey with an accepted comment and no decision: pending, blocks Finish (the control of the next rows)',
    reader: LEAD,
    field: core({ effectiveValidated: false, thread: [threadItem(accepted)] }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R2 Lead, core grey marked not implemented: handled like an escalate, not "reviewed" in the ToC',
    reader: LEAD,
    field: core({ effectiveValidated: false, thread: [threadItem({ ...accepted, decision: notImplemented })] }),
    expect: { ...base, handled: true, tocReviewed: false },
  },
  {
    name: 'R2 Lead, not implemented and escalated on the same field: handled',
    reader: LEAD,
    field: core({ effectiveValidated: false, thread: [threadItem({ ...accepted, decision: notImplemented }), threadItem({ commentId: 42, decision: escalate })] }),
    expect: { ...base, handled: true, tocReviewed: false },
  },
  // ---- Round 2, the TPB (step 4) ----
  {
    name: 'R2 TPB, field with only a not-implemented comment (context, not decidable): not counted, nothing to decide',
    reader: TPB,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'not_implemented', round: 1, decidable: false, choices: [], leadDecision: notImplemented })] }),
    expect: { ...base, counted: false, handled: true },
  },
  {
    name: 'R2 TPB, an escalated item undecided beside a not-implemented one: counted for the escalated item only, blocks Finish',
    reader: TPB,
    field: core({
      effectiveValidated: false,
      thread: [
        threadItem({ state: 'escalated', decision: undefined, round: 1 }),
        threadItem({ commentId: 42, state: 'not_implemented', round: 1, decidable: false, choices: [], leadDecision: notImplemented }),
      ],
    }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R2 TPB, escalated item not decided: counted, pending, blocks Finish',
    reader: TPB,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'escalated', decision: undefined, round: 1 })] }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R2 TPB, escalated item decided: handled, still not green',
    reader: TPB,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'escalated', round: 1, decision: { decision: 'tpb_agree_program', body: 'ok', decidedAt: at } })] }),
    expect: { ...base, handled: true },
  },
  {
    name: 'R2 TPB, field with no escalated item: not counted, nothing to decide',
    reader: TPB,
    field: core({ effectiveValidated: true }),
    expect: { ...base, counted: false, handled: true, mark: 'validated', tocReviewed: true },
  },
  // ---- Round 2, the Lead with the `all` scope (FR-11, P-16) ----
  {
    name: 'R2 Lead all-scope, non-core Assessed grey, no escalate: pending, blocks Finish (it cannot be escalated)',
    reader: LEAD_ALL,
    field: core({ core: false, actionable: true, effectiveValidated: false }),
    expect: { ...base, blocksFinish: true },
  },
  {
    name: 'R2 Lead all-scope, non-core Assessed green: handled',
    reader: LEAD_ALL,
    field: core({ core: false, actionable: true, effectiveValidated: true }),
    expect: { ...base, handled: true, mark: 'validated', tocReviewed: true },
  },
  {
    name: 'R2 Lead core scope, non-core grey: never blocks Finish (the control of the all-scope rows)',
    reader: LEAD,
    field: core({ core: false, effectiveValidated: false }),
    expect: base,
  },
  // ---- Round 2, the PPU (step 5) ----
  {
    name: 'R2 PPU, case not Done: counted, pending, never blocks (the PPU has no Finish)',
    reader: PPU,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'tpb_sided_assessor', decision: undefined, round: 1 })] }),
    expect: base,
  },
  {
    name: 'R2 PPU, case Done: handled',
    reader: PPU,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'tpb_sided_assessor', round: 1, decision: { decision: 'ppu_done', body: null, decidedAt: at } })] }),
    expect: { ...base, handled: true },
  },
  // QA-02 (a): a case is a comment the TPB sided with the assessor on, or one the Lead marked not implemented.
  {
    name: 'R2 PPU, not-implemented case not Done: counted, pending',
    reader: PPU,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'not_implemented', round: 1, decision: undefined, leadDecision: notImplemented, choices: ['ppu_done'] })] }),
    expect: base,
  },
  {
    name: 'R2 PPU, not-implemented case Done: handled',
    reader: PPU,
    field: core({ effectiveValidated: false, thread: [threadItem({ state: 'done', round: 1, leadDecision: notImplemented, choices: ['ppu_done'], decision: { decision: 'ppu_done', body: null, decidedAt: at } })] }),
    expect: { ...base, handled: true },
  },
  {
    name: 'R2 PPU, one not-implemented case Done and a TPB case still open on the same field: pending',
    reader: PPU,
    field: core({
      effectiveValidated: false,
      thread: [
        threadItem({ state: 'done', round: 1, leadDecision: notImplemented, decision: { decision: 'ppu_done', body: null, decidedAt: at } }),
        threadItem({ commentId: 42, state: 'tpb_sided_assessor', round: 1, decision: undefined }),
      ],
    }),
    expect: base,
  },
];
