import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import {
  ASSESSMENT_ERROR,
  QaStatus,
  WorklistCounters,
  WorklistOptions,
  WorklistLeadPending,
  WorklistOrigin,
  WorklistQuery,
  WorklistRow,
  WorklistSort,
  WorklistTimeline,
} from '../../../core/api/assessment.models';
import { toApiError } from '../../../core/http/api-envelope';
import { silentErrors } from '../../../core/http/request-context';
import { Toasts } from '../../../core/http/toasts';
import { NOT_UNFINISHED_ANYMORE, RELEASED_AS_IS } from '../review/review-store';
import { ResultsFiltersMemory } from './results-filters-memory';
import { readOnlyReasonOf } from './results.mapper';

export type ResultsState = 'loading' | 'ready' | 'error';

/** The filters a /results URL or the menus set. Lists are ANDed on the server. */
export interface ResultsFilters {
  /** `null` = the default timeline the server names. */
  readonly timelineId: number | null;
  readonly statuses: readonly QaStatus[];
  readonly programIds: readonly number[];
  readonly typeKeys: readonly string[];
  /** MG, 14-Dec: New / Updated results. Kept from the URL always; sent only once the server shows it knows it. */
  readonly origins: readonly WorklistOrigin[];
  /** LWC-R-3: what the Lead still has to decide (`?leadPending=`). */
  readonly leadPending: readonly WorklistLeadPending[];
  /** F-095: user ids of the assessors to filter by (`?assessedBy=`). */
  readonly assessorIds: readonly number[];
  /** Knowledge Product type keys (`?kpType=`). */
  readonly kpTypeKeys: readonly string[];
  /** MELIA only (`?melia=true`). */
  readonly melia: boolean;
  /** changes/lead-unsent-escalation-warning: escalated by the Lead, not sent to the TPB (`?unsent=true`). */
  readonly unsent: boolean;
  readonly q: string;
}

export const NO_FILTERS: ResultsFilters = { timelineId: null, statuses: [], programIds: [], typeKeys: [], origins: [], leadPending: [], assessorIds: [], kpTypeKeys: [], melia: false, unsent: false, q: '' };

/** Rows per request ("Load more" asks for the next ones). */
export const PAGE_LIMIT = 25;

/** Most rows the API sends in one page (contract: `limit` 1 to 100). */
const MAX_PAGE_LIMIT = 100;

/** Server-side order of the list; `null` = the default order (by code). */
export interface ResultsSort {
  readonly key: WorklistSort;
  readonly dir: 'asc' | 'desc';
}

/** What a full load restores besides the filters: the order and how many rows were on screen (UX-02). */
export interface ResultsLoadOptions {
  /** Order to load with; left out = the order already set. */
  readonly sort?: ResultsSort | null;
  /** Rows to have loaded when the load ends (more pages are fetched until then); default one page. */
  readonly rows?: number;
}

const NO_OPTIONS: WorklistOptions = { programs: [], resultTypes: [], statuses: [] };
const NO_COUNTERS: WorklistCounters = { pending: 0, finished: 0, total: 0 };

/**
 * State of the Results page on the worklist API (design § 8, T-18). Filtering, search and sorting run
 * on the server; the page only keeps what it was sent. Every new query bumps a generation number, so
 * an answer that arrives after a newer query started is dropped (no flicker back to old rows).
 */
@Injectable()
export class ResultsStore {
  private readonly api = inject(AssessmentApi);
  private readonly toasts = inject(Toasts);
  private readonly memory = inject(ResultsFiltersMemory);

  readonly state = signal<ResultsState>('loading');
  readonly error = signal('');
  readonly timelines = signal<readonly WorklistTimeline[]>([]);
  readonly timelineId = signal<number | null>(null);
  readonly options = signal<WorklistOptions>(NO_OPTIONS);
  readonly rows = signal<readonly WorklistRow[]>([]);
  readonly counters = signal<WorklistCounters>(NO_COUNTERS);
  readonly writable = signal(false);
  readonly noActiveRole = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly loadingMore = signal(false);
  /** "Load more" failed: the rows already shown stay; the button offers to try again. */
  readonly moreError = signal('');
  /** Membership id of the row whose "Release as is" is running. */
  readonly releasingId = signal<number | null>(null);
  /** A refresh after the first load: the table stays, only the request is running. */
  readonly refreshing = signal(false);
  /** The running refresh asks for other rows (a filter or the search changed), not the same ones in another order. */
  readonly refreshingQuery = signal(false);
  /**
   * The server knows New / Updated (MG, 14-Dec): its rows carry `isReplicated`, even as null. Only then is `origin` sent
   * (an older server may refuse a parameter it does not know) and the Origin filter shown. An empty page says nothing.
   * Starts from what the last visit learned, so coming back to the list asks once; any error forgets it (see `fail`).
   */
  readonly originSupported = signal(this.memory.originSupported);

