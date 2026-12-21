import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { LoadsApi } from '../../../core/api/loads-api';
import { LOAD_ERROR, LoadDetail, LoadItem, LoadStarted, LoadStatus, isEarlyLoad } from '../../../core/api/loads.models';
import { toApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { startErrorMessage } from './load.copy';

/** Poll rhythm the server asks for while a load runs. */
export const LOAD_POLL_MS = 2_000;
/** Polls in a row that may fail (about a minute) before the screen stops following the load. */
const MAX_POLL_FAILURES = 30;

/** How a load came about: a sync from the Reporting Tool, or an early move of one of two kinds. */
export type LoadWay = 'sync' | 'catch-up' | 'step-three';

/** The load the page header follows. */
export interface ActiveLoad {
  readonly timelineId: string;
  readonly apiId: number;
  readonly name: string;
  readonly loadId: number;
  readonly status: LoadStatus;
  readonly processed: number;
  /** `null` while the server is still counting the results. */
  readonly total: number | null;
  /** Unset when the load was found running (page open, or another start): its way is not known. */
  readonly way?: LoadWay;
}

/** A load that ended, with its summary (shown in the summary drawer). */
export interface FinishedLoad {
  readonly timelineName: string;
  /** Server id of the timeline the load went into. */
  readonly apiId: number;
  readonly detail: LoadDetail;
  /** The way of the load, copied from the active load; unset for a resumed one. */
  readonly way?: LoadWay;
}

/** A load that ended, summary read or not: what the early-move matrix needs to read again. */
export interface EndedLoad {
  readonly apiId: number;
  readonly early: boolean;
}

export type LoadStartOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * Loads (syncs) of the Cycle view (provided by the view, next to `CycleStore`): start one, follow it every
 * 2 s on `GET /timelines/:id/loads`, read its summary once when it ends, then refresh the timelines (their
 * steps stop waiting for results). One load runs per cycle on the server.
 */
@Injectable()
export class CycleLoads {
  private readonly api = inject(LoadsApi);
  private readonly store = inject(CycleStore);
  private readonly toasts = inject(Toasts);

  readonly active = signal<ActiveLoad | null>(null);
  readonly finished = signal<FinishedLoad | null>(null);
  /** A start is in flight: the confirm button spins and a second tap does nothing. */
  readonly starting = signal(false);
  readonly running = computed(() => this.active() !== null);
  /** Every load that ends, even when its summary could not be read (then `finished` stays empty). */
  readonly ended = signal<EndedLoad | null>(null);
  /** API ids of the timelines holding an early move (an `early` load that did not fail): their Lead step is open early. */
  readonly earlyTimelines = signal<ReadonlySet<number>>(new Set());
  /**
   * API id → `CycleStore.listed` when a round-2 load into that timeline ended without failing. While the list has not
   * landed again since, the card's `roundTwoHasResults: false` is older than the load: unknown, never "empty".
   */
  readonly roundTwoLoaded = signal<ReadonlyMap<number, number>>(new Map());

  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
    });
  }

  async start(t: Timeline): Promise<LoadStartOutcome> {
    if (this.starting() || this.active() || t.apiId == null) return { ok: true };
    this.starting.set(true);
    try {
      const started = await firstValueFrom(this.api.start(t.apiId, t.name));
      this.follow(t, { id: started.id, status: 'running', processed: 0, total: null }, 'sync');
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      // Another load of the cycle runs: follow it (awaited, so the caller already sees it running).
      if (e.code === LOAD_ERROR.ALREADY_RUNNING) await this.resume(this.store.timelines());
      return { ok: false, message: startErrorMessage(e) };
    } finally {
      this.starting.set(false);
    }
  }

  /** On page open (or after a refused start): follow the running load of the cycle, if any. */
  async resume(timelines: readonly Timeline[]): Promise<void> {
    if (this.active()) return;
    const withId = timelines.filter((t): t is Timeline & { apiId: number } => t.apiId != null);
    const lists = await Promise.all(
      withId.map((t) => firstValueFrom(this.api.list(t.apiId)).then((items) => ({ t, items }), () => null)),
    );
    if (this.destroyed) return;
    const early = new Set<number>();
    const before = this.earlyTimelines();
    lists.forEach((entry, i) => {
      const apiId = withId[i].apiId;
      // A timeline whose loads could not be read keeps the mark it had: a failed read never erases a good one.
      if (entry ? entry.items.some((x) => isEarlyLoad(x) && x.status !== 'failed') : before.has(apiId)) early.add(apiId);
    });
    this.earlyTimelines.set(early);
    if (this.active()) return;
    for (const entry of lists) {
      const newest = entry?.items[0];
      if (entry && newest?.status === 'running') {
        this.follow(entry.t, newest);
        return;
      }
    }
  }

  /** Follow a load another flow started (the early move): same counter, polling and summary as a normal load. */
  track(t: Timeline, started: LoadStarted, way?: LoadWay): void {
    if (t.apiId == null) return;
    this.follow(t, { id: started.id, status: started.status, processed: 0, total: null }, way);
  }

  closeSummary(): void {
    this.finished.set(null);
  }

  private follow(t: Timeline, item: Pick<LoadItem, 'id' | 'status' | 'processed' | 'total'>, way?: LoadWay): void {
    this.failures = 0;
    this.active.set({ timelineId: t.id, apiId: t.apiId!, name: t.name, loadId: item.id, status: item.status, processed: item.processed, total: item.total, way });
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.destroyed) this.timer = setTimeout(() => void this.poll(), LOAD_POLL_MS);
  }

  private async poll(): Promise<void> {
    const a = this.active();
    if (!a || this.destroyed) return;
    try {
      const items = await firstValueFrom(this.api.list(a.apiId));
      if (this.destroyed || this.active()?.loadId !== a.loadId) return;
      // The list holds every load of the timeline, newest first (contract): ours is always there.
      // Missing = a missed poll (counts toward "lost track"), never the newest load of someone else.
      const item = items.find((i) => i.id === a.loadId);
      if (!item) throw new Error(`load ${a.loadId} not in the list`);
      this.failures = 0;
      if (item.status === 'running') {
        this.active.set({ ...a, status: 'running', processed: item.processed, total: item.total });
        return this.schedule();
      }
      await this.end(a, item);
    } catch {
      if (++this.failures >= MAX_POLL_FAILURES) {
        this.active.set(null);
        this.toasts.error('We lost track of the load. It keeps running on the server: reload the page to see it.');
        return;
      }
      this.schedule();
    }
  }

  /** Read the summary once, close the counter and refresh the timelines. */
  private async end(a: ActiveLoad, item: LoadItem): Promise<void> {
    let detail: LoadDetail | null = null;
    try {
      detail = await firstValueFrom(this.api.get(a.apiId, item.id));
    } catch {
      this.toasts.error(`The load into ${a.name} ended, but we could not read its summary.`);
    }
    if (this.destroyed) return;
    this.active.set(null);
    // An early move that did not fail opens the Lead step early, as `resume` reads it from GET loads: marked from the
    // polled row (not the summary, which may be unreadable), so the step-3 badge never hangs on a later matrix read.
    if (isEarlyLoad(item) && item.status !== 'failed') this.earlyTimelines.update((s) => new Set(s).add(a.apiId));
    if (item.round === 2 && item.status !== 'failed') this.roundTwoLoaded.update((m) => new Map(m).set(a.apiId, this.store.listed()));
    this.ended.set({ apiId: a.apiId, early: isEarlyLoad(item) });
    if (detail) this.finished.set({ timelineName: a.name, apiId: a.apiId, detail, way: a.way });
    void this.store.load(true);
  }
}
