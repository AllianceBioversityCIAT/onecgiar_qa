import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { QaBadge, QaBadgeStatus, QaButtonImports } from '../../../../ui';
import { AiChipVm, explanationBlocks, formatNumber, scoredSignal } from './ai-chip.vm';
import { AiSuggestionsStore } from './ai-suggestions-store';

const DOT: Readonly<Record<'green' | 'amber' | 'red', string>> = { green: 'var(--success)', amber: 'var(--warning)', red: 'var(--danger)' };

const SIGNAL_BADGE: Readonly<Record<'green' | 'amber' | 'red', QaBadgeStatus>> = {
  green: 'approved',
  amber: 'editing',
  red: 'rejected',
};

/**
 * The AI suggestion of one field (spec assessment/ai-suggestions, FR-6, FR-7). A hint only: it never
 * validates or comments (AC6). "Copy to comment" hands the explanation to the page, which puts it in the
 * comment box for the reviewer to edit and save. `shown` fires once, when the chip first becomes visible.
 */
@Component({
  selector: 'qa-ai-chip',
  imports: [QaBadge, QaButtonImports],
  host: {
    class:
      // Neutral like the rest of the page; the AI is named by a small marked icon, not by a purple box (Juanpa, 2026-11-25,
      // after Notion AI / Copilot / Linear: an AI hint must read as secondary to the human review).
      // Phone: less inner padding, the card already sits inside the field card (UX sweep 15-Dec, large text).
      'flex flex-col gap-4 rounded-lg border border-(--border) bg-(--surface-2) px-5 py-4 max-sm:px-3 max-sm:py-3',
    role: 'group',
    '[attr.aria-label]': '"AI suggestion: " + vm().label',
  },
  template: `
    <!-- Header: who speaks (the AI), its verdict when it gives one, and that it is only a suggestion. -->
    <div class="flex flex-wrap items-center gap-2">
      <span class="flex size-5 flex-none items-center justify-center rounded-md bg-(--ai-tint-2)" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ai)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg></span>
      <span class="text-(length:--fs-13) font-semibold text-(--text)">AI suggestion</span>
      @switch (vm().kind) {
        @case ('available') {
          <!-- A rated field shows its verdict (Looks consistent / Check / Review); an indicative one has none. -->
          @if (!indicative()) {
            <!-- AI tag (violet tint, Yeck 2026-11-30, F-008); the verdict keeps its own colour in the dot. -->
            <span class="qa-tag qa-tag--ai px-2 py-0.5" data-testid="ai-signal">
              @if (dot(); as d) {
                <span class="size-1.5 flex-none rounded-full" [style.background]="d" aria-hidden="true"></span>
              }
              {{ vm().label }}
            </span>
          } @else {
            <!-- Indicative fields give no verdict: the AI tag in the same place, no green/amber/red, so every AI card has the
                 same header (Juanpa, 2026-11-26: one card said "Check" and another nothing). -->
            <span class="qa-tag qa-dot qa-tag--ai px-2 py-0.5" data-testid="ai-signal-indicative">
              For reference
            </span>
          }
        }
        @default {
          <!-- A long status ("No accessible document to be validated with AI") wraps inside the card on a phone at large text. -->
          <qa-badge size="sm" status="neutral" [wrap]="true" data-testid="ai-signal">{{ vm().label }}</qa-badge>
        }
      }
      @if (mark(); as m) {
        <span class="text-(length:--fs-12) text-(--text-3)" data-testid="ai-mark">{{ m }}</span>
      }
      <span class="min-w-0 flex-[1_1_0px]"></span>
      @if (vm().kind === 'available') {
        <span class="text-(length:--fs-12) text-(--text-muted)" data-testid="ai-meta">{{ meta() ?? 'Only a suggestion' }}</span>
      }
    </div>

    <!-- Body under the title text (icon 20px + gap 8px): the answer, the reasoning, the evidence, the action. -->
    <div class="flex flex-col gap-3 pl-7 max-sm:pl-0">
    @switch (vm().kind) {
      @case ('available') {
        @if (headline(); as h) {
          <p class="m-0 text-(length:--fs-14) font-semibold text-(--text)">{{ h }}</p>
        }
        @if (indicative(); as ind) {
          @switch (ind.kind) {
            @case ('category') {
              <!-- The AI's value and the reported one side by side, close together, split by a thin vertical line, so they read
                   as a pair to compare (Juanpa, 2026-11-26, proximity). -->
              <div class="flex flex-wrap items-stretch gap-x-5 gap-y-2" data-testid="ai-category">
                <section class="flex min-w-0 flex-col gap-1" aria-label="Suggested by the AI">
                  <h3 class="m-0 text-(length:--fs-12) font-medium text-(--text-3)">Suggested category</h3>
                  <p class="m-0 text-(length:--fs-14) font-semibold text-(--text)">{{ ind.suggested }}</p>
                </section>
                @if (ind.reported; as r) {
                  <span class="w-px flex-none self-stretch bg-(--border)" aria-hidden="true"></span>
                  <section class="flex min-w-0 flex-col gap-1" aria-label="Reported">
                    <h3 class="m-0 text-(length:--fs-12) font-medium text-(--text-3)">Reported category</h3>
                    <p class="m-0 text-(length:--fs-14) font-medium text-(--text-2)">{{ r }}</p>
                  </section>
                }
              </div>
            }
            @case ('use_numbers') {
              <p class="m-0 text-(length:--fs-12) text-(--text-3)" data-testid="ai-covers">
                {{ ind.covers }}
              </p>
              <div class="flex flex-col gap-3 sm:flex-row sm:items-stretch sm:gap-5" data-testid="ai-use-numbers">
                <section class="flex min-w-0 flex-col gap-1" aria-label="Suggested by the AI">
                  <h3
                    class="m-0 text-(length:--fs-12) font-medium text-(--text-3)"
                  >
                    Suggested by the AI
                  </h3>
                  @if (ind.suggested.length === 0) {
                    <p
                      class="m-0 text-(length:--fs-13) text-(--text-2)"
                      data-testid="ai-no-numbers"
                    >
                      The evidence reports no use numbers.
                    </p>
                  } @else {
                    <ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-(length:--fs-13)">
                      @for (row of ind.suggested; track $index) {
                        <li class="text-(--text-2)" data-testid="ai-suggested-row">
                          <span class="font-semibold text-(--text)">{{ fmt(row.quantity) }}</span>
                          {{ row.type }} <span class="text-(--text-3)">({{ row.group }})</span>
                          @if (row.detail) {
                            <span class="block text-(length:--fs-12) text-(--text-3)">{{
                              row.detail
                            }}</span>
                          }
                        </li>
                      }
                    </ul>
                  }
                </section>
                <span class="hidden w-px flex-none self-stretch bg-(--border) sm:block" aria-hidden="true"></span>
                <section class="flex min-w-0 flex-col gap-1" aria-label="Reported">
                  <h3
                    class="m-0 text-(length:--fs-12) font-medium text-(--text-3)"
                  >
                    Reported
                  </h3>
                  @if (ind.reported.length === 0) {
                    <p class="m-0 text-(length:--fs-13) text-(--text-3)">Nothing reported.</p>
                  } @else {
                    <ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-(length:--fs-13)">
                      @for (row of ind.reported; track $index) {
                        <li class="text-(--text-2)" data-testid="ai-reported-row">
                          <span class="font-semibold text-(--text)">{{
                            row.quantity === null ? '—' : fmt(row.quantity)
                          }}</span>
                          {{ row.type }} <span class="text-(--text-3)">({{ row.group }})</span>
                        </li>
                      }
                    </ul>
                  }
                </section>
              </div>
            }
          }
        }
        @if (collapsible()) {
          <!-- F-068: collapsed by default in every case (the open AI took half of a section's height): the verdict and the
               answer above stay; the reasoning, the quote and the source open on demand. -->
          <div>
            <button
              hlmBtn
              qaBtn
              tone="ai"
              size="sm"
              type="button"
              class="-ml-3"
              [attr.aria-expanded]="expanded()"
              [attr.aria-controls]="expanded() ? moreId : null"
              data-testid="ai-toggle"
              (click)="expanded.set(!expanded())"
            >
              {{ expanded() ? 'Hide AI explanation' : 'Show AI explanation' }}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-none transition-transform duration-150" [class.rotate-180]="expanded()" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
          </div>
        }
        @if (expanded()) {
          <div [id]="moreId" class="flex flex-col gap-3" data-testid="ai-more">
            @if (explanation()) {
              <!-- The worker writes its bullets as "- " lines: a real list, each line wrapping under its own marker. -->
              <div
                [id]="whyId"
                class="flex flex-col gap-2 text-(length:--fs-13) leading-[1.55] font-normal text-pretty text-(--text-2)"
                data-testid="ai-explanation"
              >
                @for (block of explanationBlocks(); track $index) {
                  @if (block.kind === 'ul') {
                    <ul class="m-0 flex list-disc flex-col gap-1 pl-4 marker:text-(--text-4)">
                      @for (item of block.items; track $index) {
                        <li class="wrap-anywhere">{{ item }}</li>
                      }
                    </ul>
                  } @else {
                    <p class="m-0 wrap-anywhere">{{ block.text }}</p>
                  }
                }
              </div>
            }
            @if (quote(); as q) {
              <blockquote class="m-0 border-l-2 border-(--border-strong) pl-3 text-(length:--fs-13) leading-[1.55] text-(--text-2) italic">
                “{{ q }}”
              </blockquote>
            }
            @if (source(); as src) {
              <p class="m-0 text-(length:--fs-12) text-(--text-3)">
                From the evidence ·
                @if (isLink(src)) {
                  <a [href]="src" target="_blank" rel="noopener" class="break-all text-(--text-3) underline underline-offset-2 hover:text-(--text)">{{ src }}<span class="sr-only"> (opens in a new tab)</span></a>
                } @else {
                  <span class="break-all">{{ src }}</span>
                }
              </p>
            }
          </div>
        }
        @if (!readOnly()) {
          <!-- The action says what it does next to it: it starts the reviewer's comment, it changes nothing by itself. -->
          <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-(--border-soft) pt-3">
            <button
              hlmBtn
              qaBtn
              tone="ai"
              size="sm"
              type="button"
              class="-ml-3"
              [attr.aria-describedby]="useId"
              (click)="copyToComment.emit(vm().fieldKey)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM12 7v6M9 10h6" /></svg>
              Use as comment
            </button>
            <span [id]="useId" class="text-(length:--fs-12) text-(--text-muted)">Opens your comment with this text. You can edit it before saving.</span>
          </div>
        }
      }
      @case ('unavailable') {
        <p class="m-0 text-(length:--fs-13) text-(--text-3)" data-testid="ai-reason">
          {{ reason() }}
        </p>
        @if (retry()) {
          <!-- F-027: the server kept saying "in progress"; the reviewer can ask once more, the field stays assessable. -->
          <div>
            <button
              hlmBtn
              qaBtn
              tone="ai"
              size="sm"
              type="button"
              class="-ml-3"
              [loading]="checking()"
              data-testid="ai-check-again"
              (click)="checkAgain()"
            >
              Check again
            </button>
          </div>
        }
      }
    }
    </div>
  `,
})
export class AiChip {
  readonly vm = input.required<AiChipVm>();
  /** Third-Party Broker and ADMIN read it without acting on it. */
  readonly readOnly = input(false);
  readonly copyToComment = output<string>();
  /** Once, when the chip is first visible (or right away where visibility cannot be observed). */
  readonly shown = output<string>();

