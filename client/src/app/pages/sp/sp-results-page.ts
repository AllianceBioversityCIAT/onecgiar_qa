import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { SpApi } from '../../core/api/sp-api';
import { SP_ERROR, SP_EXTRA_FILTER_PARAM, SpExtraFilter, SpResults, SpResultRow, SpResultsQuery } from '../../core/api/sp.models';
import { toApiError } from '../../core/http/api-envelope';
import {
  QaBadge,
  QaButtonImports,
  QaLoadingImports,
  QaMultiSelect,
  QaMultiSelectOption,
  QaSelectImports,
  QaSelectOption,
} from '../../ui';
import { SpContext } from './sp-context';
import { SpCsvDownload } from './sp-csv-download';
import { SpXlsxDownload } from './sp-xlsx-download';
import { STEP_STATE_LABEL, statusLabel, statusTone, stepTone, stepWindow } from './sp-format';
import { SpResultsRowsSkeleton, SpResultsSkeleton } from './sp-results-skeleton';
import { SpResultsSummary, SpResultsSummarySkeleton } from './sp-results-summary';
import { inStatusOrder, toggleSlice } from './sp-summary';

interface LoadedResults {
  readonly timelineId: number | null;
  readonly data: SpResults;
}

/**
 * Every result of a timeline (no filter), with the program and timeline it belongs to: the official timeline has
 * the same id for every program, so an admin's other program must not reuse it.
 */
interface TimelineRows {
  readonly programId: number | null;
  readonly timelineId: number | null;
  readonly rows: readonly SpResultRow[];
}

type ExtraQuery = Pick<SpResultsQuery, (typeof SP_EXTRA_FILTER_PARAM)[SpExtraFilter]>;

/** QA-24 filters (Ángel's list, 14-Dec), in toolbar order; each one shows once the server offers it. */
const EXTRA_FILTERS: readonly { readonly key: SpExtraFilter; readonly label: string; readonly searchable: boolean }[] = [
  { key: 'mine', label: 'My results', searchable: false },
  { key: 'centers', label: 'Center', searchable: true },
  { key: 'submitters', label: 'Submitted by', searchable: true },
  { key: 'editors', label: 'Edited by', searchable: true },
];

/**
 * The program's results in a QA timeline (P2-3911 AC2–AC5, AC13): timeline picker with the step-2
 * window, server-side filters (QA status, result type), and per row the comments, how many the program
 * answered, the QA status, and "Export comments". A row opens the result view.
 */
