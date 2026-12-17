// @akili-spec changes/lead-not-implemented-highlight
// QA-02 (a): the Lead's "Not implemented" on an accepted comment sends the case to the PPU (front contract of
// `changes/lead-not-implemented-highlight`). What the mapper draws for each reader; the page is in
// review-view.not-implemented.spec.ts, the writes in review-store.not-implemented.spec.ts.
import { AssessmentView } from '../../../core/api/assessment.models';
import { FieldVm } from './review-model';
import { ESCALATE, NI, NI_AT, acceptedItem, leadView, ppuNiItem, tpbContextItem } from './review.not-implemented-fixture';
import { roundTwoViewFixture, threadItem, withField } from './review.round2-fixture';
import { ppuItem, ppuViewFixture, tpbItem, tpbViewFixture } from './review.round2-judge-fixture';
import { ReviewerMode, toReviewVm } from './review.mapper';

const at = NI_AT;

const page = (view: AssessmentView, mode: ReviewerMode = 'lead') => toReviewVm(view, true, 14, mode);
const fieldOf = (view: AssessmentView, mode: ReviewerMode = 'lead', label = 'Description of Result'): FieldVm =>
  page(view, mode).sections.flatMap((s) => s.fields).find((f) => f.label === label)!;

describe('QA-02 (a) Lead: "Not implemented" beside "Escalate"', () => {
  it('offered exactly where `choices` lists it, after Escalate, with the contract\'s word', () => {
    const [item] = fieldOf(leadView([acceptedItem()])).leadThread;
    expect(item.choices).toEqual([
      { kind: 'escalate', label: 'Escalate to TPB' },
      { kind: 'not_implemented', label: 'Not implemented' },
    ]);
    // Optional: an accepted comment never waits for a decision.
    expect(item.pending).toBe(false);
  });

  it('never inferred: an accepted comment without it in `choices` (no PPU step) offers Escalate alone', () => {
    const [item] = fieldOf(leadView([acceptedItem({ choices: ['escalate'] })])).leadThread;
    expect(item.choices.map((c) => c.kind)).toEqual(['escalate']);
  });

  it('never on a disagreed comment, nor when the page offers no write', () => {
    expect(fieldOf(leadView([threadItem()])).leadThread[0].choices.map((c) => c.kind)).toEqual(['agree_program', 'escalate']);
    const readOnly = toReviewVm(leadView([acceptedItem()]), false, 14, 'lead');
    expect(readOnly.sections[0].fields.find((f) => f.label === 'Description of Result')!.leadThread[0].choices).toEqual([]);
  });

  it('decided: reads "Not implemented (to PPU)" with the Lead\'s text', () => {
    const [item] = fieldOf(leadView([acceptedItem({ decision: NI })])).leadThread;
    expect(item.decision).toEqual({ kind: 'not_implemented', label: 'Not implemented (to PPU)', text: 'Accepted, but the value is the same.', date: '16 Dec 2026' });
  });

  it('highlights the field like an escalate: no Approve, and the alert icon of the card', () => {
    const before = fieldOf(leadView([acceptedItem()]));
    expect(before.actions?.approve).toBe(true);
    expect(before.notImplemented).toBe(false);
    const marked = fieldOf(leadView([acceptedItem({ decision: NI })]));
    expect(marked.actions?.approve).toBe(false);
    expect(marked.notImplemented).toBe(true);
    // Switched to an escalate: only the last decision counts.
    const switched = fieldOf(leadView([acceptedItem({ decision: ESCALATE })]));
    expect(switched.actions?.approve).toBe(false);
    expect(switched.notImplemented).toBe(false);
  });

  it('an agree on another comment of a not-implemented field never announces the end of the review', () => {
    const view = leadView([threadItem(), acceptedItem({ commentId: 42, decision: NI })]);
    expect(fieldOf(view).leadThread[0].agreeEnds).toBe(false);
  });
});

