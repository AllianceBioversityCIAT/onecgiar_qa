import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { QaButtonImports, QaLoadingImports } from '../../../ui';
import { formatNumber } from './cycle.logic';
import { CHAIN_NOT_READY, EARLY_COPY, EarlyKind, unavailableText } from './early-copy';
import { earlyStripLabel, earlyStripWhole, readyCounts } from './early-groups';
import { EarlyMove } from './early-move';
import { RoundTwoChoice } from './round-two-choice';
import { StepTwoMove } from './step-two-move';

/** Catch-up strip while the timeline's Round 2 holds no result (round-two-sync-guard RSG-R-1). */
const ROUND_TWO_EMPTY = 'Nothing in Round 2 yet. Lead assessors have no results to review.';
/** Catch-up strip, nothing to move and Round 2 empty: a sync may still bring new results, so no "no review needed" claim (RBC-R-6). */
const NO_REVIEW_NEEDED = 'No resubmitted results to bring back.';

/**
 * @akili-spec changes/move-ahead-early (front contract § 1, mockup state 1)
 * @akili-spec changes/move-ahead-early-step-two (front contract § 1, § 5)
 * Foot of a step card: how many groups are ready to move ahead to the next step and the way into the drawer. It reads
 * the timeline's readiness matrix when it shows. One strip for both moves (`kind`):
 * - `step-three` (default), on the step-2 card: programs → Lead assessors. `chained` when it shows while step 1 is
 *   still in force (only what an early move put in step 2 can go on).
 * - `step-two`, on the step-1 card: assessors → programs. `quiet` once step 1 closed: only what moved is told.
 * - `catch-up`, on the Lead card while its step is in progress: brings the timeline's own resubmitted results into round 2
 *   (`changes/round-two-move-existing-only`). It reads fresh on mount, so a cached step-2 answer is never shown on it.
 * Outside the Cycle view (no `EarlyMove` / `StepTwoMove`) it renders nothing. Sits above the card's stretched step
 * button (`relative z-10`).
 */
