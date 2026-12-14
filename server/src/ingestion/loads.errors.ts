// @akili-spec ingestion/step-1-loads
import { ConflictException, NotFoundException } from '@nestjs/common';
import { errorBody } from '../common/error-codes.js';

// Typed refusals of step-1 loads (FR-2, FR-10). Like the admin-config errors
// they extend the Nest HTTP exceptions, so the global filter maps them to the
// error envelope, and every text comes from the catalog. The other refusals of
// the start are reused: `TimelineNotFoundError` (404), `CycleClosedError` (409)
// and `UpstreamUnavailableError` (503 `SERVICE_UNAVAILABLE`).

/** Now (Rome minute) is after step 1's closing minute (FR-2). */
export class LoadWindowClosedError extends ConflictException {
  constructor() {
    super(errorBody('LOADS_WINDOW_CLOSED'));
  }
}

/** Another load of the same cycle is running and its lease is alive (FR-2, FR-9). */
export class LoadAlreadyRunningError extends ConflictException {
  constructor() {
    super(errorBody('LOADS_ALREADY_RUNNING'));
  }
}

/**
 * A round-2 load while the timeline still has open round-1 memberships (the
 * step-1 close has not reached them yet; round-one-shared-assessment FR-11,
 * design 7.7). `count` is forwarded by the global filter as `error.count`;
 * nothing is written, and the load is accepted once the close has run.
 */
export class LoadRoundOneOpenError extends ConflictException {
  constructor(readonly count: number) {
    super({ ...errorBody('LOAD_ROUND_ONE_OPEN'), count });
  }
}

/** The load does not exist, or belongs to another timeline (FR-10). */
export class LoadNotFoundError extends NotFoundException {
  constructor(readonly loadId: number) {
    super(errorBody('LOADS_NOT_FOUND'));
  }
}

/**
 * Reporting answered 404 to a feed call: it has no QA catalog for the cycle's
 * year (e.g. a test cycle with year 2084). A data situation, not a defect:
 * 409 instead of the 500 any other 4xx gives. The year is for logs only.
 */
export class LoadCatalogMissingError extends ConflictException {
  constructor(readonly year: number) {
    super(errorBody('LOADS_CATALOG_MISSING'));
  }
}

// @akili-spec changes/move-ahead-early (MAE-R-2, design 6.2)

/** An early move was asked while the step in force is not the in-progress `programs` step. */
export class EarlyStepNotProgramsError extends ConflictException {
  constructor() {
    super(errorBody('EARLY_STEP_NOT_PROGRAMS'));
  }
}

/** The timeline has no `lead_assessors` step for an early move to enter. */
export class EarlyNoLeadStepError extends ConflictException {
  constructor() {
    super(errorBody('EARLY_NO_LEAD_STEP'));
  }
}

/**
 * Some chosen cells cannot move: a waiting result, no candidate, or a cell
 * outside the timeline's scope. `cells` (the cells as the request named them)
 * is forwarded by the global filter as `error.cells`; nothing is written.
 */
export class EarlyCellsNotReadyError extends ConflictException {
  constructor(
    readonly cells: ReadonlyArray<{ programId: number; resultTypeKey: string }>,
  ) {
    super({ ...errorBody('EARLY_CELLS_NOT_READY'), cells });
  }
}
