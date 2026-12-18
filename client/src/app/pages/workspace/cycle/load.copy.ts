import { EarlyUnavailableReason, LOAD_ERROR, LoadFailureReason } from '../../../core/api/loads.models';
import { ApiError, CLIENT_ERROR } from '../../../core/http/api-envelope';

/** Why results were skipped, in plain words. Reporting's list grows: an unknown reason shows as given. */
const SKIP_LABELS: Record<string, string> = {
  ACTIVE_IN_OTHER_TIMELINE: 'Already in another timeline',
  ALREADY_IN_THIS_TIMELINE: 'Already in this timeline',
  RETURNED_NOT_RESUBMITTED: 'Returned in round 1, not submitted again yet',
  DUPLICATE_RESULT_CODE: 'Listed twice by the Reporting Tool',
  not_found: 'Not found in the Reporting Tool',
  not_submitted: 'No longer submitted',
  other_phase: 'From another phase',
  not_w1w2: 'Not pooled funding (W1/W2)',
  type_not_catalogued: 'Result type not set up for QA',
  no_lead_program: 'No lead science program',
};

export function skipLabel(reason: string): string {
  return SKIP_LABELS[reason] ?? reason;
}

const FAILURE_LABELS: Record<LoadFailureReason, string> = {
  REPORTING_UNAUTHORIZED: 'The Reporting Tool refused our access.',
  REPORTING_REJECTED: 'The Reporting Tool refused the request.',
  REPORTING_UNAVAILABLE: 'The Reporting Tool stopped answering.',
  CATALOG_VERSION_MISMATCH: 'The Reporting Tool fields changed while loading.',
  STORE_UNAVAILABLE: 'QA could not save the results.',
  ABANDONED: 'The load stopped responding.',
  INTERNAL: 'Something went wrong on our side.',
};

/** One message per failure reason; the admin can only start a new load or ask support. */
export function failureLabel(reason: string | null): string {
  const text = (reason && FAILURE_LABELS[reason as LoadFailureReason]) || FAILURE_LABELS.INTERNAL;
  return `${text} What was loaded before stays in QA. You can start a new load, or contact support if it happens again.`;
}

/** The Reporting Tool has no QA catalog for the cycle's year: nothing to load, and retrying does not help. */
export const CATALOG_MISSING_MESSAGE =
  "The Reporting Tool has no QA fields set up for this cycle's year, so there are no results to load. Ask the technical team to set them up.";

/** The timeline's last step has closed (or the cycle): the server refuses any new sync. */
export const WINDOW_CLOSED_MESSAGE = 'The last step of this timeline has closed, so no new load can start.';

/** Why a load could not start, from the server code (never its raw text, except as a last resort). */
export function startErrorMessage(error: ApiError): string {
  switch (error.code) {
    case LOAD_ERROR.CATALOG_MISSING:
      return CATALOG_MISSING_MESSAGE;
    case LOAD_ERROR.CYCLES_CLOSED:
      return 'This cycle is closed, so no results can be loaded.';
    case LOAD_ERROR.WINDOW_CLOSED:
      return WINDOW_CLOSED_MESSAGE;
    case LOAD_ERROR.ALREADY_RUNNING:
      return 'Another load in this cycle is still running. Wait for it to finish, then try again.';
    case LOAD_ERROR.SERVICE_UNAVAILABLE:
      return 'The Reporting Tool is not answering. Nothing was loaded: try again in a few minutes.';
    case LOAD_ERROR.TIMELINES_NOT_FOUND:
      return 'This timeline no longer exists. Reload the page.';
    case CLIENT_ERROR.NETWORK:
      return 'We could not reach the QA service. Check your connection and try again.';
    default:
      return error.message;
  }
}

// ── Early move to step 3 (move-ahead-early front contract) ────────────────────────────────────────────

/** 503 on the readiness read: Reporting is unreachable; the move stays disabled until a retry works. */
export const READINESS_UNAVAILABLE_MESSAGE = 'Readiness is unavailable: the Reporting Tool is not answering. Try again in a few minutes.';

/** Which move words a text: only the catch-up has its own (the other two share the step-three words here). */
export type EarlyMoveTextKind = 'step-three' | 'step-two' | 'catch-up';

const CATCH_UP_CELLS_NOT_READY =
  'Some chosen groups have nothing left to bring: their results were taken meanwhile. The groups were refreshed: review them and try again.';

