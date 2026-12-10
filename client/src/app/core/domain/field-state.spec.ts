// @akili-spec assessment/step-1-assessment
import { FIELD_STATE_CASES } from '../../pages/workspace/review/review.field-state-fixture';
import { field } from '../../pages/workspace/review/review.api-fixture';
import { fieldState, isGreen } from './field-state';

describe('fieldState (T1): one rule for what a field is, per reader and round', () => {
  for (const c of FIELD_STATE_CASES) {
    it(c.name, () => {
      const s = fieldState(c.field, c.reader);
      expect({
        counted: s.counted,
        handled: s.handled,
        blocksFinish: s.blocksFinish,
        mark: s.mark,
        commented: s.commented,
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
    expect(s).toMatchObject({ assessed: false, core: false, counted: false, blocksFinish: false, mark: null, commented: false });
  });
});
