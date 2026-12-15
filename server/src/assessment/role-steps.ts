// @akili-spec assessment/step-1-assessment
import type { StepAudience } from '../admin-config/timelines/default-steps.js';
import {
  viewTimeline,
  type TimelineStepState,
  type TimelineViewStep,
} from '../admin-config/timelines/timeline-view.js';
import { compareMinutes, type RomeMinute } from '../admin-config/rome-date.js';
import { Permission, RoleCode } from '../users/permissions.js';

// The role-step table (design 7.1, FR-1, FR-2, DD-2): which role works in which
// step of a timeline, on memberships of which round. Configured as data, so a
// later story enables a row and writes no new code path. No I/O and no clock:
// callers pass the Rome minute.

export interface RoleStepRow {
  readonly role: RoleCode;
  readonly permission: Permission;
  /** The step this role writes in, found by audience (unique per timeline, P-12). `null` for ADMIN. */
  readonly audience: StepAudience | null;
  /** Round of the memberships the role works on; `null` = any. */
  readonly round: number | null;
  /** A declared row of a later story is `false` and grants no worklist. */
  readonly enabled: boolean;
  /** ADMIN reads everything and writes nothing through this row (DD-2). */
  readonly access: 'write' | 'read';
  /**
   * P2-3917 (DD-P1): `false` for a role with no date window (the PPU): it
   * writes whatever the state of its step, as long as the timeline has the
   * step. Absent = bound to its step's dates.
   */
  readonly dateBound?: boolean;
  /**
   * changes/move-ahead-early (DD-5, DD-7): `true` for a role whose step opens
   * early on a membership moved ahead to step 3: it writes while its step is
   * `upcoming`, on a stamped membership only (`MembershipFacts.movedEarly`).
   * `closed` never opens. Absent = false, today's gate.
   */
  readonly earlyOpen?: boolean;
}

export const ROLE_STEPS: readonly RoleStepRow[] = [
  {
    role: RoleCode.ASSESSOR,
    permission: Permission.ASSESSOR_ACCESS,
    audience: 'assessors',
    round: 1,
    enabled: true,
    access: 'write',
  },
  {
    role: RoleCode.LEAD_ASSESSOR,
    permission: Permission.LEAD_ACCESS,
    audience: 'lead_assessors',
    round: 2,
    enabled: true,
    access: 'write',
    earlyOpen: true,
  },
  {
    role: RoleCode.TPB,
    permission: Permission.TPB_ACCESS,
    audience: 'tpb',
    round: 2,
    // P2-3916: the TPB decides the Lead's escalations in step 4 (escalation/round-2-tpb).
    enabled: true,
    access: 'write',
    // changes/move-ahead-early (Q3 = yes): the TPB window opens on a moved membership too.
    earlyOpen: true,
  },
  {
    role: RoleCode.PPU,
    permission: Permission.PPU_ACCESS,
    audience: 'ppu',
    round: 2,
    // P2-3917: the PPU closes the TPB's cases in step 5, with no date window (escalation/round-2-ppu).
    enabled: true,
    access: 'write',
    dateBound: false,
  },
  {
    role: RoleCode.ADMIN,
    permission: Permission.ADMIN_ACCESS,
    audience: null,
    round: null,
    enabled: true,
    access: 'read',
  },
];

/** The row of a role, enabled or not; `undefined` for a role with no row (GUEST, PROGRAM). */
export function findRoleStep(role: string): RoleStepRow | undefined {
  return ROLE_STEPS.find((row) => row.role === role);
}

/** The rows that give a worklist with write rights: ASSESSOR, LEAD_ASSESSOR, TPB (P2-3916) and PPU (P2-3917). */
export function enabledReviewerRows(): readonly RoleStepRow[] {
  return ROLE_STEPS.filter((row) => row.enabled && row.access === 'write');
}

/** What the clock rule reads about a timeline: its steps, the Rome minute, whether it has a load. */
export interface StepTiming {
  steps: readonly TimelineViewStep[];
  /** The Rome minute to judge by; never read from a clock here (NFR-4). */
  now: RomeMinute;
  hasLoad: boolean;
}

