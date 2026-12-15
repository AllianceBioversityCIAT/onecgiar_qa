// @akili-spec changes/reopen-step-one (T-9; design § 8, FR-1, FR-2, FR-8, NFR-2)
// Words and rules of "Reopen step 1" (the step editor and its dialog). Pure functions, no state.
import { CYCLE_ERROR, ReopenCounts, ReopenLatest } from '../../../core/api/cycles.models';
import { ApiError } from '../../../core/http/api-envelope';
import { IDEMPOTENCY_IN_PROGRESS } from '../../../core/http/unsent-queue';
import { formatDate, formatNumber, parseDate } from './cycle.logic';

/** `reopens/latest` is read again this often while re-locks are pending. */
export const REOPEN_POLL_MS = 30_000;
/** …and for at most this long after the save (or after the summary opens). */
export const REOPEN_POLL_MAX_MS = 15 * 60_000;

/** One number of the preview or the summary: the count, then the rest of the sentence. */
export interface ReopenLine {
  readonly key: string;
  readonly count: string;
  readonly rest: string;
}

const one = (n: number) => n === 1;

/** Why step 1 cannot be reopened, in words (FR-1). A code the front does not know yet gets a plain sentence. */
export function reopenReasonText(reason: string | undefined): string {
  switch (reason) {
    case CYCLE_ERROR.REOPEN_NOT_CLOSED:
      return 'Step 1 is not closed, so there is nothing to reopen.';
    case CYCLE_ERROR.REOPEN_STEP_TWO_STARTED:
      return 'Step 2 has closed, or a later step has started, so step 1 can no longer be reopened.';
    case CYCLE_ERROR.REOPEN_PROGRAMS_RESPONDED:
      return 'A science program has already responded on this timeline, so step 1 cannot be reopened.';
    case CYCLE_ERROR.REOPEN_ROUND_TWO_STARTED:
      return 'Round 2 has already started for this timeline (results were loaded or carried into it), so step 1 can no longer be reopened.';
    default:
      return "Step 1 can't be reopened right now.";
  }
}

/** FR-2: the three numbers always, the kept and active-elsewhere ones only when not zero. */
export function previewLines(c: ReopenCounts): ReopenLine[] {
  const lines: ReopenLine[] = [
    { key: 'back', count: formatNumber(c.back), rest: one(c.back) ? 'result goes back to step 1' : 'results go back to step 1' },
    { key: 'relock', count: formatNumber(c.relockQueued), rest: 'will be locked again in Reporting' },
    { key: 'cancelled', count: formatNumber(c.cancelled), rest: one(c.cancelled) ? 'release is cancelled' : 'releases are cancelled' },
  ];
  if (c.keptQaed > 0) {
    lines.push({
      key: 'kept',
      count: formatNumber(c.keptQaed),
      rest: `${one(c.keptQaed) ? 'result stays' : 'results stay'} Quality Assessed (already final in Reporting)`,
    });
  }
  if (c.activeElsewhere > 0) {
    lines.push({
      key: 'elsewhere',
      count: formatNumber(c.activeElsewhere),
      rest: one(c.activeElsewhere) ? 'result is active in another timeline and stays as it is' : 'results are active in another timeline and stay as they are',
    });
  }
  return lines;
}

/** FR-8 / FR-2 *Numbers changed*: what the save did, from its own answer (never the preview's numbers). */
export function summaryLines(c: ReopenCounts): ReopenLine[] {
  const lines: ReopenLine[] = [
    { key: 'back', count: formatNumber(c.back), rest: one(c.back) ? 'result went back to step 1' : 'results went back to step 1' },
    { key: 'relock', count: formatNumber(c.relockQueued), rest: 'sent to Reporting to be locked again' },
    { key: 'cancelled', count: formatNumber(c.cancelled), rest: one(c.cancelled) ? 'release was cancelled' : 'releases were cancelled' },
  ];
  if (c.keptQaed > 0) lines.push({ key: 'kept', count: formatNumber(c.keptQaed), rest: 'stayed Quality Assessed (already final in Reporting)' });
  if (c.activeElsewhere > 0) {
    lines.push({ key: 'elsewhere', count: formatNumber(c.activeElsewhere), rest: 'active in another timeline stayed as they were' });
  }
  return lines;
}

export type RelockTone = 'neutral' | 'waiting' | 'done' | 'warning';