@Component({
  selector: 'qa-cycle-early-strip',
  imports: [NgTemplateOutlet, QaButtonImports, QaLoadingImports],
  host: { class: 'relative z-10 block w-full', '[class.hidden]': 'silent()' },
  template: `
    @if (shown(); as m) {
      @let s = state();
      @if (quiet()) {
        <!-- Step 1 closed and step 2 not open yet: no move to offer from here, only what went ahead. -->
        @if (readiness()?.totals.moved; as moved) {
          <span class="text-(length:--fs-12) text-(--text-3)"><span class="font-(family-name:--qa-mono) font-semibold text-(--text) tabular-nums">{{ fmt(moved) }}</span> moved ahead to step {{ copy().to }}</span>
        }
      } @else if (!s || (s.status === 'loading' && !s.readiness) || awaitingFresh()) {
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
            <span class="text-(length:--fs-12) text-(--text-3)"><span class="font-(family-name:--qa-mono) font-semibold text-(--text) tabular-nums">{{ fmt(r.totals.moved) }}</span> moved ahead to step {{ copy().to }}</span>
          }
          @if (!r.available) {
            <ng-container [ngTemplateOutlet]="roundTwoNote" />
            <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">{{ reason() }}</p>
            <ng-container [ngTemplateOutlet]="refresh" />
          } @else if (label(); as l) {
            <ng-container [ngTemplateOutlet]="roundTwoNote" />
            <div data-testid="early-strip" class="flex w-full flex-col items-start gap-1.5 rounded-lg border border-(--tint-border) bg-(--tint) px-2.5 py-2">
              <p class="m-0 text-(length:--fs-12) leading-[1.45] text-(--text-2)">
                <span class="font-bold text-(--accent)">{{ l }}</span>
                @if (whole(); as w) {
                  <span class="text-(--text-3)"> · <span data-testid="early-strip-whole">{{ w }}</span></span>
                }
              </p>
              <!-- The groups count what can move; what holds the others is the whole timeline's (per group: in the drawer). -->
              @if (holding(); as h) {
                <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">{{ h }}</p>
              }
              <!-- aria-disabled, never disabled: an accepted move closes the drawer, which then hands the focus back to
                   this button; a disabled button cannot take it and the focus fell to <body>. -->
              @if (kind() !== 'catch-up') {
                <ng-container [ngTemplateOutlet]="action" />
              }
            </div>
          } @else if (nothingLeft()) {
            <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">{{ emptyCatchUp() ? NO_REVIEW_NEEDED : 'Nothing left to move' }}</p>
            @if (kind() !== 'catch-up') {
              <ng-container [ngTemplateOutlet]="refresh" />
            }
          } @else {
            <ng-container [ngTemplateOutlet]="roundTwoNote" />
            <p class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">
              {{ copy().noneReady }}@if (holding(); as h) { · {{ h }}}
            </p>
            @if (kind() !== 'catch-up') {
              <ng-container [ngTemplateOutlet]="refresh" />
            }
          }
          <!-- Catch-up only: the button is outside the sub-branches, so a re-read that switches the sub-branch keeps this
               node and the focus can return to it (RBC-N-2, DD-11). Refresh only when no group is ready. -->
          @if (kind() === 'catch-up' && r.available) {
            <ng-container [ngTemplateOutlet]="action" />
            @if (!label()) {
              <ng-container [ngTemplateOutlet]="refresh" />
            }
          }
        </div>
      }
      <!-- Round 2 is known to be empty (round-two-sync-guard, catch-up only): text carries the meaning, the tone is the tag's amber. -->
      <ng-template #roundTwoNote>
        @if (emptyCatchUp()) {
          <p role="status" class="qa-tag qa-tag--warn m-0 w-full whitespace-normal leading-[1.45] text-pretty">{{ ROUND_TWO_EMPTY }}</p>
        }
      </ng-template>
      <!-- aria-disabled, never disabled: an accepted move closes the drawer, which then hands the focus back to
           this button; a disabled button cannot take it and the focus fell to <body>. -->
      <ng-template #action>
        <button #actionButton hlmBtn qaBtn tone="tonal" size="sm" type="button" [attr.aria-disabled]="!m.canMove() || null" (click)="open()" class="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          {{ copy().action }}
        </button>
      </ng-template>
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
  /** Which early move this strip offers: step 2 → 3 (default), step 1 → 2, or the round-2 catch-up. */
  readonly kind = input<EarlyKind>('step-three');
  /** The Lead card knows Round 2 is empty: only the catch-up strip tells it (round-two-sync-guard RSG-R-6). */
  readonly roundTwoEmpty = input(false);
  /** The empty-Round-2 notice applies to the catch-up strip only (RSG-R-6). */
  protected readonly emptyCatchUp = computed(() => this.roundTwoEmpty() && this.kind() === 'catch-up');
  protected readonly ROUND_TWO_EMPTY = ROUND_TWO_EMPTY;
  protected readonly NO_REVIEW_NEEDED = NO_REVIEW_NEEDED;
  /** Step 2 → 3 shown while step 1 is in force: only groups an early move already put in step 2 can go on. */
  readonly chained = input(false);
  /** Only tell what moved (no move, no reason): the step-1 card after its step closed. */
  readonly quiet = input(false);

  private readonly early = inject(EarlyMove, { optional: true });
  private readonly stepTwo = inject(StepTwoMove, { optional: true });
  /** The round-2 choice drawer of the Cycle view; absent outside it, where the catch-up opens the matrix drawer directly. */
  private readonly choice = inject(RoundTwoChoice, { optional: true });
  /** The catch-up's button, rendered once outside the readiness sub-branches: it is the choice drawer's return target (RBC-N-2). */
  private readonly actionButton = viewChild<ElementRef<HTMLButtonElement>>('actionButton');
  protected readonly fmt = formatNumber;
  protected readonly copy = computed(() => EARLY_COPY[this.kind()]);

  /** The service of this strip's move (`null` outside the Cycle view). */
  protected readonly mover = computed(() => (this.kind() === 'step-two' ? this.stepTwo : this.early));

  /** The server does not serve this move at all (a back older than this front): nothing to tell, nothing to retry. */
  private readonly absent = computed(() => {
    const s = this.state();
    return s?.status === 'error' && s.absent === true;
  });
  /** What the template renders from: nothing when the move does not exist on the server. */
  protected readonly shown = computed(() => (this.absent() ? null : this.mover()));
  /** The strip takes no room in the card: quiet with nothing moved, or a move the server does not have. */
  protected readonly silent = computed(() => this.absent() || (this.quiet() && !this.readiness()?.totals.moved));

  protected readonly state = computed(() => this.mover()?.stateOf(this.apiId()) ?? null);
  protected readonly readiness = computed(() => {
    const s = this.state();
    return s && s.status !== 'error' ? s.readiness : null;
  });
  private readonly allowWaiting = computed(() => this.kind() === 'catch-up');
  /** The timeline whose fresh read (this mount's) has landed: the catch-up shows nothing before it (DD-8). */
  private readonly freshFor = signal<number | null>(null);
  protected readonly awaitingFresh = computed(() => this.kind() === 'catch-up' && this.freshFor() !== this.apiId());
  private readonly counts = computed(() => {
    const r = this.readiness();
    return r ? readyCounts(r.cells, this.allowWaiting()) : null;
  });
  protected readonly label = computed(() => {
    const c = this.counts();
    return c ? earlyStripLabel(c) : null;
  });
  protected readonly whole = computed(() => {
    const c = this.counts();
    // Catch-up: a ready program may be only partly brought in, so "whole programs" would mislead (J-B).
    return c && this.kind() !== 'catch-up' ? earlyStripWhole(c) : null;
  });
  /**
   * What holds the timeline's other groups, each count on its own (they are disjoint): "N not resubmitted in this
   * timeline", or "N not assessed in this timeline · M would not finish".
   */
  protected readonly holding = computed(() => {
    const t = this.readiness()?.totals;
    if (!t) return null;
    const [notBack, wouldNotFinish] = 'assessed' in t ? [t.notAssessed, t.wouldNotFinish] : [t.waiting, 0];
    const parts = [
      notBack ? `${formatNumber(notBack)} ${this.copy().waiting} in this timeline` : '',
      wouldNotFinish ? `${formatNumber(wouldNotFinish)} would not finish` : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
  });
  /** Every candidate already moved (or the timeline has none): no group can become ready any more. */
  protected readonly nothingLeft = computed(() => {
    const r = this.readiness();
    if (!r) return false;
    const t = r.totals;
    const candidates = 'assessed' in t ? t.assessed + t.notAssessed + t.wouldNotFinish : t.resubmitted + t.carried + t.waiting;
    return !r.cells.length || candidates === 0;
  });
  protected readonly reason = computed(() => {
    const r = this.readiness();
    if (!r) return '';
    // While step 1 is in force the server still answers "not the programs step": what the admin waits for is a resubmission.
    if (this.chained() && r.reason === 'STEP_NOT_PROGRAMS') return CHAIN_NOT_READY;
    return unavailableText(this.kind(), r);
  });

  constructor() {
    // "Call the readiness read when the step card opens" (front contracts, review first § 1).
    effect(() => {
      const id = this.apiId();
      const mover = this.mover();
      const catchUp = this.kind() === 'catch-up';
      untracked(() => {
        if (!catchUp) return void mover?.ensure(id);
        // Fresh on mount: the cache is per timeline and may hold the step-2 strip's answer (DD-8).
        void mover?.read(id).then(() => this.freshFor.set(id));
      });
    });
  }

  protected open(): void {
    const mover = this.mover();
    if (!mover?.canMove()) return;
    if (this.kind() !== 'catch-up') return mover.openDrawerFor(this.apiId());
    // The catch-up opens the choice drawer; without it (a strip outside the Cycle view) the step-three mover with the flag (P-2, P-10).
    if (this.choice) this.choice.openFor(this.apiId(), this.actionButton()?.nativeElement ?? null);
    else this.early?.openDrawerFor(this.apiId(), true);
  }

  protected retry(): void {
    void this.mover()?.read(this.apiId());
  }
}
