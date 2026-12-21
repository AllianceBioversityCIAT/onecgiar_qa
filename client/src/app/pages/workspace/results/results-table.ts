import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, booleanAttribute, computed, ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { QaStatus } from '../../../core/api/assessment.models';
import type { SortDir } from '../../../core/list/table-sort';
import { QaBadge, QaLoadingImports, QaMenuImports, QaSelectImports, QaSelectOption } from '../../../ui';
import { LeadDecisionCell } from './lead-decision-cell';

/** Sorted on the server (worklist `sort`); the API keys of the visible columns. */
export type SortKey = 'code' | 'title' | 'resultType' | 'comments' | 'answered' | 'status' | 'leadPending';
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
  /** Knowledge Products: the KP type ("Journal Article"), on the meta line; null otherwise or when unknown. */
  readonly kpType: string | null;
  /** A MELIA Knowledge Product: a "MELIA" pill on the meta line. */
  readonly melia: boolean;
  /** Every comment on the result (any state). */
  readonly comments: number;
  /** Comments the Science Program answered (accepted, accepted with a comment, disagreed). */
  readonly answeredBySp: number;
  /** A round-2 re-entry whose fields changed since the previous round. */
  readonly updated: boolean;
  /** MG, 14-Dec: "New result" / "Updated result" (Reporting's is_replicated) and its tooltip; null when unknown. */
  readonly origin: { readonly label: string; readonly hint: string } | null;
  readonly status: QaStatus;
  readonly statusLabel: string;
  readonly statusClass: string;
  /** The caller leads this row's result type: a "Lead" chip beside the code (Léa, 16-Dec). */
  readonly lead: boolean;
  /** LWC-R-6: the Lead's round-2 comments of the row; `null` on an older server (no block). T-6 renders it. */
  readonly leadPending: { readonly disagreed: number; readonly acceptedUnchanged: number; readonly acceptedChanged: number } | null;
  /** move-ahead-early (§ 4): an unmoved row on a page the caller can write early; `null` = workable or page read only. */
  readonly lockedNote: string | null;
  /** changes/lead-unsent-escalation-warning: the Lead escalated a comment and has not clicked Finish (the TPB does not see it yet). */
  readonly unsent: boolean;
}

interface Column {
  readonly key: SortKey | 'round';
  /** False when the server cannot sort by it (`round` is not a worklist `sort` key): a plain header, no button. */
  readonly sortable: boolean;
  readonly label: string;
  /** Tooltip when the label is abbreviated. */
  readonly description?: string;
  /** Accessible name when the label is abbreviated: starts with the visible words (WCAG 2.5.3). */
  readonly ariaLabel?: string;
  readonly right: boolean;
  /** Secondary columns are merged into other cells below the wide layout. */
  readonly secondary: boolean;
  /** Own column only from 1000px (Round): below it the value rides in another cell, so the title keeps its width. */
  readonly wide?: boolean;
}

const COLUMNS: readonly Column[] = [
  { key: 'code', label: 'Code', sortable: true, right: false, secondary: false },
  { key: 'title', label: 'Title', sortable: true, right: false, secondary: false },
  { key: 'resultType', label: 'Result type', sortable: true, right: false, secondary: true },
  { key: 'comments', label: 'Comments', sortable: true, right: true, secondary: false },
  {
    key: 'answered',
    sortable: true,
    label: 'Answered by SP',
    description: 'Comments answered by the Science Program',
    ariaLabel: 'Answered by SP: comments answered by the Science Program',
    right: true,
    secondary: true,
  },
  {
    key: 'round',
    sortable: false,
    label: 'Round',
    description: 'The round the result is in',
    right: true,
    secondary: true,
    wide: true,
  },
  { key: 'status', label: 'Status', sortable: true, right: true, secondary: false },
];

/**
 * LWC-R-6: with the Lead's column the Result type column and the Round column fold into other cells at every width
 * (type: the meta line, as below 896px; round: the pill in the QA stage cell), so the new column gets their room.
 */
