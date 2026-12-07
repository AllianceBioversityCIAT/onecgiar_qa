import { Component, DestroyRef, computed, ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { QaStatus } from '../../../core/api/assessment.models';
import type { SortDir } from '../../../core/list/table-sort';
import { QaBadge, QaButtonImports, QaLoadingImports, QaSelectImports, QaSelectOption } from '../../../ui';

/** Sorted on the server (worklist `sort`); the API keys of the visible columns. */
export type SortKey = 'code' | 'title' | 'resultType' | 'comments' | 'answered' | 'status';
export type { SortDir };

export interface ResultRowVm {
  /** The row's own id (the membership): one result can be listed more than once. */
  readonly id: number;
  readonly code: string;
  /** F-036: the membership's round, carried by the row link (`?round=`); null on an older server (the latest opens). */
  readonly round: 1 | 2 | null;
  readonly title: string;
  /** Second line under the title: "SP02 · mchen" (the nickname once someone assessed it). */
  readonly meta: string;
  readonly type: string;
  /** Every comment on the result (any state). */
  readonly comments: number;
  /** Comments the Science Program answered (accepted, accepted with a comment, disagreed). */
  readonly answeredBySp: number;
  /** A round-2 re-entry whose fields changed since the previous round. */
  readonly updated: boolean;
  readonly status: QaStatus;
  readonly statusLabel: string;
  readonly statusClass: string;
  /** Marked for a second assessment (round 1). */
  readonly further: boolean;
  /** First assessment done, final end still to come. */
  readonly awaitingSecond: boolean;
}

interface Column {
  readonly key: SortKey;
  readonly label: string;
  /** Tooltip when the label is abbreviated. */
  readonly description?: string;
  /** Accessible name when the label is abbreviated: starts with the visible words (WCAG 2.5.3). */
  readonly ariaLabel?: string;
  readonly right: boolean;
  /** Secondary columns are merged into other cells below the wide layout. */
  readonly secondary: boolean;
}

const COLUMNS: readonly Column[] = [
  { key: 'code', label: 'Code', right: false, secondary: false },
  { key: 'title', label: 'Title', right: false, secondary: false },
  { key: 'resultType', label: 'Result type', right: false, secondary: true },
  { key: 'comments', label: 'Comments', right: true, secondary: false },
  {
    key: 'answered',
    label: 'Answered by SP',
    description: 'Comments answered by the Science Program',
    ariaLabel: 'Answered by SP: comments answered by the Science Program',
    right: true,
    secondary: true,
  },
  { key: 'status', label: 'Status', right: true, secondary: false },
];

/** Options of the card-mode "Sort by" picker: value = "key:dir", same state as the header sort. */
const SORT_OPTIONS: readonly QaSelectOption[] = [
  { value: '', label: 'Default order' },
  { value: 'code:asc', label: 'Code (ascending)' },
  { value: 'code:desc', label: 'Code (descending)' },
  { value: 'title:asc', label: 'Title (A–Z)' },
  { value: 'title:desc', label: 'Title (Z–A)' },
  { value: 'resultType:asc', label: 'Result type (A–Z)' },
  { value: 'resultType:desc', label: 'Result type (Z–A)' },
  { value: 'comments:desc', label: 'Comments (most first)' },
  { value: 'comments:asc', label: 'Comments (fewest first)' },
  { value: 'answered:desc', label: 'Answered by SP (most first)' },
  { value: 'answered:asc', label: 'Answered by SP (fewest first)' },
  { value: 'status:asc', label: 'Status (workflow order)' },
  { value: 'status:desc', label: 'Status (reverse order)' },
];

/*
 * Layout by the table's own width (container queries on the host):
 * - < 640px   stacked card rows: code · QA stage · ⋯ / title + meta / comments · answered by SP. No header row. Under
 *   17.5rem (large text on a phone) the QA stage drops to its own last line.
 * - 640–896   5 columns: Code | Title (meta · result type) | Comments (· answered by SP below) | QA stage | ⋯
 * - 896–1000  all 7 columns, compact widths.
 * - ≥ 1000px  all 7 columns with the mockup widths.
 * - ≥ 1100px  the QA stage column grows to 208px: "Awaiting 2nd assessment" and "Release with one assessment" fit on one
 *   line each. Narrower, they wrap inside the column (never over "Answered by SP").
 * The QA stage cell names the round above the pill ("Round 1" / Pending); Quality assessed has no round.
 */
const GRID =
  'grid-cols-[minmax(0,1fr)_auto_40px] gap-x-3 gap-y-1.5 ' +
  '@min-[640px]:grid-cols-[96px_minmax(0,1fr)_72px_150px_32px] @min-[640px]:gap-y-1 ' +
  '@min-[896px]:grid-cols-[96px_minmax(0,1fr)_150px_84px_104px_160px_32px] @min-[896px]:gap-y-0 ' +
  '@min-[1000px]:grid-cols-[96px_minmax(180px,1fr)_220px_84px_112px_160px_32px] ' +
  '@min-[1100px]:grid-cols-[96px_minmax(180px,1fr)_220px_84px_112px_208px_32px]';

const CELL = {
  code: 'col-start-1 row-start-1 @min-[640px]:row-span-2 @min-[896px]:row-span-1',
  title: 'col-span-3 row-start-2 @min-[640px]:col-span-1 @min-[640px]:col-start-2 @min-[640px]:row-start-1 @min-[640px]:row-span-2 @min-[896px]:row-span-1',
  type: 'hidden @min-[896px]:col-start-3 @min-[896px]:row-start-1 @min-[896px]:block',
  comments: 'col-span-3 col-start-1 row-start-3 flex-wrap justify-start @max-[17.5rem]:whitespace-normal @min-[640px]:col-span-1 @min-[640px]:col-start-3 @min-[640px]:row-start-1 @min-[640px]:row-span-2 @min-[640px]:flex-col @min-[640px]:items-end @min-[640px]:justify-center @min-[640px]:gap-0.5 @min-[896px]:col-start-4 @min-[896px]:row-span-1 @min-[896px]:flex-row @min-[896px]:items-center @min-[896px]:justify-end',
  answered: 'hidden justify-end @min-[896px]:col-start-5 @min-[896px]:row-start-1 @min-[896px]:flex',
  stage: 'min-w-0 max-w-full col-start-2 row-start-1 justify-self-end @max-[17.5rem]:col-span-3 @max-[17.5rem]:col-start-1 @max-[17.5rem]:row-start-4 @max-[17.5rem]:items-start @max-[17.5rem]:justify-self-start @min-[640px]:col-start-4 @min-[640px]:row-start-1 @min-[640px]:row-span-2 @min-[640px]:self-center @min-[896px]:col-start-6 @min-[896px]:row-span-1',
  menu: 'col-start-3 row-start-1 justify-self-end @min-[640px]:col-start-5 @min-[640px]:row-span-2 @min-[896px]:col-start-7 @min-[896px]:row-span-1',
} as const;

/** Results table: sticky sortable headers, rows that open the review page, and a ⋯ menu per row. */
@Component({
  selector: 'qa-results-table',
  imports: [RouterLink, QaBadge, QaButtonImports, QaLoadingImports, QaSelectImports],
  // No own overflow: the sticky header row sticks to the scrolling <main> of the shell.
  host: { class: '@container relative block rounded-xl border border-(--border) bg-(--surface)' },
  template: `
    <span #stickSentinel aria-hidden="true" class="pointer-events-none absolute top-0 left-0 h-px w-px"></span>
    <!-- Card mode only (no header row): sorting through a picker that shares the header sort state. -->
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-t-[11px] border-b border-(--border) bg-(--surface-3) px-4 py-2 @min-[640px]:hidden">
      <span class="flex-none text-(length:--fs-13) font-medium text-(--text-3)" aria-hidden="true">Sort by</span>
      <qa-select
        [value]="sortValue()"
        (valueChange)="onSortPick($event)"
        [options]="sortOptions"
        label="Sort by"
        appearance="field"
        class="min-w-0 flex-[1_1_10rem]"
      />
    </div>
    <table class="block w-full">
      <thead class="sticky top-0 z-20 hidden @min-[640px]:block">
        <tr
          class="grid h-10 items-center px-5 border-b border-(--border) bg-(--surface-3)"
          [class]="grid + (stuck() ? ' rounded-none shadow-[0_1px_0_var(--border)]' : ' rounded-t-[11px]')"
        >
          @for (col of columns; track col.key) {
            @let active = sortKey() === col.key;
            <th
              scope="col"
              class="min-w-0 p-0 font-normal"
              [class]="col.secondary ? 'hidden @min-[896px]:block' : ''"
              [attr.aria-sort]="active ? (sortDir() === 'asc' ? 'ascending' : 'descending') : null"
            >
              <button
                type="button"
                [attr.aria-label]="col.ariaLabel ?? null"
                [attr.title]="col.description ?? null"
                (click)="sort.emit(col.key)"
                class="flex h-10 w-full min-w-0 items-center gap-1 p-0 text-(length:--fs-12) font-medium whitespace-nowrap hover:text-(--text-2) outline-none focus-visible:shadow-(--focus-ring)"
                [class]="(col.right ? 'justify-end' : 'justify-start') + (active ? ' text-(--text-2)' : ' text-(--text-muted)')"
              >
                <span>{{ col.label }}</span>
                @if (active && sortDir() === 'asc') {
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                }
                @if (active && sortDir() === 'desc') {
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M19 12l-7 7-7-7" /></svg>
                }
              </button>
            </th>
          }
          <th scope="col" class="p-0"><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody class="block">
        @for (r of rows(); track r.id; let last = $last, i = $index) {
          <tr
            [qaReveal]="i % revealPage"
            class="relative grid items-center border-b border-(--surface-4) bg-(--surface) px-4 py-3 hover:bg-(--surface-2) @min-[640px]:min-h-[72px] @min-[640px]:px-5 @min-[640px]:py-2"
            [class]="grid + (last && !footer() ? ' rounded-b-[11px]' : '')"
          >
            <td class="flex items-center self-stretch" [class]="cell.code">
              <a
                [routerLink]="['/results', r.code]"
                [queryParams]="reviewParams().get(r.id)"
                class="font-(family-name:--qa-mono) tabular-nums text-(length:--fs-13) font-semibold whitespace-nowrap text-(--accent) outline-none after:absolute after:inset-0 focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-(--primary)"
                [class]="last && !footer() ? 'after:rounded-b-[11px]' : ''"
              >{{ r.code }}</a>
            </td>
            <td class="flex min-w-0 flex-col justify-center gap-0.5 self-stretch" [class]="cell.title">
              <span [title]="r.title" class="min-w-0 truncate text-(length:--fs-14) text-(--text) @max-[640px]:line-clamp-2 @max-[640px]:whitespace-normal">{{ r.title }}</span>
              <span [title]="r.meta + ' · ' + r.type" class="min-w-0 truncate text-(length:--fs-12) text-(--text-4) @max-[640px]:whitespace-normal">{{ r.meta }}<span class="@min-[896px]:hidden"> · {{ r.type }}</span></span>
            </td>
            <td class="min-w-0 truncate text-(length:--fs-13) text-(--text-3)" [class]="cell.type">{{ r.type }}</td>
            <td class="flex items-center gap-[5px] font-(family-name:--qa-mono) tabular-nums text-(length:--fs-13) whitespace-nowrap" [class]="cell.comments">
              @if (r.comments) {
                <span><span class="font-semibold text-(--text)">{{ r.comments }}</span><span class="font-sans text-(length:--fs-12) text-(--text-4) @min-[640px]:sr-only"> {{ r.comments === 1 ? 'comment' : 'comments' }}</span></span>
                <!-- Below 896px the "Answered by SP" column is merged here: in words on cards, "N by SP" under the count. -->
                <span class="font-sans text-(length:--fs-12) text-(--text-4) @min-[640px]:hidden">· {{ r.answeredBySp }} answered by SP</span>
                <span class="hidden font-sans text-(length:--fs-12) text-(--text-4) @min-[640px]:inline @min-[896px]:hidden">{{ r.answeredBySp }} <span class="sr-only">answered </span>by SP</span>
              } @else {
                <span class="text-(--text-muted) @max-[640px]:hidden">–</span>
                <span class="font-sans text-(length:--fs-12) text-(--text-4) @min-[640px]:hidden">No comments</span>
              }
            </td>
            <td class="items-center font-(family-name:--qa-mono) tabular-nums text-(length:--fs-13) whitespace-nowrap" [class]="cell.answered">
              @if (r.answeredBySp) {
                <span><span class="font-semibold text-(--text)">{{ r.answeredBySp }}</span><span class="sr-only"> answered by SP</span></span>
              } @else {
                <span class="text-(--text-muted)" aria-hidden="true">–</span><span class="sr-only">None answered by SP</span>
              }
            </td>
            <td class="flex flex-col items-end gap-0.5" [class]="cell.stage">
              @if (r.updated) {
                <span class="text-(length:--fs-11) font-medium whitespace-nowrap text-(--text-4)">Updated</span>
              }
              <span class="inline-flex items-center rounded-md px-[10px] py-[3px] text-(length:--fs-12) font-medium whitespace-nowrap @max-[17.5rem]:whitespace-normal" [class]="r.statusClass">{{ r.statusLabel }}</span>
              <!-- Second assessment tags: they wrap inside the column instead of painting over "Answered by SP" or running off a
                   phone at 200 % text. "Awaiting 2nd assessment" already says the result was marked, so it shows alone. -->
              @if (r.awaitingSecond) {
                <qa-badge size="sm" status="awaiting" class="min-w-0 max-w-full" data-testid="tag-awaiting-second"><span class="min-w-0 whitespace-normal wrap-anywhere">Awaiting 2nd assessment</span></qa-badge>
                @if (canRelease()) {
                  <!-- ADMIN only (FR-7). Above the row link's overlay so it takes the click. Aligned like the tags, never centred. When the
                       cell stacks (narrow card) its left padding is pulled out so the text starts on the tags' edge; on the
                       right it keeps its padding, so it stays on one line wherever it fits (at 1440 px it fits exactly). -->
                  <button hlmBtn qaBtn tone="link" size="sm" type="button" class="relative z-10 text-right @max-[17.5rem]:-ml-2.5 @max-[17.5rem]:text-left" data-testid="release-single" [loading]="releasingId() === r.id" [disabled]="releasingId() !== null" [attr.aria-label]="'Release result ' + r.code + ' with one assessment'" aria-haspopup="dialog" (click)="release.emit(r)">Release with one assessment</button>
                }
              } @else if (r.further) {
                <qa-badge size="sm" status="indigo" class="min-w-0 max-w-full" data-testid="tag-further"><span class="min-w-0 whitespace-normal wrap-anywhere">Further assessment</span></qa-badge>
              }
            </td>
            <!-- The row menu (export, reassign) is hidden in step 1: no action of the API needs it yet. -->
            <td aria-hidden="true" [class]="cell.menu"></td>
          </tr>
        }
      </tbody>
    </table>
    <!-- Optional footer inside the card ("Load more"). Rows keep their bottom border above it. -->
    @if (footer()) {
      <div class="px-4 py-3 @min-[640px]:px-5">
        <ng-content select="[qaTableFooter]" />
      </div>
    }
  `,
})
export class ResultsTable {
  readonly rows = input.required<readonly ResultRowVm[]>();
  readonly sortKey = input<SortKey | null>(null);
  readonly sortDir = input<SortDir>('asc');

  /** Header click: toggles the direction of that column. */
  readonly sort = output<SortKey>();
  /** Card-mode picker: sets field and direction at once (null = default order). */
  readonly sortSet = output<{ key: SortKey; dir: SortDir } | null>();

  /** The timeline the rows belong to: the review page reads the assessment of a result ON a timeline. */
  readonly timelineId = input<number | null>(null);

  /** The caller is an ADMIN: rows awaiting a second assessment offer "Release with one assessment" (FR-7). */
  readonly canRelease = input(false);
  /** Row id of the release on its way. */
  readonly releasingId = input<number | null>(null);
  /** The admin asked to release this row (the page confirms first). */
  readonly release = output<ResultRowVm>();

  /** Something is projected with `qaTableFooter` (squares the last row, it is no longer the card's bottom). */
  readonly footer = input(false);

  /** Rows added by "Load more" come in from the top of their own page, not after every row before them. */
  protected readonly revealPage = 25;
  protected readonly columns = COLUMNS;
  protected readonly grid = GRID;
  protected readonly cell = CELL;
  protected readonly sortOptions = SORT_OPTIONS;
  /** The review link of each row (by row id): its timeline and, when the server named it, its own round (F-036). */
  protected readonly reviewParams = computed(() => {
    const timeline = this.timelineId();
    return new Map(
      this.rows().map((r) => {
        const params = { ...(timeline === null ? {} : { timeline }), ...(r.round === null ? {} : { round: r.round }) };
        return [r.id, Object.keys(params).length ? params : null] as const;
      }),
    );
  });
  protected readonly sortValue = computed(() => {
    const key = this.sortKey();
    return key ? `${key}:${this.sortDir()}` : '';
  });

  protected onSortPick(value: string | null): void {
    const [key, dir] = (value ?? '').split(':') as [SortKey | '', SortDir | undefined];
    this.sortSet.emit(key && dir ? { key, dir } : null);
  }

  /** True while the header row is stuck to the top of the scrolling <main> (square its corners). */
  protected readonly stuck = signal(false);
  private readonly stickSentinel = viewChild.required<ElementRef<HTMLElement>>('stickSentinel');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const sentinel = this.stickSentinel().nativeElement;
      if (typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(
        ([entry]) => {
          const top = entry.rootBounds?.top ?? 0;
          this.stuck.set(!entry.isIntersecting && entry.boundingClientRect.top < top);
        },
        { root: sentinel.closest('main'), threshold: 0 },
      );
      observer.observe(sentinel);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
