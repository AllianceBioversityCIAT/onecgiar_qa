import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, afterRenderEffect, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, PRIMARY_OUTLET, ParamMap, Router, convertToParamMap, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { HlmInput } from '@spartan/input';
import { AccessControl } from '../../../core/access/access-control';
import { QA_STATUSES, QaStatus, WorklistLeadPending, WorklistOrigin } from '../../../core/api/assessment.models';
import { reviewerLabel } from '../../../core/api/acting-role';
import { SortState, TableSort } from '../../../core/list/table-sort';
import { QaButtonImports, QaDialogImports, QaMultiSelect, QaScopeCardImports, QaSelectImports, QaStateCard, QaSwitch } from '../../../ui';
import { ResultsSkeleton } from './results-skeleton';
import { ResultsFiltersMemory, ResultsListPlace } from './results-filters-memory';
import { ResultsFilters, ResultsSort, ResultsStore } from './results-store';
import { ResultRowVm, ResultsTable, SortDir, SortKey } from './results-table';
import { LeadDecisionCard, LeadDecisionCardInput, LeadDecisionFilter } from './lead-decision-card';
import { RoundTwoLeadSummaryCard, roundTwoLeadSummary } from './round-two-lead-summary';
import { ORIGIN_TEXT, STATUS_LABELS, earlyOpenText, leadUnsentText, readOnlyText, roundTwoWaitingText, timelineOptions, toRowVm } from './results.mapper';

/** The round-2 statuses the counter line names, in workflow order. */
const ROUND_TWO_COUNTED: readonly QaStatus[] = ['pending_tpb_review', 'pending_ppu', 'unresolved'];

/** Fewer rows than this on screen while the list refreshes: the table skeleton shows instead (client/CLAUDE.md § Loading states). */
const TABLE_SKELETON_BELOW = 10;

/** Milliseconds the search box waits after the last key before asking the server. */
const SEARCH_DEBOUNCE_MS = 300;

type FilterKey = 'status' | 'program' | 'type' | 'origin' | 'leadPending' | 'assessor' | 'kpType' | 'melia' | 'unsent';

const FILTER_LABELS: Readonly<Record<FilterKey, string>> = {
  status: 'Status',
  program: 'Science program',
  type: 'Result type',
  origin: 'Origin',
  leadPending: 'Needs your decision',
  assessor: 'Assessor',
  kpType: 'KP type',
  melia: 'MELIA',
  unsent: 'Escalated',
};

const ORIGINS: readonly WorklistOrigin[] = ['new', 'updated'];

const LEAD_PENDING: readonly WorklistLeadPending[] = ['disagreed', 'accepted_unchanged', 'none'];

/** The "Needs your decision" filter (LWC-R-3): the words of the options; T-6 draws the menu. */
export const LEAD_PENDING_OPTIONS: readonly { readonly value: WorklistLeadPending; readonly label: string }[] = [
  { value: 'disagreed', label: 'Program disagreed' },
  { value: 'accepted_unchanged', label: 'Accepted, value unchanged' },
  { value: 'none', label: 'Nothing left to decide' },
];

/** The Origin filter (MG, 14-Dec): its options say what each one means. */
const ORIGIN_OPTIONS = ORIGINS.map((key) => ({ value: key, label: ORIGIN_TEXT[key].label, note: ORIGIN_TEXT[key].hint }));

/** Values the API takes per list filter (contract § 3.2). */
const MAX_LIST_VALUES = 50;

