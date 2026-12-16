import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QaTooltip } from '../../../ui/tooltip/qa-tooltip';

export interface TypeProgressVm {
  /** Result type key for the Results link (`?type=`); the label when absent (prototype data). */
  readonly key?: string;
  readonly type: string;
  /** Results still in Round 1, in Round 2, and quality assessed. */
  readonly r1: number;
  readonly r2: number;
  readonly qa: number;
  readonly total: string;
  readonly qaText: string;
  /** F-056: Round 1 results nobody has signed off yet (pending or not finished, as the FR-13 reminder reads them). */
  readonly r1Pending: number;
  readonly r1PendingText: string;
  /** Share quality assessed (rows are sorted by it, least advanced first). */
  readonly pct: number;
}

/** Same colors as the rounds in the hero: indigo for Round 1, blue for Round 2, green for the final state. */
const BUCKETS = [
  { key: 'r1', label: 'In Round 1', cls: 'bg-(--chart-1)' },
  { key: 'r2', label: 'In Round 2', cls: 'bg-(--chart-2)' },
  { key: 'qa', label: 'Quality assessed', cls: 'bg-(--chart-3)' },
] as const;

/** "Results by type" ("Your results by type" for an assessor): one 100% bar per type, so types of any size compare at a glance. */
@Component({
  selector: 'qa-ov-type-progress',
  imports: [RouterLink, QaTooltip],
  host: { class: 'block @container' },
  template: `
    <section aria-labelledby="overview-types-title" class="flex h-full flex-col rounded-xl border border-(--border) bg-(--surface) pt-5 shadow-(--shadow-card)">
      <div class="flex flex-col gap-0.5 px-5 pb-3">
        <div class="flex items-center gap-1.5">
          <h3 id="overview-types-title" class="m-0 min-w-0 text-(length:--fs-16) font-bold tracking-[-0.01em] text-(--text)">{{ title() }}</h3>
          <button
            type="button"
            [qaTooltip]="help()"
            aria-label="More about this block"
            class="flex size-4 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-(--text-muted) outline-none hover:text-(--primary) focus-visible:shadow-(--focus-ring)"
          ><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01" /></svg></button>
        </div>
        <p class="m-0 text-(length:--fs-13) text-(--text-3)">Where each result type is in QA, least advanced first. Click a row to open its results.</p>
      </div>

      <ul class="m-0 flex list-none flex-col p-0">
        @for (r of rows(); track r.type) {
          <li>
            <a
              routerLink="/results"
              [queryParams]="link(r.key ?? r.type)"
              [attr.aria-label]="r.type + ': ' + waitingText(r) + ', ' + r.r1 + ' in Round 1, ' + r.r2 + ' in Round 2, ' + r.qaText + ' quality assessed'"
              class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-5 py-2 no-underline hover:bg-(--surface-2) focus-visible:shadow-(--focus-ring) focus-visible:outline-none @max-[15rem]:grid-cols-1 @xl:grid-cols-[13rem_minmax(0,1fr)_12.5rem]"
            >
              <span class="min-w-0 truncate text-(length:--fs-13) text-(--text-2) @max-xl:whitespace-normal">{{ r.type }}</span>
              <span class="col-span-2 row-start-2 flex h-3.5 gap-0.5 @max-[15rem]:col-span-1 @xl:col-span-1 @xl:row-start-auto" aria-hidden="true">
                @for (b of buckets; track b.key) {
                  @if (r[b.key] > 0) {
                    <span class="h-full min-w-[3px] rounded-[3px]" [class]="b.cls" [style.flex-grow]="r[b.key]" [title]="b.label + ': ' + r[b.key]"></span>
                  }
                }
              </span>
              <!-- Under 15rem (large text on a phone): name, bar and figures on a line each. -->
              <!-- F-056: what is still waiting in Round 1 first (MG asked for it per type), the share QA'd below it. -->
              <span class="flex flex-col items-end text-right text-(length:--fs-12) whitespace-nowrap text-(--text-3) @max-[15rem]:items-start @max-[15rem]:text-left @max-[15rem]:whitespace-normal">
                <!-- What "pending" counts here (FR-13): nobody signed it off, so pending or not finished. -->
                <span title="Round 1 results nobody has signed off yet: pending or not finished">
                  @if (r.r1Pending > 0) {
                    <b class="text-(length:--fs-13) tabular-nums text-(--text)">{{ r.r1PendingText }}</b> {{ waitingPhrase() }}
                  } @else {
                    Nothing {{ waitingPhrase() }}
                  }
                </span>
                <span class="tabular-nums">{{ r.pct }}% · {{ r.qaText }} of {{ r.total }} quality assessed</span>
              </span>
            </a>
          </li>
        } @empty {
          <li class="px-5 py-2 text-(length:--fs-13) text-(--text-3)">No results match these filters.</li>
        }
      </ul>

      <div class="mt-auto flex flex-wrap gap-x-4 gap-y-1 px-5 pt-3 pb-5 text-(length:--fs-12) text-(--text-3)">
        @for (b of buckets; track b.key) {
          <span class="inline-flex items-center gap-1.5"><i class="inline-block size-2.5 rounded-[3px]" [class]="b.cls"></i>{{ b.label }}</span>
        }
      </div>
    </section>
  `,
})
export class OvTypeProgress {
  readonly rows = input.required<readonly TypeProgressVm[]>();
  /** The Overview's filters as Results query params; a row sets its own type. */
  readonly query = input<Readonly<Record<string, string | null>>>({});
  /** "mine": the signed-in assessor's own results ("Your results", "for you"); "all": everything in view (the Admin's figures). */
  readonly scope = input<'mine' | 'all'>('all');
  protected readonly buckets = BUCKETS;
  protected readonly title = computed(() => (this.scope() === 'mine' ? 'Your results by type' : 'Results by type'));
  protected readonly waitingPhrase = computed(() => (this.scope() === 'mine' ? 'waiting for you in Round 1' : 'waiting in Round 1'));
  protected readonly help = computed(() =>
    this.scope() === 'mine'
      ? 'Your results grouped by type. Each bar splits them by stage; "waiting for you" counts the ones you have not signed off in Round 1.'
      : 'The results in view grouped by type. Each bar splits them by stage; "waiting" counts the Round 1 results nobody has signed off yet.',
  );

  protected waitingText(r: TypeProgressVm): string {
    return (r.r1Pending > 0 ? r.r1PendingText + ' ' : 'nothing ') + this.waitingPhrase();
  }

  protected link(type: string): Record<string, string | null> {
    return { ...this.query(), type };
  }
}
