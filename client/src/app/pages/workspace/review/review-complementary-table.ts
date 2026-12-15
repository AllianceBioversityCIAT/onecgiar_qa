import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { ComplementaryEntry, ComplementaryEvidence, ComplementarySide, LEVEL_MAX } from '../../../core/domain/complementary-innovations';
import { textLinks } from '../../../core/domain/text-links';

const DOTS: readonly number[] = Array.from({ length: LEVEL_MAX }, (_, i) => i);

/** One address of an evidence on its own row: the text glued before and after it stays on that row. */
interface EvidenceAddress {
  readonly before: string;
  readonly href: string;
  /** What the link reads as (one address: without its scheme). */
  readonly text: string;
  readonly after: string;
  /** What the copy button puts in the clipboard, and what its label and the announcement call it. */
  readonly copy: string;
  readonly name: string;
}

/**
 * The rows of an evidence: one address = one row (label without the scheme); a value that is not one address is cut by
 * `textLinks` into one row per http(s) address, the text before the first address glued to it, any other text glued to
 * the address before it ("…/183220, page 4"), a blank between two addresses dropped (each one already has its own row).
 * No http(s) address at all = no row (the value is shown whole, as text).
 */
function addressesOf(ev: ComplementaryEvidence): readonly EvidenceAddress[] {
  if (ev.href) return [{ before: '', href: ev.href, text: ev.label, after: '', copy: ev.url ?? ev.href, name: ev.label }];
  if (!ev.url) return [];
  const rows: EvidenceAddress[] = [];
  let before = '';
  for (const p of textLinks(ev.url)) {
    if (p.href) {
      rows.push({ before, href: p.href, text: p.text, after: '', copy: p.href, name: p.href });
      before = '';
    } else if (!rows.length) before += p.text;
    else if (p.text.trim()) rows[rows.length - 1] = { ...rows[rows.length - 1], after: rows[rows.length - 1].after + p.text };
  }
  return rows;
}

/**
 * One side (readiness or use) of a complementary innovation: level badge `n / 9`, level name, a 9-dot meter
 * (decorative: the badge text carries the level), then each evidence as a link that opens in a new tab with a copy
 * button (one pair per address when a value holds several), and its "where to find it" note. A side with nothing says so in words, never a blank.
 */
@Component({
  selector: 'qa-review-complementary-side',
  host: { role: 'cell', class: 'flex min-w-0 flex-col gap-1.5', '[attr.data-testid]': 'kind()' },
  template: `
    @let s = side();
    <span class="text-(length:--fs-12) font-semibold tracking-wide text-(--text-muted) uppercase @2xl:hidden">{{ title() }}</span>
    @if (s.name !== null) {
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        @if (s.level !== null) {
          <span class="qa-tag px-1.5 py-px font-semibold tabular-nums" [class]="s.level === 0 ? 'qa-tag--neutral' : 'qa-tag--ok'">{{ s.level }} / {{ max }}</span>
        }
        <span class="min-w-0 text-(length:--fs-14) font-semibold text-pretty wrap-anywhere text-(--text)">{{ s.name }}</span>
        @if (s.level !== null) {
          <span data-testid="meter" aria-hidden="true" class="inline-flex flex-none items-center gap-[3px]">
            @for (d of dots; track d) {
              <span [attr.data-on]="d < s.level" class="size-1.5 rounded-full" [class]="d < s.level ? 'bg-(--accent)' : 'bg-(--border-strong)'"></span>
            }
          </span>
        }
      </div>
    } @else {
      <span class="text-(length:--fs-13) text-(--text-3)">No level reported</span>
    }
    @if (s.current) {
      <span class="text-(length:--fs-13) leading-[1.45] text-pretty wrap-anywhere text-(--text-3)">Current situation: {{ s.current }}</span>
    }
    @for (row of evidences(); track $index; let i = $index) {
      @let ev = row.ev;
      <div class="flex min-w-0 flex-col gap-0.5">
        @for (ad of row.addresses; track $index) {
          <!-- One row per address (QA-15 visual review, 14-dic-2026): its text wraps inside its own column and its two
               actions (open in a new tab, copy) stay together at the end of the row, never orphaned on a line of their
               own with the tail of the address. Text and link on one line on purpose: the template's own line breaks
               would read as spaces the value does not hold. -->
          <div data-testid="evidence-address" class="flex min-w-0 items-start gap-1.5">
            <span class="min-w-0 font-(family-name:--qa-mono) text-(length:--fs-13) leading-[1.5] text-pretty wrap-anywhere text-(--text-2)">{{ ad.before }}<a [href]="ad.href" target="_blank" rel="noopener noreferrer" [attr.title]="ad.href" class="min-w-0 wrap-anywhere text-(--accent) underline underline-offset-2 hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none">{{ ad.text }}<span class="sr-only"> (opens in a new tab)</span></a>{{ ad.after }}</span>
            <span class="flex flex-none items-center gap-0.5">
              <!-- Mouse/touch shortcut to the same address: the text link above is the one keyboard and screen readers use. -->
              <a data-testid="open-link" [href]="ad.href" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true" [attr.title]="'Open ' + ad.href + ' in a new tab'" class="flex size-6 items-center justify-center rounded-md text-(--accent) hover:bg-(--surface-5) hover:text-(--text) max-sm:size-8"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg></a>
              <button type="button" [attr.aria-label]="'Copy link ' + ad.name" (click)="copy(ad.copy, ad.name, i + ':' + ad.copy)" class="flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-(--text-muted) hover:bg-(--surface-5) hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none max-sm:size-8">
                @if (copied() === i + ':' + ad.copy) {
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                } @else {
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
                }
              </button>
              @if ($last && ev.isPrivate) {
                <span class="ml-1 text-(length:--fs-13) text-(--text-3)">(Private)</span>
              }
            </span>
          </div>
        } @empty {
          <span class="flex min-w-0 items-baseline gap-1.5">
            <span class="min-w-0 font-(family-name:--qa-mono) text-(length:--fs-13) text-pretty wrap-anywhere text-(--text-2)">{{ ev.label }}</span>
            @if (ev.isPrivate) {
              <span class="flex-none text-(length:--fs-13) text-(--text-3)">(Private)</span>
            }
            @if (ev.url; as url) {
              <!-- A value with no http(s) address ("www.…"): nothing opens, but it can still be copied whole. -->
              <button type="button" [attr.aria-label]="'Copy link ' + url" (click)="copy(url, url, i + ':' + url)" class="flex size-6 flex-none cursor-pointer items-center justify-center self-center rounded-md border-0 bg-transparent p-0 text-(--text-muted) hover:bg-(--surface-5) hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none max-sm:size-8">
                @if (copied() === i + ':' + url) {
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                } @else {
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
                }
              </button>
            }
          </span>
        }
        @if (ev.where) {
          <span class="text-(length:--fs-13) leading-[1.45] text-pretty wrap-anywhere text-(--text-3)"><span class="font-medium">Where to find it:</span> {{ ev.where }}</span>
        }
      </div>
    } @empty {
      <span class="text-(length:--fs-13) text-(--text-3)">No evidence</span>
    }
    <span role="status" class="sr-only">{{ announce() }}</span>
  `,
})
export class ReviewComplementarySide {
  readonly side = input.required<ComplementarySide>();
  readonly kind = input.required<'readiness' | 'use'>();
  readonly title = input.required<string>();
  protected readonly max = LEVEL_MAX;
  protected readonly dots = DOTS;
  /** Each evidence with its rows, one per http(s) address (`addressesOf`). */
  protected readonly evidences = computed(() => this.side().evidences.map((ev) => ({ ev, addresses: addressesOf(ev) })));
  /** The button just used (`<evidence index>:<address>`; it shows a check for 2 s); '' = none. */
  protected readonly copied = signal('');
  /** What a screen reader hears after a copy. */
  protected readonly announce = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected async copy(url: string, name: string, key: string): Promise<void> {
    clearTimeout(this.timer);
    try {
      await navigator.clipboard.writeText(url);
      this.copied.set(key);
      this.announce.set('Copied the link ' + name);
    } catch {
      // No clipboard (insecure context, permission refused): say so instead of looking like it worked.
      this.copied.set('');
      this.announce.set('Could not copy the link. Select it and copy it by hand.');
    }
    this.timer = setTimeout(() => {
      this.copied.set('');
      this.announce.set('');
    }, 2000);
  }
}

