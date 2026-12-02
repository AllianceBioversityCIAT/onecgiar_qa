// @akili-spec assessment/step-1-assessment
import { describe, expect, it } from 'vitest';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type { TimelineViewStep } from '../admin-config/timelines/timeline-view.js';
import {
  AuthorizationService,
  type AssignmentView,
  type AuthorizationSubject,
} from '../users/authorization.service.js';
import { Permission, RoleCode, roleCovers } from '../users/permissions.js';
import {
  effectiveRow,
  leadsType,
  listedFor,
  resolveAccess,
  writeDecision,
  type MembershipFacts,
} from './scope.js';

// F-036 (QA Lead, 2-dic-2026): a Lead assessor has every right of an Assessor
// on the result types they lead (step 1 included) plus the Lead's own powers
// (step 3). Before the fix a user holding only LEAD_ASSESSOR got no round-1
// row, so step 1 read "opens Dec 10" (step 3's date) and the worklist was empty.

const minute = (value: string) => value as RomeMinute;
const steps: TimelineViewStep[] = [
  {
    position: 1,
    audience: 'assessors',
    opensAt: minute('2026-12-01T09:00'),
    closesAt: minute('2026-12-05T17:30'),
  },
  {
    position: 2,
    audience: 'programs',
    opensAt: minute('2026-12-06T09:00'),
    closesAt: minute('2026-12-09T17:30'),
  },
  {
    position: 3,
    audience: 'lead_assessors',
    opensAt: minute('2026-12-10T09:00'),
    closesAt: minute('2026-12-14T17:30'),
  },
];
const timing = (utc: string) => ({
  steps,
  now: nowInRome(new Date(utc)),
  hasLoad: true,
});
const STEP1_OPEN = '2026-12-02T10:00:00Z';
const STEP3_OPEN = '2026-12-11T10:00:00Z';

const grant = (
  roleCode: string,
  resultTypeKey: string | null,
): AssignmentView => ({
  roleCode,
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey,
  programId: null,
});
const user = (assignments: AssignmentView[]): AuthorizationSubject => ({
  assignments,
  programScope: [],
  exclusions: [],
});
const authorization = new AuthorizationService();
const accessOf = (subject: AuthorizationSubject, timelineRoles: string[]) =>
  resolveAccess(
    subject,
    timelineRoles,
    authorization.can(subject, Permission.ADMIN_ACCESS),
  );
const membership = (change: Partial<MembershipFacts> = {}): MembershipFacts => ({
  resultType: 'innovation_development',
  programId: 1,
  round: 1,
  status: 'pending',
  ended: false,
  endReason: null,
  ...change,
});

describe('roleCovers (F-036): the one rule of which role stands for which', () => {
  it('a Lead assessor covers Assessor; nothing else covers another role', () => {
    expect(roleCovers('LEAD_ASSESSOR', 'ASSESSOR')).toBe(true);
    expect(roleCovers('LEAD_ASSESSOR', 'LEAD_ASSESSOR')).toBe(true);
    expect(roleCovers('ASSESSOR', 'LEAD_ASSESSOR')).toBe(false);
    expect(roleCovers('TPB', 'ASSESSOR')).toBe(false);
    expect(roleCovers('ADMIN', 'ASSESSOR')).toBe(false);
  });
});

