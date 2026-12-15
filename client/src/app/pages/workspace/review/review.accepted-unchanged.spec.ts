// QA-02 (c), MG's mail of 14-dic-2026: "Round 2 [Lead assessor]: see the warning icon on core fields where the program
// accepted a comment but the data didn't change." The rule lives in the mapper (`acceptedUnchanged` on the card); the
// page draws the icon from it (review-view.accepted-unchanged.spec.ts).
import { AssessmentField, AssessmentView, ProgramResponseKind } from '../../../core/api/assessment.models';
import { FieldVm, TocCardVm } from './review-model';
import { viewFixture } from './review.api-fixture';
import { roundTwoViewFixture, threadItem, withField } from './review.round2-fixture';
import { ReviewerMode, toReviewVm } from './review.mapper';

const answer = (kind: ProgramResponseKind) => ({
  id: 71,
  kind,
  body: kind === 'accept' ? null : 'Text.',
  respondedBy: { name: 'Pepa Program' },
  respondedAt: '2026-11-18T14:00:00.000Z',
});

/** The fixture's core "Description of Result" with one round-1 comment the program answered `kind`, and its `updated` flag. */
const described = (kind: ProgramResponseKind | null, updated: boolean | undefined, change: (f: AssessmentField) => AssessmentField = (f) => f): AssessmentView =>
  withField('general.description', (f) => {
    const { updated: _, ...rest } = f;
    const item = threadItem(
      kind === null
        ? { state: 'open', response: undefined }
        : { state: kind === 'disagree' ? 'disagreed' : kind === 'request_clarification' ? 'clarification_requested' : kind === 'accept' ? 'accepted' : 'accepted_with_comment', response: answer(kind) },
    );
    return change({ ...rest, ...(updated === undefined ? {} : { updated }), thread: [item] });
  });

const fieldOf = (view: AssessmentView, reader: ReviewerMode = 'lead', label = 'Description of Result'): FieldVm =>
  toReviewVm(view, true, null, reader).sections.flatMap((s) => s.fields).find((f) => f.label === label)!;

describe('QA-02 (c): the Lead sees a warning on a core field the program accepted but did not change', () => {
  it('accepted (with or without a comment) and the field not updated since round 1: flagged', () => {
    expect(fieldOf(described('accept', false)).acceptedUnchanged).toBe(true);
    expect(fieldOf(described('accept_with_comment', false)).acceptedUnchanged).toBe(true);
  });

  it('accepted and the field updated: no flag (the card already shows Before / Now, F-064)', () => {
    expect(fieldOf(described('accept', true)).acceptedUnchanged).toBe(false);
    expect(fieldOf(described('accept_with_comment', true)).acceptedUnchanged).toBe(false);
  });

  it('disagreed, a clarification, or no answer: no flag, even on a field not updated', () => {
    expect(fieldOf(described('disagree', false)).acceptedUnchanged).toBe(false);
    expect(fieldOf(described('request_clarification', false)).acceptedUnchanged).toBe(false);
    expect(fieldOf(described(null, false)).acceptedUnchanged).toBe(false);
  });

  it('one accepted comment among others is enough', () => {
    const view = withField('general.description', (f) => ({
      ...f,
      updated: false,
      thread: [threadItem(), threadItem({ commentId: 42, state: 'accepted', response: answer('accept'), decidable: true, choices: ['escalate'], decisionRequired: false })],
    }));
    expect(fieldOf(view).acceptedUnchanged).toBe(true);
  });

  it('a field that is not core: no flag, even for an `all`-scope Lead who acts on it', () => {
    const view = { ...described('accept', false, (f) => ({ ...f, core: false })), leadScope: 'all' as const };
    const f = fieldOf(view);
    // The thread is there (the Lead acts on it), the warning is not: MG asks it on core fields.
    expect(f.leadThread.length).toBe(1);
    expect(f.acceptedUnchanged).toBe(false);
  });

  it('only the Lead: not the TPB, the PPU, nor an assessor reading round 2 (an Admin without Act as)', () => {
    const view = described('accept', false);
    for (const reader of ['tpb', 'ppu', 'assessor'] as const) expect(fieldOf(view, reader).acceptedUnchanged).toBe(false);
  });

  it('never in round 1, whatever the field carries', () => {
    expect(fieldOf({ ...described('accept', false), round: 1 }).acceptedUnchanged).toBe(false);
    // The plain round-1 page: no thread, no flag on any card.
    expect(toReviewVm(viewFixture(), true, null, 'lead').sections.flatMap((s) => s.fields).some((f) => f.acceptedUnchanged)).toBe(false);
  });

  it('an older server that does not say whether the field changed (`updated` absent): no flag, never guessed', () => {
    const f = fieldOf(described('accept', undefined));
    expect(f.acceptedUnchanged).toBe(false);
    // Nor the thread's "Not changed since round 1": the same rule, so the card never says it on a guess.
    expect(f.leadThread[0].unchanged).toBe(false);
  });

  it('the rest of the page carries no flag (carried green title, context field)', () => {
    const vm = toReviewVm(described('accept', false), true, null, 'lead');
    const others = vm.sections[0].fields.filter((f) => f.label !== 'Description of Result');
    expect(others.map((f) => f.acceptedUnchanged)).toEqual([false, false]);
  });

  describe('on a ToC core field: on its first card only', () => {
    const tocView = (kind: ProgramResponseKind, updated: boolean): AssessmentView => {
      const toc = viewFixture().sections.find((s) => s.key === 'theory_of_change')!;
      return roundTwoViewFixture({
        sections: [
          ...roundTwoViewFixture().sections,
          {
            ...toc,
            fields: toc.fields.map((f) =>
              f.key === 'toc.entries'
                ? { ...f, actionable: true, effectiveValidated: false, carried: false, updated, thread: [threadItem({ commentId: 61, state: 'accepted', response: answer(kind) })] }
                : { ...f, actionable: false, thread: [] },
            ),
          },
        ],
      });
    };
    const tocCards = (v: AssessmentView, reader: ReviewerMode = 'lead'): TocCardVm[] =>
      toReviewVm(v, true, null, reader).sections.find((s) => s.isToc)!.toc!.groups.flatMap((g) => g.items);

    it('accepted and not updated: the first card is flagged, the other cards of the field are not', () => {
      const cards = tocCards(tocView('accept', false));
      expect(cards.find((c) => c.id === 'toc.entries')!.acceptedUnchanged).toBe(true);
      expect(cards.filter((c) => c.id !== 'toc.entries').every((c) => !c.acceptedUnchanged)).toBe(true);
    });

    it('updated, disagreed, or read by the TPB: not flagged', () => {
      expect(tocCards(tocView('accept', true)).some((c) => c.acceptedUnchanged)).toBe(false);
      expect(tocCards(tocView('disagree', false)).some((c) => c.acceptedUnchanged)).toBe(false);
      expect(tocCards(tocView('accept', false), 'tpb').some((c) => c.acceptedUnchanged)).toBe(false);
    });
  });
});