@Component({
  selector: 'qa-sp-results-page',
  imports: [
    RouterLink,
    QaBadge,
    QaButtonImports,
    QaLoadingImports,
    QaMultiSelect,
    QaSelectImports,
    SpResultsSkeleton,
    SpResultsRowsSkeleton,
    SpResultsSummary,
    SpResultsSummarySkeleton,
  ],
  host: { class: 'block' },
  template: `
    <main class="mx-auto flex max-w-[1280px] flex-col gap-5 px-4 pt-6 pb-10 sm:px-6 lg:px-8">
      <div class="flex flex-col gap-1">
        <h1 class="m-0 text-balance text-(length:--fs-26) leading-[1.2] font-bold tracking-[-0.02em] text-(--text)">Results in QA</h1>
        <p class="m-0 text-pretty text-(length:--fs-14) text-(--text-3)">
          Read the Quality Assurance comments on your program's results and respond to them.
        </p>
      </div>

      @if (ctx.programId() === null) {
        <p class="m-0 text-(length:--fs-14) text-(--text-3)" data-testid="sp-pick-program">Select a Science Program to see its results.</p>
      } @else if (timelines.isLoading() && !timelines.hasValue()) {
        <qa-sp-results-skeleton />
      } @else if (timelinesError(); as error) {
        <div class="flex flex-col items-start gap-2" role="alert">
          <p class="m-0 text-(length:--fs-14) text-(--text-2)">{{ error }}</p>
          <button hlmBtn qaBtn tone="secondary" size="sm" type="button" [loading]="timelines.isLoading()" (click)="timelines.reload()">Try again</button>
        </div>
      } @else if (timelineOptions().length === 0) {
        <p class="m-0 text-(length:--fs-14) text-(--text-3)">There is no QA timeline for this program in the current cycle.</p>
      } @else {
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div class="flex min-w-0 items-center gap-2">
            <label for="sp-timeline-select" class="flex-none text-(length:--fs-13) font-medium text-(--text-3)">Timeline</label>
            <qa-select
              triggerId="sp-timeline-select"
              [value]="timelineValue()"
              (valueChange)="onTimeline($event)"
              [options]="timelineOptions()"
              label="Timeline"
              class="min-w-[240px] max-sm:min-w-0 max-sm:flex-1"
            />
          </div>
          @if (timelineLoading()) {
            <qa-loading label="Loading the timeline" class="flex items-center gap-2" data-testid="sp-step-loading">
              <qa-skeleton class="h-5 w-64 max-w-full" />
            </qa-loading>
          } @else if (step(); as s) {
            <div class="flex flex-wrap items-center gap-2 text-(length:--fs-13) text-(--text-3)" data-testid="sp-step">
              <span class="font-medium text-(--text-2)">{{ s.name }}</span>
              <qa-badge [status]="stepTone(s.state)">{{ stepStateLabel[s.state] }}</qa-badge>
              <span>{{ stepWindow(s) }}</span>
            </div>
          } @else if (current()) {
            <span class="text-(length:--fs-13) text-(--text-3)">This timeline has no response step for programs.</span>
          }
        </div>

        <!-- QA-23: the overview of every result of the timeline (filters do not change it). -->
        @if (summaryRows(); as all) {
          @if (all.length) {
            <qa-sp-results-summary
              [rows]="all"
              [filtered]="filtersOn()"
              [offered]="statusKeys()"
              [active]="ctx.statuses()"
              (pick)="pickStatus($event)"
            />
          }
        } @else if (overviewError(); as error) {
          <div data-testid="sp-summary-error" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-(--border) bg-(--surface) px-4 py-3" role="alert">
            <p class="m-0 text-(length:--fs-13) text-(--text-2)">We could not load the overview. {{ error }}</p>
            <button hlmBtn qaBtn tone="secondary" size="sm" type="button" [loading]="overview.isLoading()" (click)="overview.reload()">Try again</button>
          </div>
        } @else if (results.isLoading() || overview.isLoading()) {
          <qa-sp-results-summary-skeleton />
        }

        @if (timelineLoading()) {
          <div class="flex flex-wrap gap-2" aria-hidden="true" data-testid="sp-filters-loading">
            <qa-skeleton class="h-9 w-28 rounded-lg" />
            <qa-skeleton class="h-9 w-28 rounded-lg" />
          </div>
        } @else {
          <div class="flex flex-wrap items-center gap-2">
            <qa-multi-select
              [value]="ctx.statuses()"
              (valueChange)="ctx.statuses.set($event)"
              [options]="statusOptions()"
              label="QA status"
              [searchable]="false"
              panelWidth="280px"
              listMaxHeight="none"
            />
            <qa-multi-select
              [value]="ctx.resultTypes()"
              (valueChange)="ctx.resultTypes.set($event)"
              [options]="typeOptions()"
              label="Result type"
              [searchable]="false"
              panelWidth="320px"
              listMaxHeight="none"
            />
            @for (f of extraFilters(); track f.key) {
              <qa-multi-select
                [value]="ctx.extraFilters()[f.key] ?? []"
                (valueChange)="setExtra(f.key, $event)"
                [options]="f.options"
                [label]="f.label"
                [searchable]="f.searchable"
                searchPlaceholder="Search"
                emptyText="Nothing matches that search."
                panelWidth="320px"
              />
            }
            @if (filtersOn()) {
              <button hlmBtn qaBtn tone="link" size="sm" type="button" (click)="clearFilters()">Clear filters</button>
            }
            <button
              hlmBtn
              qaBtn
              tone="secondary"
              size="sm"
              type="button"
              class="ml-auto max-sm:w-full"
              data-testid="sp-export-all"
              [loading]="exportingAll()"
              [disabled]="rows().length === 0"
              (click)="exportAll()"
            >Export all comments</button>
          </div>
        }

        <p class="sr-only" aria-live="polite">{{ exportNotice() }}</p>
        @if (exportAllError(); as message) {
          <p data-testid="sp-export-all-error" class="m-0 rounded-lg border border-(--danger-soft) bg-(--danger-bg) px-3 py-2 text-(length:--fs-13) text-(--danger-strong)" role="alert">{{ message }}</p>
        }
        @if (exportError(); as message) {
          <p class="m-0 rounded-lg border border-(--danger-soft) bg-(--danger-bg) px-3 py-2 text-(length:--fs-13) text-(--danger-strong)" role="alert">
            {{ message }}
          </p>
        }

        @if (results.isLoading() && !results.hasValue()) {
          <qa-sp-results-rows-skeleton />
        } @else if (resultsError(); as error) {
          <div class="flex flex-col items-start gap-2" role="alert">
            <p class="m-0 text-(length:--fs-14) text-(--text-2)">{{ error }}</p>
            <button hlmBtn qaBtn tone="secondary" size="sm" type="button" [loading]="results.isLoading()" (click)="results.reload()">Try again</button>
          </div>
        } @else if (rows().length === 0) {
          @if (filtersOn()) {
            <div class="flex flex-col items-start gap-2">
              <p class="m-0 text-(length:--fs-14) text-(--text-3)">No results match your filters.</p>
              <button hlmBtn qaBtn tone="link" size="sm" flush="start" type="button" (click)="clearFilters()">Clear filters</button>
            </div>
          } @else {
            <p class="m-0 text-(length:--fs-14) text-(--text-3)">This program has no results in this timeline.</p>
          }
        } @else {
          <div class="overflow-x-auto rounded-xl border border-(--border) bg-(--surface) shadow-(--shadow-card)" [attr.aria-busy]="results.isLoading() || null">
            <!-- Reporting frames this page 870–1000 px wide on a 1024–1440 px screen. Seven one-line columns need
                 1015 px, which cut "Export comments" at the right edge. Below xl the table is compact: the type goes
                 under the title and the headers may take two lines; from xl up it is the full table. -->
            <table class="w-full border-collapse text-left">
              <caption class="sr-only">Results of {{ ctx.program()?.code }} in this timeline</caption>
              <thead class="bg-(--surface-3)">
                <tr class="border-b border-(--border)">
                  @for (h of headers; track h) {
                    <th scope="col" [class.max-xl:hidden]="h === 'Type'" [class.max-md:hidden]="h === 'Assessor comments' || h === 'Answered by SP' || h === 'QA status' || h === 'Actions'" class="h-10 px-4 text-(length:--fs-12) font-medium text-(--text-muted) xl:whitespace-nowrap first:pl-5 last:pr-5">
                      {{ h }}
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.resultCode) {
                  <tr [qaReveal]="$index" class="relative border-b border-(--surface-4) last:border-b-0 hover:bg-(--surface-2)">
                    <td class="py-3 pr-4 pl-5 align-middle">
                      <a
                        [routerLink]="['/sp', 'timelines', activeTimelineId(), 'results', r.resultCode]"
                        [queryParams]="linkParams()"
                        [attr.aria-label]="'Open result ' + r.resultCode"
                        class="font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold whitespace-nowrap text-(--accent) tabular-nums outline-none after:absolute after:inset-0 focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-(--primary)"
                      >{{ r.resultCode }}</a>
                    </td>
                    <td class="min-w-[160px] max-w-[420px] px-4 py-3 align-middle">
                      <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="min-w-0 text-(length:--fs-14) text-pretty wrap-anywhere text-(--text)">{{ r.title || 'Untitled result' }}</span>
                        @if (r.updated) {
                          <qa-badge status="submitted" size="sm">Updated</qa-badge>
                        }
                      </span>
                      <!-- Phones keep three columns (code, title, status): the counts move under the title (Juanpa, 2026-11-25). -->
                      <span data-testid="sp-row-type" class="mt-1 block text-(length:--fs-12) text-(--text-3) xl:hidden">{{ r.resultType.label }}</span>
                      <span class="block text-(length:--fs-12) text-(--text-3) tabular-nums md:hidden">{{ r.answered }} of {{ r.comments }} answered</span>
                      <span class="mt-1.5 block md:hidden"><qa-badge [status]="statusTone(r.status)">{{ statusLabel(r.status) }}</qa-badge></span>
                      <!-- Phones hide the Actions column, so the export goes under the status (same action, above the row link). -->
                      <span class="relative z-10 mt-1 block md:hidden">
                        <button
                          hlmBtn
                          qaBtn
                          tone="link"
                          size="sm"
                          flush="start"
                          type="button"
                          data-testid="sp-row-export-phone"
                          [loading]="exporting() === r.resultCode"
                          [disabled]="r.comments === 0 || (exporting() !== null && exporting() !== r.resultCode)"
                          [attr.aria-label]="'Export comments of result ' + r.resultCode"
                          (click)="exportComments(r)"
                        >Export comments</button>
                      </span>
                    </td>
                    <td class="px-4 py-3 align-middle text-(length:--fs-13) text-(--text-3) max-xl:hidden">{{ r.resultType.label }}</td>
                    <td class="px-4 py-3 text-right align-middle text-(length:--fs-13) text-(--text) tabular-nums max-md:hidden">{{ r.comments }}</td>
                    <td class="px-4 py-3 text-right align-middle text-(length:--fs-13) whitespace-nowrap tabular-nums max-md:hidden">
                      <span class="font-semibold text-(--text)">{{ r.answered }}</span><span class="text-(--text-4)"> / {{ r.comments }}</span>
                    </td>
                    <td class="px-4 py-3 align-middle max-md:hidden">
                      <qa-badge [status]="statusTone(r.status)">{{ statusLabel(r.status) }}</qa-badge>
                    </td>
                    <td class="relative z-10 py-3 pr-5 pl-4 text-right align-middle max-md:hidden">
                      <button
                        hlmBtn
                        qaBtn
                        tone="link"
                        size="sm"
                        flush="end"
                        type="button"
                        [loading]="exporting() === r.resultCode"
                        [disabled]="r.comments === 0 || (exporting() !== null && exporting() !== r.resultCode)"
                        [attr.aria-label]="'Export comments of result ' + r.resultCode"
                        (click)="exportComments(r)"
                      >Export comments</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </main>
  `,
})
export class SpResultsPage {
  protected readonly ctx = inject(SpContext);
  private readonly api = inject(SpApi);
  private readonly csv = inject(SpCsvDownload);
  private readonly xlsx = inject(SpXlsxDownload);

