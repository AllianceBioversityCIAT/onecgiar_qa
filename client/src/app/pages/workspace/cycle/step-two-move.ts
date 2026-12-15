import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EarlyCellRef } from '../../../core/api/loads.models';
import { StepTwoMovesApi } from '../../../core/api/step-two-moves-api';
import { STEP_TWO_ERROR, StepTwoMoveCounts, StepTwoMoveItem, StepTwoReadiness } from '../../../core/api/step-two-moves.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError, toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { newId } from '../../../core/http/unsent-queue';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { STEP_TWO_READ_FAILED, STEP_TWO_UNCONFIRMED, stepTwoMoveErrorMessage, stepTwoMovedMessage } from './early-copy';
import { ReadFailure, ReadState, ReadinessReads } from './early-reads';

/** The step 1 → 2 readiness of one timeline. A re-read keeps the last answer on screen while it runs. */
export type StepTwoReadState = ReadState<StepTwoReadiness>;

/** After these the same request may still go through: retry with the SAME key (front contract § 2, idempotency). */
function retrySameKey(e: ApiError): boolean {
  return e.status === 0 || e.status >= 500 || e.code === STEP_TWO_ERROR.IDEMPOTENCY_IN_PROGRESS;
}

/** Refusals after which the matrix is read again: it is the source of truth (it hides the move when unavailable). */
const REREAD_AFTER = new Set<string>([
  STEP_TWO_ERROR.CELLS_NOT_READY,
  STEP_TWO_ERROR.STEP_NOT_ASSESSORS,
  STEP_TWO_ERROR.NO_PROGRAMS_STEP,
  STEP_TWO_ERROR.WINDOW_CLOSED,
  STEP_TWO_ERROR.CYCLES_CLOSED,
  'ASSESSMENT_FINISHED',
]);

/**
 * "Same key after a crash": the move in the history that is ours carries the server's time of the first try. The
 * browser's clock and the server's may differ, so a move is taken as ours when it is not older than the first try
 * by more than this.
 */
const CLOCK_SLACK_MS = 5 * 60 * 1000;

const cellKey = (c: EarlyCellRef): string => JSON.stringify([c.programId, c.resultTypeKey]);

/** One request: the body it was for, its key, and when its first try left (browser clock). */
interface Attempt {
  readonly signature: string;
  readonly key: string;
  readonly since: number;
}

/**
 * @akili-spec changes/move-ahead-early-step-two (MAS-R-1, MAS-R-2, MAS-R-7; front contract § 1-4)
 * "Move results ahead early" from step 1 (assessors) to step 2 (programs), in the Cycle view (provided by the view,
 * next to `EarlyMove`): the readiness matrix of each timeline (read when its step-1 card shows), the drawer state and
 * the move itself. Unlike the move to step 3, this one is not a load: the answer is the finished move (200), with
 * nothing to follow afterwards.
 */
@Injectable()
export class StepTwoMove {
  private readonly api = inject(StepTwoMovesApi);
  private readonly store = inject(CycleStore);
  private readonly toasts = inject(Toasts);
  private readonly session = inject(AuthSession);

  private readonly reads = new ReadinessReads<StepTwoReadiness>(
    (apiId) => firstValueFrom(this.api.readiness(apiId)),
    (e) => this.readFailure(e),
  );

  /** The drawer. */
  readonly open = signal(false);
  readonly timeline = signal<Timeline | null>(null);
  /** The move is in flight: the button spins and a second tap does nothing. */
  readonly moving = signal(false);
  /** Why the last move was refused (plain words), shown in the drawer. */
  readonly error = signal<string | null>(null);

  /** The admin can move now: the cycle is open. (A running load does not block it: this move is not a load.) */
  readonly canMove = computed(() => this.store.canWrite());

  /** Server ids of the timelines whose matrix shows results already moved to step 2 early. */
  readonly movedTimelines = computed<ReadonlySet<number>>(() => {
    const out = new Set<number>();
    for (const [id, s] of this.reads.all()) {
      const r = s.status === 'error' ? null : s.readiness;
      if (r && r.totals.moved > 0) out.add(id);
    }
    return out;
  });

  /** The last request that may still go through: its key is reused only to retry that same body. */
  private pending: Attempt | null = null;

  stateOf(apiId: number): StepTwoReadState | null {
    return this.reads.stateOf(apiId);
  }

  /** Read once per timeline (the strip calls it when its card shows). */
  ensure(apiId: number): Promise<void> {
    return this.reads.ensure(apiId);
  }

  read(apiId: number): Promise<void> {
    return this.reads.read(apiId);
  }

  /** Only auth and a missing timeline fail this read: it never refuses for a time reason and reads no Reporting data. */
  private readFailure(e: ApiError): ReadFailure {
    if (e.code === STEP_TWO_ERROR.TIMELINES_NOT_FOUND) {
      void this.store.load(true);
      return { message: 'This timeline no longer exists. The list was reloaded.', retry: false };
    }
    // Any other 404: this server has no such route (a front released before its back answers `NOT_FOUND`, a proxy
    // answers with no envelope). The move does not exist here, so the card shows nothing for it: no alert, no retry.
    // The words are only for a drawer that was already open when the route went away.
    if (e.status === 404) return { message: STEP_TWO_READ_FAILED, retry: false, absent: true };
    return { message: STEP_TWO_READ_FAILED, retry: true };
  }

