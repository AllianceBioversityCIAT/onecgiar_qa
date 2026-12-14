import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiEnvelope, unwrap } from '../http/api-envelope';
import { NO_QUEUE, SILENT_ERRORS, UNSENT_LABEL } from '../http/request-context';
import { IDEMPOTENCY_HEADER } from '../http/unsent-queue';
import { EarlyCellRef, EarlyReadiness, LoadDetail, LoadItem, LoadPreview, LoadStarted } from './loads.models';

/**
 * HTTP calls for the loads (syncs) of a QA timeline (ADMIN only). Only transport, no state.
 * The start carries the interceptor's `Idempotency-Key`: a repeat of the same key returns the same load
 * and starts no second one. It stays out of the Unsent list: the admin is watching the drawer, and a load
 * replayed later (window closed by then) would surprise; a lost answer goes back to the drawer, which offers
 * "Try again" (the server also refuses a second live load in the cycle).
 */
@Service()
export class LoadsApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  /** What a load would bring in now (an estimate). Writes nothing. */
  preview(timelineId: number): Observable<LoadPreview> {
    return this.http
      .get<ApiEnvelope<LoadPreview>>(`${this.base}/timelines/${timelineId}/loads/preview`, { context: silent() })
      .pipe(unwrap<LoadPreview>());
  }

  start(timelineId: number, name: string): Observable<LoadStarted> {
    const context = silent().set(UNSENT_LABEL, `Load results into ${name}`).set(NO_QUEUE, true);
    return this.http
      .post<ApiEnvelope<LoadStarted>>(`${this.base}/timelines/${timelineId}/loads`, {}, { context })
      .pipe(unwrap<LoadStarted>());
  }

  /**
   * Which cells (program x result type) of a timeline could move ahead to step 3 now (move-ahead-early § 1). Every
   * early-move state answers 200 (`available: false` + `reason`); only auth, 404, catalog and Reporting outages fail.
   */
  earlyReadiness(timelineId: number): Observable<EarlyReadiness> {
    return this.http
      .get<ApiEnvelope<EarlyReadiness>>(`${this.base}/timelines/${timelineId}/loads/early-readiness`, { context: silent() })
      .pipe(unwrap<EarlyReadiness>());
  }

  /**
   * Early move: a round-2 load limited to the chosen ready cells (§ 2). The caller owns the `Idempotency-Key` (the
   * interceptor keeps a key it is given): a new one after a 4xx refusal, the same one after a 5xx, a network failure or
   * `IDEMPOTENCY_IN_PROGRESS`. Out of the Unsent list, like any load start.
   */
  startEarly(timelineId: number, name: string, cells: readonly EarlyCellRef[], key: string): Observable<LoadStarted> {
    const context = silent().set(UNSENT_LABEL, `Move results ahead early in ${name}`).set(NO_QUEUE, true);
    const earlyCells = cells.map((c) => ({ programId: c.programId, resultTypeKey: c.resultTypeKey }));
    return this.http
      .post<ApiEnvelope<LoadStarted>>(`${this.base}/timelines/${timelineId}/loads`, { earlyCells }, {
        context,
        headers: { [IDEMPOTENCY_HEADER]: key },
      })
      .pipe(unwrap<LoadStarted>());
  }

  /** Loads of the timeline, newest first (poll it every 2 s while the newest is `running`). */
  list(timelineId: number): Observable<readonly LoadItem[]> {
    return this.http
      .get<ApiEnvelope<readonly LoadItem[]>>(`${this.base}/timelines/${timelineId}/loads`, { context: silent() })
      .pipe(unwrap<readonly LoadItem[]>());
  }

  /** One load with its `summary` (read once when it ends). */
  get(timelineId: number, loadId: number): Observable<LoadDetail> {
    return this.http
      .get<ApiEnvelope<LoadDetail>>(`${this.base}/timelines/${timelineId}/loads/${loadId}`, { context: silent() })
      .pipe(unwrap<LoadDetail>());
  }
}

function silent(): HttpContext {
  return new HttpContext().set(SILENT_ERRORS, true);
}
