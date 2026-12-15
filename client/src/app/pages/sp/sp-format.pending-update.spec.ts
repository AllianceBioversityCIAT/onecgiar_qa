import { SpComment, SpField } from '../../core/api/sp.models';
import { spComment, spResult } from './sp-fixtures';
import { pendingUpdate, reportingChange } from './sp-format';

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

/** QA-21: the back sends `changedInReporting` once the program changed an accepted field in Reporting. */
describe('pendingUpdate and reportingChange (changed in Reporting, QA-21)', () => {
  const base = spResult().sections[0].fields[0];
  const accepted = spComment({ state: 'accepted', valueCopy: { value: 'Old title' } });
  const field = (over: Partial<SpField> = {}): SpField => ({ ...base, value: 'Old title', comments: [accepted], ...over });

  it('a field changed in Reporting no longer asks for the update, even with the old value and an accepted comment', () => {
    expect(pendingUpdate(field())).toBe(true);
    expect(pendingUpdate(field({ changedInReporting: { detectedAt: '2026-12-16T14:02:11.000Z' } }))).toBe(false);
    expect(pendingUpdate(field({ changedInReporting: { detectedAt: '2026-12-16T14:02:11.000Z', value: 'New title' } }))).toBe(false);
  });

  it('no key, no change: null', () => {
    expect(reportingChange(field())).toBeNull();
  });

  it('with value: the current value, labels merged with the field own, and the Rome date', () => {
    const f = field({ labels: { centers: { 'CENTER-01': 'IITA' } }, changedInReporting: { detectedAt: '2026-12-16T14:02:11.000Z', value: ['CENTER-05'], labels: { centers: { 'CENTER-05': 'CIAT' } } } });
    expect(reportingChange(f)).toEqual({
      detectedAt: '16 Dec 2026, 15:02',
      current: { value: ['CENTER-05'], labels: { centers: { 'CENTER-01': 'IITA', 'CENTER-05': 'CIAT' } } },
    });
  });

  it('without value (read only or Reporting down): the date only, no current value', () => {
    expect(reportingChange(field({ changedInReporting: { detectedAt: '2026-12-16T14:02:11.000Z' } }))).toEqual({ detectedAt: '16 Dec 2026, 15:02', current: null });
  });

  it('a null value that Reporting sent is a value (the field was emptied), not a missing one', () => {
    expect(reportingChange(field({ changedInReporting: { detectedAt: '2026-12-16T14:02:11.000Z', value: null } }))?.current).toEqual({ value: null, labels: null });
  });
});
