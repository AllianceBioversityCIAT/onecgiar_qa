import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import {
  QaStatus,
  WorklistCounters,
  WorklistOptions,
  WorklistQuery,
  WorklistRow,
  WorklistSort,
  WorklistTimeline,
} from '../../../core/api/assessment.models';
import { toApiError } from '../../../core/http/api-envelope';
import { SECOND_ASSESSMENT_REFUSALS } from '../review/review-store';
import { readOnlyReasonOf } from './results.mapper';

export type ResultsState = 'loading' | 'ready' | 'error';

/** The filters a /results URL or the menus set. Lists are ANDed on the server. */
export interface ResultsFilters {
  /** `null` = the default timeline the server names. */
  readonly timelineId: number | null;
  readonly statuses: readonly QaStatus[];
  readonly programIds: readonly number[];
  readonly typeKeys: readonly string[];
  readonly q: string;
}

export const NO_FILTERS: ResultsFilters = { timelineId: null, statuses: [], programIds: [], typeKeys: [], q: '' };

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
  /** A refresh after the first load: the table stays, only the request is running. */
  readonly refreshing = signal(false);

  /** Membership id of the admin release on its way (FR-7), or null. */
  readonly releasing = signal<number | null>(null);

  /**
   * ADMIN: ends a result waiting for a second assessment on its first assessment alone, then reads the list again.
   * A refusal answers with its message (by code) and the list is read again as well: the row may have moved.
   */
  async releaseSingle(row: WorklistRow): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
    const id = this.timelineId();
    if (id === null || this.releasing() !== null) return { ok: false, message: '' };
    this.releasing.set(row.membershipId);
    try {
      await firstValueFrom(this.api.releaseSingle(id, row.resultCode));
      await this.refresh();
      return { ok: true };
    } catch (error) {
      const e = toApiError(error);
      await this.refresh();
      return { ok: false, message: SECOND_ASSESSMENT_REFUSALS[e.code] ?? e.message };
    } finally {
      this.releasing.set(null);
    }
  }

  private filters: ResultsFilters = NO_FILTERS;
  private sort: ResultsSort | null = null;
  private generation = 0;
  /** A full load (timelines, options, first page) is running: a query change restarts it instead of refreshing the timeline still on screen. */
  private fullLoad = false;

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
    // A refresh this load overtakes never clears its own flag (its answer is dropped).
    this.refreshing.set(false);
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
        return;
      }
      const [menus] = await Promise.all([
        firstValueFrom(this.api.worklistOptions(id)),
        this.fetchFirst(gen, Math.min(wanted, MAX_PAGE_LIMIT)),
      ]);
      if (gen !== this.generation) return;
      // Asked for more rows than one request holds: the next pages, until the count is reached or the list ends.
      while (wanted > MAX_PAGE_LIMIT && this.rows().length < wanted && this.nextCursor() && !this.moreError()) {
        await this.loadMore();
        if (gen !== this.generation) return;
      }
      this.options.set(menus);
      this.state.set('ready');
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
    await this.refresh();
  }

  /** Sorted on the server; `null` = the default order (by code). */
  async setSort(sort: ResultsSort | null): Promise<void> {
    this.sort = sort;
    await this.refresh();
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

  private async refresh(): Promise<void> {
    // No page to refresh yet (a full load is running or it failed): run the full load with the new query.
    if (this.fullLoad || this.state() === 'error') return this.load();
    if (this.timelineId() === null) return;
    const gen = ++this.generation;
    this.refreshing.set(true);
    try {
      await this.fetchFirst(gen);
      if (gen !== this.generation) return;
      this.state.set('ready');
    } catch (error) {
      if (gen !== this.generation) return;
      this.fail(error);
    } finally {
      if (gen === this.generation) this.refreshing.set(false);
    }
  }

  private async fetchFirst(gen: number, limit = PAGE_LIMIT): Promise<void> {
    const id = this.timelineId();
    if (id === null) return;
    const page = await firstValueFrom(this.api.worklist(id, { ...this.query(), limit }));
    if (gen !== this.generation) return;
    this.rows.set(page.rows);
    this.counters.set(page.counters);
    this.writable.set(page.writable);
    this.noActiveRole.set(page.noActiveRole);
    this.nextCursor.set(page.nextCursor);
    this.loadingMore.set(false);
    this.moreError.set('');
  }

  private query(): WorklistQuery {
    const f = this.filters;
    return {
      status: f.statuses,
      programId: f.programIds,
      resultTypeKey: f.typeKeys,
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

  private fail(error: unknown): void {
    this.error.set(toApiError(error).message);
    this.loadingMore.set(false);
    this.state.set('error');
  }
}
