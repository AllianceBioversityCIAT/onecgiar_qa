import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { ApiEnvelope, unwrap } from '../http/api-envelope';
import { NO_QUEUE, SILENT_ERRORS, UNSENT_LABEL, silentErrors } from '../http/request-context';
import { IDEMPOTENCY_HEADER } from '../http/unsent-queue';
import {
  AssignableRole,
  Cycle,
  DefaultStep,
  ReopenLatest,
  ReopenOutcome,
  ReopenPreview,
  ReopenStepOneBody,
  Timeline,
  TimelineCreate,
  TimelineDetail,
  TimelineUpdate,
  TimelineUser,
} from './cycles.models';

/**
 * HTTP calls for cycles and QA timelines (ADMIN only). Only transport, no state.
 * Creates honor `Idempotency-Key` (the interceptor sends one per submit), so a lost answer may be
 * replayed from the Unsent list. Activate stays out of that list (the server ignores its key): it
 * closes the active cycle, so a lost answer goes back to the screen, which refetches. An edit replayed with
 * its key gets its first answer back (never "stale"); a confirm or a redo is another body, so another key.
 * Assign answers 200 when the user already holds that
 * role (nothing written), so replaying it is safe; remove is 404 once done.
 */
@Service()
export class CyclesApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  list(): Observable<readonly Cycle[]> {
    return this.http.get<ApiEnvelope<readonly Cycle[]>>(`${this.base}/cycles`).pipe(unwrap<readonly Cycle[]>());
  }

  create(year: number): Observable<Cycle> {
    return this.http
      .post<ApiEnvelope<Cycle>>(`${this.base}/cycles`, { year }, { context: this.silent(`Create the ${year} cycle`) })
      .pipe(unwrap<Cycle>());
  }

  /** Closes the currently active cycle in the same operation: confirm that before calling. */
  activate(cycle: Pick<Cycle, 'id' | 'name'>): Observable<Cycle> {
    const context = this.silent(`Activate ${cycle.name}`).set(NO_QUEUE, true);
    return this.http
      .post<ApiEnvelope<Cycle>>(`${this.base}/cycles/${cycle.id}/activate`, null, { context })
      .pipe(unwrap<Cycle>());
  }

  /** Sets or clears (null) the PRMS phase id; 200 is the whole cycle. Not queued: the screen shows a refusal. */
  // @akili-spec changes/cycle-reporting-phase
  setReportingPhase(cycle: Pick<Cycle, 'id'>, value: number | null): Observable<Cycle> {
    const context = this.silent(`Set the PRMS phase of cycle ${cycle.id}`).set(NO_QUEUE, true);
    return this.http
      .put<ApiEnvelope<Cycle>>(`${this.base}/cycles/${cycle.id}/reporting-phase`, { reportingPhaseId: value }, { context })
      .pipe(unwrap<Cycle>());
  }

  /** Sets or clears (null) the PRMS IPSR phase id; 200 is the whole cycle. Not queued: the screen shows a refusal. */
  // @akili-spec bugfix/open-in-reporting-ipsr
  setReportingIpsrPhase(cycle: Pick<Cycle, 'id'>, value: number | null): Observable<Cycle> {
    const context = this.silent(`Set the PRMS IPSR phase of cycle ${cycle.id}`).set(NO_QUEUE, true);
    return this.http
      .put<ApiEnvelope<Cycle>>(`${this.base}/cycles/${cycle.id}/reporting-ipsr-phase`, { reportingIpsrPhaseId: value }, { context })
      .pipe(unwrap<Cycle>());
  }

  /** Proposal to pre-fill a new timeline; the admin may rename, drop, re-date or regroup. */
  defaults(): Observable<readonly DefaultStep[]> {
    return this.http
      .get<ApiEnvelope<readonly DefaultStep[]>>(`${this.base}/timeline-defaults`)
      .pipe(unwrap<readonly DefaultStep[]>());
  }

  /** Official first, then newest first. */
  timelines(cycleId: number): Observable<readonly Timeline[]> {
    return this.http
      .get<ApiEnvelope<readonly Timeline[]>>(`${this.base}/cycles/${cycleId}/timelines`)
      .pipe(unwrap<readonly Timeline[]>());
  }

  createTimeline(cycleId: number, body: TimelineCreate): Observable<Timeline> {
    return this.http
      .post<ApiEnvelope<Timeline>>(`${this.base}/cycles/${cycleId}/timelines`, body, {
        context: this.silent(`Create the timeline ${body.name}`),
      })
      .pipe(unwrap<Timeline>());
  }

  timeline(id: number): Observable<TimelineDetail> {
    return this.http.get<ApiEnvelope<TimelineDetail>>(`${this.base}/timelines/${id}`).pipe(unwrap<TimelineDetail>());
  }

  /** 200 is the whole timeline with its new `version` (no `users`): replace the screen state with it. */
  updateTimeline(id: number, name: string, body: TimelineUpdate): Observable<Timeline> {
    return this.http
      .patch<ApiEnvelope<Timeline>>(`${this.base}/timelines/${id}`, body, { context: this.silent(`Edit the timeline ${name}`) })
      .pipe(unwrap<Timeline>());
  }

  /** 201 new or 200 already assigned: both are success. */
  assign(timelineId: number, userId: number, role: AssignableRole, who: string): Observable<TimelineUser> {
    return this.http
      .post<ApiEnvelope<TimelineUser>>(`${this.base}/timelines/${timelineId}/users`, { userId, role }, {
        context: this.silent(`Assign ${who} to the timeline`),
      })
      .pipe(unwrap<TimelineUser>());
  }

  /** 204: history is kept; assigning again later creates a new assignment. */
  unassign(timelineId: number, assignmentId: number, who: string): Observable<void> {
    return this.http
      .delete<null>(`${this.base}/timelines/${timelineId}/users/${assignmentId}`, {
        context: this.silent(`Remove ${who} from the timeline`),
      })
      .pipe(unwrap<void>());
  }

  /**
   * What reopening step 1 would do now (reopen-step-one design § 6): read without locks, nothing written. Every
   * business state answers 200 (`eligible: false` + `reason`); silent, the step editor and the dialog show their own state.
   */
  // @akili-spec changes/reopen-step-one
  reopenPreview(timelineId: number): Observable<ReopenPreview> {
    return this.http
      .get<ApiEnvelope<ReopenPreview>>(`${this.base}/timelines/${timelineId}/steps/1/reopen-preview`, { context: silentErrors() })
      .pipe(unwrap<ReopenPreview>());
  }

  /**
   * Reopens a closed step 1 (§ 6): 200 is the counts at save time and the whole timeline. The caller owns the
   * `Idempotency-Key` (the interceptor keeps a key it is given): the same one to retry the same body after a 5xx, a
   * network failure or `IDEMPOTENCY_IN_PROGRESS`; a new one after a 4xx. Out of the Unsent list: a reopen replayed
   * later, with nobody watching, would move results back unseen; the dialog shows the failure and the admin retries.
   */
  // @akili-spec changes/reopen-step-one
  reopenStepOne(timelineId: number, name: string, body: ReopenStepOneBody, key: string): Observable<ReopenOutcome> {
    const context = this.silent(`Reopen step 1 of ${name}`).set(NO_QUEUE, true);
    return this.http
      .post<ApiEnvelope<ReopenOutcome>>(`${this.base}/timelines/${timelineId}/steps/1/reopen`, body, {
        context,
        headers: { [IDEMPOTENCY_HEADER]: key },
      })
      .pipe(unwrap<ReopenOutcome>());
  }

  /** The latest reopen of step 1 until the next close, else `null` (§ 6). Silent: a failed poll says it in place. */
  // @akili-spec changes/reopen-step-one
  latestReopen(timelineId: number): Observable<ReopenLatest | null> {
    return this.http
      .get<ApiEnvelope<ReopenLatest | null>>(`${this.base}/timelines/${timelineId}/reopens/latest`, { context: silentErrors() })
      .pipe(unwrap<ReopenLatest | null>());
  }

  private silent(label: string): HttpContext {
    return new HttpContext().set(SILENT_ERRORS, true).set(UNSENT_LABEL, label);
  }
}