/** The step of a timeline a role writes in, or `undefined` (never writable then, design 7.1). */
export function stepOfRole(
  row: RoleStepRow,
  steps: readonly TimelineViewStep[],
): TimelineViewStep | undefined {
  if (row.audience === null) return undefined;
  return steps.find((step) => step.audience === row.audience);
}

/**
 * The state of the role's step at `now`, by the step-state rule of
 * `admin-config` (`viewTimeline`, P-8): open from :00 of the opening minute to
 * :59 of the closing minute, and a timeline on hold has every step `upcoming`.
 * `null` when the role has no step in this timeline.
 */
export function roleStepState(
  row: RoleStepRow,
  timing: StepTiming,
): { position: number; state: TimelineStepState } | null {
  const step = stepOfRole(row, timing.steps);
  if (step === undefined) return null;
  const view = viewTimeline({
    steps: timing.steps,
    assignedRoles: [],
    now: timing.now,
    hasLoad: timing.hasLoad,
  });
  return { position: step.position, state: view.stepStates[step.position] };
}

/**
 * The reviewer row whose step is live on a timeline now, for a caller with no
 * reviewer row of its own there (an ADMIN that only reads): the first row, in
 * flow order, whose step is `in_progress`; else the `upcoming` one that opens
 * soonest; else the last one (its step `closed`: the timeline is over).
 * `undefined` when the timeline has no reviewer step. The states are
 * `roleStepState`'s, so a timeline on hold reads every step `upcoming`.
 */
export function liveReviewerRow(timing: StepTiming): RoleStepRow | undefined {
  const judged = enabledReviewerRows().flatMap((row) => {
    const step = stepOfRole(row, timing.steps);
    const state = roleStepState(row, timing);
    return step === undefined || state === null
      ? []
      : [{ row, opensAt: step.opensAt, state: state.state }];
  });
  const open = judged.find((entry) => entry.state === 'in_progress');
  if (open !== undefined) return open.row;
  const next = judged
    .filter((entry) => entry.state === 'upcoming')
    .sort((a, b) => compareMinutes(a.opensAt, b.opensAt))[0];
  return next?.row ?? judged.at(-1)?.row;
}

/** FR-2: may this role write now? Only while its step is `in_progress`. */
export function isRoleStepOpen(row: RoleStepRow, timing: StepTiming): boolean {
  return roleStepState(row, timing)?.state === 'in_progress';
}

/**
 * The state of the first step of an audience, for predicates that look at a
 * step other than the role's own (FR-19 looks at the `programs` step).
 */
export function audienceStepState(
  audience: StepAudience,
  timing: StepTiming,
): TimelineStepState | null {
  const step = timing.steps.find(
    (candidate) => candidate.audience === audience,
  );
  if (step === undefined) return null;
  return viewTimeline({
    steps: timing.steps,
    assignedRoles: [],
    now: timing.now,
    hasLoad: timing.hasLoad,
  }).stepStates[step.position];
}

/**
 * F-034: the timeline's `programs` step (step 2) has started, in progress or
 * closed. From then on the program sees the round-1 comments (the SP view's
 * `commentsVisibleIn`, the same test), so only then is a returned assessment
 * Returned to program. No `programs` step: never.
 */
export function programsStepStarted(
  timing: StepTiming,
  moved: boolean = false,
): boolean {
  return programsVisibleFor(audienceStepState('programs', timing), moved);
}

/**
 * @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5, P-22): may the
 * program SEE the comments of a membership now? Today's rule is the `programs`
 * step in progress or closed (the comments stay readable after step 2 ends).
 * A membership stamped `moved_to_step_two_at` (`moved`) adds `upcoming`. With
 * `moved` absent the answer is today's rule exactly (MAS-R-8).
 */
