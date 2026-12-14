// @akili-spec changes/move-ahead-early (MAE-R-3, MAE-R-4, MAE-R-8; design 7.4, DD-5, DD-7)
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

// Expected values are literals from MAE-R-3 and MAE-R-4 and DD-7: a membership
// moved early opens its Lead and TPB windows while their step is `upcoming`;
// `closed` never opens; a membership with no stamp keeps today's gate.
// Step 3 (Lead) is open 2026-11-24T09:00 .. 2026-11-27T17:30 and step 4 (TPB)
// 2026-11-28T09:00 .. 2026-12-02T17:30, Rome time (UTC+1).

const minute = (value: string) => value as RomeMinute;
const steps: TimelineViewStep[] = [
  {
    position: 1,
    audience: 'assessors',
    opensAt: minute('2026-11-01T09:00'),
    closesAt: minute('2026-11-10T17:30'),
  },
  {
    position: 2,
    audience: 'programs',
    opensAt: minute('2026-11-11T09:00'),
    closesAt: minute('2026-11-23T17:30'),
  },
  {
    position: 3,
    audience: 'lead_assessors',
    opensAt: minute('2026-11-24T09:00'),
    closesAt: minute('2026-11-27T17:30'),
  },
  {
    position: 4,
    audience: 'tpb',
    opensAt: minute('2026-11-28T09:00'),
    closesAt: minute('2026-12-02T17:30'),
  },
  {
    position: 5,
    audience: 'ppu',
    opensAt: minute('2026-12-03T09:00'),
    closesAt: minute('2026-12-05T17:30'),
  },
];
const timing = (utc: string) => ({
  steps,
  now: nowInRome(new Date(utc)),
  hasLoad: true,
});
/** Step 2 in progress: step 3 and step 4 are both upcoming. */
const BEFORE_STEP_3 = '2026-11-20T10:00:00Z';
const IN_STEP_3 = '2026-11-25T10:00:00Z';
/** Step 3 closed, step 4 upcoming (the gap). */
const GAP_3_4 = '2026-11-27T20:00:00Z';
const IN_STEP_4 = '2026-11-30T10:00:00Z';
const AFTER_STEP_3 = '2026-11-29T10:00:00Z';
const AFTER_STEP_4 = '2026-12-02T20:00:00Z';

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
const user = (
  assignments: AssignmentView[],
  programScope: number[] = [],
): AuthorizationSubject => ({ assignments, programScope, exclusions: [] });
const authorization = new AuthorizationService();
const accessOf = (
  subject: AuthorizationSubject,
  timelineRoles: readonly string[],
  actingRole?: RoleCode,
) =>
  resolveAccess(
    subject,
    timelineRoles,
    authorization.can(subject, Permission.ADMIN_ACCESS),
    actingRole,
  );

const membership = (
  change: Partial<MembershipFacts> = {},
): MembershipFacts => ({
  resultType: 'policy_change',
  programId: 1,
  round: 2,
  status: 'pending',
  ended: false,
  endReason: null,
  ...change,
});

const lead = accessOf(user([grant('LEAD_ASSESSOR', 'policy_change')], [1]), [
  'LEAD_ASSESSOR',
]);
const leadRow = lead.reviewerRows.find((row) => row.role === 'LEAD_ASSESSOR')!;
const tpb = accessOf(user([grant('TPB', null)], [1]), ['TPB']);

describe('the Lead on a result moved early (MAE-R-3)', () => {
  it('Same day: step 3 is upcoming and the stamped membership is writable, at position 3', () => {
    expect(
      writeDecision(
        lead,
        membership({ movedEarly: true }),
        timing(BEFORE_STEP_3),
      ),
    ).toEqual({ writable: true, row: leadRow, stepPosition: 3 });
  });

  it('stays writable in the gap before step 3 opens, whatever step 2 says', () => {
    expect(
      writeDecision(
        lead,
        membership({ movedEarly: true }),
        timing('2026-11-12T10:00:00Z'),
      ),
    ).toEqual({ writable: true, row: leadRow, stepPosition: 3 });
  });

  it('Step 3 closed: refused as step_closed, the stamp never opens a closed step', () => {
    expect(
      writeDecision(
        lead,
        membership({ movedEarly: true }),
        timing(AFTER_STEP_3),
      ),
    ).toEqual({ writable: false, reason: 'step_closed' });
  });

  it('A result not moved: step_upcoming, exactly as today', () => {
    expect(writeDecision(lead, membership(), timing(BEFORE_STEP_3))).toEqual({
      writable: false,
      reason: 'step_upcoming',
    });
    expect(
      writeDecision(
        lead,
        membership({ movedEarly: false }),
        timing(BEFORE_STEP_3),
      ),
    ).toEqual({ writable: false, reason: 'step_upcoming' });
  });

  it('a stamped membership in step 3 is writable as any other (unchanged)', () => {
    expect(
      writeDecision(lead, membership({ movedEarly: true }), timing(IN_STEP_3)),
    ).toEqual({ writable: true, row: leadRow, stepPosition: 3 });
    expect(writeDecision(lead, membership(), timing(IN_STEP_3))).toEqual({
      writable: true,
      row: leadRow,
      stepPosition: 3,
    });
  });
});

