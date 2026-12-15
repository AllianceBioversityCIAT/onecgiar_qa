import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiEnvelope, unwrap } from '../http/api-envelope';
import { NO_QUEUE, SILENT_ERRORS, TIMEOUT_MS, UNSENT_LABEL } from '../http/request-context';
import { IDEMPOTENCY_HEADER } from '../http/unsent-queue';
import { EarlyCellRef } from './loads.models';
import { StepTwoMoveItem, StepTwoMoveResult, StepTwoReadiness } from './step-two-moves.models';

/**
 * The move is one transaction over every result of the chosen cells, and the server keeps its `Idempotency-Key` for
 * 120 s (front contract § 2, "Same key after a crash"). Wait a little longer than that: giving up at the default 20 s
 * would say "could not reach the service" while the move is still running.
 */
const MOVE_TIMEOUT_MS = 130_000;

/**
 * HTTP calls for the early move of step-1 results to step 2 (ADMIN only; move-ahead-early-step-two front contract
 * § 1-3). Only transport, no state. Errors are silent: the strip and the drawer of the Cycle view show their own.
 */
@Service()
export class StepTwoMovesApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  /**
   * Which cells (program x result type) of a timeline could move to step 2 now (§ 1). Every state answers 200
   * (`available: false` + `reason`); only auth and 404 fail (it reads QA only: no Reporting outage here).
   */
  readiness(timelineId: number): Observable<StepTwoReadiness> {
    return this.http
      .get<ApiEnvelope<StepTwoReadiness>>(`${this.base}/timelines/${timelineId}/step-two-moves/readiness`, { context: silent() })
      .pipe(unwrap<StepTwoReadiness>());
  }

  /**
   * Moves the chosen ready cells to step 2 now: one transaction, all or nothing, and it cannot be undone (§ 2, § 4).
   * The caller owns the `Idempotency-Key` (the interceptor keeps a key it is given): a new one after a 4xx refusal,
   * the same one after a 5xx, a network failure or `IDEMPOTENCY_IN_PROGRESS`. Out of the Unsent list: the admin is
   * watching the drawer, and an irreversible move replayed later would surprise.
   */
  move(timelineId: number, name: string, cells: readonly EarlyCellRef[], key: string): Observable<StepTwoMoveResult> {
    const context = silent().set(UNSENT_LABEL, `Move results to step 2 early in ${name}`).set(NO_QUEUE, true).set(TIMEOUT_MS, MOVE_TIMEOUT_MS);
    const earlyCells = cells.map((c) => ({ programId: c.programId, resultTypeKey: c.resultTypeKey }));
    return this.http
      .post<ApiEnvelope<StepTwoMoveResult>>(`${this.base}/timelines/${timelineId}/step-two-moves`, { earlyCells }, {
        context,
        headers: { [IDEMPOTENCY_HEADER]: key },
      })
      .pipe(unwrap<StepTwoMoveResult>());
  }

  /** Moves to step 2 of the timeline, newest first (§ 3). Read to tell an "already moved" after a same-key retry. */
  history(timelineId: number): Observable<readonly StepTwoMoveItem[]> {
    return this.http
      .get<ApiEnvelope<readonly StepTwoMoveItem[]>>(`${this.base}/timelines/${timelineId}/step-two-moves`, { context: silent() })
      .pipe(unwrap<readonly StepTwoMoveItem[]>());
  }
}

function silent(): HttpContext {
  return new HttpContext().set(SILENT_ERRORS, true);
}
