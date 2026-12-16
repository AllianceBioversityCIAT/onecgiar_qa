import { holdsLead } from './holds-lead';

describe('holdsLead', () => {
  it('is true only for a Lead assignment on that result type, or on all of them', () => {
    expect(holdsLead([{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }], 'policy_change')).toBe(true);
    expect(holdsLead([{ role: 'LEAD_ASSESSOR', resultTypeKey: 'all' }], 'policy_change')).toBe(true);
    expect(holdsLead([{ role: 'LEAD_ASSESSOR' }], 'policy_change')).toBe(true);
    expect(holdsLead([{ role: 'LEAD_ASSESSOR', resultTypeKey: 'KP' }], 'policy_change')).toBe(false);
  });

  it('is false for an Assessor, an Admin or nobody, even on the same type', () => {
    expect(holdsLead([{ role: 'ASSESSOR', resultTypeKey: 'policy_change' }], 'policy_change')).toBe(false);
    expect(holdsLead([{ role: 'ADMIN' }], 'policy_change')).toBe(false);
    expect(holdsLead([], 'policy_change')).toBe(false);
  });
});
