// @akili-spec changes/reopen-step-one (T-10, client part; FR-6; design § 7 "Review page view for a re-locked round-1 result", § 8)
// A round-1 result Reporting locked again after a reopen of step 1: each field the program changed in between carries
// `changedInReporting` (`{ detectedAt, value?, labels? }`, the same member round 2 sends). Round 1 can carry it on ANY
// field of the view (Assessed or View only, a section or "Other fields"), and with `{ detectedAt }` alone when Reporting
// could not be read. The page marks the field "Changed in Reporting Tool on <day>" with its current value, as round 2
// does; the value QA took at the load is never rewritten.
import { AssessmentField, AssessmentView } from '../../../core/api/assessment.models';
import { CardStatusVm } from './review-model';
import { field, viewFixture } from './review.api-fixture';
import { findField, toDrawerVm, toReviewVm } from './review.mapper';

const AT = '2026-12-14T09:30:00.000Z';
const TAG = 'Changed in Reporting Tool on 14 Dec 2026';

type Page = ReturnType<typeof toReviewVm>;

/** The round-1 view as the server sends it now (`round: 1`), with `over` laid on the field `key` (a section or "other"). */
const changed = (key: string, over: Partial<AssessmentField>, view: AssessmentView = viewFixture({ round: 1 })): AssessmentView => ({
  ...view,
  sections: view.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (f.key === key ? { ...f, ...over } : f)) })),
  other: view.other.map((f) => (f.key === key ? { ...f, ...over } : f)),
});
const withSection = (fields: readonly AssessmentField[]): AssessmentView => {
  const v = viewFixture({ round: 1 });
  return { ...v, sections: [...v.sections, { key: 'policy_change_info', label: 'Policy change', fields }] };
};
const cards = (page: Page): readonly CardStatusVm[] =>
  page.sections.flatMap((s): readonly CardStatusVm[] => (s.toc ? s.toc.groups.flatMap((g) => g.items) : s.fields));
const card = (page: Page, id: string): CardStatusVm => cards(page).find((c) => c.id === id)!;
const tags = (c: CardStatusVm): string[] => c.states.map((s) => s.label).filter((l) => l.startsWith('Changed in Reporting Tool'));
const kinds = (c: CardStatusVm): string[] => c.states.map((s) => s.kind);

