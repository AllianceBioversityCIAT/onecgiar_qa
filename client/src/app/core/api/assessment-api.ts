import { HttpClient, HttpContext, HttpParams, HttpResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, from, map, switchMap, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiEnvelope, unwrap, unwrapWithCursor } from '../http/api-envelope';
import { blobError } from '../http/blob-error';
import {
  NOT_A_WRITE,
  NO_QUEUE,
  SILENT_ERRORS,
  TIMEOUT_MS,
  UNSENT_LABEL,
} from '../http/request-context';
import {
  AssessmentComment,
  AssessmentRelease,
  AssessmentView,
  CommentThread,
  CommentsExportQuery,
  DecisionBody,
  DecisionKind,
  DecisionResult,
  PresenceAnswer,
  QuickComment,
  QuickCommentDeleted,
  QuickCommentRole,
  ReleaseRetryResult,
  ValidationSummary,
  ValidationsBody,
  Worklist,
  WorklistOptions,
  WorklistPage,
  WorklistQuery,
  WorklistTimelines,
} from './assessment.models';

/**
 * HTTP calls of the step-1 assessment API (front contract `docs/specs/assessment/step-1-assessment/
 * front-contract.md`). Only transport, no state.
 *
 * Writes are silent (the review page shows each refusal by `error.code`) and labelled for the Unsent
 * list. Which ones may be replayed from that list:
 * - validations: setting a field to the state it already has changes nothing, so a replay is safe;
 * - comment create: the server honors `Idempotency-Key` (the interceptor sends one per submit);
 * - quick comment save: the same text answers 200 with the existing entry.
 * - a decision and its clear (round 2: Lead, TPB, PPU): a PUT / DELETE on one path, the same call twice gives the same state
 *   (clearing where there is none succeeds and changes nothing), and a later write of the timeline waits behind it.
 * Finish, withdraw, the clarification answer, the release retry, deleting a comment and editing or deleting a quick
 * comment stay out (`NO_QUEUE`): a lost answer may mean it already happened (a replay would be 409 `ASSESSMENT_FINISHED` /
 * `ASSESSMENT_COMMENT_NOT_OPEN` / `ASSESSMENT_COMMENT_NOT_DELETABLE`), so the page reloads and shows the real state
 * instead. (A quick comment's delete replayed is 404 and its edit may meet a text the role took meanwhile, 409.)
 */
/** F-061: the export walks the whole timeline before the last byte; 20 s (the default) would cut a large one. */
const COMMENTS_EXPORT_TIMEOUT_MS = 120_000;

