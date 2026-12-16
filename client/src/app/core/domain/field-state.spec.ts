// @akili-spec assessment/step-1-assessment
import { FIELD_STATE_CASES } from '../../pages/workspace/review/review.field-state-fixture';
import { field } from '../../pages/workspace/review/review.api-fixture';
import { threadItem } from '../../pages/workspace/review/review.round2-fixture';
import { comment } from '../../pages/workspace/review/review.api-fixture';
import { awaitsLeadDecision, fieldState, highlightOf, isEscalated, isGreen, isHighlighted, isNotImplemented, isOpenCase, isPendingItem, leadRulingOf } from './field-state';

describe('fieldState (T1): one rule for what a field is, per reader and round', () => {
  for (const c of FIELD_STATE_CASES) {
    it(c.name, () => {
      const s = fieldState(c.field, c.reader);
      expect({
        counted: s.counted,
        handled: s.handled,
        blocksFinish: s.blocksFinish,
        mark: s.mark,
        tocReviewed: s.tocReviewed,
        hiddenWhenEmpty: s.hiddenWhenEmpty,
      }).toEqual(c.expect);
    });
  }

  it('the green is the effective one when sent (round 2), else the stored row (round 1, step-1 server)', () => {
    const f = field({ key: 'k', label: 'K' });
    expect(isGreen({ ...f, validated: true })).toBe(true);
    expect(isGreen({ ...f, validated: false, effectiveValidated: true })).toBe(true);
    // Undo on a carried green: the stored row stays grey, the effective mark goes grey too.
    expect(isGreen({ ...f, validated: true, effectiveValidated: false })).toBe(false);
  });

  it('a field that is not assessed is never handled-counted, never blocks, carries no mark', () => {
    const s = fieldState(field({ key: 'k', label: 'K', mode: 'view', core: true }), { round: 1, mode: 'assessor' });
    expect(s).toMatchObject({ assessed: false, core: false, counted: false, blocksFinish: false, mark: null });
  });

  it('F-068: a field waits for the Lead while a round-1 item is decidable and undecided; a decision or the end lets it go', () => {
    const agree = { decision: 'agree_program' as const, body: 'Fine.', decidedAt: '2026-11-25T11:00:00.000Z' };
    expect(awaitsLeadDecision({ thread: [threadItem()] })).toBe(true);
    expect(awaitsLeadDecision({ thread: [threadItem({ decision: agree })] })).toBe(false);
    expect(awaitsLeadDecision({ thread: [threadItem({ decidable: false, choices: [] })] })).toBe(false);
    expect(awaitsLeadDecision({ thread: [] })).toBe(false);
    expect(awaitsLeadDecision({})).toBe(false);
  });

  it('F-068: "pending" is one mark per item (isPendingItem): decidable alone is not pending once decided', () => {
    const agree = { decision: 'agree_program' as const, body: 'Fine.', decidedAt: '2026-11-25T11:00:00.000Z' };
    expect(isPendingItem(threadItem())).toBe(true);
    expect(isPendingItem(threadItem({ choices: ['escalate'], decision: agree }))).toBe(false);
    expect(isPendingItem(threadItem({ decidable: false, choices: [] }))).toBe(false);
    // The field follows the item mark, nothing else.
    for (const t of [threadItem(), threadItem({ decision: agree }), threadItem({ decidable: false, choices: [] })]) {
      expect(awaitsLeadDecision({ thread: [t] })).toBe(isPendingItem(t));
    }
  });

  it('an accepted comment (decisionRequired false, escalate optional) does not hold the Lead green', () => {
    expect(awaitsLeadDecision({ thread: [threadItem({ choices: ['escalate'], decisionRequired: false })] })).toBe(false);
    expect(awaitsLeadDecision({ thread: [threadItem({ decisionRequired: true })] })).toBe(true);
  });

  describe('isPendingItem: the one "still to decide" mark of a thread item (lead-review-mg-feedback item 1)', () => {
    it('reads decisionRequired when the server sends it: an accepted comment (escalate optional) is never pending', () => {
      expect(isPendingItem({ decidable: true, decisionRequired: false })).toBe(false);
      expect(isPendingItem({ decidable: true, decisionRequired: true })).toBe(true);
    });

    it('falls back to decidable when decisionRequired is absent (a server before the change), as today', () => {
      expect(isPendingItem({ decidable: true })).toBe(true);
      expect(isPendingItem({ decidable: false })).toBe(false);
    });

    it('a decided item is never pending', () => {
      const decision = { decision: 'escalate' as const, body: 'x', decidedAt: '2026-12-14T10:00:00.000Z' };
      expect(isPendingItem({ decidable: true, decisionRequired: true, decision })).toBe(false);
      expect(isPendingItem({ decidable: true, decision })).toBe(false);
    });
  });

  describe('QA-02 (a): a live not-implemented highlights the field like an escalate', () => {
    const at = '2026-12-16T10:00:00.000Z';
    const ni = { decision: 'not_implemented' as const, body: 'Same value.', decidedAt: at };
    const esc = { decision: 'escalate' as const, body: 'To TPB.', decidedAt: at };
    const f = (thread: Parameters<typeof field>[0]['thread'], comments: Parameters<typeof field>[0]['comments'] = []) =>
      field({ key: 'k', label: 'K', core: true, thread, comments });

    it('isNotImplemented reads the Lead\'s live decision; isEscalated stays the escalate alone; isHighlighted is either', () => {
      const marked = f([threadItem({ decision: ni })]);
      expect(isNotImplemented(marked)).toBe(true);
      expect(isEscalated(marked)).toBe(false);
      expect(isHighlighted(marked)).toBe(true);
      const escalated = f([threadItem({ decision: esc })]);
      expect(isNotImplemented(escalated)).toBe(false);
      expect(isHighlighted(escalated)).toBe(true);
      expect(isHighlighted(f([threadItem()]))).toBe(false);
      // A decision the Lead cleared (DELETE) or changed to another kind is not live any more.
      expect(isHighlighted(f([threadItem({ decision: undefined })]))).toBe(false);
      expect(isHighlighted(f([threadItem({ decision: { decision: 'agree_program', body: null, decidedAt: at } })]))).toBe(false);
    });

    it('highlightOf names the kind for the words of the page: an escalate wins (the result goes to the TPB first)', () => {
      expect(highlightOf(f([threadItem({ decision: ni })]))).toBe('not_implemented');
      expect(highlightOf(f([threadItem({ decision: esc })]))).toBe('escalate');
      expect(highlightOf(f([threadItem({ decision: ni }), threadItem({ commentId: 42, decision: esc })]))).toBe('escalate');
      expect(highlightOf(f([], [comment({ fieldKey: 'k', round: 2, decision: esc })]))).toBe('escalate');
      expect(highlightOf(f([threadItem()]))).toBeNull();
    });

    it('leadRulingOf: the Lead\'s ruling whoever reads the thread (leadDecision for the TPB / PPU, the item\'s own for the Lead)', () => {
      expect(leadRulingOf(threadItem({ decision: ni }))).toBe('not_implemented');
      expect(leadRulingOf(threadItem({ state: 'not_implemented', decision: undefined, leadDecision: ni }))).toBe('not_implemented');
      // A PPU's Done is not the Lead's ruling.
      expect(leadRulingOf(threadItem({ state: 'done', decision: { decision: 'ppu_done', body: null, decidedAt: at }, leadDecision: ni }))).toBe('not_implemented');
      expect(leadRulingOf(threadItem({ decision: { decision: 'tpb_agree_assessor', body: 'x', decidedAt: at } }))).toBeNull();
      expect(leadRulingOf(threadItem())).toBeNull();
    });

    it('a not-implemented comment is the PPU\'s case, never the TPB\'s', () => {
      const item = threadItem({ state: 'not_implemented', round: 1, decision: undefined, leadDecision: ni });
      expect(isOpenCase(item, 'ppu')).toBe(true);
      expect(isOpenCase(item, 'tpb')).toBe(false);
      expect(isOpenCase({ ...item, decision: { decision: 'ppu_done', body: null, decidedAt: at } }, 'ppu')).toBe(false);
    });
  });
});
