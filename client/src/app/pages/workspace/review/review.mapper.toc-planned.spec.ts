// @akili-spec assessment/step-1-assessment
// Santi, 10-dic-2026: the ToC's one Yes/No (`toc.planned_result`) decides which of its questions apply. Yes drops the
// No-branch ones (financial resources, narrative), No drops the entries; `contributors.science_programs` is never hidden.
// Same exemptions as F-033: a comment keeps a field, and an Assessed core field stays (the server's Finish asks for it).
import { AssessmentField, AssessmentView } from '../../../core/api/assessment.models';
import { plannedBranch } from '../../../core/domain/field-state';
import { comment, field, viewFixture } from './review.api-fixture';
import { toReviewVm } from './review.mapper';
import { threadItem } from './review.round2-fixture';


const LABELS: Record<string, string> = {
  'toc.entries': 'ToC contributions',
  'toc.program_invested_financial_resources': 'Financial resources',
  'toc.narrative': 'Narrative',
};
const tocField = (key: string, over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key, label: LABELS[key], value: 'Some answer', ...over });

/** The fixture with its ToC group rebuilt: the Yes/No (`planned`), the entries, the two No-branch questions and the programs. */
const view = (planned: unknown, extra: { entriesCore?: boolean; noBranchCore?: boolean; commented?: string } = {}): AssessmentView => {
  const v = viewFixture();
  const withComment = (key: string) => (extra.commented === key ? { comments: [comment({ id: 31, fieldKey: key })] } : {});
  const toc = [
    field({ key: 'toc.planned_result', label: 'Mapped to a KPI', type: 'boolean', mode: 'view', value: planned as AssessmentField['value'] }),
    tocField('toc.entries', { type: 'list', core: extra.entriesCore ?? false, value: [{ level: 2, toc_result: 801, target: 10, contribution_to_target: 4 }], ...withComment('toc.entries') }),
    tocField('toc.program_invested_financial_resources', { core: extra.noBranchCore ?? false, ...withComment('toc.program_invested_financial_resources') }),
    tocField('toc.narrative', { core: extra.noBranchCore ?? false, ...withComment('toc.narrative') }),
    field({
      key: 'contributors.science_programs',
      label: 'Programs',
      type: 'list',
      mode: 'view',
      value: [{ program: 52, from_toc: true, planned_result: false, toc_entries: [{ level: 2, toc_result: 803, target: 3, contribution_to_target: 2 }] }],
    }),
  ];
  return { ...v, sections: v.sections.map((s) => (s.key === 'theory_of_change' ? { ...s, fields: toc } : s)) };
};

const tocOf = (vm: ReturnType<typeof toReviewVm>) => vm.sections.find((s) => s.isToc)!;
const cardIds = (vm: ReturnType<typeof toReviewVm>) => [...new Set(tocOf(vm).toc!.groups.flatMap((g) => g.items).map((c) => c.id.split('#')[0]))];

