// @akili-spec changes/move-ahead-early (MAE-R-8, MAE-NFR-1; design 2, DD-8)
import { describe, expect, it } from 'vitest';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type { TimelineViewStep } from '../admin-config/timelines/timeline-view.js';
import {
  AuthorizationService,
  type AssignmentView,
  type AuthorizationSubject,
} from '../users/authorization.service.js';
import { Permission, RoleCode } from '../users/permissions.js';
import { resolveAccess, writeDecision, type MembershipFacts } from './scope.js';

// The "today" baseline: expected values are literals taken from the rules of
// `scope.ts` BEFORE changes/move-ahead-early (commit a5045fd2): a window opens
// a role only while its own step is in progress (the PPU has no window, an
// Admin never writes, an Admin acting as a role ignores the dates). A membership
// with `movedEarly` absent or false must keep every answer below, whatever the
// role and the step state.

const minute = (value: string) => value as RomeMinute;
const step = (
  position: number,
  audience: TimelineViewStep['audience'],
  opensAt: string,
  closesAt: string,
): TimelineViewStep => ({
  position,
  audience,
  opensAt: minute(opensAt),
  closesAt: minute(closesAt),
});
const steps: TimelineViewStep[] = [
  step(1, 'assessors', '2026-11-01T09:00', '2026-11-10T17:30'),
  step(2, 'programs', '2026-11-11T09:00', '2026-11-23T17:30'),
  step(3, 'lead_assessors', '2026-11-24T09:00', '2026-11-27T17:30'),
  step(4, 'tpb', '2026-11-28T09:00', '2026-12-02T17:30'),
  step(5, 'ppu', '2026-12-03T09:00', '2026-12-05T17:30'),
];
const timing = (utc: string) => ({
  steps,
  now: nowInRome(new Date(utc)),
  hasLoad: true,
});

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
const authorization = new AuthorizationService();
const accessOf = (
  assignments: AssignmentView[],
  timelineRoles: readonly string[],
  actingRole?: RoleCode,
) => {
  const subject: AuthorizationSubject = {
    assignments,
    programScope: assignments.some((a) => a.roleCode === 'ADMIN') ? [] : [1],
    exclusions: [],
  };
  return resolveAccess(
    subject,
    timelineRoles,
    authorization.can(subject, Permission.ADMIN_ACCESS),
    actingRole,
  );
};

const facts = (change: Partial<MembershipFacts>): MembershipFacts => ({
  resultType: 'policy_change',
  programId: 1,
  round: 2,
  status: 'pending',
  ended: false,
  endReason: null,
  ...change,
});

// Step 1 [11-01..11-10], gap, step 3 [11-24..11-27], gap, step 4 [11-28..12-02].
const T = {
  beforeStep1: '2026-10-20T10:00:00Z',
  inStep1: '2026-11-05T10:00:00Z',
  afterStep1: '2026-11-12T10:00:00Z',
  beforeStep3: '2026-11-20T10:00:00Z',
  inStep3: '2026-11-25T10:00:00Z',
  gap34: '2026-11-27T20:00:00Z',
  inStep4: '2026-11-30T10:00:00Z',
  afterStep4: '2026-12-02T20:00:00Z',
};

const assessor = accessOf([grant('ASSESSOR', 'policy_change')], ['ASSESSOR']);
const lead = accessOf(
  [grant('LEAD_ASSESSOR', 'policy_change')],
  ['LEAD_ASSESSOR'],
);
const tpb = accessOf([grant('TPB', null)], ['TPB']);
const ppu = accessOf([grant('PPU', null)], ['PPU']);
const admin = accessOf([grant('ADMIN', null)], []);
const actingLead = accessOf([grant('ADMIN', null)], [], RoleCode.LEAD_ASSESSOR);

type Expected =
  { writable: true; position: number } | { writable: false; reason: string };

const rows = (
  access: ReturnType<typeof accessOf>,
  expected: Expected,
  row = access.reviewerRows.at(-1),
) =>
  expected.writable
    ? { writable: true, row, stepPosition: expected.position }
    : expected;

const closed: Expected = { writable: false, reason: 'step_closed' };
const upcoming: Expected = { writable: false, reason: 'step_upcoming' };
const writable = (position: number): Expected => ({ writable: true, position });

const table: Array<
  [
    string,
    ReturnType<typeof accessOf>,
    Partial<MembershipFacts>,
    string,
    Expected,
  ]
> = [
  [
    'assessor r1 before step 1',
    assessor,
    { round: 1 },
    T.beforeStep1,
    upcoming,
  ],
  ['assessor r1 in step 1', assessor, { round: 1 }, T.inStep1, writable(1)],
  ['assessor r1 after step 1', assessor, { round: 1 }, T.afterStep1, closed],
  ['lead before step 3', lead, {}, T.beforeStep3, upcoming],
  ['lead in step 3', lead, {}, T.inStep3, writable(3)],
  ['lead in the 3-4 gap', lead, {}, T.gap34, closed],
  ['lead after step 4', lead, {}, T.afterStep4, closed],
  ['tpb before step 3', tpb, { leadEscalated: true }, T.beforeStep3, upcoming],
  ['tpb in the 3-4 gap', tpb, { leadEscalated: true }, T.gap34, upcoming],
  ['tpb in step 4', tpb, { leadEscalated: true }, T.inStep4, writable(4)],
  ['tpb after step 4', tpb, { leadEscalated: true }, T.afterStep4, closed],
  [
    'tpb not escalated',
    tpb,
    { leadEscalated: false },
    T.inStep4,
    { writable: false, reason: 'not_in_scope' },
  ],
  [
    'ppu before step 3',
    ppu,
    { tpbEscalated: true },
    T.beforeStep3,
    writable(5),
  ],
  ['ppu after step 4', ppu, { tpbEscalated: true }, T.afterStep4, writable(5)],
  [
    'admin',
    admin,
    {},
    T.inStep3,
    { writable: false, reason: 'admin_read_only' },
  ],
  [
    'admin acting as lead, before step 3',
    actingLead,
    {},
    T.beforeStep3,
    writable(3),
  ],
  [
    'admin acting as lead, after step 4',
    actingLead,
    {},
    T.afterStep4,
    writable(3),
  ],
  [
    'auto-validated membership',
    lead,
    { status: 'auto_validated' },
    T.inStep3,
    { writable: false, reason: 'auto_validated' },
  ],
];

describe('writeDecision with movedEarly absent is today (MAE-R-8, MAE-NFR-1)', () => {
  it.each(table)('%s', (_label, access, change, utc, expected) => {
    const today = rows(access, expected);
    const absent = writeDecision(access, facts(change), timing(utc));
    const explicitFalse = writeDecision(
      access,
      facts({ ...change, movedEarly: false }),
      timing(utc),
    );

    expect(absent).toEqual(today);
    expect(explicitFalse).toEqual(today);
  });
});