/** Where the re-locks stand, said once (the summary's live region). */
export function relockStatus(
  queued: number,
  latest: ReopenLatest | null,
  opts: { readonly timedOut: boolean },
): { readonly tone: RelockTone; readonly text: string } {
  if (queued === 0 && (!latest || latest.pendingRelocks === 0)) {
    return { tone: 'neutral', text: 'No release had reached Reporting yet, so nothing has to be locked again.' };
  }
  if (!latest) return { tone: 'waiting', text: `Sending ${formatNumber(queued)} to Reporting to be locked again…` };
  const pending = latest.pendingRelocks;
  if (pending > 0) {
    return opts.timedOut
      ? { tone: 'warning', text: `Reporting hasn't answered ${formatNumber(pending)} yet. Open step 1 again later to see the rest.` }
      : { tone: 'waiting', text: `${formatNumber(pending)} of ${formatNumber(queued)} still waiting for Reporting. Checking again every 30 seconds.` };
  }
  const refused = latest.settledCounts?.notRelocked ?? latest.notRelocked.length;
  const relocked = latest.settledCounts?.relocked ?? Math.max(0, queued - refused);
  return {
    tone: refused > 0 ? 'warning' : 'done',
    text: `${formatNumber(relocked)} locked again · ${formatNumber(refused)} not locked again`,
  };
}

/**
 * FR-5 / FR-8: why a result was not locked again, in words. The server sends a reason code or none, never a sentence
 * (`ReopenSummary.notRelocked`, NFR-5): `qaed_in_reporting` is QA's own (Reporting had already made the result Quality
 * Assessed); any other code is Reporting's and reads as words (`not_submitted` → "Not submitted"); text that is not a
 * code is shown as sent.
 */
export function notRelockedReason(reason: string | null | undefined): string {
  const code = reason?.trim() ?? '';
  if (!code) return 'Reporting gave no reason';
  if (code === 'qaed_in_reporting') return 'Already Quality Assessed in Reporting';
  if (!/^[a-z0-9]+(_[a-z0-9]+)*$/.test(code)) return code;
  const words = code.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** After these the same request may still go through: retry with the SAME `Idempotency-Key`. */
export function retrySameKey(e: ApiError): boolean {
  return e.status === 0 || e.status >= 500 || e.code === IDEMPOTENCY_IN_PROGRESS;
}

/** A refused or failed reopen, in words: what happened and what to do. 400 field problems are told on the fields. */
export function reopenErrorMessage(e: ApiError): string {
  switch (e.code) {
    case CYCLE_ERROR.REOPEN_NOT_CLOSED:
      return 'Step 1 is no longer closed, so there is nothing to reopen. Close this window to see the timeline as it is now.';
    case CYCLE_ERROR.REOPEN_STEP_TWO_STARTED:
      return 'Step 2 closed, or a later step started, before you confirmed, so step 1 can no longer be reopened.';
    case CYCLE_ERROR.REOPEN_PROGRAMS_RESPONDED:
      return 'A science program responded before you confirmed, so step 1 can no longer be reopened.';
    case CYCLE_ERROR.REOPEN_ROUND_TWO_STARTED:
      return 'Round 2 started before you confirmed, so step 1 can no longer be reopened.';
    case CYCLE_ERROR.TIMELINES_VERSION_STALE:
      return 'Someone changed this timeline while you were reopening it. Reload to see the current numbers, then confirm again.';
    case CYCLE_ERROR.CYCLES_CLOSED:
      return 'This cycle is closed, so its timelines can no longer change.';
    case CYCLE_ERROR.TIMELINES_NOT_FOUND:
      return 'This timeline no longer exists.';
    case IDEMPOTENCY_IN_PROGRESS:
      return 'Your reopen is still being saved. Wait a moment, then try again.';
    default:
      return e.fields.length ? 'Fix the marked date and try again.' : e.message;
  }
}

/** Refusals after which the preview is read again: the state changed under the admin, the preview is the truth. */
export function rereadAfter(code: string): boolean {
  return (
    code === CYCLE_ERROR.REOPEN_NOT_CLOSED ||
    code === CYCLE_ERROR.REOPEN_STEP_TWO_STARTED ||
    code === CYCLE_ERROR.REOPEN_PROGRAMS_RESPONDED ||
    code === CYCLE_ERROR.REOPEN_ROUND_TWO_STARTED ||
    code === CYCLE_ERROR.CYCLES_CLOSED
  );
}

/** Step 2's opening when the new closing runs into it: the day after the new closing day (FR-1), or '' while unreadable. */
export function dayAfter(text: string): string {
  const d = parseDate(text);
  return d ? formatDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) : '';
}

/** The step editor's one line about the latest reopen (it does not poll; the summary dialog does). */
export function latestReopenLine(l: ReopenLatest): string {
  const back = `${formatNumber(l.counts.back)} ${one(l.counts.back) ? 'result' : 'results'} went back to step 1.`;
  if (l.counts.relockQueued === 0 && l.pendingRelocks === 0) return back;
  if (l.pendingRelocks > 0) return `${back} ${formatNumber(l.pendingRelocks)} still waiting for Reporting to lock them again.`;
  return `${back} ${relockStatus(l.counts.relockQueued, l, { timedOut: false }).text}.`;
}
