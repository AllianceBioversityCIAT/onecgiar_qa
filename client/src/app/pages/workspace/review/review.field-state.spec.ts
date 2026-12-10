// @akili-spec assessment/step-1-assessment
import { TOC_SECTION_KEY } from '../../../core/api/assessment.models';
import { fieldState } from '../../../core/domain/field-state';
import { viewFixture } from './review.api-fixture';
import { FIELD_STATE_CASES } from './review.field-state-fixture';
import { toReviewVm } from './review.mapper';

/*
 * T1 parity: the Review page counts, blocks and marks each field of the table exactly as `fieldState` says. A surface
 * that rebuilds the rule on its own (F-009, F-029, P2-4138) turns one of these red.
 */
const ME = 1053;

describe('Review page ↔ fieldState parity (T1)', () => {
  for (const c of FIELD_STATE_CASES) {
    describe(c.name, () => {
      const view = (key: string) =>
        viewFixture({ round: c.reader.round, leadScope: c.reader.scope, sections: [{ key, label: 'Section', fields: [c.field] }], other: [] });
      const assessed = c.expect.mark !== null;

      it('section pending, progress, Finish refusal and the card mark', () => {
        const vm = toReviewVm(view('general_information'), true, ME, c.reader.mode);
        if (c.expect.hiddenWhenEmpty) {
          // F-033: the only field is hidden, so the section goes too and nothing asks for attention.
          expect(vm.sections).toEqual([]);
          expect(vm.total).toBe(0);
          return;
        }
        const [section] = vm.sections;
        expect(section.open).toBe(assessed && !c.expect.handled ? 1 : 0);
        expect(vm.total).toBe(c.expect.counted ? 1 : 0);
        expect(vm.resolved).toBe(c.expect.counted && c.expect.handled ? 1 : 0);
        expect(vm.finishBlockedBy.length).toBe(c.expect.blocksFinish ? 1 : 0);
        const kinds = section.fields[0].states.map((s) => s.kind);
        const marks = kinds.filter((k) => k === 'ok' || k === 'not' || k === 'com');
        // F-029: the validation mark first, then "Commented" beside it when a comment stands.
        const validation = c.expect.mark === 'validated' ? ['ok'] : c.expect.mark === 'not_validated' ? ['not'] : [];
        const commented = assessed && fieldState(c.field, c.reader).openComments > 0 ? ['com'] : [];
        expect(marks).toEqual([...validation, ...commented]);
      });

      it('the ToC "N reviewed"', () => {
        const vm = toReviewVm(view(TOC_SECTION_KEY), true, ME, c.reader.mode);
        expect(vm.sections[0].toc?.reviewed).toBe(assessed && c.expect.tocReviewed ? 1 : 0);
      });
    });
  }
});
