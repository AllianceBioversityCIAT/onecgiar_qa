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

/** The overview band while the results load: same card, two tiles, the ring and three legend lines. */
@Component({
  selector: 'qa-sp-results-summary-skeleton',
  imports: [QaLoadingImports],
  host: { class: 'block' },
  template: `
    <qa-loading label="Loading the overview" class="block rounded-xl border border-(--border) bg-(--surface) px-4 py-4 sm:px-5">
      <qa-skeleton class="h-4 w-48 max-w-full" />
      <div class="mt-3 flex flex-wrap items-center gap-x-8 gap-y-4">
        <div class="grid min-w-0 flex-[1_1_18rem] grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          @for (i of tiles; track i) {
            <div class="flex flex-col gap-2 rounded-lg bg-(--surface-3) px-3 py-2.5">
              <qa-skeleton class="h-3 w-28 max-w-full" />
              <qa-skeleton class="h-6 w-16" />
            </div>
          }
        </div>
        <div class="flex min-w-0 flex-[1_1_20rem] flex-wrap items-center gap-4">
          <qa-skeleton class="size-[6.5rem] flex-none rounded-full" />
          <div class="flex min-w-0 flex-[1_1_10rem] flex-col gap-2.5">
            @for (i of legend; track i) {
              <qa-skeleton class="h-3 w-full max-w-[220px]" />
            }
          </div>
        </div>
      </div>
    </qa-loading>
  `,
})
export class SpResultsSummarySkeleton {
  protected readonly tiles = [0, 1];
  protected readonly legend = [0, 1, 2];
}
