import { EarlyReadiness, LOAD_ERROR, LoadPreview } from '../../../core/api/loads.models';
import { ApiError } from '../../../core/http/api-envelope';
import { unavailableText } from './early-copy';
import { heroCount, movableKeys } from './early-groups';
import { EarlyReadState } from './early-move';
import { CATALOG_MISSING_MESSAGE, WINDOW_CLOSED_MESSAGE } from './load.copy';

/**
 * @akili-spec changes/round-two-bring-in-choices (RBC-R-1..R-5, RBC-N-4)
 * Everything the "Bring results into round 2" choice drawer says, and the two pure functions that decide, in the
 * precedence order of RBC-R-3 and RBC-R-5, what each card shows (design § 7.2, DD-9).
 */

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
const fmt = (n: number): string => n.toLocaleString('en-US');

export const CHOICE_COPY = {
  title: 'Bring results into round 2',
  subtitle: 'There are two ways to fill round 2 for the Lead assessors. They take different results.',
  /** The line under the subtitle: which timeline the drawer is about. */
  timelineLine: (timelineName: string): string => `${timelineName} · QA round 2`,
  cardA: {
    heading: 'Bring back resubmitted results',
    text: 'Takes only results already in this timeline that had a round-1 comment on a core field and were resubmitted in the Reporting Tool, plus results carried to the Lead. You choose the groups. No new result is loaded.',
    button: 'Pick programs and result types',
    loading: 'Checking which results can come back',
  },
  cardB: {
    heading: 'Load from the Reporting Tool',
    text: "Checks the Reporting Tool for this timeline's whole scope and loads everything that qualifies: new results, results resubmitted after a return (whatever their comments were, core or not), and results carried to the Lead.",
    note: 'This also loads resubmitted results that only had comments on non-core fields.',
    button: 'Review and load',
    loading: 'Checking what the Reporting Tool would load',
  },
  tryAgain: 'Try again',
  cancel: 'Cancel',
  /** Shared by both cards (rows 4 and 3). */
  cycleClosed: 'This cycle is closed, so no results can be brought in.',
  loadRunning: 'Another load is running. Wait for it to finish.',
  nothingLeft: 'No resubmitted results to bring back.',
  noneReady: 'Nothing to bring back yet: no result with core comments has been resubmitted.',
  nothingToLoad: "Nothing to load right now: no submitted result in this timeline's scope qualifies.",
} as const;

// ── Counts ────────────────────────────────────────────────────────────────────────────────────────────

/** Card A: `{N} results ready in {G} groups` (singular for 1). */
export function cardACountText(results: number, groups: number): string {
  return `${fmt(results)} ${plural(results, 'result', 'results')} ready in ${fmt(groups)} ${plural(groups, 'group', 'groups')}`;
}

/** Card A: `{W} not resubmitted yet stay out`, only when W > 0. */
export function cardAWaitingText(waiting: number): string | null {
  return waiting > 0 ? `${fmt(waiting)} not resubmitted yet stay out` : null;
}

/** Card B: `{n} round-1 results have not been closed by step 1 yet, so round 2 cannot load.` (singular for 1). */
export function roundOneOpenText(n: number): string {
  return n === 1
    ? '1 round-1 result has not been closed by step 1 yet, so round 2 cannot load.'
    : `${fmt(n)} round-1 results have not been closed by step 1 yet, so round 2 cannot load.`;
}

/**
 * Card B: `{T} results: {new} new · {resubmitted} resubmitted · {carried} carried`. The server counts a carried result
 * under `new`, so `new` shown is `new − carried`; `carried` is 0 when absent; a zero part is omitted.
 */
export function cardBCountText(toLoad: LoadPreview['toLoad']): string {
  const carried = toLoad.carried ?? 0;
  const parts = [
    [toLoad.new - carried, 'new'],
    [toLoad.resubmitted, 'resubmitted'],
    [carried, 'carried'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, label]) => `${fmt(n as number)} ${label}`);
  const head = `${fmt(toLoad.total)} ${plural(toLoad.total, 'result', 'results')}`;
  return parts.length ? `${head}: ${parts.join(' · ')}` : head;
}

/** The strip's own counts for the catch-up (`allowWaiting`): G = ready cells, N = what they take. Same functions as the strip. */
export function cardACounts(readiness: EarlyReadiness): { results: number; groups: number } {
  const keys = movableKeys(readiness.cells, true);
  return { results: heroCount(readiness.cells, keys), groups: keys.size };
}

/** Every candidate already moved (or the timeline has none): the strip's expression (`early-ready-strip.ts` `nothingLeft`). */
function nothingLeft(r: EarlyReadiness): boolean {
  const t = r.totals;
  return !r.cells.length || t.resubmitted + t.carried + t.waiting === 0;
}

/** Card B's preview error: catalog missing never retries; anything else shows the server text and may retry (as the load drawer). */
export function previewFailure(e: ApiError): { message: string; retry: boolean } {
  if (e.code === LOAD_ERROR.CATALOG_MISSING) return { message: CATALOG_MISSING_MESSAGE, retry: false };
  return { message: e.message, retry: true };
}

// ── Card A ────────────────────────────────────────────────────────────────────────────────────────────

