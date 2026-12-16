// @akili-spec changes/reopen-step-one
import {
  compareMinutes,
  isDstHour,
  isRomeMinute,
  nowInRome,
  type RomeMinute,
} from '../admin-config/rome-date.js';
import {
  checkMergedState,
  type Boundary,
  type StoredTimelineStep,
} from '../admin-config/timelines/timeline-rules.js';
import { viewTimeline } from '../admin-config/timelines/timeline-view.js';
import type { FieldIssue } from '../users/users.errors.js';

// Pure rules of the step-1 reopen (design 7, step-reopen-rules and Selection;
// FR-1, FR-3). No DB, no clock: `now` is a Rome minute the caller read, and
// the rows are what the store read. The store, the service and the lock order
// are not here.

export type ReopenRefusal =
  | 'REOPEN_NOT_CLOSED'
  | 'REOPEN_STEP_TWO_STARTED'
  | 'REOPEN_PROGRAMS_RESPONDED'
  | 'REOPEN_ROUND_TWO_STARTED';

export type ReopenEligibility =
  { eligible: true } | { eligible: false; code: ReopenRefusal };

/**
 * Whether step 1 of a timeline can be reopened (FR-1, DD-2, DD-15). The first
 * refusal in this order wins: step 1 is not `closed`; step 2 has `closed`, or
 * any step after step 2 is not `upcoming` (step 2 `upcoming` or `in_progress`
 * passes, T-12); a science program has responded on the timeline
 * (`programsResponded`, P-25), whatever step 2 reads; round 2 started
 * (`roundTwo`: a round-2 load, a membership entered in round 2, or a round-1
 * membership the round-2 carry ended `not_finished`, P-20).
 *
 * States come from `viewTimeline`, so the hold (opened, no load: every step
 * reads `upcoming`) and the closing minute (open through :59, so `closed` only
 * from the next minute) are the ones the rest of the app shows.
 */
export function reopenEligibility(
  steps: readonly StoredTimelineStep[],
  now: RomeMinute,
  hasLoad: boolean,
  roundTwo: boolean,
  programsResponded: boolean,
): ReopenEligibility {
  const { stepStates } = viewTimeline({
    steps,
    assignedRoles: [],
    now,
    hasLoad,
  });
  const first = Math.min(...steps.map((step) => step.position));
  if (stepStates[first] !== 'closed') {
    return { eligible: false, code: 'REOPEN_NOT_CLOSED' };
  }
  const second = Math.min(
    ...steps.filter((step) => step.position !== first).map((s) => s.position),
  );
  const stepTwoClosedOrLaterStarted = steps.some((step) => {
    if (step.position === first) return false;
    const state = stepStates[step.position];
    return step.position === second ? state === 'closed' : state !== 'upcoming';
  });
  if (stepTwoClosedOrLaterStarted) {
    return { eligible: false, code: 'REOPEN_STEP_TWO_STARTED' };
  }
  if (programsResponded) {
    return { eligible: false, code: 'REOPEN_PROGRAMS_RESPONDED' };
  }
  if (roundTwo) return { eligible: false, code: 'REOPEN_ROUND_TWO_STARTED' };
  return { eligible: true };
}

/** What the Admin sends to reopen: the new close, and optionally step 2's new opening. */
export interface ReopenDatesInput {
  /** The stored steps, before the reopen. */
  steps: readonly StoredTimelineStep[];
  /** The new closing minute of step 1, `YYYY-MM-DDTHH:mm`. */
  closesAt: string;
  /** The new opening minute of step 2; left out, step 2 keeps its date. */
  stepTwoOpensAt?: string;
  now: RomeMinute;
}

/**
 * The date rules of a reopen (FR-1, P-2): the new close is not before `now`,
 * to the minute (the step stays open through :59 of its minute, so the current
 * minute is accepted), and the merged state keeps the timeline rules of every
 * edit (order, overlap with the previous step, closes-before-opens, a moment
 * that is real and not in a daylight-saving hour), by the same function the
 * ordinary edit calls. Fields are the request's: `steps[i].closesAt` and
 * `steps[i].opensAt`.
 */
