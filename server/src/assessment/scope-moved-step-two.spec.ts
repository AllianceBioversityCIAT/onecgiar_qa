// @akili-spec changes/move-ahead-early-step-two (MAS-R-4, MAS-R-8; design 7.3, DD-5)
import { describe, expect, it } from 'vitest';
import { nowInRome, type RomeMinute } from '../admin-config/rome-date.js';
import type { TimelineViewStep } from '../admin-config/timelines/timeline-view.js';
import {
  AuthorizationService,
  type AssignmentView,
  type AuthorizationSubject,
} from '../users/authorization.service.js';
import { Permission } from '../users/permissions.js';
import {
  clarificationOpen,
  listedFor,
  resolveAccess,
  type MembershipFacts,
} from './scope.js';

// scope.ts:353 `clarificationOpen` and its caller `listedFor` (FR-19): the
// clarification window of a membership. Expected values are the literals of
// design 7.3: a stamped membership adds `upcoming`; `closed` never opens; an
// unstamped one is today's rule. Step 1 1-10 Nov, step 2 15-20 Nov, step 3 21-30 Nov.

const minute = (value: string) => value as RomeMinute;
const steps: TimelineViewStep[] = [
  {
    position: 1,
    audience: 'assessors',
    opensAt: minute('2026-11-01T00:00'),
    closesAt: minute('2026-11-10T23:59'),
  },
  {
    position: 2,
    audience: 'programs',
    opensAt: minute('2026-11-15T00:00'),
    closesAt: minute('2026-11-20T23:59'),
  },
  {
    position: 3,
    audience: 'lead_assessors',
    opensAt: minute('2026-11-21T00:00'),
    closesAt: minute('2026-11-30T23:59'),
  },
];
const timing = (utc: string, hasLoad = true) => ({
  steps,
  now: nowInRome(new Date(utc)),
  hasLoad,
});
const STEP_1_OPEN = '2026-11-05T10:00:00Z';
const STEP_2_UPCOMING = '2026-11-12T10:00:00Z';
const STEP_2_OPEN = '2026-11-16T10:00:00Z';
const STEP_2_CLOSED = '2026-11-25T10:00:00Z';

const grant = (): AssignmentView => ({
  roleCode: 'ASSESSOR',
  roleIsActive: true,
  isActive: true,
  revokedAt: null,
  resultTypeKey: 'policy_change',
  programId: null,
});
const subject: AuthorizationSubject = {
  assignments: [grant()],
  programScope: [1],
  exclusions: [],
};
const authorization = new AuthorizationService();
const access = resolveAccess(
  subject,
  ['ASSESSOR'],
  authorization.can(subject, Permission.ADMIN_ACCESS),
);
const membership = (
  change: Partial<MembershipFacts> = {},
): MembershipFacts => ({
  resultType: 'policy_change',
  programId: 1,
  round: 1,
  status: 'pending',
  ended: false,
  endReason: null,
  ...change,
});
// Ended for a reason the worklist does not list (so the clarification window is what lists it).
const ended = (change: Partial<MembershipFacts> = {}) =>
  membership({ ended: true, endReason: 'timeline_closed', ...change });

describe('clarificationOpen on a stamped membership (scope.ts:353)', () => {
  it.each([
    ['step 1 open, step 2 upcoming', STEP_1_OPEN, true],
    ['step 2 upcoming (the gap)', STEP_2_UPCOMING, true],
    ['step 2 in progress', STEP_2_OPEN, true],
    ['step 2 closed', STEP_2_CLOSED, false],
  ])('%s -> %s', (_name, utc, open) => {
    expect(clarificationOpen(timing(utc), true, true)).toBe(open);
  });

  it('needs a clarification the user wrote, stamped or not', () => {
    expect(clarificationOpen(timing(STEP_2_UPCOMING), false, true)).toBe(false);
  });

  it('a timeline on hold reads every step upcoming: a stamped membership is open there too', () => {
    expect(clarificationOpen(timing(STEP_2_OPEN, false), true, true)).toBe(
      true,
    );
  });
});

describe("clarificationOpen on an unstamped membership is today's rule (MAS-R-8)", () => {
  it.each([
    ['step 1 open, step 2 upcoming', STEP_1_OPEN, false],
    ['step 2 upcoming (the gap)', STEP_2_UPCOMING, false],
    ['step 2 in progress', STEP_2_OPEN, true],
    ['step 2 closed', STEP_2_CLOSED, false],
  ])('%s -> %s', (_name, utc, open) => {
    expect(clarificationOpen(timing(utc), true)).toBe(open);
    expect(clarificationOpen(timing(utc), true, false)).toBe(open);
  });
});

describe('listedFor keeps an ended membership listed for the author of a pending clarification', () => {
  const clarification = (utc: string) => ({
    timing: timing(utc),
    authoredClarification: true,
  });

  it('a stamped one while step 2 is upcoming', () => {
    expect(
      listedFor(
        access,
        ended({ movedToStepTwo: true }),
        clarification(STEP_2_UPCOMING),
      ),
    ).toBe(true);
  });

  it('a stamped one while step 2 is in progress (as an unstamped one)', () => {
    expect(
      listedFor(
        access,
        ended({ movedToStepTwo: true }),
        clarification(STEP_2_OPEN),
      ),
    ).toBe(true);
  });

  it('a stamped one once step 2 closed: not listed, like any ended membership', () => {
    expect(
      listedFor(
        access,
        ended({ movedToStepTwo: true }),
        clarification(STEP_2_CLOSED),
      ),
    ).toBe(false);
  });

  it('an unstamped one while step 2 is upcoming: not listed (today)', () => {
    expect(listedFor(access, ended(), clarification(STEP_2_UPCOMING))).toBe(
      false,
    );
    expect(
      listedFor(
        access,
        ended({ movedToStepTwo: false }),
        clarification(STEP_2_UPCOMING),
      ),
    ).toBe(false);
  });

  it('an unstamped one while step 2 is in progress: listed (today)', () => {
    expect(listedFor(access, ended(), clarification(STEP_2_OPEN))).toBe(true);
  });

  it('never outside the reviewer row scope, stamped or not', () => {
    expect(
      listedFor(
        access,
        ended({ movedToStepTwo: true, programId: 2 }),
        clarification(STEP_2_UPCOMING),
      ),
    ).toBe(false);
  });
});