  protected readonly headers = ['Code', 'Title', 'Type', 'Assessor comments', 'Answered by SP', 'QA status', 'Actions'];
  protected readonly stepStateLabel = STEP_STATE_LABEL;
  protected readonly statusLabel = statusLabel;
  protected readonly statusTone = statusTone;
  protected readonly stepTone = stepTone;
  protected readonly stepWindow = stepWindow;

  protected readonly timelines = rxResource({
    params: () => {
      const programId = this.ctx.programId();
      return programId === null ? undefined : { programParam: this.ctx.programParam(), programId };
    },
    stream: ({ params }) => this.api.timelines(params.programParam),
  });

  protected readonly timelineOptions = computed<readonly QaSelectOption[]>(() =>
    this.timelines.hasValue()
      ? this.timelines.value().timelines.map((t) => ({ value: String(t.id), label: t.name, tag: t.kind === 'official' ? 'Official' : undefined }))
      : [],
  );

  /** The chosen timeline while it is in the list, else the server's default. */
  protected readonly activeTimelineId = computed<number | null>(() => {
    if (!this.timelines.hasValue()) return null;
    const { timelines, defaultTimelineId } = this.timelines.value();
    const chosen = this.ctx.timelineId();
    if (chosen !== null && timelines.some((t) => t.id === chosen)) return chosen;
    return defaultTimelineId ?? timelines[0]?.id ?? null;
  });