/** Why the round-2 catch-up cannot start now, in plain words (no "move early" wording reaches the Lead card). */
function catchUpReasonText(reason: EarlyUnavailableReason | undefined, roundOneOpen?: number): string {
  switch (reason) {
    case 'STEP_NOT_PROGRAMS':
      return 'The Lead assessors step is no longer in progress, so results can no longer be brought into round 2.';
    case 'ROUND_ONE_OPEN':
      return roundOneOpen
        ? `Step 1 is still closing ${roundOneOpen} ${roundOneOpen === 1 ? 'result' : 'results'}. Bringing results into round 2 opens once it finishes.`
        : 'Step 1 is still closing some results. Bringing results into round 2 opens once it finishes.';
    case 'NO_LEAD_STEP':
      return 'This timeline has no Lead assessors step, so results cannot be brought into round 2.';
    case 'WINDOW_CLOSED':
      return 'The last step of this timeline has closed, so results can no longer be brought into round 2.';
    case 'CYCLE_CLOSED':
      return 'This cycle is closed, so no results can be brought into round 2.';
    default:
      return 'Results cannot be brought into round 2 right now.';
  }
}

/** Why an early move cannot start now (`available: false`), in plain words. */
export function earlyReasonText(reason: EarlyUnavailableReason | undefined, roundOneOpen?: number, kind: EarlyMoveTextKind = 'step-three'): string {
  if (kind === 'catch-up') return catchUpReasonText(reason, roundOneOpen);
  switch (reason) {
    case 'STEP_NOT_PROGRAMS':
      return 'Results can move early only while the programs step is in progress.';
    case 'ROUND_ONE_OPEN':
      return roundOneOpen
        ? `Step 1 is still closing ${roundOneOpen} ${roundOneOpen === 1 ? 'result' : 'results'}. Moving early opens once it finishes.`
        : 'Step 1 is still closing some results. Moving early opens once it finishes.';
    case 'NO_LEAD_STEP':
      return 'This timeline has no Lead assessors step, so results cannot move early.';
    case 'WINDOW_CLOSED':
      return WINDOW_CLOSED_MESSAGE;
    case 'CYCLE_CLOSED':
      return 'This cycle is closed, so no results can move.';
    default:
      return 'Results cannot move early right now.';
  }
}

const GENERIC_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';

/**
 * Why an early move could not start. Every early code has its own words: a replayed refusal
 * (`Idempotency-Replayed`) may come with the code only, no message and no `cells`.
 */
export function earlyMoveErrorMessage(error: ApiError, kind: EarlyMoveTextKind = 'step-three'): string {
  if (kind === 'catch-up') {
    switch (error.code) {
      case LOAD_ERROR.EARLY_CELLS_NOT_READY:
        return CATCH_UP_CELLS_NOT_READY;
      case LOAD_ERROR.EARLY_STEP_NOT_PROGRAMS:
        return catchUpReasonText('STEP_NOT_PROGRAMS');
      case LOAD_ERROR.EARLY_NO_LEAD_STEP:
        return catchUpReasonText('NO_LEAD_STEP');
      case LOAD_ERROR.WINDOW_CLOSED:
        return catchUpReasonText('WINDOW_CLOSED');
      case LOAD_ERROR.CYCLES_CLOSED:
        return catchUpReasonText('CYCLE_CLOSED');
    }
  }
  switch (error.code) {
    case LOAD_ERROR.EARLY_CELLS_NOT_READY:
      return 'Some chosen groups are no longer ready: a result is waiting again, or nothing is left to move. The groups were refreshed: review them and try again.';
    case LOAD_ERROR.EARLY_STEP_NOT_PROGRAMS:
      return 'Results can move early only while the programs step is in progress. Use a normal load in any other step.';
    case LOAD_ERROR.EARLY_NO_LEAD_STEP:
      return earlyReasonText('NO_LEAD_STEP');
    case LOAD_ERROR.ROUND_ONE_OPEN:
      return 'Step 1 is still closing some results of this timeline. Wait a minute, then try again.';
    case LOAD_ERROR.IDEMPOTENCY_IN_PROGRESS:
      return 'The move is still being processed. Wait a moment, then try again.';
    case LOAD_ERROR.IDEMPOTENCY_KEY_REUSED:
      return 'The move could not be sent as it was. Try again.';
    case 'VALIDATION_FAILED':
    case 'MALFORMED_JSON':
      return GENERIC_MESSAGE;
    default:
      return startErrorMessage(error) || GENERIC_MESSAGE;
  }
}
