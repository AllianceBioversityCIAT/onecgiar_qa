import { Component, booleanAttribute, computed, input } from '@angular/core';
import type { WorklistRoundTwoLead } from '../../../core/api/assessment.models';
import { QaLoadingImports } from '../../../ui';
import { donutSegments } from '../../sp/sp-summary';

/** One part of the Lead round-2 ring. */
export interface RoundTwoLeadSlice {
  readonly key: keyof WorklistRoundTwoLead;
  readonly label: string;
  readonly count: number;
  /** 0..1 of the counted results. */
  readonly share: number;
  /** `60%`, or `<1%` for a share that rounds to zero. */
  readonly percent: string;
  /** A CSS colour of the app's tokens, so it follows light and dark. */
  readonly color: string;
}

export interface RoundTwoLeadSummary {
  /** The three buckets added up (may be less than the round-2 results: front-contract § 2). */
  readonly counted: number;
  readonly slices: readonly RoundTwoLeadSlice[];
}

/**
 * Fixed order and colours, never by count. Validated = the green of Quality Assessed; Escalated = the TPB indigo (an
 * escalated result goes to the TPB, like the Pending for TPB review badge); Not yet assessed = the slate of Pending.
 * Same tokens as the SP ring (sp-summary.ts), so a colour means the same on both pages.
 */
const SLICES: readonly { readonly key: keyof WorklistRoundTwoLead; readonly label: string; readonly color: string }[] = [
  { key: 'validated', label: 'Validated in round 2', color: 'var(--st-approved-fg)' },
  { key: 'escalated', label: 'Escalated', color: 'var(--st-indigo-fg)' },
  { key: 'notYetAssessed', label: 'Not yet assessed', color: 'var(--st-pending-fg)' },
];

/**
 * QA-03 (MG via the QA task list, agreed with Santi): the Lead's round-2 review as three parts. `null` = nothing to
 * show: an older server (no `roundTwoLead`) or no round-2 result counted yet (`{0,0,0}`: round 2 not loaded).
 */
export function roundTwoLeadSummary(counts: WorklistRoundTwoLead | undefined): RoundTwoLeadSummary | null {
  if (!counts) return null;
  const counted = SLICES.reduce((sum, s) => sum + (counts[s.key] ?? 0), 0);
  if (counted <= 0) return null;
  const slices = SLICES.map((s) => {
    const count = counts[s.key] ?? 0;
    const share = count / counted;
    return { key: s.key, label: s.label, count, share, percent: percentOf(share), color: s.color };
  });
  return { counted, slices };
}

function percentOf(share: number): string {
  const rounded = Math.round(share * 100);
  return rounded === 0 && share > 0 ? '<1%' : `${rounded}%`;
}

const RING_R = 50;
const RING_STROKE = 14;
const RING_GAP = 2;

/**
 * QA-03: how the Lead's round-2 review is going (Validated in round 2 / Escalated / Not yet assessed), as numbers and a
 * ring, so MG tells "reviewed and validated" from "not reviewed". Same ring and legend as the SP overview (QA-23,
 * sp-results-summary.ts). The server counts it over the caller's whole scope, so filters never change it. The ring is
 * drawing only (`aria-hidden`): the legend names every part with its count and share.
 */
@Component({
  selector: 'qa-round-two-lead-summary',
  imports: [QaLoadingImports],
  host: { class: 'block' },
  template: `
    <section
      data-testid="round-two-lead"
      aria-labelledby="round-two-lead-title"
      class="rounded-xl border border-(--border) bg-(--surface) px-4 py-4 shadow-(--shadow-card) sm:px-5"
    >
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 id="round-two-lead-title" class="m-0 text-(length:--fs-15) font-semibold text-(--text)">Lead review in round 2</h2>
        <p class="m-0 text-pretty text-(length:--fs-12) text-(--text-3)">
          Results in round 2 of this timeline.@if (filtered()) {
            Filters do not change these numbers.
          }
        </p>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-4">
        <div class="relative size-[6.5rem] flex-none">
          <svg aria-hidden="true" viewBox="0 0 120 120" class="block size-full overflow-visible">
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
                  [attr.data-slice]="s.key"
                >
                  <title>{{ s.label }}: {{ s.count }} ({{ s.percent }})</title>
                </circle>
              }
            </g>
          </svg>
          <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none" aria-hidden="true">
            <span class="text-(length:--fs-20) font-semibold text-(--text)">{{ summary().counted }}</span>
            <span class="mt-0.5 text-(length:--fs-11) text-(--text-3)">{{ summary().counted === 1 ? 'result' : 'results' }}</span>
          </div>
        </div>
        <ul
          data-testid="round-two-lead-legend"
          aria-label="Lead review in round 2"
          class="m-0 flex min-w-0 max-w-[24rem] flex-[1_1_12rem] list-none flex-col gap-1.5 p-0"
        >
          @for (s of summary().slices; track s.key) {
            <li [qaReveal]="$index" [attr.data-key]="s.key" class="flex min-w-0 items-baseline gap-2 text-(length:--fs-13)">
              <span aria-hidden="true" class="mt-[0.3em] size-[0.77em] flex-none self-start rounded-[3px]" [style.background]="s.color"></span>
              <span class="min-w-0 flex-1 text-pretty text-(--text-2)">{{ s.label }}</span>
              <span class="font-semibold text-(--text) tabular-nums">{{ s.count }}</span>
              <span class="min-w-[3ch] text-right text-(--text-3) tabular-nums">{{ s.percent }}</span>
            </li>
          }
        </ul>
      </div>
    </section>
  `,
})
export class RoundTwoLeadSummaryCard {
  /** Already checked by `roundTwoLeadSummary` (not null). */
  readonly summary = input.required<RoundTwoLeadSummary>();
  /** A filter is on: the card says it does not follow them. */
  readonly filtered = input(false, { transform: booleanAttribute });

  protected readonly ringR = RING_R;
  protected readonly ringStroke = RING_STROKE;
  /** Every part keeps its legend line; only the parts with results draw on the ring. */
  protected readonly ring = computed(() => {
    const drawn = this.summary().slices.filter((s) => s.count > 0);
    const segments = donutSegments(
      drawn.map((s) => s.share),
      RING_R,
      RING_GAP,
    );
    return drawn.map((s, i) => ({ ...s, ...segments[i] }));
  });
}
