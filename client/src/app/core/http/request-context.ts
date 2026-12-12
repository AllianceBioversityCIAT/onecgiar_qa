import { HttpContext, HttpContextToken, HttpRequest } from '@angular/common/http';

/** The caller shows its own error (e.g. login renders it inline): no toast. */
export const SILENT_ERRORS = new HttpContextToken<boolean>(() => false);

/** Milliseconds before an API call counts as "could not reach the server". */
export const TIMEOUT_MS = new HttpContextToken<number>(() => 20_000);

/** Set on a replay from the unsent queue: the queue handles its outcome, not the interceptor. */
export const QUEUE_REPLAY = new HttpContextToken<boolean>(() => false);

/**
 * Never goes to the unsent queue: a lost answer may mean the server already did it (e.g. creating a
 * user also creates the Cognito account), so the caller shows the failure and the user retries.
 */
export const NO_QUEUE = new HttpContextToken<boolean>(() => false);

/** Short text the Unsent list shows for this write (defaults to method + path). */
export const UNSENT_LABEL = new HttpContextToken<string | null>(() => null);

/**
 * @akili-spec changes/review-live-presence
 * A PUT / DELETE that only reports presence, never a change of data (FR-5): the request-safety interceptor treats it
 * as a read (no `Idempotency-Key`, not counted in `WriteEvents`, never ordered behind or queued with real writes).
 */
export const NOT_A_WRITE = new HttpContextToken<boolean>(() => false);

export function silentErrors(context = new HttpContext()): HttpContext {
  return context.set(SILENT_ERRORS, true);
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isWrite(req: HttpRequest<unknown>): boolean {
  if (!WRITE_METHODS.has(req.method)) return false;
  // @akili-spec changes/review-live-presence H-1
  // The token is honoured only on a presence URL; any other write carrying it is still a write.
  const path = req.url.split(/[?#]/, 1)[0];
  return !(req.context.get(NOT_A_WRITE) && path.endsWith('/assessment/presence'));
}