export function checkReopenDates(input: ReopenDatesInput): FieldIssue[] {
  const ordered = [...input.steps].sort((a, b) => a.position - b.position);
  const stepOne = ordered[0];
  const stepTwo = ordered[1];
  const issues: FieldIssue[] = [];

  const newClose = readMoment('closesAt', input.closesAt);
  if (
    stepOne !== undefined &&
    newClose.moment !== undefined &&
    compareMinutes(newClose.moment, input.now) < 0
  ) {
    issues.push({
      field: `steps[${stepOne.position - 1}].closesAt`,
      code: 'BEFORE_TODAY',
    });
  }

  checkMergedState(
    {
      programs: { all: true, ids: [], known: null },
      resultTypes: { all: true, ids: [], known: null },
      steps: ordered.map((step) => ({
        path: `steps[${step.position - 1}]`,
        opens:
          step === stepTwo && input.stepTwoOpensAt !== undefined
            ? readMoment('opensAt', input.stepTwoOpensAt)
            : stored('opensAt', step.opensAt),
        closes: step === stepOne ? newClose : stored('closesAt', step.closesAt),
      })),
    },
    issues,
  );
  return issues;
}

function stored(key: 'opensAt' | 'closesAt', moment: RomeMinute): Boundary {
  return { key, moment, raw: moment };
}

/** A sent moment read as the timeline rules read one: real, and not in a DST hour. */
function readMoment(key: 'opensAt' | 'closesAt', value: string): Boundary {
  if (!isRomeMinute(value)) return { key, problem: 'INVALID', raw: value };
  if (isDstHour(value)) return { key, problem: 'DST_HOUR', raw: value };
  return { key, moment: value, raw: value };
}

/**
 * Whether an end happened in a later Rome minute than the step-1 close (C-6).
 * Step 1 stays open through :59 of its closing minute, so an end in that same
 * minute is still a person's end inside the step. The comparison is on the
 * Rome minute of the instant, never on the process zone (P-16).
 */
export function endedAfterClose(
  finishedAt: Date,
  oldClosesAt: RomeMinute,
): boolean {
  return compareMinutes(nowInRome(finishedAt), oldClosesAt) > 0;
}

/** One round-1 membership of the timeline, as the store read it with its step-1 assessment. */
export interface ReopenCandidate {
  /** `round_one_unfinished_at`: the "Not finished in round 1" mark. */
  roundOneUnfinishedAt: Date | null;
  /** The step-1 assessment status; null when the membership has none. */
  status: 'pending' | 'quality_assessed' | 'returned' | 'escalated' | null;
  finishedAt: Date | null;
  /** `ended_by_system`: the close ended it. */
  endedBySystem: boolean;
  /** `finished_as_admin`: an Admin ended it. */
  finishedAsAdmin: boolean;
  /** Whether its `qaed` release was acknowledged by Reporting (`sent`). */
  qaedReleaseSent: boolean;
  /** `moved_to_step_two_at`: the result was moved early to step 2 (P-24). */
  movedToStepTwoAt: Date | null;
}

export type ReopenSelection = 'back' | 'keptQaed' | 'excluded';

/**
 * Where one candidate goes (FR-3, DD-3, DD-11). Selected: a not-finished
 * mark, a system end, or an Admin end in a later Rome minute than the close.
 * Of the selected, a `quality_assessed` end whose `qaed` release was sent stays
 * (`keptQaed`); an unsent one goes back like the others. Everything else is
 * `excluded`: a person's end inside the step (the old first Finish), and a
 * membership with neither assessment nor mark. A membership moved early to
 * step 2 (`movedToStepTwoAt` set) is `excluded` first: its program is already
 * answering in step 2, and the move ended it with the system actor (P-24).
 */
export function classifyCandidate(
  row: ReopenCandidate,
  oldClosesAt: RomeMinute,
): ReopenSelection {
  if (row.movedToStepTwoAt !== null) return 'excluded';
  const notFinished = row.roundOneUnfinishedAt !== null;
  const bySystem = row.endedBySystem;
  const byAdminAfterClose =
    row.finishedAsAdmin &&
    row.finishedAt !== null &&
    endedAfterClose(row.finishedAt, oldClosesAt);
  if (!notFinished && !bySystem && !byAdminAfterClose) return 'excluded';
  if (row.status === 'quality_assessed' && row.qaedReleaseSent) {
    return 'keptQaed';
  }
  return 'back';
}