  /** From a step-1 strip, which knows only the server id. */
  openDrawerFor(apiId: number): void {
    const t = this.store.timelines().find((x) => x.apiId === apiId);
    if (t) this.openDrawer(t);
  }

  /** Opens on the last answer (no skeleton when there is one) and reads the matrix again: assessors keep working. */
  openDrawer(t: Timeline): void {
    if (t.apiId == null) return;
    this.timeline.set(t);
    this.error.set(null);
    this.open.set(true);
    void this.read(t.apiId);
  }

  /**
   * POST the chosen cells. A new `Idempotency-Key` for every new request; the same one only to retry the same body
   * after a 5xx, a network failure or `IDEMPOTENCY_IN_PROGRESS`. After any 4xx the next try gets a new key.
   * The answer belongs to the timeline it was sent for: if the admin closed the drawer, or opened another timeline's,
   * meanwhile, a refusal is told as a toast (never lost, never shown in the other drawer) and a success closes nothing.
   */
  async move(cells: readonly EarlyCellRef[]): Promise<boolean> {
    const t = this.timeline();
    if (!t || t.apiId == null || !cells.length || this.moving() || !this.canMove()) return false;
    const apiId = t.apiId;
    // Exactly the body as sent (same cells in another order are another body for the server).
    const signature = JSON.stringify([apiId, cells.map((c) => [c.programId, c.resultTypeKey])]);
    const retried = this.pending?.signature === signature ? this.pending : null;
    const attempt: Attempt = retried ?? { signature, key: newId(), since: Date.now() };
    this.pending = attempt;
    this.moving.set(true);
    this.error.set(null);
    const stillHere = () => this.open() && this.timeline()?.apiId === apiId;
    try {
      const done = await firstValueFrom(this.api.move(apiId, t.name, cells, attempt.key));
      this.pending = null;
      this.finished(apiId, done.counts, stillHere());
      return true;
    } catch (error) {
      const e = toApiError(error);
      if (!retrySameKey(e)) this.pending = null;
      let message = stepTwoMoveErrorMessage(e);
      // Same key after a crash (front contract § 2): this refusal of a retry may mean the first try went through.
      if (retried && e.code === STEP_TWO_ERROR.CELLS_NOT_READY) {
        const ours = await this.findOurMove(apiId, cells, retried.since);
        if (ours === 'unknown') message = STEP_TWO_UNCONFIRMED;
        else if (ours) {
          this.finished(apiId, ours.counts, stillHere());
          return true;
        }
      }
      if (stillHere()) this.error.set(message);
      else this.toasts.error(message);
      if (REREAD_AFTER.has(e.code)) void this.read(apiId);
      // A lost answer (network, timeout, 5xx) says nothing about the move: it may have gone through. The matrix tells;
      // the key stays as it is for the retry. Quiet: offline, this read fails too, and the matrix must stay on screen.
      else if (e.status === 0 || e.status >= 500) void this.confirmLost(apiId, cells, attempt, stillHere);
      if (e.code === STEP_TWO_ERROR.TIMELINES_NOT_FOUND) void this.store.load(true);
      return false;
    } finally {
      this.moving.set(false);
    }
  }

  /**
   * After a lost answer: read the matrix again (quiet) and ask the history whether the move went through. If it did,
   * the chosen cells are already moved, so the admin has nothing left to retry: tell it as done, here. Only while that
   * attempt is still the pending one and no other move runs; offline, or with no move of ours, the error stays.
   */
  private async confirmLost(apiId: number, cells: readonly EarlyCellRef[], attempt: Attempt, stillHere: () => boolean): Promise<void> {
    await this.reads.read(apiId, true);
    const ours = await this.findOurMove(apiId, cells, attempt.since);
    if (!ours || ours === 'unknown' || this.pending !== attempt || this.moving()) return;
    this.pending = null;
    const here = stillHere();
    if (here) this.error.set(null);
    this.finished(apiId, ours.counts, here);
  }

  /** A move went through: say what it did (the real counts), close its drawer and read its matrix again. */
  private finished(apiId: number, counts: StepTwoMoveCounts, here: boolean): void {
    if (here) this.open.set(false);
    this.toasts.success(stepTwoMovedMessage(counts));
    void this.read(apiId);
  }

  /**
   * The newest move of the history made by who is signed in that lists every chosen cell and is not older than the
   * first try. `null`: no such move (a real refusal: another admin's move of those cells is not ours). `'unknown'`:
   * the history could not be read, or who is signed in is not known.
   */
  private async findOurMove(apiId: number, cells: readonly EarlyCellRef[], since: number): Promise<StepTwoMoveItem | null | 'unknown'> {
    const me = this.session.user()?.id;
    if (me == null) return 'unknown';
    try {
      const moves = await firstValueFrom(this.api.history(apiId));
      return (
        moves.find((m) => {
          const listed = new Set(m.cells.map(cellKey));
          const at = Date.parse(m.movedAt);
          return m.movedBy.id === me && cells.every((c) => listed.has(cellKey(c))) && Number.isFinite(at) && at >= since - CLOCK_SLACK_MS;
        }) ?? null
      );
    } catch {
      // Network, 5xx, or an answer in a shape this front does not know.
      return 'unknown';
    }
  }
}