describe('reopen-step-one T-10: a re-locked round-1 result shows what the program changed in Reporting (FR-6)', () => {
  describe('the tag and the current value, on any field of the round-1 view', () => {
    it('an Assessed field: the tag with the Rome day, the current Reporting value under it, the value QA assessed untouched', () => {
      const page = toReviewVm(changed('general.title', { actionable: true, changedInReporting: { detectedAt: AT, value: 'Seed systems for maize and beans' } }));
      const title = page.sections[0].fields[0];
      expect(tags(title)).toEqual([TAG]);
      expect(title.nowInReporting).toBe('Seed systems for maize and beans');
      expect(title.value).toBe('Seed systems for maize');
      // Still the assessor's field: its own mark stays first, and the buttons stay.
      expect(kinds(title)).toEqual(['ok', 'changes']);
      expect(title.actions?.undo).toBe('approval');
    });

    it('a field the program did not change carries no tag and no line', () => {
      const page = toReviewVm(changed('general.title', { changedInReporting: { detectedAt: AT, value: 'New title' } }));
      const others = cards(page).filter((c) => c.id !== 'general.title');
      expect(others.length).toBeGreaterThan(5);
      expect(others.flatMap(tags)).toEqual([]);
      expect(others.map((c) => c.nowInReporting).filter(Boolean)).toEqual([]);
      // The control: the same view with no change at all.
      expect(cards(toReviewVm(viewFixture({ round: 1 }))).flatMap(tags)).toEqual([]);
    });

    it('Reporting down (`{ detectedAt }` only): the tag, and no "Now in Reporting" line', () => {
      const title = card(toReviewVm(changed('general.title', { changedInReporting: { detectedAt: AT } })), 'general.title');
      expect(tags(title)).toEqual([TAG]);
      expect(title.nowInReporting).toBe('');
    });

    it('a field that is not actionable still shows it: a View only field of a section, and a key under "Other fields"', () => {
      const view = changed(
        'legacy.key',
        { changedInReporting: { detectedAt: AT, value: 'moved' } },
        changed('general.result_code', { actionable: false, changedInReporting: { detectedAt: AT, value: 9891 } }),
      );
      const page = toReviewVm(view);
      const code = page.sections[0].fields.find((f) => f.id === 'general.result_code')!;
      expect(code.isView).toBe(true);
      // The tag alone: a View only field carries no validation mark and no button.
      expect(kinds(code)).toEqual(['changes']);
      expect(tags(code)).toEqual([TAG]);
      expect(code.nowInReporting).toBe('9891');
      expect(code.actions).toBeNull();
      const other = page.sections.find((s) => s.key === 'other')!.fields[0];
      expect(tags(other)).toEqual([TAG]);
      expect(other.nowInReporting).toBe('moved');
      expect(other.value).toBe('kept');
    });

    it('a read-only round 1 (another role, the step closed) shows it too', () => {
      const view = changed('general.title', { changedInReporting: { detectedAt: AT, value: 'New title' } }, viewFixture({ round: 1, writable: false, readOnlyReason: 'step_closed' }));
      const title = card(toReviewVm(view), 'general.title');
      expect(tags(title)).toEqual([TAG]);
      expect(title.nowInReporting).toBe('New title');
    });

    it('a list value reads like the field does, with the labels sent with it', () => {
      const countries = card(
        toReviewVm(changed('geo.countries', { changedInReporting: { detectedAt: AT, value: [170, 404], labels: { countries: { '404': 'Kenya' } } } })),
        'geo.countries',
      );
      expect(countries.nowInReporting).toBe('Colombia, Kenya');
      expect(tags(countries)).toEqual([TAG]);
    });

    it('a commented field keeps its Comment mark beside the tag (F-029), and the comment its "Value when commented"', () => {
      const view = changed('general.description', { changedInReporting: { detectedAt: AT, value: 'A rewritten description' } });
      const description = card(toReviewVm(view), 'general.description');
      expect(kinds(description)).toEqual(['changes', 'com']);
      expect(description.nowInReporting).toBe('A rewritten description');
      // FR-6: the copy the comment took when it was written is not replaced by the current value.
      const [comment] = toDrawerVm(findField(view, 'general.description')!, 'read').comments;
      expect(comment.valueCopy).toBe('Old');
    });

    it('a Theory of Change field: the tag and the current value sit on its first card only', () => {
      const page = toReviewVm(changed('toc.entries', { changedInReporting: { detectedAt: AT, value: [{ level: 2, toc_result: 801, target: 12, contribution_to_target: 4 }] } }));
      const first = card(page, 'toc.entries');
      expect(tags(first)).toEqual([TAG]);
      expect(first.nowInReporting).toContain('Seed policy adopted');
      const second = card(page, 'toc.entries#1');
      expect(tags(second)).toEqual([]);
      expect(second.nowInReporting).toBe('');
    });
  });

  // The page hides an empty field Reporting does not require (F-033) and the ToC questions the Yes/No drops. A field the
  // program changed before the re-lock is exactly what the assessor has to see: it is never hidden.
  describe('a changed field is never hidden', () => {
    const shown = (page: Page, key: string) => page.sections.find((s) => s.key === key)?.fields.map((f) => f.id) ?? [];

    it('an empty field Reporting does not require stays on the page with its tag and the value Reporting holds now', () => {
      const optional = (key: string, over: Partial<AssessmentField> = {}) => field({ key, label: key, required: false, value: null, ...over });
      const base = toReviewVm(withSection([optional('opt.null')]));
      const page = toReviewVm(withSection([optional('opt.null'), optional('opt.changed', { changedInReporting: { detectedAt: AT, value: 'Added after the release' } })]));
      expect(shown(base, 'policy_change_info')).toEqual([]);
      expect(shown(page, 'policy_change_info')).toEqual(['opt.changed']);
      const c = card(page, 'opt.changed');
      expect(tags(c)).toEqual([TAG]);
      expect(c.nowInReporting).toBe('Added after the release');
      // It is an Assessed field on the page now, so it joins the progress like any other, and (round 1, RFA-R-2) the footer
      // names it: the sign-off asks every shown Assessed field, core or not.
      expect(page.total).toBe(base.total + 1);
      expect(page.finishBlockedBy).toEqual([...base.finishBlockedBy, 'opt.changed']);
    });

    it('…also when it is View only and Reporting is down: the tag alone, nothing counted', () => {
      const base = toReviewVm(withSection([]));
      const page = toReviewVm(
        withSection([field({ key: 'opt.view', label: 'Opt view', mode: 'view', required: false, value: null, notApplicable: true, changedInReporting: { detectedAt: AT } })]),
      );
      expect(shown(page, 'policy_change_info')).toEqual(['opt.view']);
      const c = card(page, 'opt.view');
      expect(kinds(c)).toEqual(['changes']);
      expect(tags(c)).toEqual([TAG]);
      expect(c.nowInReporting).toBe('');
      expect(page.total).toBe(base.total);
    });

    it('a Theory of Change question the Yes/No drops stays once Reporting changed it; the other dropped one stays hidden', () => {
      const toc = (narrative: Partial<AssessmentField>): AssessmentView => {
        const v = viewFixture({ round: 1 });
        return {
          ...v,
          sections: v.sections.map((s) =>
            s.key === 'theory_of_change'
              ? {
                  ...s,
                  fields: [
                    ...s.fields, // the fixture answers Yes to `toc.planned_result`: the two No-branch questions are dropped
                    field({ key: 'toc.program_invested_financial_resources', label: 'Financial resources', value: null }),
                    field({ key: 'toc.narrative', label: 'Narrative', value: null, ...narrative }),
                  ],
                }
              : s,
          ),
        };
      };
      const ids = (page: Page) => page.sections.find((s) => s.isToc)!.toc!.groups.flatMap((g) => g.items).map((c) => c.id);
      expect(ids(toReviewVm(toc({})))).not.toContain('toc.narrative');
      const page = toReviewVm(toc({ changedInReporting: { detectedAt: AT, value: 'The program explains why it is not mapped.' } }));
      expect(ids(page)).toContain('toc.narrative');
      expect(ids(page)).not.toContain('toc.program_invested_financial_resources');
      const narrative = card(page, 'toc.narrative');
      expect(tags(narrative)).toEqual([TAG]);
      expect(narrative.nowInReporting).toBe('The program explains why it is not mapped.');
    });
  });
});
