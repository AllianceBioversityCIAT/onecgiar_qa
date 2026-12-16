import { HttpHeaders, HttpParams, HttpResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, defer, from, switchMap, throwError, timeout } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiEnvelope, ApiError, toApiError, unwrap } from '../http/api-envelope';
import { blobError } from '../http/blob-error';
import { SpSession } from '../sp/sp-session';
import { SpHttp } from './sp-http';
import {
  SP_ERROR,
  SpMe,
  SpRespondAnswer,
  SpRespondBody,
  SpResult,
  SpResults,
  SpResultsQuery,
  SpTimelines,
} from './sp.models';

/** The list filters of `results`, in the order they go on the URL. */
const LIST_PARAMS = ['status', 'resultTypeKey', 'mine', 'center', 'submittedBy', 'editedBy'] as const satisfies readonly (keyof SpResultsQuery)[];

/** The filters of the program comments export: the list's, minus the QA-24 ones the server still refuses with 400 (`mine`, `submittedBy`, `editedBy`). */
const EXPORT_PARAMS = ['status', 'resultTypeKey', 'center'] as const satisfies readonly (keyof SpResultsQuery)[];

/** Same as the request-safety interceptor's default: no eternal spinner. */
const SP_TIMEOUT_MS = 30_000;

/** QA-24: the server walks every comment of the timeline before the first byte; 30 s would cut a large program (as F-061's export). */
const SP_EXPORT_TIMEOUT_MS = 120_000;

const SESSION_GONE = (): ApiError =>
  new ApiError({
    status: 401,
    code: SP_ERROR.SESSION_INVALID,
    message: 'Your session has expired. Reload the page to continue.',
  });

/**
 * HTTP calls of the Science Program view (P2-3911, `server/src/assessment/sp-view`). Only transport.
 *
 * Every call goes through `SpHttp` (no interceptors) with `Authorization: Bearer <SP session token>`.
 * A 401 `SP_SESSION_INVALID` ends the SP session (the page shows "link expired" and tells Reporting);
 * it never touches the Cognito session. An admin session must send `programId` on every call.
 */
@Service()
export class SpApi {
  private readonly http = inject(SpHttp).client;
  private readonly base = inject(APP_CONFIG).apiBaseUrl;
  private readonly session = inject(SpSession);

  me(): Observable<SpMe> {
    return this.call((headers) => this.http.get<ApiEnvelope<SpMe>>(`${this.base}/sp/me`, { headers }).pipe(unwrap<SpMe>()));
  }

  timelines(programId: number | null): Observable<SpTimelines> {
    return this.call((headers) =>
      this.http
        .get<ApiEnvelope<SpTimelines>>(`${this.base}/sp/timelines`, { headers, params: programParams(programId) })
        .pipe(unwrap<SpTimelines>()),
    );
  }

  /** Filters are applied by the server; lists go as csv and empty ones are left out. */
  results(timelineId: number, query: SpResultsQuery = {}): Observable<SpResults> {
    let params = programParams(query.programId ?? null);
    for (const key of LIST_PARAMS) {
      const values = query[key];
      if (values?.length) params = params.set(key, values.join(','));
    }
    return this.call((headers) =>
      this.http
        .get<ApiEnvelope<SpResults>>(`${this.base}/sp/timelines/${timelineId}/results`, { headers, params })
        .pipe(unwrap<SpResults>()),
    );
  }

  result(timelineId: number, resultCode: number, programId: number | null): Observable<SpResult> {
    return this.call((headers) =>
      this.http
        .get<ApiEnvelope<SpResult>>(`${this.base}/sp/timelines/${timelineId}/results/${resultCode}`, {
          headers,
          params: programParams(programId),
        })
        .pipe(unwrap<SpResult>()),
    );
  }

  /** Answers a comment (or changes the answer). `accept` sends no `body` at all. */
  respond(commentId: number, body: SpRespondBody): Observable<SpRespondAnswer> {
    return this.call((headers) =>
      this.http
        .put<ApiEnvelope<SpRespondAnswer>>(`${this.base}/sp/comments/${commentId}/response`, body, { headers })
        .pipe(unwrap<SpRespondAnswer>()),
    );
  }

  /** The result's QA comments as a CSV file (no envelope on success; errors keep it). */
  commentsCsv(timelineId: number, resultCode: number, programId: number | null): Observable<HttpResponse<Blob>> {
    return this.call((headers) =>
      this.http
        .get(`${this.base}/sp/timelines/${timelineId}/results/${resultCode}/comments.csv`, {
          headers,
          params: programParams(programId),
          observe: 'response',
          responseType: 'blob',
        })
        .pipe(catchError((error: unknown) => from(blobError(error)).pipe(switchMap((e) => throwError(() => e))))),
    );
  }

  /**
   * QA-24: every comment the program sees on the timeline, as .xlsx, for the results the list shows with the same
   * filters. No envelope on success (the body is the file, its name in `Content-Disposition`); errors keep it.
   */
  programCommentsXlsx(timelineId: number, query: SpResultsQuery = {}): Observable<HttpResponse<Blob>> {
    let params = programParams(query.programId ?? null);
    for (const key of EXPORT_PARAMS) {
      const values = query[key];
      if (values?.length) params = params.set(key, values.join(','));
    }
    return this.call(
      (headers) =>
        this.http
          .get(`${this.base}/sp/timelines/${timelineId}/comments.xlsx`, { headers, params, observe: 'response', responseType: 'blob' })
          .pipe(catchError((error: unknown) => from(blobError(error)).pipe(switchMap((e) => throwError(() => e))))),
      SP_EXPORT_TIMEOUT_MS,
    );
  }

  /** Adds the bearer, the timeout, and ends the SP session on a 401. */
  private call<T>(send: (headers: HttpHeaders) => Observable<T>, timeoutMs = SP_TIMEOUT_MS): Observable<T> {
    return defer(() => {
      const token = this.session.token();
      if (!token) {
        this.session.expire('session_expired');
        return throwError(() => SESSION_GONE());
      }
      return send(new HttpHeaders({ Authorization: `Bearer ${token}` })).pipe(timeout(timeoutMs));
    }).pipe(
      catchError((error: unknown) => {
        const apiError = toApiError(error);
        if (apiError.status === 401) this.session.expire('session_expired');
        return throwError(() => apiError);
      }),
    );
  }
}

function programParams(programId: number | null): HttpParams {
  return programId === null ? new HttpParams() : new HttpParams().set('programId', String(programId));
}