/**
 * F-066 (Agnes, Santi's proposal changes/complementary-innovations-layout): the complementary innovations of an
 * Innovation Package as a numbered table, one row per innovation, readiness and use side by side. Two columns from
 * 672 px of its own width (container query, so a narrow aside stacks it too); below that, the sides stack inside each
 * numbered row, each with its own heading. Table semantics are explicit roles, so they survive the stack (R-3).
 */
@Component({
  selector: 'qa-review-complementary-table',
  imports: [ReviewComplementarySide],
  host: { class: '@container block min-w-0' },
  template: `
    @let rows = entries();
    <div class="flex min-w-0 flex-col gap-2">
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span data-testid="complementary-count" class="qa-tag px-2 py-0.5">{{ rows.length }} {{ rows.length === 1 ? 'entry' : 'entries' }}</span>
        <span class="text-(length:--fs-13) leading-[1.45] text-pretty text-(--text-3)">Readiness and use levels, each with its evidence link and where to find it.</span>
      </div>
      <div role="table" aria-label="Complementary innovations, readiness and use" class="box-border flex w-full min-w-0 flex-col rounded-lg border border-(--border) bg-(--surface)">
        <div role="row" class="hidden grid-cols-[2.25rem_1fr_1fr] gap-x-4 border-b border-(--border) px-3 py-2 text-(length:--fs-12) font-semibold tracking-wide text-(--text-muted) uppercase @2xl:grid">
          <span role="columnheader">#</span>
          <span role="columnheader">Readiness level &amp; evidence</span>
          <span role="columnheader">Use level &amp; evidence</span>
        </div>
        @for (row of rows; track row.n) {
          <div role="row" data-testid="complementary-row" class="grid min-w-0 grid-cols-1 gap-x-4 gap-y-3 px-3 py-3 @2xl:grid-cols-[2.25rem_1fr_1fr] [&:not(:last-child)]:border-b [&:not(:last-child)]:border-(--border)">
            <span role="rowheader" class="font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold tabular-nums text-(--text-3)" [class.@2xl:row-span-2]="row.element !== null">{{ pad(row.n) }}@if (row.element; as element) {<span class="sr-only"> {{ element }}</span>}</span>
            @if (row.element; as element) {
              <!-- The name is read inside the rowheader (3 column headers = 1 rowheader + 2 cells); this copy is only for the eye. -->
              <span aria-hidden="true" data-testid="complementary-name" class="min-w-0 text-(length:--fs-14) leading-[1.4] font-semibold text-pretty wrap-anywhere text-(--text) @2xl:col-span-2">{{ element }}</span>
            }
            <qa-review-complementary-side [side]="row.readiness" kind="readiness" title="Readiness level & evidence" />
            <qa-review-complementary-side [side]="row.use" kind="use" title="Use level & evidence" />
          </div>
        }
      </div>
    </div>
  `,
})
export class ReviewComplementaryTable {
  readonly entries = input.required<readonly ComplementaryEntry[]>();
  protected pad(n: number): string {
    return String(n).padStart(2, '0');
  }
}
