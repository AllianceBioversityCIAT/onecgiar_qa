import { Component, booleanAttribute, computed, input } from '@angular/core';
import type { SpResultRow } from '../../core/api/sp.models';
import { QaLoadingImports } from '../../ui';
import { donutSegments, summarizeResults } from './sp-summary';

/** Radius and stroke of the QA status ring, in viewBox units (120 × 120). */
const RING_R = 50;
const RING_STROKE = 14;
const RING_GAP = 2;

/**
 * QA-23 (Ángel's list, approved 14-Dec), like the old platform's dashboard: how many results have comments, how
 * many comments there are and how many the program answered, and its results by QA status as a ring with a legend.
 * Fed every result of the timeline (filters ignored). The ring is drawing only (`aria-hidden`): the legend list
 * names every status with its count and share, so nothing is read from colour alone.
 */
@Component({
  selector: 'qa-sp-results-summary',
  imports: [QaLoadingImports],
  host: { class: 'block' },
  template: `
    <section
      data-testid="sp-summary"
      aria-labelledby="sp-summary-title"
      class="rounded-xl border border-(--border) bg-(--surface) px-4 py-4 shadow-(--shadow-card) sm:px-5"
    >
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 id="sp-summary-title" class="m-0 text-(length:--fs-15) font-semibold text-(--text)">Overview</h2>
        <p class="m-0 text-pretty text-(length:--fs-12) text-(--text-3)">
          Every result of this timeline.@if (filtered()) {
            Filters do not change these numbers.
          }
        </p>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-x-8 gap-y-4">
        <dl class="m-0 grid min-w-0 flex-[1_1_18rem] grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          <div [qaReveal]="0" data-testid="sp-summary-with-comments" class="flex flex-col gap-1 rounded-lg bg-(--surface-3) px-3 py-2.5">
            <dt class="text-(length:--fs-12) font-medium text-(--text-3)">Results with comments</dt>
            <dd class="m-0 flex flex-wrap items-baseline gap-x-1.5">
              <span class="text-(length:--fs-26) leading-none font-semibold text-(--text)">{{ summary().withComments }}</span>
              <span class="text-(length:--fs-12) text-(--text-3)">of {{ summary().results }} {{ summary().results === 1 ? 'result' : 'results' }}</span>
            </dd>
          </div>
          <div [qaReveal]="1" data-testid="sp-summary-comments" class="flex flex-col gap-1 rounded-lg bg-(--surface-3) px-3 py-2.5">
            <dt class="text-(length:--fs-12) font-medium text-(--text-3)">Comments</dt>
            <dd class="m-0 flex flex-wrap items-baseline gap-x-1.5">
              <span class="text-(length:--fs-26) leading-none font-semibold text-(--text)">{{ summary().comments }}</span>
              <span class="text-(length:--fs-12) text-(--text-3)">{{ summary().answered }} answered</span>
            </dd>
          </div>
        </dl>
        <!-- The legend goes under the ring when the row is too narrow for both (phones with large text). -->
        <div class="flex min-w-0 flex-[1_1_20rem] flex-wrap items-center gap-4">
          <div class="relative size-[6.5rem] flex-none">
            <svg aria-hidden="true" viewBox="0 0 120 120" class="block size-full">
              <g [attr.transform]="'rotate(-90 60 60)'">
                @for (s of ring(); track s.key) {
                  <circle
                    cx="60"
                    cy="60"
                    [attr.r]="ringR"
                    fill="none"
                    [attr.stroke]="s.color"
                    [attr.stroke-width]="ringStroke"
                    [attr.stroke-dasharray]="s.dash + ' ' + s.gap"
                    [attr.stroke-dashoffset]="s.offset"
                  >
                    <title>{{ s.label }}: {{ s.count }} ({{ s.percent }})</title>
                  </circle>
                }
              </g>
            </svg>
            <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none" aria-hidden="true">
              <span class="text-(length:--fs-20) font-semibold text-(--text)">{{ summary().results }}</span>
              <span class="mt-0.5 text-(length:--fs-11) text-(--text-3)">{{ summary().results === 1 ? 'result' : 'results' }}</span>
            </div>
          </div>
          <ul data-testid="sp-summary-legend" aria-label="Results by QA status" class="m-0 flex min-w-0 max-w-[24rem] flex-[1_1_10rem] list-none flex-col gap-1.5 p-0">
            @for (s of summary().slices; track s.key) {
              <li [qaReveal]="$index + 2" class="flex min-w-0 items-baseline gap-2 text-(length:--fs-13)">
                <!-- The swatch sits on the first line of a label that wraps (large text, phones). -->
                <span aria-hidden="true" class="size-[0.77em] flex-none self-start rounded-[3px] mt-[0.3em]" [style.background]="s.color"></span>
                <span class="min-w-0 flex-1 text-pretty text-(--text-2)">{{ s.label }}</span>
                <span class="font-semibold text-(--text) tabular-nums">{{ s.count }}</span>
                <span class="min-w-[3ch] text-right text-(--text-3) tabular-nums">{{ s.percent }}</span>
              </li>
            }
          </ul>
        </div>
      </div>
    </section>
  `,
})
export class SpResultsSummary {
  /** Every result of the timeline, filters ignored. */
  readonly rows = input.required<readonly SpResultRow[]>();
  /** A filter is on: the band says it does not follow them. */
  readonly filtered = input(false, { transform: booleanAttribute });