describe('the TPB on a result moved early (MAE-R-4, Q3 = yes)', () => {
  const escalated = (change: Partial<MembershipFacts> = {}) =>
    membership({ leadEscalated: true, ...change });
  const tpbRow = tpb.reviewerRows[0]!;

  it('Escalated before Christmas: step 4 is upcoming and the stamped membership is writable, at position 4', () => {
    expect(
      writeDecision(
        tpb,
        escalated({ movedEarly: true }),
        timing(BEFORE_STEP_3),
      ),
    ).toEqual({ writable: true, row: tpbRow, stepPosition: 4 });
    expect(
      writeDecision(tpb, escalated({ movedEarly: true }), timing(GAP_3_4)),
    ).toEqual({ writable: true, row: tpbRow, stepPosition: 4 });
  });

  it('Step 4 closed: refused as step_closed', () => {
    expect(
      writeDecision(tpb, escalated({ movedEarly: true }), timing(AFTER_STEP_4)),
    ).toEqual({ writable: false, reason: 'step_closed' });
  });

  it('BUT it must NOT open step 4 for a result that was not moved early', () => {
    expect(writeDecision(tpb, escalated(), timing(GAP_3_4))).toEqual({
      writable: false,
      reason: 'step_upcoming',
    });
    expect(writeDecision(tpb, escalated(), timing(BEFORE_STEP_3))).toEqual({
      writable: false,
      reason: 'step_upcoming',
    });
  });

  it("a stamped membership the Lead has not escalated is still not the TPB's (not_in_scope)", () => {
    expect(
      writeDecision(
        tpb,
        escalated({ movedEarly: true, leadEscalated: false }),
        timing(BEFORE_STEP_3),
      ),
    ).toEqual({ writable: false, reason: 'not_in_scope' });
  });

  it('in step 4 the stamped and the unstamped membership write alike (unchanged)', () => {
    expect(
      writeDecision(tpb, escalated({ movedEarly: true }), timing(IN_STEP_4)),
    ).toEqual({ writable: true, row: tpbRow, stepPosition: 4 });
    expect(writeDecision(tpb, escalated(), timing(IN_STEP_4))).toEqual({
      writable: true,
      row: tpbRow,
      stepPosition: 4,
    });
  });
});

describe('the other roles do not change on a stamped membership (MAE-R-8)', () => {
  const assessor = accessOf(user([grant('ASSESSOR', 'policy_change')], [1]), [
    'ASSESSOR',
  ]);
  const ppu = accessOf(user([grant('PPU', null)], [1]), ['PPU']);
  const admin = accessOf(user([grant('ADMIN', null)]), []);

  it('an Assessor on a round-1 stamped membership is still bound to step 1 (no earlyOpen)', () => {
    expect(
      writeDecision(
        assessor,
        membership({ round: 1, movedEarly: true }),
        timing('2026-10-20T10:00:00Z'),
      ),
    ).toEqual({ writable: false, reason: 'step_upcoming' });
  });

  it('a PPU keeps its no-date-window rule, stamped or not', () => {
    const stamped = writeDecision(
      ppu,
      membership({ tpbEscalated: true, movedEarly: true }),
      timing(BEFORE_STEP_3),
    );
    const plain = writeDecision(
      ppu,
      membership({ tpbEscalated: true }),
      timing(BEFORE_STEP_3),
    );
    expect(stamped).toEqual(plain);
    expect(stamped.writable).toBe(true);
  });

  it('a plain Admin stays read only on a stamped membership', () => {
    expect(
      writeDecision(
        admin,
        membership({ movedEarly: true }),
        timing(BEFORE_STEP_3),
      ),
    ).toEqual({ writable: false, reason: 'admin_read_only' });
  });

  it('an Admin acting as the Lead writes whatever the date, stamped or not (unchanged)', () => {
    const acting = accessOf(
      user([grant('ADMIN', null)]),
      [],
      RoleCode.LEAD_ASSESSOR,
    );
    const stamped = writeDecision(
      acting,
      membership({ movedEarly: true }),
      timing(AFTER_STEP_4),
    );
    expect(stamped.writable).toBe(true);
    expect(stamped).toEqual(
      writeDecision(acting, membership(), timing(AFTER_STEP_4)),
    );
  });

  it('an auto-validated stamped result is still never written', () => {
    expect(
      writeDecision(
        lead,
        membership({ movedEarly: true, status: 'auto_validated' }),
        timing(BEFORE_STEP_3),
      ),
    ).toEqual({ writable: false, reason: 'auto_validated' });
  });
});
