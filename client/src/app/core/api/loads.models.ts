/**
 * Loads (syncs) of a QA timeline (ADMIN only), as the QA server sends them. A sync can start at any step until
 * the timeline's last step closes, and enters the QA round (1 or 2) of the step in force.
 * Contract: `docs/specs/archive/2026-11-09-ingestion--timeline-sync/front-contract.md` (supersedes step-1 loads;
 * source of truth `server/src/ingestion/models/load.model.ts`). Copied by hand: keep it in sync.
 */

/** `closed` when the cycle is closed or the last step's closing minute has passed: a start would be refused. */
export type LoadWindow = 'open' | 'closed';

export type LoadStatus = 'running' | 'completed' | 'failed';

export interface LoadProgramCount {
  /** CLARISA id of the Science Program. */
  readonly programId: number;
  /** Program code (SP01…); the summary may leave it out. */
  readonly code?: string;
  readonly count: number;
}

export interface LoadTypeCount {
  /** Result type key of the Reporting catalog. */
  readonly key: string;
  readonly count: number;
}

/** Knowledge Products to load, by group. Counts only. */
export interface LoadKpGroups {
  /** Not in QA: released to Reporting as QAed when the load completes. */
  readonly notInQa: number;
  /** Auto-checked: released to Reporting as QAed when the load completes. */
  readonly autoChecked: number;
  /** To review: assessed like any result. */
  readonly review: number;
}

export interface LoadSkip {
  /**
   * QA's own (`ACTIVE_IN_OTHER_TIMELINE`, `ALREADY_IN_THIS_TIMELINE`, `RETURNED_NOT_RESUBMITTED`,
   * `DUPLICATE_RESULT_CODE`) or Reporting's,
   * passed through as given. The list grows: an unknown reason is shown as plain text, never an error.
   */
  readonly reason: string;
  readonly count: number;
  /** Only on `ACTIVE_IN_OTHER_TIMELINE`: which timelines hold them. */
  readonly timelines?: readonly { readonly id: number; readonly name: string; readonly count: number }[];
}

/**
 * Results this timeline returned in round 1 that have not entered round 2, counted under their round-1
 * program and type. `code` comes only in the preview (and only while the feed lists that program).
 * Always zero until the assessment spec can return a result (contract § 5).
 */
export interface LoadReturnedNotResubmitted {
  readonly total: number;
  readonly byProgram: readonly LoadProgramCount[];
  readonly byResultType: readonly LoadTypeCount[];
}

/** `GET /timelines/:id/loads/preview`: nothing is written. An estimate: the run can skip more. */
export interface LoadPreview {
  readonly phaseYear: number;
  readonly window: LoadWindow;
  /** Round (1 or 2) a sync started now would be recorded with. */
  readonly round: number;
  /** Position (1-based) of the step in force. */
  readonly stepPosition: number;
  readonly toLoad: {
    readonly total: number;
    /** New to the timeline. `new + resubmitted = total`. */
    readonly new: number;
    /** Returned in round 1 and submitted again since (round 2 only). */
    readonly resubmitted: number;
    /** Carried by an earlier move and not resubmitted (round 2). Optional: absent on an older server. */
    readonly carried?: number;
    readonly byProgram: readonly LoadProgramCount[];
    readonly byResultType: readonly LoadTypeCount[];
  };
  readonly returnedNotResubmitted: LoadReturnedNotResubmitted;
  readonly kpGroups: LoadKpGroups;
  readonly skipped: readonly LoadSkip[];
  /** Results of round 1 still open, for the bring-in choices. Optional: absent on an older server. */
  readonly roundOneOpen?: number;
}

/** Closed list, never a secret. */
export type LoadFailureReason =
  | 'REPORTING_UNAUTHORIZED'
  | 'REPORTING_REJECTED'
  | 'REPORTING_UNAVAILABLE'
  | 'CATALOG_VERSION_MISMATCH'
  | 'STORE_UNAVAILABLE'
  | 'ABANDONED'
  | 'INTERNAL';

/** `GET /timelines/:id/loads` row (newest first). */
export interface LoadItem {
  readonly id: number;
  readonly status: LoadStatus;
  /** `null` until the run has listed the whole feed: show an indeterminate state. */
  readonly total: number | null;
  /** Loaded or skipped so far. May exceed `total` (known gap G-2): never an error to the user. */
  readonly processed: number;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly startedBy: { readonly id: number; readonly nickname: string | null };
  readonly failureReason: LoadFailureReason | null;
  /** Round the load entered (a load recorded before the sync reads 1). */
  readonly round: number;
  /** Position (1-based) of the step in force at the start (a load recorded before the sync reads 1). */
  readonly stepPosition: number;
  /** Only on an early move: the cells it was started for. A normal load has no such key (move-ahead-early § 3). */
  readonly early?: { readonly cells: readonly EarlyCellRef[] };
}

export interface LoadSummary {
  /** `loadedNew + loadedResubmitted`. */
  readonly loaded: number;
  readonly loadedNew: number;
  readonly loadedResubmitted: number;
  readonly round: number;
  /** Counted once when the run ends (includes returned results the feed no longer lists); no `code`. */
  readonly returnedNotResubmitted: LoadReturnedNotResubmitted;
  readonly byProgram: readonly LoadProgramCount[];
  readonly byResultType: readonly LoadTypeCount[];
  readonly kpGroups: LoadKpGroups;
  readonly skipped: readonly LoadSkip[];
}