/** Comma-separated list from a query param (?status=pending,quality_assessed): each value once, at most 50. */
function listParam(value: string | null): readonly string[] {
  const values = (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  return [...new Set(values)].slice(0, MAX_LIST_VALUES);
}

const isStatus = (v: string): v is QaStatus => (QA_STATUSES as readonly string[]).includes(v);
const isOrigin = (v: string): v is WorklistOrigin => (ORIGINS as readonly string[]).includes(v);
const isLeadPending = (v: string): v is WorklistLeadPending => (LEAD_PENDING as readonly string[]).includes(v);
const positiveInt = (v: string): number | null => (/^[1-9]\d{0,9}$/.test(v) ? Number(v) : null);

/**
 * The filters a /results URL carries: `timeline` (id), `status` (the 8 keys), `program` (CLARISA ids),
 * `type` (result type keys), `origin` (new, updated), `q`. Values that cannot be valid are dropped. The old `?stage=` of the
 * Overview and Notifications links is not a status of the new vocabulary, so it is dropped and the list
 * opens unfiltered (DD-13). `origin` is kept even before the server knows it; the store sends it only once it does.
 */
export function readFilters(params: ParamMap): ResultsFilters {
  return {
    timelineId: positiveInt(params.get('timeline') ?? ''),
    statuses: listParam(params.get('status')).filter(isStatus),
    programIds: listParam(params.get('program'))
      .map(positiveInt)
      .filter((n): n is number => n !== null),
    typeKeys: listParam(params.get('type')).filter((k) => k.length <= 255),
    origins: listParam(params.get('origin')).filter(isOrigin),
    leadPending: listParam(params.get('leadPending')).filter(isLeadPending),
    assessorIds: listParam(params.get('assessedBy'))
      .map(positiveInt)
      .filter((n): n is number => n !== null),
    kpTypeKeys: listParam(params.get('kpType')).filter((k) => k.length <= 64),
    melia: params.get('melia') === 'true',
    unsent: params.get('unsent') === 'true',
    q: (params.get('q') ?? '').slice(0, 200),
  };
}

/** Columns the list can be sorted by (`?sort=<key>:<asc|desc>`). */
const SORT_KEYS: readonly SortKey[] = ['code', 'title', 'resultType', 'comments', 'answered', 'status', 'leadPending'];

type ListSort = SortState<SortKey>;

/** A sort the table offers, or `null` (the default order). Anything else (old link, hand-edited URL) is dropped. */
function asListSort(sort: ResultsSort | null | undefined): ListSort | null {
  if (!sort || !(SORT_KEYS as readonly string[]).includes(sort.key)) return null;
  return { key: sort.key as SortKey, dir: sort.dir === 'desc' ? 'desc' : 'asc' };
}

/** The order a /results URL carries: `?sort=title:desc`. Unknown keys or directions = the default order. */
export function readSort(params: ParamMap): ListSort | null {
  const [key = '', dir = ''] = (params.get('sort') ?? '').split(':');
  if (dir !== 'asc' && dir !== 'desc') return null;
  return asListSort({ key: key as SortKey, dir });
}

const sortParam = (sort: ListSort | null): string | null => (sort ? `${sort.key}:${sort.dir}` : null);

/** Identity of a URL for the navigation checks below: its filters and its order. */
const urlKey = (f: ResultsFilters, sort: ListSort | null): string => `${JSON.stringify(f)}|${sortParam(sort) ?? ''}`;

/** Identity of a list for its remembered place: filters and order, without the timeline (compared apart). */
function listKey(f: Omit<ResultsFilters, 'timelineId'>, sort: ListSort | null): string {
  return JSON.stringify([f.statuses, f.programIds.map(Number), f.typeKeys, f.origins, f.leadPending, f.assessorIds, f.kpTypeKeys, f.melia, f.unsent, f.q.trim(), sortParam(sort)]);
}

/**
 * "Results in QA" on the worklist API (T-18): the caller's results of one timeline, filtered, searched
 * and sorted on the server, with "Load more" (the API pages by cursor and gives no filtered total).
 * Without a Status filter the server lists Auto-validated results with the rest (F-010).
 */
@Component({
  selector: 'qa-results-view',
  templateUrl: './results-view.html',
  imports: [NgTemplateOutlet, QaButtonImports, HlmInput, RouterLink, QaMultiSelect, QaScopeCardImports, QaSelectImports, QaStateCard, QaSwitch, QaDialogImports, ResultsTable, ResultsSkeleton, RoundTwoLeadSummaryCard, LeadDecisionCard],
  providers: [ResultsStore],
})
export class ResultsView {
  private readonly router = inject(Router);
  private readonly memory = inject(ResultsFiltersMemory);
  /** FR-9: "Release as is" is the Admin's only. */
  private readonly access = inject(AccessControl);
  protected readonly canRelease = this.access.isAdmin;
  protected readonly store = inject(ResultsStore);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  // Deep links (the Overview, a notification): ?timeline=29&status=pending&program=…&type=…&q=…
  // The filters are read from the URL on load and again on every navigation to /results (a notification
  // opened while this view is on screen reuses it); changing a filter by hand writes it back (replaceUrl), so Back and shared links restore the list.

  protected readonly statuses = signal<readonly string[]>([]);
  protected readonly programs = signal<readonly string[]>([]);
  protected readonly types = signal<readonly string[]>([]);
  protected readonly origins = signal<readonly string[]>([]);
  protected readonly leadPending = signal<readonly string[]>([]);
  protected readonly assessors = signal<readonly string[]>([]);
  protected readonly kpTypes = signal<readonly string[]>([]);
  protected readonly melia = signal(false);
  /** changes/lead-unsent-escalation-warning: only the results escalated by the Lead and not sent to the TPB. */
  protected readonly unsent = signal(false);
  protected readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly sort = new TableSort<SortKey>();
  protected readonly sortKey = this.sort.key;
  protected readonly sortDir = this.sort.dir;

  /**
   * The filters the view was created with. The navigation that created it ends right after, with the
   * same URL: that first event is skipped once, so the page does not load twice.
   */
  private created: string | null;
  /** The URL filters this view wrote itself: its NavigationEnd is not a new request. */
  private written: string | null = null;

  /** Last `scrollTop` of the shell's scrolling `<main>` (read on scroll; saved when the view goes away). */
  private scrollTop = 0;
  /** Scroll position to give back once the restored rows are on screen (UX-02). */
  private readonly pendingScroll = signal<number | null>(null);

  constructor() {
    const params = inject(ActivatedRoute).snapshot.queryParamMap;
    // A bare /results (the review page's "Back to results", the menu) reopens the list as it was left.
    const remembered = params.keys.length === 0 ? this.memory.last : null;
    const initial = remembered ?? readFilters(params);
    const initialSort = remembered ? asListSort(this.memory.sort) : readSort(params);
    // The creating URL, bare or not.
    this.created = remembered ? urlKey(readFilters(params), readSort(params)) : urlKey(initial, initialSort);
    // Rows and scroll come back only to the same list (same filters, order and timeline); used once.
    const place = this.memory.place;
    this.memory.place = null;
    const samePlace =
      !!place &&
      place.key === listKey(initial, initialSort) &&
      (initial.timelineId === null || initial.timelineId === place.timelineId);
    this.apply(initial, initialSort, samePlace ? place : null);
    if (remembered) this.writeUrl(remembered, initialSort);
    // Re-seed from the event's own URL: the router reuses this view for a new ?query, and a same-URL
    // reload leaves `snapshot` untouched, so neither would reach the menus otherwise.
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        const url = this.router.parseUrl(event.urlAfterRedirects);
        const segments = url.root.children[PRIMARY_OUTLET]?.segments ?? [];
        if (segments.length !== 1 || segments[0].path !== 'results') return;
        const next = readFilters(url.queryParamMap);
        const nextSort = readSort(url.queryParamMap);
        const key = urlKey(next, nextSort);
        const first = this.created;
        this.created = null;
        if (first === key) return;
        const own = this.written;
        this.written = null;
        if (own === key) return;
        this.apply(next, nextSort);
      });

    // The page scrolls inside the shell's <main>, not the window.
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const scroller = this.scroller();
      if (!scroller) return;
      const onScroll = () => (this.scrollTop = scroller.scrollTop);
      scroller.addEventListener('scroll', onScroll, { passive: true });
      destroyRef.onDestroy(() => scroller.removeEventListener('scroll', onScroll));
    });
    // Back to the remembered height only after the rows are painted (earlier, there is nothing to scroll to).
    afterRenderEffect(() => {
      const top = this.pendingScroll();
      if (top === null || !this.rows().length) return;
      const scroller = this.scroller();
      if (scroller) scroller.scrollTop = top;
      this.scrollTop = top;
      this.pendingScroll.set(null);
    });
    destroyRef.onDestroy(() => {
      clearTimeout(this.searchTimer);
      this.rememberPlace();
    });
  }

  private scroller(): HTMLElement | null {
    return this.host.closest('main');
  }

  /** Leaving the list (opening a result): keep which list it was, how many rows it had and how far down it was. */
  private rememberPlace(): void {
    const id = this.store.timelineId();
    const rows = this.store.rows().length;
    if (this.store.state() !== 'ready' || id === null || !rows) return;
    this.memory.place = { key: listKey(this.current(), this.currentSort()), timelineId: id, rows, scrollTop: this.scrollTop };
  }

  private currentSort(): ListSort | null {
    const key = this.sort.key();
    return key ? { key, dir: this.sort.dir() } : null;
  }

  // ---------- Timeline ----------
  protected readonly timelineOptions = computed(() => timelineOptions(this.store.timelines()));
  protected readonly timelineValue = computed(() => {
    const id = this.store.timelineId();
    return id === null ? null : String(id);
  });

  /** Under the timeline in the context card: "Main batch · <step note>" (display only). */
  protected readonly timelineMeta = computed(() => {
    const option = this.timelineOptions().find((o) => o.value === this.timelineValue());
    if (!option) return null;
    const kind = option.group === 'Main batch' ? 'Main batch' : 'Complementary batch';
    return [kind, option.description].filter(Boolean).join(' · ');
  });

  /**
   * Round 2 (front contract § 9.2): how many results wait for the TPB, the PPU or ended Unresolved, from the server's
   * unfiltered `counters.byStatus`; a status at 0 says nothing. Empty on an older server (no `byStatus`).
   */
  protected readonly roundTwoCounts = computed(() => {
    const byStatus = this.store.counters().byStatus;
    if (!byStatus) return [];
    return ROUND_TWO_COUNTED.filter((s) => (byStatus[s] ?? 0) > 0).map((s) => ({
      key: s,
      count: byStatus[s],
      label: STATUS_LABELS[s].charAt(0).toLowerCase() + STATUS_LABELS[s].slice(1),
    }));
  });

  /**
   * QA-03: the Lead's round-2 review (Approved in round 2 / Escalated / Not yet assessed) from the server's unfiltered
   * `counters.roundTwoLead`. `null` (no card) on an older server or with no round-2 result counted.
   */
  protected readonly roundTwoLead = computed(() => roundTwoLeadSummary(this.store.counters().roundTwoLead));

  /**
   * LWC-I-3: the viewer sees the Lead's decision card, column and filter. A Lead on this timeline or an Admin, AND the
   * server sent `counters.leadComments` (older server: absent, nothing shows), AND the Lead has comments in round 2 or
   * the ring counted round-2 rows. Everyone else gets no card and no column, whatever the server sent (DD-9).
   */
  protected readonly showLeadDecisions = computed(() => {
    if (!(this.store.timeline()?.roles.includes('LEAD_ASSESSOR') || this.isAdmin())) return false;
    const lead = this.store.counters().leadComments;
    return !!lead && (lead.total > 0 || this.roundTwoLead() !== null);
  });

  /**
   * LWC-R-5: what the Lead's decision card draws, from the server's unfiltered `counters.leadComments` (so a filter never
   * changes it). `null` = no card: the viewer does not qualify, an older server, or no round 2 in scope.
   */
  protected readonly leadCard = computed<LeadDecisionCardInput | null>(() => (this.showLeadDecisions() ? (this.store.counters().leadComments ?? null) : null));

  /** Big number at the right of the context card, once the timeline answered. */
  protected readonly totalText = computed(() => (this.store.state() === 'ready' ? this.store.counters().total.toLocaleString('en-US') : null));

  protected onTimeline(value: string | null): void {
    const id = value ? Number(value) : null;
    if (!id || id === this.store.timelineId()) return;
    // A search still waiting for its pause travels with the switch (its timer would refresh the old timeline).
    clearTimeout(this.searchTimer);
    void this.store.selectTimeline(id, this.current()).then(() => {
      this.dropUnoffered();
      this.dropUnofferedAssessors();
      this.dropUnofferedKp();
      this.syncUrl();
    });
  }

  /** "Try again": the full load, then whatever the server refused (or does not offer) leaves the menus and the URL, as after any other load. */
  protected retry(): void {
    void this.store.load().then(() => {
      // The load itself already asked without what the server refused: no second request, only the menus and the URL.
      this.dropUnofferedAssessors(false);
      this.dropUnofferedKp(false);
      this.syncUrl();
    });
  }

  /** After a timeline switch: a program or a result type the new timeline does not offer leaves the menus and the query. */
  private dropUnoffered(): void {
    if (this.store.state() !== 'ready') return;
    const programs = this.programs().filter((v) => this.programOptions().some((o) => o.value === v));
    const types = this.types().filter((v) => this.typeOptions().some((o) => o.value === v));
    if (programs.length === this.programs().length && types.length === this.types().length) return;
    this.programs.set(programs);
    this.types.set(types);
    this.refetch();
  }

  /**
   * F-095: an assessor the server does not offer (a link from before, another timeline, an older server without the
   * filter) leaves the menu, the URL and the query, once the options are known.
   */
  private dropUnofferedAssessors(refetch = true): void {
    if (this.store.state() !== 'ready' || !this.assessors().length) return;
    const offered = this.store.assessorsRefused() ? [] : this.assessors().filter((v) => this.assessorOptions().some((o) => o.value === v));
    if (offered.length === this.assessors().length) return;
    this.assessors.set(offered);
    if (refetch) this.refetch();
  }

  /** The KP filters stay only if the server offers them: a type it does not list (a link, another timeline), or any KP filter on an older server, leaves the menus, the URL and the query. */
  private dropUnofferedKp(refetch = true): void {
    if (this.store.state() !== 'ready' || !(this.kpTypes().length || this.melia())) return;
    const types = this.kpTypes().filter((v) => this.kpTypeOptions().some((o) => o.value === v));
    const melia = this.melia() && this.store.kpSupported();
    if (types.length === this.kpTypes().length && melia === this.melia()) return;
    this.kpTypes.set(types);
    this.melia.set(melia);
    if (refetch) this.refetch();
  }

  // ---------- Menus (options from the server, limited to the caller's scope) ----------
  protected readonly statusOptions = computed(() => {
    const fromServer = this.store.options().statuses;
    const list = fromServer.length ? fromServer : QA_STATUSES.filter((key) => key !== 'not_finished').map((key) => ({ key, label: STATUS_LABELS[key] }));
    // R1-10: programs can no longer ask for a clarification (14 Dec): the option stays only while picked (a link from Overview).
    const picked = this.statuses();
    return list
      .filter((s) => s.key !== 'clarification_requested' || picked.includes(s.key))
      .map((s) => ({ value: s.key, label: s.label }));
  });
  protected readonly programOptions = computed(() =>
    this.store.options().programs.map((p) => ({ value: String(p.id), label: `${p.code} ${p.name}` })),
  );
  /** F-095: the assessors the server offers; none (an older server, or nobody has assessed) = no filter. */
  protected readonly assessorOptions = computed(() =>
    (this.store.assessorsRefused() ? [] : this.store.options().assessors ?? []).map((p) => ({ value: String(p.id), label: reviewerLabel(p) })),
  );
  /** The Knowledge Product types the server offers; none (an older server, or no typed KP in scope) = no filter. */
  protected readonly kpTypeOptions = computed(() =>
    this.store.kpSupported() ? (this.store.options().kpTypes ?? []).map((t) => ({ value: t.key, label: t.label })) : [],
  );
  protected readonly typeOptions = computed(() =>
    this.store.options().resultTypes.map((t) => ({ value: t.key, label: t.label })),
  );

  protected setStatuses(value: readonly string[]): void {
    this.statuses.set(value);
    this.refetch();
  }

  protected setPrograms(value: readonly string[]): void {
    this.programs.set(value);
    this.refetch();
  }

  protected setAssessors(value: readonly string[]): void {
    this.assessors.set(value);
    this.refetch();
  }

  protected setKpTypes(value: readonly string[]): void {
    this.kpTypes.set(value);
    this.refetch();
  }

  protected setMelia(on: boolean): void {
    this.melia.set(on);
    this.refetch();
  }

  protected setTypes(value: readonly string[]): void {
    this.types.set(value);
    this.refetch();
  }

  protected readonly originOptions = ORIGIN_OPTIONS;
  /** An Origin filter counts only once the server knows it (it is not sent before). */
  private readonly activeOrigins = computed(() => (this.store.originSupported() ? this.origins() : []));

  protected readonly leadPendingOptions = LEAD_PENDING_OPTIONS;

  protected setLeadPending(value: readonly string[]): void {
    this.leadPending.set(value);
    this.refetch();
  }

  /** A link of the decision card: the filter becomes that value only (LWC-R-5). */
  protected showLeadComments(value: LeadDecisionFilter): void {
    this.setLeadPending([value]);
  }

  protected setOrigins(value: readonly string[]): void {
    this.origins.set(value);
    this.refetch();
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.refetch(), SEARCH_DEBOUNCE_MS);
  }

  // ---------- Table ----------
  protected readonly rows = computed(() => {
    const writable = this.store.writable();
    // The grant is global; the server also needs a Lead assignment on the timeline (scope.ts): only then is a row led.
    const assignments = this.store.timeline()?.roles.includes('LEAD_ASSESSOR') ? this.access.assignments() : [];
    return this.store.rows().map((row) => toRowVm(row, writable, assignments));
  });
  protected readonly readOnly = computed(() => readOnlyText(this.store.readOnlyReason()));
  /** The Admin's line is a tip (where to look only), not a lock: an info icon instead of the padlock. */
  protected readonly readOnlyIsInfo = computed(() => this.store.readOnlyReason() === 'admin_read_only');
  /**
   * A refresh (search, menu, order) with fewer than 10 rows on screen: the rows that will be replaced, half-faded, read
   * as the answer (one old row at 60 %, UX sweep 15-Dec). The table's skeleton takes their place; a longer list stays,
   * and so does a new order or a release (same rows; the sort header keeps the focus).
   */
  protected readonly tableSkeleton = computed(() => this.store.refreshingQuery() && this.store.rows().length < TABLE_SKELETON_BELOW);
  /** The query matched nothing in a timeline that has results. */
  protected readonly noMatch = computed(() => !this.store.rows().length && !this.tableSkeleton());
  protected readonly noMatchHeading = computed(() => {
    const q = this.search().trim();
    return q ? `No results match "${q}"` : 'No results match your filters';
  });
  /** move-ahead-early (§ 4): results moved to the caller's step before it opens; shown instead of the read-only banner. */
  protected readonly earlyOpen = computed(() => earlyOpenText(this.store.timeline(), this.store.writable(), this.store.rows()));
  /** round-two-sync-guard (RSG-R-5): a Lead's step is open and Round 2 is empty; shown with or without a read-only banner. */
  protected readonly roundTwoWaiting = computed(() => roundTwoWaitingText(this.store.timeline()));
  /** changes/lead-unsent-escalation-warning: escalated by the Lead, Finish not clicked; for a Lead of this timeline or an Admin. */
  protected readonly leadUnsent = computed(() => leadUnsentText(this.store.timeline(), this.store.counters().roundTwoLead?.unsent, this.isAdmin()));

  /** The notice's button: the list shows those results only, or all again. */
  protected toggleUnsent(): void {
    this.unsent.update((on) => !on);
    this.refetch();
  }
  protected readonly isAdmin = computed(() => this.store.timelines().some((t) => t.roles.includes('ADMIN')));
  protected readonly hasFilters = computed(
    () => !!(this.statuses().length || this.programs().length || this.types().length || this.activeOrigins().length || this.leadPending().length || this.assessors().length || this.kpTypes().length || this.melia() || this.unsent() || this.search().trim()),
  );

  // ---------- Release as is (FR-10) ----------
  /** The row asked to be released: the dialog names it, and the call waits for its confirmation. */
  protected readonly releaseRow = signal<ResultRowVm | null>(null);
  protected readonly releaseOpen = signal(false);

  protected askRelease(row: ResultRowVm): void {
    this.releaseRow.set(row);
    this.releaseOpen.set(true);
  }

  /** The dialog stays open (its button spinning) until the call ends; after a release the focus goes to the row's link, not the page's top. */
  protected async confirmRelease(): Promise<void> {
    const row = this.releaseRow();
    if (!row || this.store.releasingId() !== null) return;
    const done = await this.store.releaseAsIs(row);
    this.releaseOpen.set(false);
    if (done) afterNextRender(() => this.focusRowLink(row.code), { injector: this.injector });
  }

  private focusRowLink(code: string): void {
    const links = this.host.querySelectorAll<HTMLAnchorElement>('tbody a');
    [...links].find((a) => a.textContent?.trim() === code)?.focus();
  }

  protected sortBy(key: SortKey): void {
    this.sort.toggle(key);
    this.memory.sortChosen = true;
    this.pushSort();
  }

  /** Card-mode "Sort by" picker: explicit field + direction, or back to the default order. */
  protected setSort(sort: { key: SortKey; dir: SortDir } | null): void {
    this.sort.set(sort);
    this.memory.sortChosen = true;
    this.pushSort();
  }

  /** The order travels like the filters: to the server, the URL (`?sort=`) and the memory (UX-02). */
  private pushSort(): void {
    void this.store.setSort(this.currentSort());
    this.syncUrl();
  }

  // ---------- Applied filters ----------
  protected readonly applied = computed(() => {
    const labelOf = (options: readonly { value: string; label: string }[], values: readonly string[]) =>
      values.map((v) => options.find((o) => o.value === v)?.label ?? v);
    const values: Record<FilterKey, readonly string[]> = {
      status: labelOf(this.statusOptions(), this.statuses()),
      program: labelOf(this.programOptions(), this.programs()),
      type: labelOf(this.typeOptions(), this.types()),
      origin: labelOf(this.originOptions, this.activeOrigins()),
      leadPending: labelOf(this.leadPendingOptions, this.leadPending()),
      assessor: this.store.assessorsRefused() ? [] : labelOf(this.assessorOptions(), this.assessors()),
      kpType: this.store.kpSupported() ? labelOf(this.kpTypeOptions(), this.kpTypes()) : [],
      melia: this.melia() && this.store.kpSupported() ? ['Only MELIA'] : [],
      unsent: this.unsent() ? ['Not sent to TPB'] : [],
    };
    return (Object.keys(FILTER_LABELS) as FilterKey[])
      .filter((k) => values[k].length > 0)
      .map((k) => ({ key: k, label: FILTER_LABELS[k], values: values[k].join(', ') }));
  });

  protected clearFilter(key: FilterKey): void {
    if (key === 'status') this.statuses.set([]);
    else if (key === 'program') this.programs.set([]);
    else if (key === 'origin') this.origins.set([]);
    else if (key === 'leadPending') this.leadPending.set([]);
    else if (key === 'assessor') this.assessors.set([]);
    else if (key === 'kpType') this.kpTypes.set([]);
    else if (key === 'melia') this.melia.set(false);
    else if (key === 'unsent') this.unsent.set(false);
    else this.types.set([]);
    this.refetch();
  }

  /** Clears search and menus; the timeline stays. */
  protected clearAll(): void {
    clearTimeout(this.searchTimer);
    this.statuses.set([]);
    this.programs.set([]);
    this.types.set([]);
    this.origins.set([]);
    this.leadPending.set([]);
    this.assessors.set([]);
    this.kpTypes.set([]);
    this.melia.set(false);
    this.unsent.set(false);
    this.search.set('');
    this.refetch();
  }

  /**
   * The URL decides everything again: menus, search, order and timeline, then a fresh load. Coming back to
   * the same list (`place`) also reloads as many rows as it had and then scrolls back to where it was.
   */
  private apply(f: ResultsFilters, sort: ListSort | null, place: ResultsListPlace | null = null): void {
    clearTimeout(this.searchTimer);
    this.statuses.set(f.statuses);
    this.programs.set(f.programIds.map(String));
    this.types.set(f.typeKeys);
    this.origins.set(f.origins);
    this.leadPending.set(f.leadPending);
    this.assessors.set(f.assessorIds.map(String));
    this.kpTypes.set(f.kpTypeKeys);
    this.melia.set(f.melia);
    this.unsent.set(f.unsent);
    this.search.set(f.q);
    this.sort.set(sort);
    this.pendingScroll.set(null);
    this.memory.last = f;
    this.memory.sort = sort;
    const load = this.store.load(f, { sort, rows: place?.rows }).then(() => {
      this.dropUnofferedAssessors();
      this.dropUnofferedKp();
      if (!place && !sort) this.defaultLeadSort();
    });
    if (!place) return;
    void load.then(() => {
      // Only if it is still that list: a filter, search or sort changed meanwhile starts at the top.
      const same =
        this.store.state() === 'ready' &&
        this.store.timelineId() === place.timelineId &&
        listKey(this.current(), this.currentSort()) === place.key;
      if (same) this.pendingScroll.set(place.scrollTop);
    });
  }

  /**
   * LWC-R-4: a Lead (or Admin) with round-2 results and no order in the URL or the memory gets the most pending first. It
   * needs the first answer (the role and the counters come with it), so it is one more request; the viewer's own choice
   * made meanwhile is left alone. Nobody else's default order changes.
   */
  private defaultLeadSort(): void {
    if (this.store.state() !== 'ready' || this.sort.key() || this.memory.sortChosen || !this.showLeadDecisions()) return;
    this.sort.set({ key: 'leadPending', dir: 'desc' });
    this.pushSort();
  }

  private refetch(): void {
    clearTimeout(this.searchTimer);
    void this.store.setFilters(this.current());
    this.syncUrl();
  }

  /** The URL carries what the menus say now (the list's source of truth); no history entry per change. */
  private syncUrl(): void {
    const filters: ResultsFilters = { ...this.current(), timelineId: this.store.timelineId() };
    const sort = this.currentSort();
    this.memory.last = filters;
    this.memory.sort = sort;
    this.writeUrl(filters, sort);
  }

  private writeUrl(f: ResultsFilters, sort: ListSort | null): void {
    const queryParams = {
      timeline: f.timelineId,
      status: f.statuses.length ? f.statuses.join(',') : null,
      program: f.programIds.length ? f.programIds.join(',') : null,
      type: f.typeKeys.length ? f.typeKeys.join(',') : null,
      origin: f.origins.length ? f.origins.join(',') : null,
      leadPending: f.leadPending.length ? f.leadPending.join(',') : null,
      assessedBy: f.assessorIds.length ? f.assessorIds.join(',') : null,
      kpType: f.kpTypeKeys.length ? f.kpTypeKeys.join(',') : null,
      melia: f.melia ? 'true' : null,
      unsent: f.unsent ? 'true' : null,
      q: f.q.trim() ? f.q : null,
      sort: sortParam(sort),
    };
    this.written = urlKey(readFilters(this.paramsOf(f)), sort);
    void this.router.navigate(['/results'], { queryParams, replaceUrl: true });
  }

  private paramsOf(f: ResultsFilters): ParamMap {
    const p = new URLSearchParams();
    if (f.timelineId !== null) p.set('timeline', String(f.timelineId));
    if (f.statuses.length) p.set('status', f.statuses.join(','));
    if (f.programIds.length) p.set('program', f.programIds.join(','));
    if (f.typeKeys.length) p.set('type', f.typeKeys.join(','));
    if (f.origins.length) p.set('origin', f.origins.join(','));
    if (f.leadPending.length) p.set('leadPending', f.leadPending.join(','));
    if (f.assessorIds.length) p.set('assessedBy', f.assessorIds.join(','));
    if (f.kpTypeKeys.length) p.set('kpType', f.kpTypeKeys.join(','));
    if (f.melia) p.set('melia', 'true');
    if (f.unsent) p.set('unsent', 'true');
    if (f.q.trim()) p.set('q', f.q);
    return convertToParamMap(Object.fromEntries(p));
  }

  /** What the menus and the search box say now. */
  private current(): Omit<ResultsFilters, 'timelineId'> {
    return {
      statuses: this.statuses().filter(isStatus),
      programIds: this.programs().map(Number).filter((n) => Number.isInteger(n) && n > 0),
      typeKeys: this.types(),
      origins: this.origins().filter(isOrigin),
      leadPending: this.leadPending().filter(isLeadPending),
      assessorIds: this.assessors().map(Number).filter((n) => Number.isInteger(n) && n > 0),
      kpTypeKeys: this.kpTypes(),
      melia: this.melia(),
      unsent: this.unsent(),
      q: this.search(),
    };
  }
}