export function programsVisibleFor(
  state: TimelineStepState | null,
  moved: boolean = false,
): boolean {
  return (
    state === 'in_progress' ||
    state === 'closed' ||
    (moved && state === 'upcoming')
  );
}

/**
 * @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): may the
 * program (or the assessor answering its clarification) WRITE on a membership
 * now? Today's rule is the `programs` step in progress. A stamped membership
 * (`moved`) adds `upcoming`. `closed` never opens, stamped or not. With
 * `moved` absent the answer is today's rule exactly (MAS-R-8).
 */
export function programsAnswerableFor(
  state: TimelineStepState | null,
  moved: boolean = false,
): boolean {
  return state === 'in_progress' || (moved && state === 'upcoming');
}

/**
 * OQ-8 (FR-13): the window in which an author may withdraw their own comment,
 * step 1 (`assessors`) or step 2 (`programs`) in progress. It is not the role's
 * write window: an ended assessment does not close it, and an assessor may
 * withdraw while the programs step is the open one. Round 2 (FR-9): a round-2
 * comment (the Lead's own) can also be withdrawn while the `lead_assessors`
 * step is in progress; round 1 keeps its two steps.
 *
 * changes/move-ahead-early (design 7.4, P-12): for a round-2 comment on a
 * membership moved early (`movedEarly`), the window is also open while the
 * `lead_assessors` step is `upcoming`, so the Lead can withdraw in the gap
 * between step 2's end and step 3's start. It never opens after step 3 closes
 * (MAE-R-3, DD-7): only the Lead writes comments, so no TPB branch. Absent =
 * today's rule.
 */
export function isWithdrawWindowOpen(
  timing: StepTiming,
  round: number = 1,
  movedEarly: boolean = false,
): boolean {
  return (
    audienceStepState('assessors', timing) === 'in_progress' ||
    audienceStepState('programs', timing) === 'in_progress' ||
    (round !== 1 &&
      audienceStepState('lead_assessors', timing) === 'in_progress') ||
    (round !== 1 &&
      movedEarly &&
      audienceStepState('lead_assessors', timing) === 'upcoming')
  );
}

/** The audiences of the round-2 steps, in step order (the `lead_assessors`, `tpb` and `ppu` steps, positions 3 to 5). */
const ROUND_TWO_AUDIENCES: readonly StepAudience[] = [
  'lead_assessors',
  'tpb',
  'ppu',
];

/** The steps a membership's current assessment can sit in (DD-3). */
export interface CurrentStepPositions {
  /** Position of the `assessors` step: where a round-1 membership's assessment lives; `null` when the timeline has none. */
  assessmentStepPosition: number | null;
  /** Positions of the `lead_assessors`, `tpb` and `ppu` steps in position order: where a round-2 membership's assessment lives. */
  roundTwoStepPositions: readonly number[];
}

/** The two step families of a timeline (DD-3): its `assessors` step and its round-2 steps. */
export function currentStepPositionsOf(
  steps: readonly { position: number; audience: StepAudience }[],
): CurrentStepPositions {
  return {
    assessmentStepPosition:
      steps.find((step) => step.audience === 'assessors')?.position ?? null,
    roundTwoStepPositions: steps
      .filter((step) => ROUND_TWO_AUDIENCES.includes(step.audience))
      .map((step) => step.position)
      .sort((a, b) => a - b),
  };
}

/**
 * DD-3, the one rule of the current step (the worklist SQL and the view read
 * the same): a round-1 membership reads the `assessors` step's assessment; a
 * round-2 membership reads the latest existing assessment among its round-2
 * steps (3 to 5), else the first (step 3). `existing` is the positions that
 * hold an assessment row for the membership.
 */
export function currentStepPosition(
  positions: CurrentStepPositions,
  round: number,
  existing: readonly number[],
): number | null {
  if (round <= 1) return positions.assessmentStepPosition;
  const held = positions.roundTwoStepPositions.filter((position) =>
    existing.includes(position),
  );
  return held.length > 0
    ? Math.max(...held)
    : (positions.roundTwoStepPositions[0] ?? null);
}
