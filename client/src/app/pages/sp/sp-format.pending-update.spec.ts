import { SpComment, SpField } from '../../core/api/sp.models';
import { spComment, spResult } from './sp-fixtures';
import { pendingUpdate } from './sp-format';

/**
 * MG, 14-Dec: "Make sure the module prompts them to implement the changes they accepted, as before". The old QA
 * (CGIAR-QA-front crp/detail-indicator: "This field has not been updated") warned while the value was still the one the
 * comment was written on; here the same rule reads the comment's value copy against the field's value.
 */
describe('pendingUpdate (accepted in QA, still to change in the Reporting Tool)', () => {
  const base = spResult().sections[0].fields[0];
  const field = (comments: readonly SpComment[], value: unknown = 'Old title'): SpField => ({ ...base, value, comments });
  const accepted = (over: Partial<SpComment> = {}) => spComment({ state: 'accepted', valueCopy: { value: 'Old title' }, ...over });

  it('an accepted comment whose field still holds the commented value asks for the update', () => {
    expect(pendingUpdate(field([accepted()]))).toBe(true);
    expect(pendingUpdate(field([accepted({ state: 'accepted_with_comment' })]))).toBe(true);
  });

  it('the value changed since the comment (a newer load of the result): nothing to ask', () => {
    expect(pendingUpdate(field([accepted()], 'New title'))).toBe(false);
  });

  it('a shortened value copy cannot be compared: it still asks, never hides the prompt by mistake', () => {
    expect(pendingUpdate(field([accepted({ valueTruncated: true, valueCopy: { value: 'Old ti' } })]))).toBe(true);
  });

  it('only accepted comments count: open, disagreed, clarification, done (the PPU closed it) and withdrawn do not', () => {
    for (const state of ['open', 'disagreed', 'clarification_requested', 'done', 'withdrawn', 'tpb_sided_assessor']) {
      expect(pendingUpdate(field([accepted({ state })]))).toBe(false);
    }
    expect(pendingUpdate(field([]))).toBe(false);
  });

  it('one accepted comment is enough among several', () => {
    expect(pendingUpdate(field([spComment({ state: 'disagreed' }), accepted({ id: 777 })]))).toBe(true);
  });
});