const LEAD_COLUMN: Column = { key: 'leadPending', sortable: true, label: 'Needs your decision', right: false, secondary: true };
const COLUMNS_LEAD: readonly Column[] = COLUMNS.filter((c) => c.key !== 'resultType' && c.key !== 'round').flatMap((c) => (c.key === 'answered' ? [c, LEAD_COLUMN] : [c]));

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

/** The Lead's picker: every key above (Result type has no column there, so the picker is its only sort) + the new order, before Status. */
const SORT_OPTIONS_LEAD: readonly QaSelectOption[] = SORT_OPTIONS.flatMap((o) =>
  o.value === 'status:asc'
    ? [{ value: 'leadPending:desc', label: 'Needs your decision (most first)' }, { value: 'leadPending:asc', label: 'Needs your decision (fewest first)' }, o]
    : [o],
);

/*
 * Layout by the table's own width (container queries on the host):
 * - < 640px   stacked card rows: code · QA stage · ⋯ / title + meta / comments · answered by SP. No header row. Under
 *   17.5rem (large text on a phone) the QA stage drops to its own last line. The code column keeps 3rem, room for a
 *   6-digit code (a fixed minimum: an intrinsic one would let the spanning title widen it); a long QA stage cell (the
 *   read-only mark) wraps instead of running over the code.
 * - 640–896   5 columns: Code | Title (meta · result type) | Comments (· answered by SP below) | QA stage | ⋯
 * - 896–1000  7 columns, compact widths (no Round column: the title needs the room).
 * - ≥ 1000px  all 8 columns with the mockup widths.
 * Round: own column from 1000px ("R2" pill, "Round 2" for screen readers); below it the pill sits in the QA stage cell.
 */
const GRID =
  'grid-cols-[minmax(3rem,1fr)_auto_40px] gap-x-3 gap-y-1.5 ' +
  '@min-[640px]:grid-cols-[96px_minmax(0,1fr)_72px_150px_32px] @min-[640px]:gap-y-1 ' +
  '@min-[896px]:grid-cols-[96px_minmax(0,1fr)_150px_84px_104px_160px_32px] @min-[896px]:gap-y-0 ' +
  '@min-[1000px]:grid-cols-[96px_minmax(180px,1fr)_220px_84px_112px_56px_160px_32px]';

/** The Lead's variant of GRID: no Result type nor Round column; the decision cell is a column from 896px, merged into the title cell below. */
const GRID_LEAD =
  'grid-cols-[minmax(3rem,1fr)_auto_40px] gap-x-3 gap-y-1.5 ' +
  '@min-[640px]:grid-cols-[96px_minmax(0,1fr)_72px_150px_32px] @min-[640px]:gap-y-1 ' +
  '@min-[896px]:grid-cols-[96px_minmax(0,1fr)_72px_96px_minmax(168px,190px)_160px_32px] @min-[896px]:gap-y-0';

const CELL = {
  code: 'col-start-1 row-start-1 @min-[640px]:row-span-2 @min-[896px]:row-span-1',
  title: 'col-span-3 row-start-2 @min-[640px]:col-span-1 @min-[640px]:col-start-2 @min-[640px]:row-start-1 @min-[640px]:row-span-2 @min-[896px]:row-span-1',
  type: 'hidden @min-[896px]:col-start-3 @min-[896px]:row-start-1 @min-[896px]:block',
  comments: 'col-span-3 col-start-1 row-start-3 flex-wrap justify-start @max-[17.5rem]:whitespace-normal @min-[640px]:col-span-1 @min-[640px]:col-start-3 @min-[640px]:row-start-1 @min-[640px]:row-span-2 @min-[640px]:flex-col @min-[640px]:items-end @min-[640px]:justify-center @min-[640px]:gap-0.5 @min-[896px]:col-start-4 @min-[896px]:row-span-1 @min-[896px]:flex-row @min-[896px]:items-center @min-[896px]:justify-end',
  answered: 'hidden justify-end @min-[896px]:col-start-5 @min-[896px]:row-start-1 @min-[896px]:flex',
  round: 'hidden justify-end @min-[1000px]:col-start-6 @min-[1000px]:row-start-1 @min-[1000px]:flex',
  stage: 'col-start-2 row-start-1 justify-self-end @max-[17.5rem]:col-span-3 @max-[17.5rem]:col-start-1 @max-[17.5rem]:row-start-4 @max-[17.5rem]:items-start @max-[17.5rem]:justify-self-start @min-[640px]:col-start-4 @min-[640px]:row-start-1 @min-[640px]:row-span-2 @min-[640px]:self-center @min-[896px]:col-start-6 @min-[896px]:row-span-1 @min-[1000px]:col-start-7',
  lead: 'hidden',
  leadEmpty: 'hidden',
  menu: 'col-start-3 row-start-1 justify-self-end @min-[640px]:col-start-5 @min-[640px]:row-span-2 @min-[896px]:col-start-7 @min-[896px]:row-span-1 @min-[1000px]:col-start-8',
} as const;

