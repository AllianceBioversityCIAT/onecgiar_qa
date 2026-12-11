// F-067: the fields that still need the reviewer are marked from the SAME count as the footer ("N to go").
import { AssessmentView, TOC_SECTION_KEY } from '../../../core/api/assessment.models';
import { field, viewFixture } from './review.api-fixture';
import { FIELD_STATE_CASES } from './review.field-state-fixture';
import { CardStatusVm } from './review-model';
import { ReviewSectionVm, ReviewVm, nextPending, toReviewVm } from './review.mapper';

const ME = 1053;

/** Every card of a section, in the order the page draws them. */
const cardsOf = (s: ReviewSectionVm): readonly CardStatusVm[] => (s.toc ? s.toc.groups.flatMap((g) => g.items) : s.fields);
const pendingCards = (s: ReviewSectionVm) => cardsOf(s).filter((c) => c.pending);
const allPendingCards = (vm: ReviewVm) => vm.sections.flatMap(pendingCards);
/** The footer's counter: what the page calls "N to go" / "N fields need your attention". */
const footerCount = (vm: ReviewVm) => vm.total - vm.resolved;

describe('pending fields (F-067): one predicate for the footer, the sections and the cards', () => {
  describe('the field-state table (T1): a card is marked exactly when the footer counts it', () => {
    for (const c of FIELD_STATE_CASES) {
      it(c.name, () => {
        const view = viewFixture({ round: c.reader.round, leadScope: c.reader.scope, sections: [{ key: 'general_information', label: 'Section', fields: [c.field] }], other: [] });
        const vm = toReviewVm(view, true, ME, c.reader.mode);
        // Only a reader who validates gets the marks: the assessor and the Lead, never the TPB nor the PPU.
        const validator = c.reader.mode === 'assessor' || c.reader.mode === 'lead';
        expect(vm.canValidate).toBe(validator);
        expect(vm.pendingFields.length).toBe(validator ? footerCount(vm) : 0);
        expect(allPendingCards(vm).length).toBe(vm.pendingFields.length);
        if (c.expect.hiddenWhenEmpty) return;
        expect(!!vm.sections[0].fields[0].pending).toBe(validator && c.expect.counted && !c.expect.handled);
      });
    }
  });

  describe('a whole result (round 1, the assessor)', () => {
    it('lists the pending fields in page order, and their number is the footer count', () => {
      const vm = toReviewVm(viewFixture(), true, ME, 'assessor');
      expect(footerCount(vm)).toBe(3);
      expect(vm.pendingFields).toEqual([
        { key: 'toc.entries', label: 'ToC contributions', sectionKey: TOC_SECTION_KEY },
        { key: 'geo.countries', label: 'Countries', sectionKey: 'geographic_location' },
        { key: 'geo.regions', label: 'Regions', sectionKey: 'geographic_location' },
      ]);
    });

    it('each section marks as many cards as its own pending count, and the sections add up to the footer count', () => {
      const vm = toReviewVm(viewFixture(), true, ME, 'assessor');
      for (const s of vm.sections) expect(pendingCards(s).length, s.key).toBe(s.open);
      expect(vm.sections.reduce((n, s) => n + s.open, 0)).toBe(footerCount(vm));
      // The validated field and the commented one (F-009: handled) carry no mark.
      const general = vm.sections[0].fields;
      expect(general.map((f) => !!f.pending)).toEqual([false, false, false]);
    });

    it('a ToC field is marked on its first card only', () => {
      const vm = toReviewVm(viewFixture(), true, ME, 'assessor');
      const toc = vm.sections.find((s) => s.isToc)!;
      expect(cardsOf(toc).filter((c) => c.pending).map((c) => c.id)).toEqual(['toc.entries']);
    });

    it('follows the order of the cards on screen: the contributing programs come after the other ToC answers', () => {
      const base = viewFixture();
      const toc = base.sections[1];
      const programs = { ...toc.fields[2], mode: 'assessed' as const };
      const narrative = field({ key: 'toc.narrative', label: 'ToC narrative', core: true, value: 'How the result contributes' });
      const view: AssessmentView = { ...base, sections: [base.sections[0], { ...toc, fields: [toc.fields[0], programs, toc.fields[1], narrative] }, base.sections[2]] };
      const vm = toReviewVm(view, true, ME, 'assessor');
      expect(vm.pendingFields.map((p) => p.key)).toEqual(['toc.entries', 'toc.narrative', 'contributors.science_programs', 'geo.countries', 'geo.regions']);
      expect(vm.pendingFields.length).toBe(footerCount(vm));
    });

    it('everything reviewed: nothing is marked and the footer count is 0', () => {
      const base = viewFixture();
      const view: AssessmentView = { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => ({ ...f, validated: true })) })) };
      const vm = toReviewVm(view, true, ME, 'assessor');
      expect(footerCount(vm)).toBe(0);
      expect(vm.pendingFields).toEqual([]);
      expect(allPendingCards(vm)).toEqual([]);
    });
  });

  describe('read only: nothing is marked, whatever is left grey', () => {
    const none = (vm: ReviewVm) => {
      expect(vm.pendingFields).toEqual([]);
      expect(allPendingCards(vm)).toEqual([]);
    };

    it('the API says read only (step closed)', () => none(toReviewVm(viewFixture({ writable: false, readOnlyReason: 'step_closed' }), true, ME, 'assessor')));
    it('the page offers no write (an Admin on an earlier round, a removed result)', () => none(toReviewVm(viewFixture(), false, ME, 'assessor')));
    it('the assessment already ended', () =>
      none(toReviewVm(viewFixture({ writable: false, readOnlyReason: 'finished', assessment: { status: 'returned', assessedBy: [], finishedAt: '2026-11-17T10:00:00.000Z' } }), true, ME, 'assessor')));
    it('an auto-validated result', () => none(toReviewVm(viewFixture({ header: { ...viewFixture().header, status: 'auto_validated' } }), true, ME, 'assessor')));
  });

  describe('"Next to validate" (nextPending)', () => {
    const vm = toReviewVm(viewFixture(), true, ME, 'assessor');
    const key = (after: string | null, section: string | null, page = vm) => nextPending(page, after, section)?.key ?? null;

    it('from the first section with nothing pending in it: the first pending field of the page', () => {
      expect(key(null, 'general_information')).toBe('toc.entries');
    });

    it('goes on from the field it took the reviewer to last', () => {
      expect(key('toc.entries', TOC_SECTION_KEY)).toBe('geo.countries');
      expect(key('geo.countries', 'geographic_location')).toBe('geo.regions');
    });

    it('after the last one it goes around to the first', () => {
      expect(key('geo.regions', 'geographic_location')).toBe('toc.entries');
    });

    it('the reviewer moved to another section by hand: it starts from the section on screen', () => {
      expect(key('toc.entries', 'geographic_location')).toBe('geo.countries');
      expect(key(null, 'geographic_location')).toBe('geo.countries');
    });

    it('the field it went to was validated meanwhile: it goes on from that place, not back to the top', () => {
      const base = viewFixture();
      const geo = base.sections[2];
      const view: AssessmentView = { ...base, sections: [base.sections[0], base.sections[1], { ...geo, fields: geo.fields.map((f) => (f.key === 'geo.countries' ? { ...f, validated: true } : f)) }] };
      expect(key('geo.countries', 'geographic_location', toReviewVm(view, true, ME, 'assessor'))).toBe('geo.regions');
    });

    it('one pending field left: it stays on it', () => {
      const base = viewFixture();
      const view: AssessmentView = { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (f.key === 'geo.regions' ? f : { ...f, validated: true })) })) };
      const page = toReviewVm(view, true, ME, 'assessor');
      expect(key(null, 'general_information', page)).toBe('geo.regions');
      expect(key('geo.regions', 'geographic_location', page)).toBe('geo.regions');
    });

    it('nothing pending, or a read-only page: no next', () => {
      expect(nextPending(toReviewVm(viewFixture({ writable: false, readOnlyReason: 'step_closed' }), true, ME, 'assessor'), null, 'general_information')).toBeNull();
    });
  });
});