  protected readonly timelineValue = computed(() => {
    const id = this.activeTimelineId();
    return id === null ? null : String(id);
  });

  /**
   * QA-24 picks to send: only those of a filter the server offers (`ctx.serverFilters`); a server without it would
   * refuse the param. Compared by value, so learning what a server offers reloads nothing when nothing is picked.
   */
  private readonly extraQuery = computed<ExtraQuery>(
    () => {
      const picks = this.ctx.extraFilters();
      const offered = this.ctx.serverFilters();
      const query: Partial<Record<keyof ExtraQuery, readonly string[]>> = {};
      for (const { key } of EXTRA_FILTERS) {
        const values = picks[key] ?? [];
        if (values.length && offered.includes(key)) query[SP_EXTRA_FILTER_PARAM[key]] = values;
      }
      return query;
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );

  /** A filter is on (one that goes to the server). */
  protected readonly filtersOn = computed(
    () => this.ctx.statuses().length > 0 || this.ctx.resultTypes().length > 0 || Object.keys(this.extraQuery()).length > 0,
  );

  protected readonly results = rxResource({
    params: () => {
      const timelineId = this.activeTimelineId();
      if (timelineId === null || this.ctx.programId() === null) return undefined;
      return { timelineId, programId: this.ctx.programParam(), status: this.ctx.statuses(), resultTypeKey: this.ctx.resultTypes(), extra: this.extraQuery() };
    },
    stream: ({ params }) =>
      this.api.results(params.timelineId, { programId: params.programId, status: params.status, resultTypeKey: params.resultTypeKey, ...params.extra }),
  });

  /** Every result of the timeline, from the list itself while no filter is on (so turning a filter on asks nothing more). */
  private readonly listAll = linkedSignal<TimelineRows | null, TimelineRows | null>({
    source: () =>
      !this.filtersOn() && this.results.hasValue()
        ? { programId: this.ctx.programId(), timelineId: this.activeTimelineId(), rows: this.results.value().rows }
        : null,
    computation: (next, previous) => next ?? previous?.value ?? null,
  });

  /** The rows belong to the program and the timeline on screen. */
  private isOnScreen(all: TimelineRows | null): all is TimelineRows {
    return all !== null && all.programId === this.ctx.programId() && all.timelineId === this.activeTimelineId();
  }

  /**
   * QA-23: every result of the timeline for the overview, asked on its own only when a filter is on and the list
   * has not shown them yet (the page opened with a kept filter, or another timeline was picked with one on).
   */
  protected readonly overview = rxResource({
    params: () => {
      if (!this.filtersOn()) return undefined;
      const timelineId = this.activeTimelineId();
      if (timelineId === null || this.ctx.programId() === null || this.isOnScreen(this.listAll())) return undefined;
      return { timelineId, programId: this.ctx.programParam() };
    },
    stream: ({ params }) => this.api.results(params.timelineId, { programId: params.programId }),
  });

  /** The overview's rows: the last whole list of the timeline on screen, kept while another answer loads. */
  private readonly lastAll = linkedSignal<TimelineRows | null, TimelineRows | null>({
    source: () => {
      const known = this.listAll();
      if (this.isOnScreen(known)) return known;
      return this.overview.hasValue()
        ? { programId: this.ctx.programId(), timelineId: this.activeTimelineId(), rows: this.overview.value().rows }
        : null;
    },
    computation: (next, previous) => next ?? previous?.value ?? null,
  });

  protected readonly summaryRows = computed<readonly SpResultRow[] | null>(() => {
    const all = this.lastAll();
    return this.isOnScreen(all) ? all.rows : null;
  });

  protected readonly overviewError = computed(() => {
    const e = this.overview.error();
    return e ? toApiError(e).message : null;
  });

  /**
   * The last answer and the timeline it belongs to, kept while a new filter loads so the toolbar does
   * not jump. The timeline is read with the value: a value only lands for the timeline being asked.
   */
  private readonly lastResults = linkedSignal<LoadedResults | null, LoadedResults | null>({
    source: () => (this.results.hasValue() ? { timelineId: this.activeTimelineId(), data: this.results.value() } : null),
    computation: (next, previous) => next ?? previous?.value ?? null,
  });

  /** The last answer of the timeline on screen; null while another timeline's answer is all we have. */
  protected readonly current = computed<SpResults | null>(() => {
    const last = this.lastResults();
    return last && last.timelineId === this.activeTimelineId() ? last.data : null;
  });

  /** A timeline (first or newly picked) is loading: its step and filters are not known yet. */
  protected readonly timelineLoading = computed(() => this.current() === null && this.results.isLoading());

  protected readonly rows = computed<readonly SpResultRow[]>(() => (this.results.hasValue() ? this.results.value().rows : []));

  protected readonly step = computed(() => {
    const fromResults = this.current()?.step;
    if (fromResults !== undefined && fromResults !== null) return fromResults;
    const id = this.activeTimelineId();
    return this.timelines.hasValue() ? (this.timelines.value().timelines.find((t) => t.id === id)?.step ?? null) : null;
  });

  /** In the ring's order (Quality Assessed, Returned, …, Pending, Auto-validated), not the server's (UX sweep 15-Dec). */
  protected readonly statusOptions = computed<readonly QaMultiSelectOption[]>(() =>
    inStatusOrder(this.current()?.options.statuses ?? [], (o) => o.key).map((o) => ({ value: o.key, label: o.label })),
  );
  /** The QA status keys the status filter offers: the overview can pick only these. */
  protected readonly statusKeys = computed(() => this.statusOptions().map((o) => o.value));
  protected readonly typeOptions = computed<readonly QaMultiSelectOption[]>(() =>
    (this.current()?.options.resultTypes ?? []).map((o) => ({ value: o.key, label: o.label })),
  );

  /** QA-24 filters the answer on screen offers, with options to pick (an empty list has nothing to filter by). */
  protected readonly extraFilters = computed(() => {
    const options = this.current()?.options;
    if (!options) return [];
    return EXTRA_FILTERS.flatMap((f) => {
      const list = options[f.key];
      return Array.isArray(list) && list.length
        ? [{ ...f, options: list.map((o): QaMultiSelectOption => ({ value: o.key, label: o.label })) }]
        : [];
    });
  });

  protected readonly linkParams = computed(() => {
    const programId = this.ctx.programParam();
    return programId === null ? {} : { programId };
  });

  protected readonly timelinesError = computed(() => {
    const e = this.timelines.error();
    return e ? toApiError(e).message : null;
  });
  protected readonly resultsError = computed(() => {
    const e = this.results.error();
    return e ? toApiError(e).message : null;
  });

  constructor() {
    // The answer on screen tells the context which QA-24 filters this server offers. Learnt once the answer is shown,
    // so a server that stops offering one hides it first, then the page asks again without its pick.
    effect(() => {
      const answer = this.current();
      if (!answer) return;
      this.ctx.learnFilters(answer.options);
      this.ctx.pruneExtraPicks(answer.options);
    });
  }

  protected readonly exporting = signal<number | null>(null);
  protected readonly exportError = signal<string | null>(null);
  protected readonly exportNotice = signal('');
  protected readonly exportingAll = signal(false);
  protected readonly exportAllError = signal<string | null>(null);

  protected onTimeline(value: string | null): void {
    if (!value) return;
    this.ctx.timelineId.set(Number(value));
  }

  protected clearFilters(): void {
    this.ctx.statuses.set([]);
    this.ctx.resultTypes.set([]);
    this.ctx.extraFilters.set({});
  }

  /** A status picked in the overview: the table shows only its results; picked again, it lets it go. */
  protected pickStatus(slice: string): void {
    this.ctx.statuses.set(toggleSlice(slice, this.statusKeys(), this.ctx.statuses()));
  }

  protected setExtra(key: SpExtraFilter, values: readonly string[]): void {
    this.ctx.extraFilters.update((picks) => ({ ...picks, [key]: values }));
  }

  protected async exportComments(row: SpResultRow): Promise<void> {
    const timelineId = this.activeTimelineId();
    if (timelineId === null || this.exporting() !== null) return;
    this.exporting.set(row.resultCode);
    this.exportError.set(null);
    this.exportNotice.set('');
    try {
      await this.csv.download(timelineId, row.resultCode, this.ctx.programParam());
      this.exportNotice.set(`Comments of result ${row.resultCode} exported.`);
    } catch (error) {
      this.exportError.set(`We could not export the comments of result ${row.resultCode}. ${toApiError(error).message}`);
    } finally {
      this.exporting.set(null);
    }
  }

  /** QA-24: one file with every comment of the timeline, for the results the list shows (same filters, same program). */
  protected async exportAll(): Promise<void> {
    const timelineId = this.activeTimelineId();
    if (timelineId === null || this.exportingAll()) return;
    this.exportingAll.set(true);
    this.exportAllError.set(null);
    this.exportNotice.set('');
    try {
      await this.xlsx.download(timelineId, {
        programId: this.ctx.programParam(),
        status: this.ctx.statuses(),
        resultTypeKey: this.ctx.resultTypes(),
        ...this.extraQuery(),
      });
      this.exportNotice.set('Comments exported.');
    } catch (error) {
      // H4: a back without the route answers 404 without the SP envelope (staging today); retrying never fixes that.
      // Any other cause (server error, network cut after the file started, an SP 404 for the timeline) is worth a retry.
      const missing = toApiError(error);
      this.exportAllError.set(
        missing.status === 404 && missing.code !== SP_ERROR.NOT_FOUND ? 'Export is not available yet' : 'Download failed, try again',
      );
    } finally {
      this.exportingAll.set(false);
    }
  }
}