describe('QA-02 (a) Lead: counts and the outcome of Finish', () => {
  it('only not-implemented: handled, "1 not implemented", and Finish goes straight to Pending PPU', () => {
    const vm = page(leadView([acceptedItem({ decision: NI })]));
    expect(vm.resolved).toBe(vm.total);
    expect(vm.finishBlockedBy).toEqual([]);
    expect(vm.otherHandled).toBe(1);
    expect(vm.otherLabel).toBe('not implemented');
    expect(vm.escalated).toBe(0);
    expect(vm.notImplemented).toBe(1);
    expect(vm.finishTo).toBe('Pending PPU');
  });

  it('only escalated: the words of before ("1 escalated", Pending for TPB review)', () => {
    const vm = page(leadView([acceptedItem({ decision: ESCALATE })]));
    expect(vm.otherHandled).toBe(1);
    expect(vm.otherLabel).toBe('escalated');
    expect(vm.escalated).toBe(1);
    expect(vm.notImplemented).toBe(0);
    expect(vm.finishTo).toBe('Pending for TPB review');
  });

  it('both kinds on the result: the TPB goes first, and each field counts once', () => {
    const view = withField(
      'general.title',
      (f) => ({ ...f, effectiveValidated: false, carried: false, thread: [threadItem({ commentId: 44, decision: ESCALATE })] }),
      leadView([acceptedItem({ decision: NI })]),
    );
    const vm = page(view);
    expect(vm.escalated).toBe(1);
    expect(vm.notImplemented).toBe(1);
    expect(vm.otherHandled).toBe(2);
    expect(vm.otherLabel).toBe('highlighted');
    expect(vm.finishTo).toBe('Pending for TPB review');
  });

  it('both kinds on ONE field: it counts as escalated (the TPB goes first)', () => {
    const vm = page(leadView([acceptedItem({ decision: NI }), threadItem({ commentId: 42, decision: ESCALATE })]));
    expect(vm.escalated).toBe(1);
    expect(vm.notImplemented).toBe(0);
    expect(vm.otherLabel).toBe('escalated');
    expect(vm.finishTo).toBe('Pending for TPB review');
  });

  it('no highlight on the Lead\'s page: the label stays "escalated" (0), as before', () => {
    const vm = page(roundTwoViewFixture());
    expect(vm.otherLabel).toBe('escalated');
    expect(vm.notImplemented).toBe(0);
  });

  it('round 1 and the TPB / PPU: no not-implemented count', () => {
    expect(page(tpbViewFixture(), 'tpb').notImplemented).toBeNull();
    expect(page(ppuViewFixture(), 'ppu').notImplemented).toBeNull();
  });
});

describe('QA-02 (a) TPB: a not-implemented comment is context only', () => {
  const mixed = tpbViewFixture([tpbItem(), tpbContextItem()]);

  it('no buttons, not "to decide", a readable tag and the Lead\'s reason', () => {
    const [escalated, context] = fieldOf(mixed, 'tpb').leadThread;
    expect(escalated.choices.map((c) => c.kind)).toEqual(['tpb_agree_program', 'tpb_agree_assessor']);
    expect(escalated.caseTag).toBeNull();
    expect(context.choices).toEqual([]);
    expect(context.pending).toBe(false);
    expect(context.caseTag).toEqual({ kind: 'not_implemented', label: 'Not implemented', hint: 'For the PPU. Nothing to decide here.' });
    expect(context.lead).toEqual({ label: 'Not implemented (to PPU), by the Lead', text: 'Accepted, but the value is the same.', date: '16 Dec 2026' });
  });

  it('the field keeps the alert icon and stays out of the TPB\'s count when it has no escalated comment', () => {
    const view = withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false, thread: [tpbContextItem()] }), tpbViewFixture([tpbItem()]));
    const vm = page(view, 'tpb');
    expect(vm.total).toBe(1);
    const title = fieldOf(view, 'tpb', 'Title of Result');
    expect(title.notImplemented).toBe(true);
    expect(title.threadTitle).toBe('Comments');
    expect(title.leadThread[0].caseTag?.label).toBe('Not implemented');
  });

  it('Finish says Pending PPU even when every escalated comment sides with the program (the not-implemented case is the PPU\'s)', () => {
    const decided = tpbViewFixture([
      tpbItem({ decision: { decision: 'tpb_agree_program', body: 'The program is right.', decidedAt: at } }),
      tpbContextItem(),
    ]);
    expect(page(decided, 'tpb').finishTo).toBe('Pending PPU');
    // The control: no not-implemented comment, the outcome of before.
    const plain = tpbViewFixture([tpbItem({ decision: { decision: 'tpb_agree_program', body: 'The program is right.', decidedAt: at } })]);
    expect(page(plain, 'tpb').finishTo).toBe('Quality Assessed');
  });
});