  /** The server answered 400 to a query with `assessedBy` (an older one): the filter is hidden and no longer sent. */
  readonly assessorsRefused = signal(false);
  /** The last query built carried `assessedBy`. */
  private sentAssessors = false;
  /** The server answered 400 to a query with `kpType` or `melia` (an older one): both filters are hidden and no longer sent. */
  readonly kpRefused = signal(false);
  /** The last query built carried a KP filter. */
  private sentKp = false;
  /** A 400 to a query that carried both groups: the assessors were hidden as a guess; set until the next answer settles who it was. */
  private assessorsGuess = false;
  /** The server knows the KP filters: its options carry `kpTypes` (even empty) and it did not refuse them. */
  readonly kpSupported = computed(() => !this.kpRefused() && this.options().kpTypes !== undefined);

  private filters: ResultsFilters = NO_FILTERS;
  private sort: ResultsSort | null = null;
  private generation = 0;
  /** A full load (timelines, options, first page) is running: a query change restarts it instead of refreshing the timeline still on screen. */
  private fullLoad = false;
  /** The background check of `probeOrigin` ran already on this page visit. */
  private originProbed = false;

  readonly timeline = computed(() => this.timelines().find((t) => t.id === this.timelineId()) ?? null);
  readonly readOnlyReason = computed(() => readOnlyReasonOf(this.timeline(), this.writable()));

  /**
   * First load, a new URL, or "Try again": timelines, then the options and the first page of the chosen one.
   * Coming back to the list can ask for its order and for as many rows as it had loaded (UX-02).
   */
  async load(filters: ResultsFilters = this.filters, options: ResultsLoadOptions = {}): Promise<void> {
    this.filters = filters;
    if (options.sort !== undefined) this.sort = options.sort;
    const wanted = Math.max(PAGE_LIMIT, options.rows ?? PAGE_LIMIT);
    const gen = ++this.generation;
    this.fullLoad = true;
    this.resetSent();
    // A refresh this load overtakes never clears its own flag (its answer is dropped).
    this.refreshing.set(false);
    this.refreshingQuery.set(false);
    this.state.set('loading');
    try {
      const answer = await firstValueFrom(this.api.timelines());
      if (gen !== this.generation) return;
      this.timelines.set(answer.timelines);
      // A timeline in the URL that is not offered to the caller falls back to the default (dropped like any unknown value).
      const asked = filters.timelineId;
      const id = asked !== null && answer.timelines.some((t) => t.id === asked) ? asked : answer.defaultTimelineId;
      this.timelineId.set(id);
      if (id === null) {
        this.clearPage();
        this.options.set(NO_OPTIONS);
        this.state.set('ready');
      this.assessorsGuess = false;
        return;
      }
      // An assessor or KP filter (a shared link) is sent only to what the options offer, so the options come first then.
      const optionsCall = firstValueFrom(this.api.worklistOptions(id));
      if (filters.assessorIds.length || filters.kpTypeKeys.length || filters.melia) {
        const early = await optionsCall;
        if (gen !== this.generation) return;
        this.options.set(early);
      }
      const [menus] = await Promise.all([optionsCall, this.fetchFirst(gen, Math.min(wanted, MAX_PAGE_LIMIT))]);
      if (gen !== this.generation) return;
      if (wanted > MAX_PAGE_LIMIT) await this.fillRows(gen, wanted); // one request holds fewer
      if (gen !== this.generation) return;
      this.options.set(menus);
      this.state.set('ready');
      this.assessorsGuess = false;
    } catch (error) {
      if (gen !== this.generation) return;
      this.fail(error);
    } finally {
      if (gen === this.generation) this.fullLoad = false;
    }
  }

  /** Another timeline from the picker: its options change too. The other filters travel with it. */
  async selectTimeline(id: number, filters: Omit<ResultsFilters, 'timelineId'> = this.filters): Promise<void> {
    if (id === this.timelineId() && !this.fullLoad) return;
    await this.load({ ...filters, timelineId: id });
  }