  protected readonly expanded = signal(false);
  private static seq = 0;
  private readonly uid = ++AiChip.seq;
  protected readonly whyId = `ai-why-${this.uid}`;
  protected readonly moreId = `ai-more-${this.uid}`;
  protected readonly useId = `ai-use-${this.uid}`;

  private readonly available = computed(() => {
    const vm = this.vm();
    return vm.kind === 'available' ? vm : null;
  });
  /** Indicative suggestions are neutral: no green, amber or red (contract 2.0.0). */
  protected readonly badge = computed<QaBadgeStatus>(() => {
    const scored = scoredSignal(this.available()?.signal ?? 'indicative');
    return scored === null ? 'neutral' : SIGNAL_BADGE[scored];
  });
  protected readonly indicative = computed(() => this.available()?.indicative ?? null);
  /** Dot colour of the verdict badge (green / amber / red); null for an indicative suggestion. */
  protected readonly dot = computed(() => {
    const scored = scoredSignal(this.available()?.signal ?? 'indicative');
    return scored === null ? null : DOT[scored];
  });
  protected readonly meta = computed(() => this.available()?.meta ?? null);
  protected readonly fmt = formatNumber;
  protected readonly headline = computed(() => this.available()?.headline ?? null);
  protected readonly quote = computed(() => this.available()?.quote ?? null);
  protected readonly explanation = computed(() => this.available()?.explanation ?? '');
  protected readonly explanationBlocks = computed(() => explanationBlocks(this.explanation()));
  protected readonly source = computed(() => this.available()?.source ?? null);
  protected isLink(value: string): boolean {
    return /^https?:\/\//i.test(value);
  }
  protected readonly mark = computed(() => this.available()?.reviewerMark ?? null);
  /**
   * F-068: every suggestion with something to explain starts collapsed (it was only a green Impact Area; the open
   * reasoning took 51 % of "General information" at 1440 px and 60 % on a phone).
   */
  protected readonly collapsible = computed(() => {
    const vm = this.available();
    return vm !== null && !!(vm.explanation || vm.quote || vm.source);
  });
  protected readonly reason = computed(() => {
    const vm = this.vm();
    return vm.kind === 'unavailable' ? vm.reason : '';
  });
  /** F-027: a suggestion that never came, past the last re-read; the page's store reads it again. */
  protected readonly retry = computed(() => {
    const vm = this.vm();
    return vm.kind === 'unavailable' && vm.retry === true && this.store !== null;
  });
  protected readonly checking = signal(false);
  private readonly store = inject(AiSuggestionsStore, { optional: true });
  /** The chip has been on screen: `shown` goes out as soon as it holds a suggestion (also after "in progress"). */
  private readonly visible = signal(false);

  protected async checkAgain(): Promise<void> {
    if (this.checking() || this.store === null) return;
    this.checking.set(true);
    try {
      await this.store.checkAgain();
    } finally {
      this.checking.set(false);
    }
  }

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const destroyRef = inject(DestroyRef);
    // `shown` once per suggestion: when a visible chip holds one, including a chip that turned from "in progress"
    // into a suggestion while on screen (F-027 re-reads). The store also sends it only once per suggestion.
    let emittedFor: string | null = null;
    effect(() => {
      const vm = this.vm();
      if (!this.visible() || vm.kind !== 'available' || emittedFor === vm.suggestionId) return;
      emittedFor = vm.suggestionId;
      this.shown.emit(vm.fieldKey);
    });
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined') {
        this.visible.set(true);
        return;
      }
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          this.visible.set(true);
        }
      });
      observer.observe(host.nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