describe('F-036: a Lead assessor works step 1 on the types they lead', () => {
  const lead = user([grant('LEAD_ASSESSOR', 'innovation_development')]);

  it('assigned in the timeline as Lead only: one ASSESSOR row on round 1 and the LEAD row on round 2, same types', () => {
    const access = accessOf(lead, ['LEAD_ASSESSOR']);
    expect(
      access.reviewerRows.map((row) => [
        row.role,
        row.round,
        row.audience,
        row.resultTypes,
      ]),
    ).toEqual([
      ['ASSESSOR', 1, 'assessors', ['innovation_development']],
      ['LEAD_ASSESSOR', 2, 'lead_assessors', ['innovation_development']],
    ]);
  });

  it('lists and writes the round-1 membership of the led type while step 1 is open, as the ASSESSOR', () => {
    const access = accessOf(lead, ['LEAD_ASSESSOR']);
    expect(listedFor(access, membership())).toBe(true);
    const decision = writeDecision(access, membership(), timing(STEP1_OPEN));
    expect(decision).toMatchObject({
      writable: true,
      row: { role: 'ASSESSOR' },
      stepPosition: 1,
    });
  });

  it('keeps the Lead powers on round 2: the effective row of a round-2 membership is the LEAD row (step 3)', () => {
    const access = accessOf(lead, ['LEAD_ASSESSOR']);
    const round2 = membership({ round: 2 });
    expect(effectiveRow(access, round2)?.role).toBe('LEAD_ASSESSOR');
    expect(writeDecision(access, round2, timing(STEP3_OPEN))).toMatchObject({
      writable: true,
      row: { role: 'LEAD_ASSESSOR' },
      stepPosition: 3,
    });
  });

  it('never reaches a type they do not lead', () => {
    const access = accessOf(lead, ['LEAD_ASSESSOR']);
    expect(
      listedFor(access, membership({ resultType: 'policy_change' })),
    ).toBe(false);
  });

  it('a Lead grant behind an ASSESSOR timeline assignment (moved back from Assessor) still works step 1', () => {
    const access = accessOf(lead, ['ASSESSOR']);
    expect(access.reviewerRows.map((row) => row.role)).toEqual(['ASSESSOR']);
    expect(listedFor(access, membership())).toBe(true);
  });

  it('Assessor on one type and Lead on another (D2 allows it): step 1 covers both, step 3 only the led one', () => {
    const both = user([
      grant('ASSESSOR', 'policy_change'),
      grant('LEAD_ASSESSOR', 'innovation_development'),
    ]);
    const access = accessOf(both, ['ASSESSOR', 'LEAD_ASSESSOR']);
    expect(
      access.reviewerRows.map((row) => [row.role, row.resultTypes]),
    ).toEqual([
      ['ASSESSOR', ['innovation_development', 'policy_change']],
      ['LEAD_ASSESSOR', ['innovation_development']],
    ]);
  });

  it('assigned here as Lead only, an Assessor grant on another type adds no step-1 type (the admin did not assign them as Assessor)', () => {
    const both = user([
      grant('ASSESSOR', 'policy_change'),
      grant('LEAD_ASSESSOR', 'innovation_development'),
    ]);
    const access = accessOf(both, ['LEAD_ASSESSOR']);
    expect(
      access.reviewerRows.map((row) => [row.role, row.resultTypes]),
    ).toEqual([
      ['ASSESSOR', ['innovation_development']],
      ['LEAD_ASSESSOR', ['innovation_development']],
    ]);
  });

  it('an Assessor never gets the Lead row, whatever the timeline assignment', () => {
    const assessor = user([grant('ASSESSOR', 'innovation_development')]);
    const access = accessOf(assessor, ['ASSESSOR', 'LEAD_ASSESSOR']);
    expect(access.reviewerRows.map((row) => row.role)).toEqual(['ASSESSOR']);
  });

  it('a revoked Lead grant covers nothing', () => {
    const revoked = user([
      {
        ...grant('LEAD_ASSESSOR', 'innovation_development'),
        revokedAt: new Date('2026-11-30T00:00:00Z'),
      },
    ]);
    expect(accessOf(revoked, ['LEAD_ASSESSOR']).reviewerRows).toEqual([]);
  });
});

// @akili-spec bugfix/lead-round-one-delete
describe('leadsType: does the caller lead the result type (FR-1, FR-2)', () => {
  it('a Lead of T leads a round-1 result of type T (the Lead row is round 2, its round is ignored)', () => {
    const access = accessOf(
      user([grant('LEAD_ASSESSOR', 'innovation_development')]),
      ['LEAD_ASSESSOR'],
    );
    expect(leadsType(access, membership({ round: 1 }))).toBe(true);
  });

  it('Assessor on X and Lead on Y: leads Y only, though the round-1 row merges both (P-3)', () => {
    const access = accessOf(
      user([
        grant('ASSESSOR', 'policy_change'),
        grant('LEAD_ASSESSOR', 'innovation_development'),
      ]),
      ['ASSESSOR', 'LEAD_ASSESSOR'],
    );
    expect(
      leadsType(access, membership({ resultType: 'policy_change' })),
    ).toBe(false);
    expect(
      leadsType(access, membership({ resultType: 'innovation_development' })),
    ).toBe(true);
  });

  it('a Lead of T whose program is excluded from their scope does not lead it', () => {
    const subject: AuthorizationSubject = {
      assignments: [grant('LEAD_ASSESSOR', 'innovation_development')],
      programScope: [],
      exclusions: [{ programId: 1, status: 'active' }],
    };
    const access = accessOf(subject, ['LEAD_ASSESSOR']);
    expect(leadsType(access, membership({ programId: 1 }))).toBe(false);
    expect(leadsType(access, membership({ programId: 2 }))).toBe(true);
  });

  it('a plain Assessor of T does not lead it', () => {
    const access = accessOf(
      user([grant('ASSESSOR', 'innovation_development')]),
      ['ASSESSOR'],
    );
    expect(leadsType(access, membership())).toBe(false);
  });

  it('an Admin acting as ASSESSOR leads any type; an Admin with no acting role and no grants does not', () => {
    const admin = user([]);
    const acting = resolveAccess(admin, [], true, RoleCode.ASSESSOR);
    expect(
      leadsType(acting, membership({ resultType: 'policy_change' })),
    ).toBe(true);
    expect(
      leadsType(acting, membership({ resultType: 'innovation_development' })),
    ).toBe(true);
    expect(leadsType(resolveAccess(admin, [], true), membership())).toBe(false);
  });

  it('a Lead with a * grant leads every type', () => {
    const access = accessOf(user([grant('LEAD_ASSESSOR', '*')]), [
      'LEAD_ASSESSOR',
    ]);
    expect(
      leadsType(access, membership({ resultType: 'policy_change' })),
    ).toBe(true);
  });
});
