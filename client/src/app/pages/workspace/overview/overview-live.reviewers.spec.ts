import { of } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { WorklistPage, WorklistRow } from '../../../core/api/assessment.models';
import { allRows, OvRow } from './overview-live';

/** F-055: the overview names the reviewers of a row like every other page (`reviewersLabel`), never "—" for a person. */
describe('overview rows: who assessed a result (F-055)', () => {
  const row = (assessedBy: WorklistRow['assessedBy']): WorklistRow => ({
    membershipId: 1,
    resultCode: 9637,
    title: 'Result 9637',
    updated: false,
    program: { id: 1, code: 'SP01', name: 'Breeding' },
    resultType: { key: 'innovation_development', label: 'Innovation development' },
    comments: 0,
    answeredBySp: 0,
    assessedBy,
    status: 'quality_assessed',
    canOpen: true,
    readOnlyReason: null,
  });
  const read = (r: WorklistRow): OvRow => {
    const page: WorklistPage = { rows: [r], counters: { pending: 0, finished: 1, total: 1 }, writable: true, noActiveRole: false, nextCursor: null };
    const api = { worklist: () => of(page) } as unknown as AssessmentApi;
    let rows: readonly OvRow[] = [];
    allRows(api, 55).subscribe((all) => (rows = all));
    return rows[0];
  };

  it('a reviewer without a nickname by id, an Admin as the Admin; nobody yet = null', () => {
    expect(read(row([{ id: 5, nickname: null }, { id: 1064, nickname: 'Assessor CA' }])).assessedBy).toBe('Assessor #5, Assessor CA');
    expect(read(row([{ id: 9, nickname: 'jd', admin: true }])).assessedBy).toBe('Admin · jd');
    expect(read(row([])).assessedBy).toBeNull();
  });
});
