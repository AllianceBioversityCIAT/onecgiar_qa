import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { ComplementaryEntry, ComplementarySide, LEVEL_MAX } from '../../../core/domain/complementary-innovations';
import { TextPart, textLinks } from '../../../core/domain/text-links';

const DOTS: readonly number[] = Array.from({ length: LEVEL_MAX }, (_, i) => i);

interface EvidencePart extends TextPart {
  /** Only whitespace between two addresses: it puts the next address on its own line (the text is kept). */
  readonly lineBreak: boolean;
}

/** A value that is not one address, cut as `textLinks` does; the blank between two addresses breaks the line. */
function evidenceParts(value: string): readonly EvidencePart[] {
  const parts = textLinks(value);
  return parts.map((p, i) => ({ ...p, lineBreak: !p.href && !p.text.trim() && !!parts[i - 1]?.href && !!parts[i + 1]?.href }));
}

/**
 * One side (readiness or use) of a complementary innovation: level badge `n / 9`, level name, a 9-dot meter
 * (decorative: the badge text carries the level), then each evidence as a link that opens in a new tab with a copy
 * button (one pair per address when a value holds several), and its "where to find it" note. A side with nothing says so in words, never a blank.
 */
@Component({
  selector: 'qa-review-complementary-side',
  imports: [NgTemplateOutlet],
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
        <div class="flex min-w-0 items-center gap-1.5">
          @if (ev.href) {
            <a [href]="ev.href" target="_blank" rel="noopener noreferrer" [attr.title]="ev.url" class="min-w-0 font-(family-name:--qa-mono) text-(length:--fs-13) text-pretty wrap-anywhere text-(--accent) underline underline-offset-2 hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none">{{ ev.label }}<ng-container [ngTemplateOutlet]="opens" /></a>
          } @else if (row.parts) {
            <!-- Not one address (two of them, one inside text): one anchor per http(s) address, each with its own open
                 icon and its own copy button right after it (QA-15 visual review, 14-dic-2026: two stacked addresses
                 shared one copy button and had no open icon). Whitespace between two addresses puts the next one on its
                 own line; any other text stays as Reporting holds it. One line on purpose: the template's own line
                 breaks would read as spaces the value does not hold. -->
            <span data-testid="evidence-value" class="min-w-0 font-(family-name:--qa-mono) text-(length:--fs-13) leading-[1.6] text-pretty wrap-anywhere text-(--text-2)">@for (p of row.parts; track $index) {@if (p.href) {<a [href]="p.href" [attr.title]="p.href" target="_blank" rel="noopener noreferrer" class="text-(--accent) underline underline-offset-2 hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none">{{ p.text }}<ng-container [ngTemplateOutlet]="opens" /></a><ng-container [ngTemplateOutlet]="copyBtn" [ngTemplateOutletContext]="{ $implicit: p.href, name: p.href, key: i + ':' + p.href, inline: true }" />} @else if (p.lineBreak) {<span class="block">{{ p.text }}</span>} @else {<span>{{ p.text }}</span>}}</span>
          } @else {
            <span class="min-w-0 font-(family-name:--qa-mono) text-(length:--fs-13) text-pretty wrap-anywhere text-(--text-2)">{{ ev.label }}</span>
          }
          @if (ev.isPrivate) {
            <span class="flex-none text-(length:--fs-13) text-(--text-3)">(Private)</span>
          }
          @if (ev.url && !row.parts) {
            <ng-container [ngTemplateOutlet]="copyBtn" [ngTemplateOutletContext]="{ $implicit: ev.url, name: ev.label, key: i + ':' + ev.url, inline: false }" />
          }
        </div>
        @if (ev.where) {
          <span class="text-(length:--fs-13) leading-[1.45] text-pretty wrap-anywhere text-(--text-3)"><span class="font-medium">Where to find it:</span> {{ ev.where }}</span>
        }
      </div>
    } @empty {
      <span class="text-(length:--fs-13) text-(--text-3)">No evidence</span>
    }
    <span role="status" class="sr-only">{{ announce() }}</span>
    <ng-template #opens><svg class="ml-1 inline-block align-[-1px]" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg><span class="sr-only"> (opens in a new tab)</span></ng-template>
    <!-- One copy button per address: "name" is what its label and the announcement call it, "key" what turns it into a check. -->
    <ng-template #copyBtn let-url let-name="name" let-key="key" let-inline="inline">
      <button type="button" [attr.aria-label]="'Copy link ' + name" (click)="copy(url, name, key)" class="cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-(--text-muted) hover:bg-(--surface-5) hover:text-(--text) focus-visible:shadow-(--focus-ring) focus-visible:outline-none" [class]="inline ? 'mx-0.5 inline-flex size-6 align-middle max-sm:size-8' : 'flex size-6 flex-none max-sm:size-8'">
        @if (copied() === key) {
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
        } @else {
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
        }
      </button>
    </ng-template>
  `,
})
export class ReviewComplementarySide {
  readonly side = input.required<ComplementarySide>();
  readonly kind = input.required<'readiness' | 'use'>();
  readonly title = input.required<string>();
  protected readonly max = LEVEL_MAX;
  protected readonly dots = DOTS;
  /** Each evidence, and when it is not one address its parts (one per http(s) address, the rest text); null = one address or none. */
  protected readonly evidences = computed(() => this.side().evidences.map((ev) => ({ ev, parts: ev.url && !ev.href ? evidenceParts(ev.url) : null })));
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
            <span role="rowheader" class="font-(family-name:--qa-mono) text-(length:--fs-13) font-semibold tabular-nums text-(--text-3)">{{ pad(row.n) }}</span>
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
