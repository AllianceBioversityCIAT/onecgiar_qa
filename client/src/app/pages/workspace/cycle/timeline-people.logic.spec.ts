import { readFileSync } from 'node:fs';
import { TimelineUser } from '../../../core/api/cycles.models';
import { UserSummary } from '../../../core/api/users.models';
import { ROLE_OPTIONS } from '../assessors/assessors.models';
import { AUDIENCE_CRITERIA } from '../overview/overview-live';
import { ROLE_SECTIONS, assignedByRole, candidatesFor, peopleSummary, personName, sectionsFor } from './timeline-people.logic';

const user = (id: number, first: string | null, roles: UserSummary['roles'], status: UserSummary['status'] = 'active'): UserSummary => ({
  id,
  email: `u${id}@cgiar.org`,
  firstName: first,
  lastName: first ? 'Doe' : null,
  nickname: null,
  accountType: 'sso',
  status,
  lastSignInAt: null,
  invitation: 'none',
  roles,
  programs: 'all',
  exclusions: [],
});

const assignment = (assignmentId: number, userId: number, role: TimelineUser['role'], first: string | null = null): TimelineUser => ({
  assignmentId,
  userId,
  firstName: first,
  lastName: first ? 'Doe' : null,
  email: `u${userId}@cgiar.org`,
  role,
  assignedAt: '2026-11-10T15:00:00Z',
});

describe('timeline-people.logic', () => {
  it('personName: first and last name, or the email when the account has no name (SSO)', () => {
    expect(personName({ firstName: 'Ana', lastName: 'Ruiz', email: 'a@x.org' })).toBe('Ana Ruiz');
    expect(personName({ firstName: null, lastName: null, email: 'y.zuniga@cgiar.org' })).toBe('y.zuniga@cgiar.org');
    expect(personName({ firstName: '  ', lastName: null, email: 'b@x.org' })).toBe('b@x.org');
  });

  it('candidatesFor: only active people with a grant of that role, minus the ones already assigned to it', () => {
    const team = [
      user(1, 'Zoe', [{ role: 'ASSESSOR', resultTypes: 'all' }]),
      user(2, 'Ana', [{ role: 'ASSESSOR', resultTypes: ['KP'] }, { role: 'TPB' }]),
      user(3, 'Inactive', [{ role: 'ASSESSOR', resultTypes: 'all' }], 'inactive'),
      user(4, 'Admin', [{ role: 'ADMIN' }]),
      user(5, 'Lead', [{ role: 'LEAD_ASSESSOR', resultTypes: 'all' }]),
    ];
    const assigned = [assignment(10, 1, 'ASSESSOR'), assignment(11, 2, 'TPB')];

    expect(candidatesFor('ASSESSOR', team, assigned).map((u) => u.id)).toEqual([2]);
    // Assigned as TPB does not hide her from the assessors list, and the reverse.
    expect(candidatesFor('TPB', team, assigned).map((u) => u.id)).toEqual([]);
    expect(candidatesFor('LEAD_ASSESSOR', team, assigned).map((u) => u.id)).toEqual([5]);
    expect(candidatesFor('PPU', team, assigned)).toEqual([]);
  });

  it('candidatesFor: sorted by name, nameless accounts by email', () => {
    const team = [user(1, 'Zoe', [{ role: 'PPU' }]), user(2, null, [{ role: 'PPU' }]), user(3, 'Ana', [{ role: 'PPU' }])];
    expect(candidatesFor('PPU', team, []).map((u) => u.id)).toEqual([3, 2, 1]);
  });

  it('assignedByRole: every role present (empty when nobody), sorted by name', () => {
    const groups = assignedByRole([assignment(1, 1, 'ASSESSOR', 'Zoe'), assignment(2, 2, 'ASSESSOR', 'Ana'), assignment(3, 3, 'PPU', 'Lu')]);
    expect(groups.ASSESSOR.map((u) => u.userId)).toEqual([2, 1]);
    expect(groups.LEAD_ASSESSOR).toEqual([]);
    expect(groups.TPB).toEqual([]);
    expect(groups.PPU.map((u) => u.userId)).toEqual([3]);
  });

  it('peopleSummary: counts per role with singular and plural', () => {
    expect(peopleSummary([assignment(1, 1, 'ASSESSOR'), assignment(2, 2, 'ASSESSOR'), assignment(3, 3, 'LEAD_ASSESSOR')])).toBe(
      '2 assessors · 1 lead assessor · 0 third-party brokers · 0 PPU',
    );
  });
});