  /** A menu, the search box or a chip changed: same timeline, first page again. */
  async setFilters(filters: Omit<ResultsFilters, 'timelineId'>): Promise<void> {
    // The timeline asked for last (a switch still loading included), not the one still on screen.
    this.filters = { ...filters, timelineId: this.filters.timelineId ?? this.timelineId() };
    await this.refresh(false, true);
  }

  /** Sorted on the server; `null` = the default order (by code). */
  async setSort(sort: ResultsSort | null): Promise<void> {
    this.sort = sort;
    await this.refresh();
  }

  /**
   * FR-10: the Admin ends a Not finished row as Quality Assessed (the page confirmed first). One release at a time. Either
   * way the list is read again (as many rows as were on screen), so the row shows what the server holds: Quality Assessed
   * after a success; after a 409 `ASSESSMENT_NOT_UNFINISHED` (finished or carried meanwhile) its real state, with a toast.
   */
  async releaseAsIs(row: { readonly id: number; readonly code: string }): Promise<boolean> {
    const id = this.timelineId();
    if (id === null || this.releasingId() !== null) return false;
    this.releasingId.set(row.id);
    try {
      await firstValueFrom(this.api.releaseAsIs(id, Number(row.code)));
      await this.refresh(true);
      this.toasts.success(RELEASED_AS_IS);
      return true;
    } catch (error) {
      const e = toApiError(error);
      await this.refresh(true);
      this.toasts.error(e.code === ASSESSMENT_ERROR.NOT_UNFINISHED ? NOT_UNFINISHED_ANYMORE : e.message);
      return false;
    } finally {
      this.releasingId.set(null);
    }
  }

  /** The next rows of the same query (the cursor is only valid with the same sort and dir). */
  async loadMore(): Promise<void> {
    const cursor = this.nextCursor();
    const id = this.timelineId();
    if (!cursor || id === null || this.loadingMore()) return;
    const gen = this.generation;
    this.loadingMore.set(true);
    this.moreError.set('');
    try {
      const page = await firstValueFrom(this.api.worklist(id, { ...this.query(), cursor }));
      if (gen !== this.generation) return;
      this.rows.update((rows) => [...rows, ...page.rows]);
      this.nextCursor.set(page.nextCursor);
    } catch (error) {
      if (gen !== this.generation) return;
      this.moreError.set(toApiError(error).message);
    } finally {
      if (gen === this.generation) this.loadingMore.set(false);
    }
  }

  private async refresh(keepRows = false, newQuery = false): Promise<void> {
    // No page to refresh yet (a full load is running or it failed): run the full load with the new query.
    if (this.fullLoad || this.state() === 'error') return this.load();
    if (this.timelineId() === null) return;
    const gen = ++this.generation;
    this.resetSent();
    this.refreshing.set(true);
    this.refreshingQuery.set(newQuery);
    // Keeping the rows = read back as many as were on screen (a list loaded past one request included).
    const wanted = keepRows ? Math.max(PAGE_LIMIT, this.rows().length) : PAGE_LIMIT;
    try {
      await this.fetchFirst(gen, Math.min(wanted, MAX_PAGE_LIMIT));
      if (gen !== this.generation) return;
      if (wanted > MAX_PAGE_LIMIT) await this.fillRows(gen, wanted); // one request holds fewer
      if (gen !== this.generation) return;
      this.state.set('ready');
      this.assessorsGuess = false;
    } catch (error) {
      if (gen !== this.generation) return;
      this.fail(error);
    } finally {
      if (gen === this.generation) {
        this.refreshing.set(false);
        this.refreshingQuery.set(false);
      }
    }
  }

  /** Asked for more rows than one request holds: the next pages, until the count is reached or the list ends. */
  private async fillRows(gen: number, wanted: number): Promise<void> {
    while (gen === this.generation && this.rows().length < wanted && this.nextCursor() && !this.moreError()) {
      const before = this.rows().length;
      await this.loadMore();
      if (this.rows().length === before) return; // no progress (another "Load more" was running): stop, never spin
    }
  }

  private async fetchFirst(gen: number, limit = PAGE_LIMIT): Promise<void> {
    const id = this.timelineId();
    if (id === null) return;
    const query: WorklistQuery = { ...this.query(), limit };
    const page = await firstValueFrom(this.api.worklist(id, query));
    if (gen !== this.generation) return;
    if (page.rows.length) this.knowOrigin(page.rows.some((r) => Object.hasOwn(r, 'isReplicated')));
    else if (!this.originSupported() && page.counters.total > 0) this.probeOrigin(gen, id);
    // An Origin filter (a shared link, Back) waited for the server to show it knows it: ask again, now with it.
    if (this.originSupported() && this.filters.origins.length && !query.origin) return this.fetchFirst(gen, limit);
    this.rows.set(page.rows);
    this.counters.set(page.counters);
    this.writable.set(page.writable);
    this.noActiveRole.set(page.noActiveRole);
    this.nextCursor.set(page.nextCursor);
    this.loadingMore.set(false);
    this.moreError.set('');
  }