describe('Review: ToC questions follow toc.planned_result', () => {
  describe('plannedBranch', () => {
    it.each([true, 'true', 'yes', 'Yes', ' YES ', 1, '1'])('reads %j as Yes', (v) => expect(plannedBranch(v)).toBe('yes'));
    it.each([false, 'false', 'no', 'No', 0, '0'])('reads %j as No', (v) => expect(plannedBranch(v)).toBe('no'));
    it.each([null, undefined, '', 'maybe', 2, [], {}])('reads %j as unknown', (v) => expect(plannedBranch(v)).toBeNull());
  });

  it('Yes: the No-branch questions are not shown, nor counted as needing attention', () => {
    const all = toReviewVm(view(null));
    const yes = toReviewVm(view(true));
    expect(cardIds(yes)).toEqual(['toc.planned_result', 'toc.entries', 'contributors.science_programs']);
    expect(tocOf(yes).open).toBe(tocOf(all).open - 2);
    expect(yes.total).toBe(all.total - 2);
    expect(tocOf(yes).toc!.assessed).toBe(tocOf(all).toc!.assessed - 2);
  });

  it.each([true, 'true', 'yes', 'Yes', 1, '1'])('Yes written as %j hides the same two questions', (v) => {
    expect(cardIds(toReviewVm(view(v)))).not.toContain('toc.narrative');
    expect(cardIds(toReviewVm(view(v)))).not.toContain('toc.program_invested_financial_resources');
  });

  it('Yes: a No-branch question with a comment stays on the page and keeps counting', () => {
    const vm = toReviewVm(view('Yes', { commented: 'toc.narrative' }));
    expect(cardIds(vm)).toContain('toc.narrative');
    expect(cardIds(vm)).not.toContain('toc.program_invested_financial_resources');
    expect(vm.total).toBe(toReviewVm(view(null)).total - 1);
    // a field with a comment is handled (F-009): it is resolved, not pending
    expect(tocOf(vm).open).toBe(tocOf(toReviewVm(view(null))).open - 2);
  });

  it('Yes: an Assessed core No-branch question is never hidden, so it cannot block Finish out of sight', () => {
    const vm = toReviewVm(view(true, { noBranchCore: true }));
    expect(cardIds(vm)).toContain('toc.narrative');
    expect(vm.finishBlockedBy).toEqual(expect.arrayContaining(['Narrative', 'Financial resources']));
  });

  it.each([false, 'false', 'no', 'No', 0, '0'])('No written as %j hides the entries and keeps the No-branch questions', (v) => {
    const vm = toReviewVm(view(v));
    expect(cardIds(vm)).not.toContain('toc.entries');
    expect(cardIds(vm)).toEqual(expect.arrayContaining(['toc.program_invested_financial_resources', 'toc.narrative']));
  });

  it('No: the entries leave the counts, unless they carry a comment or are an Assessed core field', () => {
    const all = toReviewVm(view(null));
    expect(toReviewVm(view('No')).total).toBe(all.total - 1);
    expect(cardIds(toReviewVm(view('No', { commented: 'toc.entries' })))).toContain('toc.entries');
    expect(cardIds(toReviewVm(view('No', { entriesCore: true })))).toContain('toc.entries');
  });

  it.each([null, '', 'maybe'])('an empty or unknown answer (%j) shows everything, as before', (v) => {
    expect(cardIds(toReviewVm(view(v)))).toEqual([
      'toc.planned_result',
      'toc.entries',
      'toc.program_invested_financial_resources',
      'toc.narrative',
      'contributors.science_programs',
    ]);
  });

  it('a missing toc.planned_result field shows everything', () => {
    const v = view(true);
    const noKey = { ...v, sections: v.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => f.key !== 'toc.planned_result') })) };
    expect(cardIds(toReviewVm(noKey))).toContain('toc.narrative');
  });

  it.each([true, false, null])('contributors.science_programs is always shown (answer %j)', (v) => {
    const vm = toReviewVm(view(v));
    expect(cardIds(vm)).toContain('contributors.science_programs');
    expect(tocOf(vm).toc!.programs).toBe(1);
  });

  it('a hidden question does not block Finish: only the visible grey Assessed fields are named, by label', () => {
    // changes/round-one-finish-all-fields: round 1 names every shown Assessed field, core or not (the fixture's Countries and
    // Regions are grey and not core); a question the Yes drops is not shown, so it is not named.
    const before = toReviewVm(view(null, { entriesCore: true, noBranchCore: false }));
    expect(before.finishBlockedBy).toEqual(['ToC contributions', 'Financial resources', 'Narrative', 'Countries', 'Regions']);
    const yes = toReviewVm(view('Yes', { entriesCore: true }));
    expect(yes.finishBlockedBy).toEqual(['ToC contributions', 'Countries', 'Regions']);
    expect(cardIds(yes)).not.toContain('toc.narrative');
  });

  it('round 1, step 1 closed (the server then asks every Assessed field): nothing is hidden by the answer', () => {
    const closed = (a: unknown) => toReviewVm(view(a), true, null, 'assessor', true);
    expect(cardIds(closed('Yes'))).toEqual(cardIds(toReviewVm(view(null))));
    expect(cardIds(closed('No'))).toContain('toc.entries');
    expect(closed('Yes').total).toBe(toReviewVm(view(null)).total);
    // the same page with step 1 open still hides them
    expect(cardIds(toReviewVm(view('Yes'), true, null, 'assessor', false))).not.toContain('toc.narrative');
  });

  it('round 2: a hidden question carrying a round-1 thread stays on the page', () => {
    const v = view('Yes');
    const withThread = {
      ...v,
      round: 2 as const,
      sections: v.sections.map((s) => ({
        ...s,
        fields: s.fields.map((f) => (f.key === 'toc.narrative' ? { ...f, thread: [threadItem()] } : f)),
      })),
    };
    const vm = toReviewVm(withThread, true, null, 'lead');
    expect(cardIds(vm)).toContain('toc.narrative');
    expect(cardIds(vm)).not.toContain('toc.program_invested_financial_resources');
  });
});