describe('sectionsFor', () => {
  const steps = (...keys: string[]) => keys.map((audienceKey) => ({ audienceKey }));
  const roles = (s: readonly { role: string }[]) => s.map((x) => x.role);

  it('keeps only the roles the steps use, assessors always', () => {
    expect(roles(sectionsFor(steps('programs', 'ppu'), []))).toEqual(['ASSESSOR', 'PPU']);
    expect(roles(sectionsFor(steps('assessors', 'programs', 'lead_assessors', 'tpb', 'ppu'), []))).toEqual(['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU']);
  });

  it('never hides a role that still has someone assigned', () => {
    const lead = { role: 'LEAD_ASSESSOR' } as TimelineUser;
    expect(roles(sectionsFor(steps('assessors', 'ppu'), [lead]))).toEqual(['ASSESSOR', 'LEAD_ASSESSOR', 'PPU']);
  });

  it('steps without audiences (mock data) show every role', () => {
    expect(roles(sectionsFor([{}, {}], []))).toEqual(['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU']);
    expect(roles(sectionsFor([], []))).toEqual(['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU']);
  });
});

describe('peopleSummary — only the roles asked for', () => {
  it('names the shown roles in workflow order', () => {
    const u = (role: TimelineUser['role']) => ({ role }) as TimelineUser;
    expect(peopleSummary([u('ASSESSOR'), u('PPU')], ['PPU', 'ASSESSOR'])).toBe('1 assessor · 1 PPU');
  });
});

describe('round 2 role help texts (UAT D4): no trace of the old "highlight" design', () => {
  const hint = (role: string) => ROLE_SECTIONS.find((r) => r.role === role)!.hint;

  it('the Lead agrees with the program or escalates to the TPB; the TPB sides with the program or the assessor', () => {
    expect(hint('LEAD_ASSESSOR')).toBe(
      'Assess the result types they lead in step 1, like an assessor. In step 3, agree with the program or escalate to the TPB on core fields.',
    );
    expect(hint('TPB')).toBe('On each escalated comment, side with the program or with the assessor (step 4).');
  });

  it('no role text, role option or step criterion says "highlight"', () => {
    const texts = [...ROLE_SECTIONS.map((r) => r.hint), ...ROLE_OPTIONS.map((r) => r.description), ...Object.values(AUDIENCE_CRITERIA)];
    expect(texts.filter((t) => /highlight/i.test(t))).toEqual([]);
  });
});

describe('guard: the live user-visible texts of the old highlight design are gone (reads the real source files)', () => {
  const read = (rel: string): string => readFileSync(`${process.cwd()}/src/app/pages/workspace/${rel}`, 'utf8');
  const LIVE = ['cycle/timeline-people.logic.ts', 'overview/overview-live.ts', 'overview/overview-view.ts', 'assessors/assessors.models.ts', 'assessors/assessor-drawer.ts'];

  it.each(LIVE)('%s has no "highlight"', (file) => {
    expect(read(file).match(/highlight\w*/gi) ?? []).toEqual([]);
  });

  it('the results list sort labels and empty text do not say "open"', () => {
    const src = read('results/results-table.ts');
    expect(src).toContain("'Comments (most first)'");
    expect(src).toContain("'Comments (fewest first)'");
    expect(src.match(/Comments \((most|fewest) open first\)|No open comments|> open \{\{/g) ?? []).toEqual([]);
  });
});