const CELL_LEAD = {
  ...CELL,
  type: 'hidden',
  round: 'hidden',
  comments: CELL.comments.replace('@min-[896px]:col-start-4', '@min-[896px]:col-start-3'),
  answered: 'hidden justify-end @min-[896px]:col-start-4 @min-[896px]:row-start-1 @min-[896px]:flex',
  /** Like "Answered by SP": its own cell only where its header shows (896px+); below it the content is merged into the title cell. */
  lead: 'hidden @min-[896px]:col-start-5 @min-[896px]:row-start-1 @min-[896px]:block',
  /** A row with nothing to decide (round 1, or an older server): an empty cell in the column at 896px+, nothing below it. */
  leadEmpty: 'hidden @min-[896px]:col-start-5 @min-[896px]:row-start-1 @min-[896px]:block',
  stage: CELL.stage.replace(' @min-[1000px]:col-start-7', ''),
  menu: CELL.menu.replace(' @min-[1000px]:col-start-8', ''),
} as const;

/** Results table: sticky sortable headers, rows that open the review page, and a ⋯ menu on the rows that have an action. */
@Component({
  selector: 'qa-results-table',
  imports: [NgTemplateOutlet, RouterLink, QaBadge, QaLoadingImports, QaMenuImports, QaSelectImports, LeadDecisionCell],
  // No own overflow: the sticky header row sticks to the scrolling <main> of the shell.
  host: { class: '@container relative block rounded-xl border border-(--border) bg-(--surface)' },
  template: `
    <span #stickSentinel aria-hidden="true" class="pointer-events-none absolute top-0 left-0 h-px w-px"></span>
    <!-- Card mode (no header row): sorting through a picker that shares the header sort state. The Lead's layout keeps it at every
         width: Result type is no column there (it is on the title's meta line), so the picker is where that sort lives. -->
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-t-[11px] border-b border-(--border) bg-(--surface-3) px-4 py-2" [class]="leadColumn() ? '' : '@min-[640px]:hidden'">
      <span class="flex-none text-(length:--fs-13) font-medium text-(--text-3)" aria-hidden="true">Sort by</span>
      <qa-select
        [value]="sortValue()"
        (valueChange)="onSortPick($event)"
        [options]="sortOptions()"
        label="Sort by"
        appearance="field"
        class="min-w-0 flex-[1_1_10rem]"
        [class]="leadColumn() ? '@min-[640px]:max-w-72' : ''"
      />
    </div>
    <table class="block w-full">
      <thead class="sticky top-0 z-20 hidden @min-[640px]:block">
        <tr
          class="grid h-10 items-center px-5 border-b border-(--border) bg-(--surface-3)"
          [class]="grid() + (stuck() ? ' rounded-none shadow-[0_1px_0_var(--border)]' : leadColumn() ? '' : ' rounded-t-[11px]')"
        >
          @for (col of columns(); track col.key) {
            @let active = sortKey() === col.key;
            <th
              scope="col"
              class="min-w-0 p-0 font-normal"
              [class]="col.wide ? 'hidden @min-[1000px]:block' : col.secondary ? 'hidden @min-[896px]:block' : ''"
              [attr.aria-sort]="active ? (sortDir() === 'asc' ? 'ascending' : 'descending') : null"
            >
              @if (!col.sortable) {
                <span
                  [attr.title]="col.description ?? null"
                  class="flex h-10 w-full min-w-0 items-center p-0 text-(length:--fs-12) font-medium whitespace-nowrap text-(--text-muted)"
                  [class]="col.right ? 'justify-end' : 'justify-start'"
                >{{ col.label }}</span>
              } @else {
              <button
                type="button"
                [attr.aria-label]="col.ariaLabel ?? null"
                [attr.title]="col.description ?? null"
                (click)="sort.emit($any(col.key))"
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
              }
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
            [class]="grid() + (last && !footer() ? ' rounded-b-[11px]' : '')"
          >
            <!-- With the New / Updated result pill (MG, 14-Dec): beside the code on cards, under it from 640px (level with the
                 meta line). Outlined and neutral, a property like Core: never the filled status pill nor the round-2 "Updated". -->
            <td class="flex flex-wrap items-center gap-x-2 gap-y-1 self-stretch @min-[640px]:flex-col @min-[640px]:flex-nowrap @min-[640px]:items-start @min-[640px]:justify-center" [class]="cell().code">
              <a
                [routerLink]="['/results', r.code]"
                [queryParams]="reviewParams().get(r.id)"
                class="font-(family-name:--qa-mono) tabular-nums text-(length:--fs-13) font-semibold whitespace-nowrap text-(--accent) outline-none after:absolute after:inset-0 focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-(--primary)"
                [class]="last && !footer() ? 'after:rounded-b-[11px]' : ''"
              >{{ r.code }}</a>
              @if (r.lead) {
                <qa-badge data-lead status="indigo" size="sm" title="You are the Lead assessor of this result type">Lead</qa-badge>
              }
              @if (r.origin; as origin) {
                <!-- Under the row link like the rest of the row, so a click on it opens the result too (the words say it all; the
                     hint is for screen readers). One line on cards; from 640px it wraps (large text) rather than overflow the 96px column. -->
                <span data-origin class="inline-flex items-center rounded-md border border-(--border-strong) px-1.5 text-(length:--fs-11) leading-4 font-medium whitespace-nowrap text-(--text-3) @min-[640px]:max-w-full @min-[640px]:whitespace-normal">{{ origin.label }}<span class="sr-only">: {{ origin.hint }}</span></span>
              }
            </td>
            <td class="flex min-w-0 flex-col justify-center gap-0.5 self-stretch" [class]="cell().title">
              <span [title]="r.title" class="min-w-0 truncate text-(length:--fs-14) text-(--text) @max-[640px]:line-clamp-2 @max-[640px]:whitespace-normal">{{ r.title }}</span>
              <span [title]="r.meta + ' · ' + r.type" class="min-w-0 truncate text-(length:--fs-12) text-(--text-4) @max-[640px]:whitespace-normal">{{ r.meta }}<span [class]="leadColumn() ? '' : '@min-[896px]:hidden'"> · {{ r.type }}</span></span>
              <!-- A Knowledge Product's type and MELIA pill (Sara, 14-Dec) go next to the result type, wherever it shows: here
                   under the meta line below 896px, under "Knowledge product" in the Result type column from 896px (the title
                   column is too narrow there to hold them on the meta line). The type truncates; the pill never shrinks. -->
              @if (r.kpType || r.melia) {
                <span data-kp-line class="flex min-w-0 items-center gap-1.5 text-(length:--fs-12) text-(--text-4)" [class]="leadColumn() ? '' : '@min-[896px]:hidden'"><ng-container [ngTemplateOutlet]="kpInfo" /></span>
              }
              <!-- LWC-R-6: below 896px the Lead's column is merged here, under the meta line (as "Answered by SP" is under the comment
                   count); its own cell is hidden there, so a row shows as many cells as the header shows columns. -->
              @if (leadColumn() && r.leadPending && r.round === 2) {
                <div data-testid="lead-decision-merged" class="pt-0.5 @min-[896px]:hidden">
                  <qa-lead-decision-cell [disagreed]="r.leadPending.disagreed" [acceptedUnchanged]="r.leadPending.acceptedUnchanged" [acceptedChanged]="r.leadPending.acceptedChanged" [round]="r.round" />
                </div>
              }
              <ng-template #kpInfo>
                @if (r.kpType) {
                  <span data-kp-type [title]="r.kpType" class="min-w-0 truncate">{{ r.kpType }}</span>
                }
                @if (r.melia) {
                  <span data-melia class="inline-flex flex-none items-center rounded-md border border-(--border-strong) px-1.5 text-(length:--fs-11) leading-4 font-semibold text-(--text-3)">MELIA</span>
                }
              </ng-template>
            </td>
            <td class="min-w-0 text-(length:--fs-13) text-(--text-3)" [class]="cell().type">
              <span class="block truncate">{{ r.type }}</span>
              @if (r.kpType || r.melia) {
                <span data-kp-line class="mt-0.5 flex min-w-0 items-center gap-1.5 text-(length:--fs-12) text-(--text-4)"><ng-container [ngTemplateOutlet]="kpInfo" /></span>
              }
            </td>
            <td class="flex items-center gap-[5px] font-(family-name:--qa-mono) tabular-nums text-(length:--fs-13) whitespace-nowrap" [class]="cell().comments">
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
            <td class="items-center font-(family-name:--qa-mono) tabular-nums text-(length:--fs-13) whitespace-nowrap" [class]="cell().answered">
              @if (r.answeredBySp) {
                <span><span class="font-semibold text-(--text)">{{ r.answeredBySp }}</span><span class="sr-only"> answered by SP</span></span>
              } @else {
                <span class="text-(--text-muted)" aria-hidden="true">–</span><span class="sr-only">None answered by SP</span>
              }
            </td>
            <!-- LWC-R-6: the Lead's pending decisions. Every row keeps the cell, so the columns line up with the header for a screen
                 reader (WCAG 1.3.1): a round-1 row (or an older server) has an empty one. Always bound to the row's round. -->
            @if (leadColumn()) {
              @if (r.leadPending && r.round === 2) {
                <td data-testid="lead-decision-column" class="min-w-0 self-center" [class]="cell().lead">
                  <qa-lead-decision-cell [disagreed]="r.leadPending.disagreed" [acceptedUnchanged]="r.leadPending.acceptedUnchanged" [acceptedChanged]="r.leadPending.acceptedChanged" [round]="r.round" />
                </td>
              } @else {
                <td data-testid="lead-decision-column" [class]="cell().leadEmpty"></td>
              }
            }
            <td class="items-center" [class]="cell().round">
              @if (r.round) {
                <span data-round class="inline-flex items-center rounded-md bg-(--surface-3) px-[7px] py-[2px] font-(family-name:--qa-mono) text-(length:--fs-12) font-medium whitespace-nowrap text-(--text-3)" [attr.title]="'Round ' + r.round"><span aria-hidden="true">R{{ r.round }}</span><span class="sr-only">Round {{ r.round }}</span></span>
              } @else {
                <span class="text-(--text-muted)" aria-hidden="true">–</span>
              }
            </td>
            <td class="flex flex-col items-end gap-0.5" [class]="cell().stage">
              <!-- Below 1000px the Round column is merged here, beside "Resubmitted". -->
              @if (r.round) {
                <span [class]="leadColumn() ? '' : '@min-[1000px]:hidden'"><span data-round-inline class="inline-flex items-center rounded-md bg-(--surface-3) px-[7px] py-[2px] font-(family-name:--qa-mono) text-(length:--fs-12) font-medium whitespace-nowrap text-(--text-3)" [attr.title]="'Round ' + r.round"><span aria-hidden="true">R{{ r.round }}</span><span class="sr-only">Round {{ r.round }}</span></span></span>
              }
              @if (r.updated) {
                <span class="text-(length:--fs-11) font-medium whitespace-nowrap text-(--text-4)">Resubmitted</span>
              }
              <span class="inline-flex items-center rounded-md px-[10px] py-[3px] text-(length:--fs-12) font-medium whitespace-nowrap @max-[17.5rem]:whitespace-normal" [class]="r.statusClass">{{ r.statusLabel }}</span>
              @if (r.unsent) {
                <span data-testid="row-unsent" class="inline-flex items-center gap-1 rounded-md bg-(--st-editing-bg) px-[7px] py-[2px] text-(length:--fs-11) font-medium whitespace-nowrap text-(--st-editing-fg)" title="The Lead escalated a comment but has not clicked Finish: the Third-Party Broker does not see this result yet.">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>Not sent to TPB
                </span>
              }
              @if (r.lockedNote) {
                <!-- Wraps inside its cell (balanced lines) rather than running over the code or the "by SP" column. -->
                <span class="text-right text-balance text-(length:--fs-11) font-medium text-(--text-4) @max-[17.5rem]:text-left">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="mr-1 inline-block align-[-1px]"><path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" /></svg>{{ r.lockedNote }}
                </span>
              }
            </td>
            <!-- The row menu: only a row with an action has one (FR-10: the Admin's "Release as is" on a Not finished row). -->
            @if (canRelease() && r.status === 'not_finished' && r.round !== 2) {
              <td class="relative z-10 flex" [class]="cell().menu">
                <button
                  type="button"
                  [qaMenuTrigger]="actions"
                  qaMenuAlign="end"
                  [attr.aria-label]="'Actions for result ' + r.code"
                  [disabled]="releasingId() === r.id"
                  [attr.aria-busy]="releasingId() === r.id || null"
                  class="flex size-8 flex-none cursor-pointer items-center justify-center rounded-lg border border-(--border) bg-(--surface) p-0 text-(--text-3) outline-none hover:border-(--border-strong) hover:text-(--text-2) focus-visible:shadow-(--focus-ring) disabled:cursor-not-allowed disabled:opacity-50 max-sm:size-10"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" /></svg>
                </button>
                <ng-template #actions>
                  <qa-menu-panel width="200px" [attr.aria-label]="'Result ' + r.code + ' actions'">
                    <button qaMenuItem aria-haspopup="dialog" (triggered)="release.emit(r)">Release as is</button>
                  </qa-menu-panel>
                </ng-template>
              </td>
            } @else {
              <td aria-hidden="true" [class]="cell().menu"></td>
            }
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

  /** The Admin sees "Release as is" on the Not finished rows (FR-9, FR-10). */
  readonly canRelease = input(false);
  /** Membership id of the row whose release is running (its menu waits). */
  readonly releasingId = input<number | null>(null);
  /** "Release as is" picked on a row: the page asks for the confirmation, then calls the API. */
  readonly release = output<ResultRowVm>();

  /** Something is projected with `qaTableFooter` (squares the last row, it is no longer the card's bottom). */
  readonly footer = input(false);

  /** Rows added by "Load more" come in from the top of their own page, not after every row before them. */
  protected readonly revealPage = 25;
  /** LWC-R-6: the Lead's "Needs your decision" column (and its sort); the page says when the viewer qualifies. */
  readonly leadColumn = input(false, { transform: booleanAttribute });

  protected readonly columns = computed(() => (this.leadColumn() ? COLUMNS_LEAD : COLUMNS));
  protected readonly grid = computed(() => (this.leadColumn() ? GRID_LEAD : GRID));
  protected readonly cell = computed(() => (this.leadColumn() ? CELL_LEAD : CELL));
  protected readonly sortOptions = computed(() => (this.leadColumn() ? SORT_OPTIONS_LEAD : SORT_OPTIONS));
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