describe('QA-02 (a) PPU: both kinds of case, told apart', () => {
  const both = ppuViewFixture([ppuItem(), ppuNiItem()]);

  it('a not-implemented comment is a case: counted, open, closed with the existing Done', () => {
    const view = ppuViewFixture([ppuNiItem()]);
    const vm = page(view, 'ppu');
    expect(vm.total).toBe(1);
    expect(vm.resolved).toBe(0);
    const f = fieldOf(view, 'ppu');
    expect(f.threadTitle).toBe('Cases');
    expect(f.threadOpen).toBe(true);
    expect(f.leadThread[0].pending).toBe(true);
    expect(f.leadThread[0].choices).toEqual([{ kind: 'ppu_done', label: 'Mark as done' }]);
    expect(f.notImplemented).toBe(true);
  });

  it('each case says its kind: by the Lead\'s ruling and the presence of a TPB decision', () => {
    const [tpbCase, niCase] = fieldOf(both, 'ppu').leadThread;
    expect(tpbCase.caseTag).toEqual({ kind: 'tpb_sided_assessor', label: 'TPB sided with the assessor', hint: '' });
    expect(tpbCase.tpb?.label).toBe('TPB sided with the assessor');
    expect(niCase.caseTag).toEqual({ kind: 'not_implemented', label: 'Not implemented', hint: 'Sent by the Lead. The TPB did not review it.' });
    expect(niCase.tpb).toBeNull();
    expect(niCase.lead?.label).toBe('Not implemented (to PPU), by the Lead');
  });

  it('once Done the case keeps its tag and the field loses the alert icon', () => {
    const done = ppuNiItem({ state: 'done', decision: { decision: 'ppu_done', body: null, decidedAt: at } });
    const view = withField('general.description', (f) => ({ ...f, effectiveValidated: true }), ppuViewFixture([done]));
    const f = fieldOf(view, 'ppu');
    expect(f.leadThread[0].caseTag?.kind).toBe('not_implemented');
    expect(f.leadThread[0].pending).toBe(false);
    expect(f.notImplemented).toBe(false);
  });

  it('the instructions name both kinds only when a not-implemented case is on the result', () => {
    expect(page(ppuViewFixture(), 'ppu').header.instructions).toBe(
      'Close each case the TPB sided with the assessor: mark it as done once it is solved. The last one closes the result as Quality Assessed.',
    );
    expect(page(both, 'ppu').header.instructions).toBe(
      'Close each case (the TPB sided with the assessor, or the Lead marked it as not implemented): mark it as done once it is solved. The last one closes the result as Quality Assessed.',
    );
  });
});

describe('QA-02 (a) a reader with no acting role (Admin): reads the Lead\'s thread, nothing offered', () => {
  it('the decision and the alert icon show; no choice', () => {
    const f = fieldOf(leadView([acceptedItem({ decision: NI, decidable: false, choices: [] })], { writable: false, readOnlyReason: 'admin_read_only' }), 'assessor');
    expect(f.leadThread[0].decision?.label).toBe('Not implemented (to PPU)');
    expect(f.leadThread[0].choices).toEqual([]);
    expect(f.notImplemented).toBe(true);
  });
});
