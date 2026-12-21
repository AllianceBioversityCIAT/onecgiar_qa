import { NgTemplateOutlet } from '@angular/common';
import { Component, booleanAttribute, computed, input, numberAttribute, output } from '@angular/core';
import { QaLoadingImports } from '../../../ui';

/** The server filter values (design § 6) a link of the card applies. */
export type LeadDecisionFilter = 'disagreed' | 'accepted_unchanged';

/** What the card draws: plain numbers, already read from the worklist counters (the wiring is the page's). */
export interface LeadDecisionCardInput {
  readonly disagreedPending: number;
  readonly acceptedUnchangedPending: number;
  readonly decided: number;
  readonly total: number;
}

/**
 * LWC-R-5: the Lead's round-2 progress. The big number is what still needs a decision; the bar is `decided / total`.
 * The two links emit the filter value to apply; with nothing pending they are plain text (no empty filter). Same frame
 * as the ring card beside it, so the skeleton matches it. Never colour alone: every figure has its words.
 */
@Component({
  selector: 'qa-lead-decision-card',
  imports: [NgTemplateOutlet, QaLoadingImports],
  host: { class: 'block' },
  template: `
    @if (loading()) {
      <qa-loading label="Loading your decisions" class="block">
        <section
          data-testid="lead-decision-card-skeleton"
          class="flex flex-col gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-4 shadow-(--shadow-card) sm:px-5"
        >
          <qa-skeleton class="h-5 w-48 rounded"></qa-skeleton>
          <qa-skeleton class="h-10 w-24 rounded"></qa-skeleton>
          <qa-skeleton class="h-2 w-full rounded-full"></qa-skeleton>
          <qa-skeleton class="h-4 w-56 rounded"></qa-skeleton>
        </section>
      </qa-loading>
    } @else {
      <section
        data-testid="lead-decision-card"
        aria-labelledby="lead-decision-title"
        class="flex flex-col gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-4 shadow-(--shadow-card) sm:px-5"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="lead-decision-title" class="m-0 flex items-baseline gap-2 text-(--text)">
            <span data-testid="lead-pending" class="text-(length:--fs-26) font-semibold leading-none tabular-nums">{{ pending() }}</span>
            <span class="text-(length:--fs-15) font-semibold">comments still need your decision</span>
          </h2>
          <p data-testid="lead-decided" class="m-0 text-(length:--fs-13) text-(--text-2)">
            <span class="font-semibold text-(--text) tabular-nums">{{ decided() }}</span> of
            <span class="tabular-nums">{{ total() }}</span> decided
          </p>
        </div>

        <div
          role="progressbar"
          aria-label="Comments decided"
          aria-valuemin="0"
          aria-valuemax="100"
          [attr.aria-valuenow]="percent()"
          [attr.aria-valuetext]="decided() + ' of ' + total() + ' decided'"
          class="h-2 w-full overflow-hidden rounded-full bg-(--surface-4)"
        >
          <div data-testid="lead-bar" class="h-full rounded-full bg-(--primary)" [style.width.%]="percent()"></div>
        </div>

        <ul class="m-0 flex list-none flex-col gap-2 p-0 text-(length:--fs-14) font-medium sm:flex-row sm:flex-wrap">
          <li class="flex min-w-0 max-sm:w-full">
            @if (disagreedPending() > 0) {
              <button
                type="button"
                data-testid="lead-link-disagreed"
                class="inline-flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-(--st-indigo-bg) px-3 py-2 text-left text-(--st-indigo-fg) hover:brightness-95 focus-visible:shadow-(--focus-ring) focus-visible:outline-none sm:min-h-9 sm:w-auto"
                (click)="filter.emit('disagreed')"
              >
                <span class="font-bold tabular-nums">{{ disagreedPending() }}</span>
                <span> the program disagreed</span>
              </button>
            } @else {
              <span data-testid="lead-text-disagreed" class="inline-flex min-h-11 items-center gap-2 px-3 py-2 text-(--text-3) sm:min-h-9">
                <span class="font-bold tabular-nums">{{ disagreedPending() }}</span>
                <span> the program disagreed</span>
              </span>
            }
          </li>
          <li class="flex min-w-0 max-sm:w-full">
            @if (acceptedUnchangedPending() > 0) {
              <button
                type="button"
                data-testid="lead-link-accepted-unchanged"
                class="inline-flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-(--st-editing-bg) px-3 py-2 text-left text-(--warning) hover:brightness-95 focus-visible:shadow-(--focus-ring) focus-visible:outline-none sm:min-h-9 sm:w-auto"
                (click)="filter.emit('accepted_unchanged')"
              >
                <ng-container [ngTemplateOutlet]="warnIcon" />
                <span class="font-bold tabular-nums">{{ acceptedUnchangedPending() }}</span>
                <span> accepted, value unchanged</span>
              </button>
            } @else {
              <span data-testid="lead-text-accepted-unchanged" class="inline-flex min-h-11 items-center gap-2 px-3 py-2 text-(--text-3) sm:min-h-9">
                <ng-container [ngTemplateOutlet]="warnIcon" />
                <span class="font-bold tabular-nums">{{ acceptedUnchangedPending() }}</span>
                <span> accepted, value unchanged</span>
              </span>
            }
          </li>
        </ul>
        <ng-template #warnIcon>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
        </ng-template>

        <p class="m-0 text-pretty text-(length:--fs-12) text-(--text-3)">
          Goes down to 0 as you choose Agree with the program, Escalate to TPB or Not implemented.
        </p>
      </section>
    }
  `,
})
export class LeadDecisionCard {
  readonly disagreedPending = input(0, { transform: numberAttribute });
  readonly acceptedUnchangedPending = input(0, { transform: numberAttribute });
  readonly decided = input(0, { transform: numberAttribute });
  readonly total = input(0, { transform: numberAttribute });
  /** The list is loading: the same skeleton as the ring. */
  readonly loading = input(false, { transform: booleanAttribute });

  /** The filter value a link applies (the page sets that filter only). */
  readonly filter = output<LeadDecisionFilter>();

  protected readonly pending = computed(() => this.disagreedPending() + this.acceptedUnchangedPending());
  /** Of the comments the Lead can decide, how many are decided; 0..100. */
  protected readonly percent = computed(() => {
    const total = this.total();
    if (total <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((this.decided() / total) * 100)));
  });
}