  protected readonly ringR = RING_R;
  protected readonly ringStroke = RING_STROKE;
  protected readonly summary = computed(() => summarizeResults(this.rows()));
  protected readonly ring = computed(() => {
    const slices = this.summary().slices;
    const segments = donutSegments(
      slices.map((s) => s.share),
      RING_R,
      RING_GAP,
    );
    return slices.map((s, i) => ({ ...s, ...segments[i] }));
  });
}

/** The overview band while the results load: same card, two tiles, the ring with its hole and four legend lines. */
@Component({
  selector: 'qa-sp-results-summary-skeleton',
  imports: [QaLoadingImports],
  host: { class: 'block' },
  template: `
    <qa-loading label="Loading the overview" class="block rounded-xl border border-(--border) bg-(--surface) px-4 py-4 sm:px-5">
      <!-- Ghost text (the real words, transparent on the shimmer): each line wraps where the real one does. -->
      <p class="m-0 text-(length:--fs-15) font-semibold"><span class="qa-sk inline text-transparent">Overview</span></p>
      <div class="mt-3 flex flex-wrap items-center gap-x-8 gap-y-4">
        <div class="grid min-w-0 flex-[1_1_18rem] grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          @for (label of tiles; track label) {
            <div class="flex flex-col gap-1 rounded-lg bg-(--surface-3) px-3 py-2.5">
              <p class="m-0 text-(length:--fs-12) font-medium">
                <span class="qa-sk inline text-transparent [box-decoration-break:clone]">{{ label }}</span>
              </p>
              <qa-skeleton class="h-(--fs-26) w-[2.5ch] text-(length:--fs-26)" />
            </div>
          }
        </div>
        <div class="flex min-w-0 flex-[1_1_20rem] flex-wrap items-center gap-4">
          <!-- The real ring: r 50 and stroke 14 in a 120 box, so 95% wide with a hole of 43/57 of its radius. -->
          <div class="flex size-[6.5rem] flex-none items-center justify-center">
            <qa-skeleton
              data-testid="sp-summary-skeleton-ring"
              class="size-[95%] rounded-full [mask-image:radial-gradient(closest-side,transparent_75.4%,#000_calc(75.4%+1px))]"
            />
          </div>
          <!-- Same list as the real legend (lines of 13 px text: swatch, name, count, share), so nothing jumps on load. -->
          <ul data-testid="sp-summary-skeleton-legend" class="m-0 flex min-w-0 max-w-[24rem] flex-[1_1_10rem] list-none flex-col gap-1.5 p-0">
            @for (w of legend; track $index) {
              <li class="flex min-h-[1lh] min-w-0 items-center gap-2 text-(length:--fs-13)">
                <qa-skeleton class="size-[0.77em] flex-none rounded-[3px]" />
                <span class="flex min-w-0 flex-1"><qa-skeleton class="h-[0.75em] max-w-full" [style.width]="w" /></span>
                <qa-skeleton class="h-[0.75em] w-[1.5ch] flex-none" />
                <qa-skeleton class="h-[0.75em] w-[3ch] flex-none" />
              </li>
            }
          </ul>
        </div>
      </div>
    </qa-loading>
  `,
})
export class SpResultsSummarySkeleton {
  protected readonly tiles = ['Results with comments', 'Comments'];
  /** Four lines of names as long as the usual ones ("Returned to program", "Auto-validated"…). */
  protected readonly legend = ['8.5rem', '10rem', '4rem', '7rem'];
}
