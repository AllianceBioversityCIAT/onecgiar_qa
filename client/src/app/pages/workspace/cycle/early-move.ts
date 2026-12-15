import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { EarlyCellRef, EarlyReadiness, LOAD_ERROR } from '../../../core/api/loads.models';
import { ApiError, toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { newId } from '../../../core/http/unsent-queue';
import { CycleLoads } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { CATALOG_MISSING_MESSAGE, READINESS_UNAVAILABLE_MESSAGE, earlyMoveErrorMessage } from './load.copy';

/** The readiness of one timeline. A re-read keeps the last answer on screen while it runs. */
export type EarlyReadState =
  | { readonly status: 'loading'; readonly readiness: EarlyReadiness | null }
  | { readonly status: 'ready'; readonly readiness: EarlyReadiness }
  | { readonly status: 'error'; readonly message: string; readonly retry: boolean };

/** After these the same request may still go through: retry with the SAME key (front contract § 2, idempotency). */
function retrySameKey(e: ApiError): boolean {
  return e.status === 0 || e.status >= 500 || e.code === LOAD_ERROR.IDEMPOTENCY_IN_PROGRESS;
}

/** Refusals after which the matrix is read again: it is the source of truth (it hides the move when unavailable). */
const REREAD_AFTER = new Set<string>([
  LOAD_ERROR.EARLY_CELLS_NOT_READY,
  LOAD_ERROR.EARLY_STEP_NOT_PROGRAMS,
  LOAD_ERROR.EARLY_NO_LEAD_STEP,
  LOAD_ERROR.ROUND_ONE_OPEN,
  LOAD_ERROR.WINDOW_CLOSED,
  LOAD_ERROR.CYCLES_CLOSED,
  LOAD_ERROR.CATALOG_MISSING,
]);

/**
 * @akili-spec changes/move-ahead-early (MAE-R-1, MAE-R-2; front contract § 1-2)
 * "Move results ahead early" of the Cycle view (provided by the view, next to `CycleLoads`): the readiness matrix of
 * each timeline (read when its step-2 card shows), the drawer state, and the move itself. A move is a load: once
 * accepted, `CycleLoads` follows it (page counter, summary) exactly as a normal load.
 */
@Injectable()
export class EarlyMove {
  private readonly api = inject(LoadsApi);
  private readonly loads = inject(CycleLoads);
  private readonly store = inject(CycleStore);
  private readonly toasts = inject(Toasts);

  private readonly reads = signal<ReadonlyMap<number, EarlyReadState>>(new Map());
  /** Latest read per timeline: an older answer that lands later is dropped. */
  private readonly generation = new Map<number, number>();

  /** The drawer. */
  readonly open = signal(false);
  readonly timeline = signal<Timeline | null>(null);
  /** The move is in flight: the button spins and a second tap does nothing. */
  readonly moving = signal(false);
  /** Why the last move was refused (plain words), shown in the drawer. */
  readonly error = signal<string | null>(null);

  /** The admin can move now: the cycle is open and no load runs. */
  readonly canMove = computed(() => this.store.canWrite() && !this.loads.running());

  /** Server ids of the timelines whose matrix shows results already moved early. */
  readonly movedTimelines = computed<ReadonlySet<number>>(() => {
    const out = new Set<number>();
    for (const [id, s] of this.reads()) {
      const r = s.status === 'error' ? null : s.readiness;
      if (r && r.totals.moved > 0) out.add(id);
    }
    return out;
  });

  /** The key of the last request and the body it was for: reused only to retry that same body. */
  private pending: { readonly signature: string; readonly key: string } | null = null;

  constructor() {
    // An early move ended (failed or not, summary read or not): its timeline's matrix changed (moved counts, ready groups).
    effect(() => {
      const e = this.loads.ended();
      if (e?.early) untracked(() => void this.read(e.apiId));
    });
  }

  stateOf(apiId: number): EarlyReadState | null {
    return this.reads().get(apiId) ?? null;
  }

  /** Read once per timeline (the strip calls it when its card shows). */
  async ensure(apiId: number): Promise<void> {
    if (!this.reads().has(apiId)) await this.read(apiId);
  }

  async read(apiId: number): Promise<void> {
    const gen = (this.generation.get(apiId) ?? 0) + 1;
    this.generation.set(apiId, gen);
    const before = this.stateOf(apiId);
    this.set(apiId, { status: 'loading', readiness: before && before.status !== 'error' ? before.readiness : null });
    try {
      const readiness = await firstValueFrom(this.api.earlyReadiness(apiId));
      if (this.generation.get(apiId) === gen) this.set(apiId, { status: 'ready', readiness });
    } catch (error) {
      if (this.generation.get(apiId) !== gen) return;
      const e = toApiError(error);
      if (e.code === LOAD_ERROR.TIMELINES_NOT_FOUND) {
        this.set(apiId, { status: 'error', message: 'This timeline no longer exists. The list was reloaded.', retry: false });
        void this.store.load(true);
      } else if (e.code === LOAD_ERROR.CATALOG_MISSING) {
        this.set(apiId, { status: 'error', message: CATALOG_MISSING_MESSAGE, retry: false });
      } else if (e.code === LOAD_ERROR.SERVICE_UNAVAILABLE) {
        this.set(apiId, { status: 'error', message: READINESS_UNAVAILABLE_MESSAGE, retry: true });
      } else {
        this.set(apiId, { status: 'error', message: e.message || READINESS_UNAVAILABLE_MESSAGE, retry: true });
      }
    }
  }

  /** From a step-2 strip, which knows only the server id. */
  openDrawerFor(apiId: number): void {
    const t = this.store.timelines().find((x) => x.apiId === apiId);
    if (t) this.openDrawer(t);
  }

  /** Opens on the last answer (no skeleton when there is one) and reads the matrix again: results keep coming back. */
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
    const key = this.pending?.signature === signature ? this.pending.key : newId();
    this.pending = { signature, key };
    this.moving.set(true);
    this.error.set(null);
    const stillHere = () => this.open() && this.timeline()?.apiId === apiId;
    try {
      const started = await firstValueFrom(this.api.startEarly(apiId, t.name, cells, key));
      this.pending = null;
      this.loads.track(t, started);
      if (stillHere()) this.open.set(false);
      this.toasts.success('Results are moving to step 3. Lead assessors can review them as they arrive.');
      return true;
    } catch (error) {
      const e = toApiError(error);
      if (!retrySameKey(e)) this.pending = null;
      const message = earlyMoveErrorMessage(e);
      if (stillHere()) this.error.set(message);
      else this.toasts.error(message);
      if (REREAD_AFTER.has(e.code)) void this.read(apiId);
      if (e.code === LOAD_ERROR.ALREADY_RUNNING) await this.loads.resume(this.store.timelines());
      if (e.code === LOAD_ERROR.TIMELINES_NOT_FOUND) void this.store.load(true);
      return false;
    } finally {
      this.moving.set(false);
    }
  }

  private set(apiId: number, state: EarlyReadState): void {
    this.reads.update((m) => new Map(m).set(apiId, state));
  }
}