export interface CardAInput {
  /** The strip's cached answer for this timeline (any age), or `null` when none was read yet. */
  readonly read: EarlyReadState | null;
  /** The read started by THIS open has settled (RBC-R-3, Stale answer). */
  readonly fresh: boolean;
  /** `CycleStore.canWrite()`: false when the cycle is closed. */
  readonly cycleOpen: boolean;
  /** `CycleLoads.running()`. */
  readonly loadRunning: boolean;
}

/** What card A shows. `count` and `waiting` ride on every state decided from a readiness answer (rows 4 to 8). */
export type CardAState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'read-error'; readonly message: string; readonly retry: boolean }
  | { readonly kind: 'unavailable'; readonly reason: string }
  | { readonly kind: 'cycle-closed'; readonly reason: string; readonly count: string | null; readonly waiting: string | null }
  | { readonly kind: 'load-running'; readonly reason: string; readonly count: string | null; readonly waiting: string | null }
  | { readonly kind: 'nothing-left'; readonly reason: string; readonly count: null; readonly waiting: string | null }
  | { readonly kind: 'none-ready'; readonly reason: string; readonly count: null; readonly waiting: string | null }
  | { readonly kind: 'ready'; readonly count: string; readonly waiting: string | null };

/** Card A's state, first match wins (RBC-R-3; "ready" is checked before "nothing left", as the strip does). */
export function cardAState(i: CardAInput): CardAState {
  const s = i.read;
  // 1. No answer from this open's read yet (a cached answer never counts, J-7).
  if (!i.fresh || !s || (s.status === 'loading' && !s.readiness)) return { kind: 'loading' };
  // 2. The read failed.
  if (s.status === 'error') return { kind: 'read-error', message: s.message, retry: s.retry };
  const r = s.readiness as EarlyReadiness;
  // 3. Readiness `available: false`.
  if (!r.available) return { kind: 'unavailable', reason: unavailableText('catch-up', r) };
  const { results, groups } = cardACounts(r);
  const count = groups > 0 ? cardACountText(results, groups) : null;
  const waiting = cardAWaitingText(r.totals.waiting);
  // 4. Cycle closed.
  if (!i.cycleOpen) return { kind: 'cycle-closed', reason: CHOICE_COPY.cycleClosed, count, waiting };
  // 5. A load is running.
  if (i.loadRunning) return { kind: 'load-running', reason: CHOICE_COPY.loadRunning, count, waiting };
  // 8 before 6 and 7 (a ready group implies a candidate, so the result is the same as the table's order).
  if (groups > 0) return { kind: 'ready', count: cardACountText(results, groups), waiting };
  // 6. Nothing left.
  if (nothingLeft(r)) return { kind: 'nothing-left', reason: CHOICE_COPY.nothingLeft, count: null, waiting };
  // 7. No group ready.
  return { kind: 'none-ready', reason: CHOICE_COPY.noneReady, count: null, waiting };
}

// ── Card B ────────────────────────────────────────────────────────────────────────────────────────────

/** The preview read of the open: not answered, failed, or answered. */
export type PreviewRead =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string; readonly retry: boolean }
  | { readonly status: 'ready'; readonly preview: LoadPreview };

export interface CardBInput {
  readonly read: PreviewRead | null;
  readonly cycleOpen: boolean;
  readonly loadRunning: boolean;
}

export type CardBState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'read-error'; readonly message: string; readonly retry: boolean }
  | { readonly kind: 'cycle-closed'; readonly reason: string; readonly count: string }
  | { readonly kind: 'window-closed'; readonly reason: string; readonly count: string }
  | { readonly kind: 'round-one-open'; readonly reason: string; readonly count: string }
  | { readonly kind: 'load-running'; readonly reason: string; readonly count: string }
  | { readonly kind: 'nothing-to-load'; readonly reason: string; readonly count: null }
  | { readonly kind: 'ready'; readonly count: string };

/** Card B's state, first match wins (RBC-R-5). */
export function cardBState(i: CardBInput): CardBState {
  const s = i.read;
  // 1. Preview not answered yet.
  if (!s || s.status === 'loading') return { kind: 'loading' };
  // 2. Preview read failed.
  if (s.status === 'error') return { kind: 'read-error', message: s.message, retry: s.retry };
  const p = s.preview;
  const count = cardBCountText(p.toLoad);
  // 3. Cycle closed.
  if (!i.cycleOpen) return { kind: 'cycle-closed', reason: CHOICE_COPY.cycleClosed, count };
  // 4. `window` closed.
  if (p.window === 'closed') return { kind: 'window-closed', reason: WINDOW_CLOSED_MESSAGE, count };
  // 5. `roundOneOpen > 0`.
  if ((p.roundOneOpen ?? 0) > 0) return { kind: 'round-one-open', reason: roundOneOpenText(p.roundOneOpen as number), count };
  // 6. A load is running.
  if (i.loadRunning) return { kind: 'load-running', reason: CHOICE_COPY.loadRunning, count };
  // 7. Nothing to load.
  if (p.toLoad.total === 0) return { kind: 'nothing-to-load', reason: CHOICE_COPY.nothingToLoad, count: null };
  // 8. Otherwise.
  return { kind: 'ready', count };
}
