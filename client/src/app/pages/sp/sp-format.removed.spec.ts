// @akili-spec escalation/round-2-live-result-list
import { QA_STATUSES } from '../../core/api/assessment.models';
import { SP_STATUS_LABEL, statusLabel, statusTone } from './sp-format';

describe('sp-format: the removed statuses (LRL-R-6)', () => {
  it('labels and tones both statuses, neutral grey', () => {
    expect(statusLabel('removed')).toBe('Removed');
    expect(statusLabel('removed_not_submitted')).toBe('Removed from QA process (Not submitted)');
    expect(statusTone('removed')).toBe('neutral');
    expect(statusTone('removed_not_submitted')).toBe('neutral');
  });

  it('every status of the contract has a label, so no chip shows a raw key', () => {
    for (const key of QA_STATUSES) expect(statusLabel(key)).toBe(SP_STATUS_LABEL[key]);
    expect(QA_STATUSES).toContain('removed');
    expect(QA_STATUSES).toContain('removed_not_submitted');
  });
});

describe('sp-format: not_finished is never shown to the program (FR-9)', () => {
  it('reads as Pending, in the pending tone', () => {
    expect(statusLabel('not_finished')).toBe('Pending');
    expect(statusTone('not_finished')).toBe('pending');
  });
});