@Service()
export class AssessmentApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  // ── Worklist ──

  /** Timelines offered to the caller and the one to open first. Never a 404. */
  timelines(silent = false): Observable<WorklistTimelines> {
    const context = silent ? new HttpContext().set(SILENT_ERRORS, true) : undefined;
    return this.http.get<ApiEnvelope<WorklistTimelines>>(`${this.base}/worklist/timelines`, { context }).pipe(unwrap<WorklistTimelines>());
  }

  /**
   * One worklist page. List filters go as csv; `cursor` is valid only with the same `sort` and `dir`. `context`: e.g.
   * `silentErrors()` for a background read whose failure the page must not toast (ResultsStore's Origin check).
   */
  worklist(timelineId: number, query: WorklistQuery = {}, context?: HttpContext): Observable<WorklistPage> {
    return this.http
      .get<ApiEnvelope<Worklist>>(`${this.base}/timelines/${timelineId}/worklist`, { params: worklistParams(query), context })
      .pipe(
        unwrapWithCursor<Worklist>(),
        map(({ data, nextCursor }) => ({ ...data, nextCursor })),
      );
  }

  /** Filter options in the caller's scope (all 8 statuses, in order). */
  worklistOptions(timelineId: number): Observable<WorklistOptions> {
    return this.http
      .get<ApiEnvelope<WorklistOptions>>(`${this.base}/timelines/${timelineId}/worklist/options`)
      .pipe(unwrap<WorklistOptions>());
  }

  /**
   * F-061: every comment of a timeline as .xlsx (Admin only). The body is the file; its name is in `Content-Disposition`.
   * Silent (the caller shows the error it reads from the Blob) and with a long timeout: a large timeline takes a while.
   */
  commentsExport(timelineId: number, query: CommentsExportQuery): Observable<HttpResponse<Blob>> {
    return this.http
      .get(`${this.base}/timelines/${timelineId}/comments.xlsx`, {
        params: worklistParams(query),
        observe: 'response',
        responseType: 'blob',
        context: new HttpContext().set(SILENT_ERRORS, true).set(TIMEOUT_MS, COMMENTS_EXPORT_TIMEOUT_MS),
      })
      .pipe(catchError((error: unknown) => from(blobError(error)).pipe(switchMap((e) => throwError(() => e)))));
  }

  // ── Assessment view and writes ──

  /**
   * Never creates the assessment. `round` (1 or 2): an admin reads that round; a reviewer reads it when its scope holds
   * it (F-036, a Lead's round-1 row), else the latest. No `round` = the latest round in scope.
   * Silent: every caller says the failure its own way (the page's error card, the Round switch's toast, the comment
   * finder's notice, `ReviewStore.reload`'s own toast), so the interceptor's toast only repeated it (UX sweep 15-Dec: card + same toast).
   */
  view(timelineId: number, resultCode: number, round?: 1 | 2): Observable<AssessmentView> {
    const params = round ? new HttpParams().set('round', round) : undefined;
    return this.http
      .get<ApiEnvelope<AssessmentView>>(this.assessmentUrl(timelineId, resultCode), { params, context: new HttpContext().set(SILENT_ERRORS, true) })
      .pipe(unwrap<AssessmentView>());
  }

  /** Green (`true`) or grey (`false`) for some Assessed fields or all of them. Ends the assessment when every core field is green. */
  setValidations(timelineId: number, resultCode: number, body: ValidationsBody): Observable<ValidationSummary> {
    const label = `${body.validated ? 'Validate' : 'Unvalidate'} fields of ${resultCode}`;
    return this.http
      .put<ApiEnvelope<ValidationSummary>>(`${this.assessmentUrl(timelineId, resultCode)}/validations`, body, {
        context: this.silent(label),
      })
      .pipe(unwrap<ValidationSummary>());
  }

  /**
   * 201 with the new comment. Never queued: the text stays in the reviewer's box when it cannot be sent, and a
   * comment the queue sent later plus a second try of the reviewer would be two comments (the key is gone by then).
   */
  addComment(timelineId: number, resultCode: number, fieldKey: string, body: string): Observable<AssessmentComment> {
    return this.http
      .post<ApiEnvelope<AssessmentComment>>(`${this.assessmentUrl(timelineId, resultCode)}/comments`, { fieldKey, body }, {
        context: this.silent(`Comment on ${resultCode}`).set(NO_QUEUE, true),
      })
      .pipe(unwrap<AssessmentComment>());
  }

  /** The author takes back an open comment (allowed after the end, while step 1 or 2 is open). */
  withdrawComment(commentId: number): Observable<AssessmentComment> {
    return this.http
      .post<ApiEnvelope<AssessmentComment>>(`${this.base}/assessment-comments/${commentId}/withdraw`, null, {
        context: this.silent('Withdraw a comment').set(NO_QUEUE, true),
      })
      .pipe(unwrap<AssessmentComment>());
  }

  /**
   * What the program answered on each comment of the result, with who responded (P2-3911). Empty while the
   * programs step has not started. Same 404 as the assessment view.
   */
  programResponses(timelineId: number, resultCode: number): Observable<readonly CommentThread[]> {
    return this.http
      .get<ApiEnvelope<{ readonly comments: readonly CommentThread[] }>>(`${this.base}/timelines/${timelineId}/results/${resultCode}/sp-responses`, {
        context: new HttpContext().set(SILENT_ERRORS, true),
      })
      .pipe(
        unwrap<{ readonly comments: readonly CommentThread[] }>(),
        map((data) => data.comments),
      );
  }

  /**
   * The comment's author answers the clarification the program requested (only while the programs step is open).
   * The comment is `open` again, so the program can respond once more. 409 `CLARIFICATION_NOT_PENDING` when it
   * was already answered.
   */
  answerClarification(commentId: number, body: string): Observable<CommentThread> {
    return this.http
      .post<ApiEnvelope<CommentThread>>(`${this.base}/assessment-comments/${commentId}/clarification-answer`, { body }, {
        context: this.silent('Answer a clarification').set(NO_QUEUE, true),
      })
      .pipe(unwrap<CommentThread>());
  }

  /**
   * Round 1, step 1 open: a sign-off (the answer stays `pending`, `signoffs` lists the signers); it needs every Assessed
   * field the page shows approved or commented, core or not (409 `ASSESSMENT_FIELDS_UNREVIEWED`). After the step-1 close
   * (the Admin): `quality_assessed` or `returned`, and the same 409 when no comment stands and an Assessed field is still
   * open. Round 2: 409 `ASSESSMENT_CORE_UNDECIDED`. These 409s come with `ApiError.fieldKeys`. `ASSESSMENT_CORE_UNCOMMENTED`
   * stays in the catalog, but the server no longer throws it on Finish.
   */
  finish(timelineId: number, resultCode: number): Observable<ValidationSummary> {
    return this.http
      .post<ApiEnvelope<ValidationSummary>>(`${this.assessmentUrl(timelineId, resultCode)}/finish`, null, {
        context: this.silent(`Finish ${resultCode}`).set(NO_QUEUE, true),
      })
      .pipe(unwrap<ValidationSummary>());
  }

  /**
   * ADMIN only (FR-10): ends a "Not finished in round 1" result as Quality Assessed whatever fields are unreviewed. The
   * page confirms in a dialog first. Never queued: a lost answer may mean it already happened (a replay is 409
   * `ASSESSMENT_NOT_UNFINISHED`), so the page reloads and shows the real state.
   */
  releaseAsIs(timelineId: number, resultCode: number): Observable<ValidationSummary> {
    return this.http
      .post<ApiEnvelope<ValidationSummary>>(`${this.assessmentUrl(timelineId, resultCode)}/release-as-is`, null, {
        context: this.silent(`Release ${resultCode} as is`).set(NO_QUEUE, true),
      })
      .pipe(unwrap<ValidationSummary>());
  }

  // ── Round 2: the decisions (Lead, TPB, PPU) and the Lead's deletes (round-2 contract § 4) ──

  /**
   * A reviewer's decision on a comment (Lead, TPB, or a PPU's Done); a second PUT replaces it. Queued for replay like the validations: the route
   * reads no `Idempotency-Key`, but the same body twice gives the same state, so a replay is safe. The answer may end the review (`status`); it
   * carries no `effectiveValidated`, so re-read the view when every field matters.
   */
  decide(
    timelineId: number,
    resultCode: number,
    commentId: number,
    decision: DecisionKind,
    body: string | null,
  ): Observable<DecisionResult> {
    // A PPU's Done may carry no comment: `body` is then left out (a blank string is a 400).
    const sent: DecisionBody = body === null ? { decision } : { decision, body };
    return this.http
      .put<ApiEnvelope<DecisionResult>>(this.decisionUrl(timelineId, resultCode, commentId), sent, {
        context: this.silent(`Decide a comment of ${resultCode}`),
      })
      .pipe(unwrap<DecisionResult>());
  }

  /**
   * Clears the Lead's decision (`decision: null`). Queued like `decide`: clearing where there is none succeeds and
   * changes nothing, and a later decision waits behind the stored clear, so a replay cannot undo it.
   */
  clearDecision(timelineId: number, resultCode: number, commentId: number): Observable<DecisionResult> {
    return this.http
      .delete<ApiEnvelope<DecisionResult>>(this.decisionUrl(timelineId, resultCode, commentId), {
        context: this.silent(`Clear a decision of ${resultCode}`),
      })
      .pipe(unwrap<DecisionResult>());
  }

  /**
   * The Lead deletes another reviewer's comment (round 2). The answer does not say whether the review ended: re-read
   * the view. Never queued, like withdraw: a second delete is 409 `ASSESSMENT_COMMENT_NOT_DELETABLE`.
   */
  deleteComment(commentId: number): Observable<AssessmentComment> {
    return this.http
      .post<ApiEnvelope<AssessmentComment>>(`${this.base}/assessment-comments/${commentId}/delete`, null, {
        context: this.silent('Delete a comment').set(NO_QUEUE, true),
      })
      .pipe(unwrap<AssessmentComment>());
  }

  // ── Quick comments ──

  /** Newest first, shared by everyone with a live grant of the role. */
  quickComments(role: QuickCommentRole): Observable<readonly QuickComment[]> {
    const params = new HttpParams().set('role', role);
    return this.http
      .get<ApiEnvelope<readonly QuickComment[]>>(`${this.base}/quick-comments`, { params, context: new HttpContext().set(SILENT_ERRORS, true) })
      .pipe(unwrap<readonly QuickComment[]>());
  }

  /** 201 new, or 200 with the existing entry when the same text is already saved for the role. */
  saveQuickComment(role: QuickCommentRole, body: string): Observable<QuickComment> {
    return this.http
      .post<ApiEnvelope<QuickComment>>(`${this.base}/quick-comments`, { role, body }, {
        context: this.silent('Save a quick comment'),
      })
      .pipe(unwrap<QuickComment>());
  }

  /**
   * Edits a text the caller saved (`editable: true`): the same id, the new text for every user of the role. 409 when the
   * text is already another entry of the role, 403 when it is a colleague's, 404 when it is gone. Never queued.
   */
  editQuickComment(id: number, body: string): Observable<QuickComment> {
    return this.http
      .patch<ApiEnvelope<QuickComment>>(`${this.base}/quick-comments/${id}`, { body }, {
        context: this.silent('Edit a quick comment').set(NO_QUEUE, true),
      })
      .pipe(unwrap<QuickComment>());
  }

  /** Deletes a text the caller saved, for the whole role. A repeat is 404 `ASSESSMENT_QUICK_COMMENT_NOT_FOUND`. Never queued. */
  deleteQuickComment(id: number): Observable<QuickCommentDeleted> {
    return this.http
      .delete<ApiEnvelope<QuickCommentDeleted>>(`${this.base}/quick-comments/${id}`, {
        context: this.silent('Delete a quick comment').set(NO_QUEUE, true),
      })
      .pipe(unwrap<QuickCommentDeleted>());
  }

  // ── Release outbox (admin) ──

  /** Oldest first, capped at 500 rows without saying so: 500 may be the whole list or the first 500. */
  releases(status: 'pending' | 'refused' = 'pending'): Observable<readonly AssessmentRelease[]> {
    const params = new HttpParams().set('status', status);
    return this.http
      .get<ApiEnvelope<readonly AssessmentRelease[]>>(`${this.base}/assessment-releases`, { params })
      .pipe(unwrap<readonly AssessmentRelease[]>());
  }

  /** One sweep of at most 3 batches; call again until `attempted` is 0. */
  retryReleases(): Observable<ReleaseRetryResult> {
    return this.http
      .post<ApiEnvelope<ReleaseRetryResult>>(`${this.base}/assessment-releases/retry`, null, {
        context: this.silent('Send releases to Reporting').set(NO_QUEUE, true),
      })
      .pipe(unwrap<ReleaseRetryResult>());
  }

  // ── Presence (changes/review-live-presence) ──

  /**
   * "I am on this result" beat; answers who else is and what changed since `since` (the view's `readAt`).
   * Not a write for the client (`NOT_A_WRITE`): never keyed, counted, ordered or queued. `round` is always sent.
   */
  beat(timelineId: number, resultCode: number, round: 1 | 2, since?: string): Observable<PresenceAnswer> {
    return this.http
      .put<ApiEnvelope<PresenceAnswer>>(this.presenceUrl(timelineId, resultCode), since ? { since } : {}, {
        params: new HttpParams().set('round', round),
        context: this.silent('Presence').set(NOT_A_WRITE, true),
      })
      .pipe(unwrap<PresenceAnswer>());
  }

  /** The reviewer leaves the page: drops the presence row (204). */
  leave(timelineId: number, resultCode: number, round: 1 | 2): Observable<void> {
    return this.http.delete<void>(this.presenceUrl(timelineId, resultCode), {
      params: new HttpParams().set('round', round),
      context: this.silent('Leave presence').set(NOT_A_WRITE, true),
    });
  }

  private presenceUrl(timelineId: number, resultCode: number): string {
    return `${this.assessmentUrl(timelineId, resultCode)}/presence`;
  }

  private assessmentUrl(timelineId: number, resultCode: number): string {
    return `${this.base}/timelines/${timelineId}/results/${resultCode}/assessment`;
  }

  private decisionUrl(timelineId: number, resultCode: number, commentId: number): string {
    return `${this.assessmentUrl(timelineId, resultCode)}/decisions/${commentId}`;
  }

  private silent(label: string): HttpContext {
    return new HttpContext().set(SILENT_ERRORS, true).set(UNSENT_LABEL, label);
  }
}

/** Lists go as csv (the server also accepts a repeated key); empty values are left out. */
function worklistParams(query: WorklistQuery | CommentsExportQuery): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) params = params.set(key, value.join(','));
      continue;
    }
    params = params.set(key, String(value));
  }
  return params;
}
