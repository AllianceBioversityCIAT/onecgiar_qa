import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { QaButtonImports, QaLoadingImports } from '../../../ui';
import { formatNumber } from './cycle.logic';
import { earlyStripLabel, earlyStripWhole, readyCounts } from './early-groups';
import { EarlyMove } from './early-move';
import { earlyReasonText } from './load.copy';

/**
 * @akili-spec changes/move-ahead-early (front contract § 1, mockup state 1)
 * Foot of the step-2 card (programs step in progress): how many groups are ready to move ahead to step 3 and the way
 * into the drawer. It reads the timeline's readiness matrix when it shows. Outside the Cycle view (no `EarlyMove`) it
 * renders nothing. Sits above the card's stretched step button (`relative z-10`).
 */
@Component({
  selector: 'qa-cycle-early-strip',
  imports: [NgTemplateOutlet, QaButtonImports, QaLoadingImports],
  host: { class: 'relative z-10 block w-full' },
  template: `
    @if (early) {
      @let s = state();
      @if (!s || (s.status === 'loading' && !s.readiness)) {
        <qa-loading label="Checking which groups are ready" class="block w-full">
          <div data-testid="early-strip-skeleton" class="flex w-full flex-col items-start gap-2 rounded-lg border border-(--tint-border) bg-(--tint) px-2.5 py-2">
            <qa-skeleton class="h-3 w-28 max-w-full" />
            <qa-skeleton class="h-8 w-36 max-w-full rounded-lg" />
          </div>
        </qa-loading>
      } @else if (s.status === 'error') {
        <div role="alert" class="flex w-full flex-col items-start gap-1 rounded-lg bg-(--st-editing-bg) px-2.5 py-2 text-(length:--fs-12) leading-[1.45] text-(--st-editing-fg)">
          <span>{{ s.message }}</span>
          @if (s.retry) {
            <button hlmBtn qaBtn tone="link" size="sm" flush="start" type="button" (click)="retry()">Try again</button>
          }
        </div>
      } @else if (readiness(); as r) {
        <div class="flex w-full flex-col items-start gap-1.5" [attr.aria-busy]="s.status === 'loading' || null">
          @if (r.totals.moved) {
            <span class="text-(length:--fs-12) text-(--text-3)"><span class="font-(family-name:--qa-mono) font-semibold text-(--text) tabular-nums">{{ fmt(r.totals.moved) }}</span> moved ahead to step 3</span>
          }
          @if (!r.available) {
            <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">{{ reason() }}</p>
            <ng-container [ngTemplateOutlet]="refresh" />
          } @else if (label(); as l) {
            <div data-testid="early-strip" class="flex w-full flex-col items-start gap-1.5 rounded-lg border border-(--tint-border) bg-(--tint) px-2.5 py-2">
              <p class="m-0 text-(length:--fs-12) leading-[1.45] text-(--text-2)">
                <span class="font-bold text-(--accent)">{{ l }}</span>
                @if (whole(); as w) {
                  <span class="text-(--text-3)"> · <span data-testid="early-strip-whole">{{ w }}</span></span>
                }
              </p>
              <!-- The groups count what can move; "not resubmitted" is the whole timeline's (per group: in the drawer). -->
              @if (r.totals.waiting) {
                <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)"><span class="font-(family-name:--qa-mono) tabular-nums">{{ fmt(r.totals.waiting) }}</span> not resubmitted in this timeline</p>
              }
              <!-- aria-disabled, never disabled: an accepted move starts a load (no move while it runs) and the drawer then
                   hands the focus back to this button; a disabled button cannot take it and the focus fell to <body>. -->
              <button hlmBtn qaBtn tone="tonal" size="sm" type="button" [attr.aria-disabled]="!early.canMove() || null" (click)="open()" class="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                Move ahead early
              </button>
            </div>
          } @else if (nothingLeft()) {
            <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">Nothing left to move</p>
            <ng-container [ngTemplateOutlet]="refresh" />
          } @else {
            <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">
              No group is fully resubmitted yet@if (r.totals.waiting) { · <span class="font-(family-name:--qa-mono) tabular-nums">{{ fmt(r.totals.waiting) }}</span> not resubmitted in this timeline}
            </p>
            <ng-container [ngTemplateOutlet]="refresh" />
          }
        </div>
      }
      <!-- No action to offer: results keep coming back, so the admin can ask again without reloading the page. -->
      <ng-template #refresh>
        <button hlmBtn qaBtn tone="link" size="sm" flush="start" type="button" [loading]="state()?.status === 'loading'" (click)="retry()">Refresh</button>
      </ng-template>
    }
  `,
})
export class EarlyReadyStrip {
  /** Server id of the timeline. */
  readonly apiId = input.required<number>();

  protected readonly early = inject(EarlyMove, { optional: true });
  protected readonly fmt = formatNumber;

  protected readonly state = computed(() => this.early?.stateOf(this.apiId()) ?? null);
  protected readonly readiness = computed(() => {
    const s = this.state();
    return s && s.status !== 'error' ? s.readiness : null;
  });
  private readonly counts = computed(() => {
    const r = this.readiness();
    return r ? readyCounts(r.cells) : null;
  });
  protected readonly label = computed(() => {
    const c = this.counts();
    return c ? earlyStripLabel(c) : null;
  });
  protected readonly whole = computed(() => {
    const c = this.counts();
    return c ? earlyStripWhole(c) : null;
  });
  /** Every candidate already moved (or the timeline has none): no group can become ready any more. */
  protected readonly nothingLeft = computed(() => {
    const r = this.readiness();
    if (!r) return false;
    const t = r.totals;
    return !r.cells.length || t.resubmitted + t.carried + t.waiting === 0;
  });
  protected readonly reason = computed(() => {
    const r = this.readiness();
    return r ? earlyReasonText(r.reason, r.roundOneOpen) : '';
  });

  constructor() {
    // "Call the matrix read when the step-2 card opens" (front contract, review first § 1).
    effect(() => {
      const id = this.apiId();
      untracked(() => void this.early?.ensure(id));
    });
  }

  protected open(): void {
    if (this.early?.canMove()) this.early.openDrawerFor(this.apiId());
  }

  protected retry(): void {
    void this.early?.read(this.apiId());
  }
}