  /** A new request cycle: `fail()` blames the assessor or KP filters only if the request that failed sent them. */
  private resetSent(): void {
    this.sentAssessors = false;
    this.sentKp = false;
  }

  private query(): WorklistQuery {
    const f = this.filters;
    // F-095: like `origin`, only to a server that offers assessors, and only their ids; one that refused it (400) is not asked again.
    const offered = new Set((this.options().assessors ?? []).map((p) => p.id));
    const assessors = this.assessorsRefused() ? [] : f.assessorIds.filter((id) => offered.has(id));
    this.sentAssessors = assessors.length > 0;
    // Only to a server that offers the KP filters, only the type keys it offers, `melia` only as `true`; one that refused them (400) is not asked again.
    const offeredKp = new Set((this.options().kpTypes ?? []).map((t) => t.key));
    const kpTypes = this.kpSupported() ? f.kpTypeKeys.filter((k) => offeredKp.has(k)).slice(0, 50) : [];
    const melia = this.kpSupported() && f.melia;
    this.sentKp = kpTypes.length > 0 || melia;
    return {
      status: f.statuses,
      programId: f.programIds,
      resultTypeKey: f.typeKeys,
      ...(this.originSupported() && f.origins.length ? { origin: f.origins } : {}),
      ...(f.leadPending.length ? { leadPending: f.leadPending } : {}),
      ...(assessors.length ? { assessedBy: assessors } : {}),
      ...(kpTypes.length ? { kpType: kpTypes } : {}),
      ...(melia ? { melia: true as const } : {}),
      ...(f.unsent ? { unsent: true as const } : {}),
      // Inner runs of spaces (a pasted title) become one, like the text the server matches against (UX-27).
      q: f.q.trim().replace(/\s+/g, ' ').slice(0, 200),
      ...(this.sort ? { sort: this.sort.key, dir: this.sort.dir } : {}),
      limit: PAGE_LIMIT,
    };
  }

  private clearPage(): void {
    this.rows.set([]);
    this.counters.set(NO_COUNTERS);
    this.writable.set(false);
    this.noActiveRole.set(false);
    this.nextCursor.set(null);
    this.loadingMore.set(false);
    this.moreError.set('');
  }

  /**
   * A first page that matched nothing (a shared link or a reload with `?q=`) says nothing about the server, so the
   * Origin filter stayed hidden although the timeline has results (UX sweep 15-Dec). One unfiltered row, once per page
   * visit and in the background, tells whether the server knows New / Updated.
   */
  private probeOrigin(gen: number, id: number): void {
    if (this.originProbed) return;
    this.originProbed = true;
    firstValueFrom(this.api.worklist(id, { limit: 1 }, silentErrors())).then(
      (page) => {
        if (gen === this.generation && page.rows.length) this.knowOrigin(page.rows.some((r) => Object.hasOwn(r, 'isReplicated')));
      },
      () => undefined, // silent: the Origin filter just stays hidden; the list itself already answered
    );
  }

  private knowOrigin(supported: boolean): void {
    this.originSupported.set(supported);
    this.memory.originSupported = supported;
  }

  private fail(error: unknown): void {
    // A server rolled back refuses `origin` (400): "Try again" asks without it; a server that knows it says so again.
    this.knowOrigin(false);
    if (toApiError(error).status === 400) {
      if (this.assessorsGuess) {
        // The retry without assessors failed again: they were not the cause. Give them back; the KP filters are.
        this.assessorsGuess = false;
        this.assessorsRefused.set(false);
        if (this.sentKp) this.kpRefused.set(true);
      } else if (this.sentAssessors && this.sentKp) {
        // Both were sent and the server said 400: which one it refused is unknown. Drop the assessors first and see.
        this.assessorsRefused.set(true);
        this.assessorsGuess = true;
      } else if (this.sentAssessors) this.assessorsRefused.set(true);
      else if (this.sentKp) this.kpRefused.set(true);
    } else this.assessorsGuess = false;
    this.error.set(toApiError(error).message);
    this.loadingMore.set(false);
    this.state.set('error');
  }
}