/** `GET /timelines/:id/loads/:loadId`. A failed load keeps the summary of what it recorded. */
export interface LoadDetail extends LoadItem {
  readonly summary: LoadSummary;
}

/** `POST /timelines/:id/loads`: 202, the run goes on in the server. */
export interface LoadStarted {
  readonly id: number;
  readonly status: 'running';
}

// ── Early move to step 3 (`docs/specs/changes/move-ahead-early/front-contract.md`) ──────────────────────

/** One science program x one result type of a timeline. `programId` is always the CLARISA id. */
export interface EarlyCellRef {
  readonly programId: number;
  readonly resultTypeKey: string;
}

/** Why an early move cannot start now (`available: false`); the matrix still comes for reading. */
export type EarlyUnavailableReason = 'STEP_NOT_PROGRAMS' | 'ROUND_ONE_OPEN' | 'NO_LEAD_STEP' | 'WINDOW_CLOSED' | 'CYCLE_CLOSED';

export interface EarlyCounts {
  /** Returned in round 1 and submitted again in Reporting since: the load would take them now. */
  readonly resubmitted: number;
  /** Marked not finished at the step-1 close: carried to the Lead. The load would take them now. */
  readonly carried: number;
  /**
   * Candidates the load would NOT take now. Mostly returned and not resubmitted yet ("N not resubmitted"), but also
   * any other skip (e.g. active in another timeline): never claim every one waits for the program.
   */
  readonly waiting: number;
  /** Already moved early (round 2). */
  readonly moved: number;
}

export interface EarlyReadinessCell extends EarlyCellRef, EarlyCounts {
  /** May be `null` when neither the feed nor the catalog knows it. */
  readonly programCode: string | null;
  /** `waiting == 0` and `resubmitted + carried > 0`. A cell with only `moved` is not ready. */
  readonly ready: boolean;
  /**
   * move-ahead-early-step-two (front contract § 5): the cell is in step 2 by an early move, so it may go on to step 3
   * while step 1 is in progress or before step 2 opens (the by-move window). Only ever `true`; otherwise the key is
   * absent (never `false`). In that window only cells that carry it can move; outside it no cell carries it.
   */
  readonly inStepTwo?: true;
  /**
   * round-two-core-comments-only (RCC-R-2): result codes behind `resubmitted + carried` and behind `waiting`, sorted.
   * Optional: an older server does not send them. `waiting` also counts results not listed, listed twice or held.
   */
  readonly backCodes?: readonly number[];
  readonly waitingCodes?: readonly number[];
}

/** Where moved results go: the Lead's step, QA round 2. */
export interface EarlyTarget {
  readonly round: number;
  readonly stepPosition: number;
  readonly stepName: string;
}

/** `GET /timelines/:id/loads/early-readiness` (ADMIN). Every early-move state answers 200. */
export interface EarlyReadiness {
  readonly available: boolean;
  /** Only when not available. */
  readonly reason?: EarlyUnavailableReason;
  /** Only with `ROUND_ONE_OPEN`: results step 1 has not closed yet. */
  readonly roundOneOpen?: number;
  /** `null` with `NO_LEAD_STEP`. */
  readonly target: EarlyTarget | null;
  readonly cells: readonly EarlyReadinessCell[];
  readonly totals: EarlyCounts;
}

/** An early load in the history (`early.cells` present and not empty); a normal load has no `early` key. */
export function isEarlyLoad(item: Pick<LoadItem, 'early'>): boolean {
  return !!item.early && item.early.cells.length > 0;
}

/** Error codes of the load routes the screen branches on (shared ones in `error-codes.ts`). */
export const LOAD_ERROR = {
  WINDOW_CLOSED: 'LOADS_WINDOW_CLOSED',
  ALREADY_RUNNING: 'LOADS_ALREADY_RUNNING',
  /** 409 at preview or start: Reporting has no QA catalog for the cycle's year. Retrying does not help. */
  CATALOG_MISSING: 'LOADS_CATALOG_MISSING',
  NOT_FOUND: 'LOADS_NOT_FOUND',
  CYCLES_CLOSED: 'CYCLES_CLOSED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  TIMELINES_NOT_FOUND: 'TIMELINES_NOT_FOUND',
  /** 409: step 1 is still closing some results; retry in a minute. */
  ROUND_ONE_OPEN: 'LOAD_ROUND_ONE_OPEN',
  /** 409 on an early move: a chosen cell is out of scope, has no candidate, or has a waiting result. Re-read the matrix. */
  EARLY_CELLS_NOT_READY: 'EARLY_CELLS_NOT_READY',
  /** 409 on an early move: the step in force is not the programs step in progress. */
  EARLY_STEP_NOT_PROGRAMS: 'EARLY_STEP_NOT_PROGRAMS',
  /** 409 on an early move: the timeline has no Lead assessors step. */
  EARLY_NO_LEAD_STEP: 'EARLY_NO_LEAD_STEP',
  /** 409: the same key is still being processed; retry later with the SAME key. */
  IDEMPOTENCY_IN_PROGRESS: 'IDEMPOTENCY_IN_PROGRESS',
  /** 422: the key was used for another body; start again with a new key. */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
} as const;
