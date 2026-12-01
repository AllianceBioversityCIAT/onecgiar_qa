import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface RoundStageVm {
  /** Status key, unique in the hero. */
  readonly key: string;
  readonly label: string;
  readonly n: number;
  readonly count: string;
  /** Solid color of the status in the bar and its swatch. */
  readonly color: string;
  /** QA status the row opens in Results (`?status=`), or null while Results cannot filter it (it is then not a link). */
  readonly status: string | null;
}

/**
 * One step of a round, with its own statuses (agreed with María Julia, 2026-10-27: "status inside the step").
 * Shown by name, never by number: a timeline uses some of the five steps, in order, so the same step can be
 * "Step 3" in one timeline and "Step 4" in another, but its name always means the same work.
 */
export interface RoundStepVm {
  /** Position among the five steps (1 Assessors … 4 Third-party broker); a key, not shown. */
  readonly n: number;
  /** "Assessors", "Programs correct"… the same short names as the Progress by timeline lanes. */
  readonly name: string;
  readonly stages: readonly RoundStageVm[];
}

export interface RoundVm {
  readonly id: 'r1' | 'r2';
  readonly title: string;
  /** Who works in the round. */
  readonly who: string;
  readonly total: string;
  readonly steps: readonly RoundStepVm[];
}

export interface CycleHeroVm {
  /** After the total: ", from 4 live timelines", or ", Step 4 of 5 · closes 23 Jul" for one timeline. */
  readonly detail: string;
  /** The Overview's filters as Results query params (timeline, program, type); a row adds its stage. */
  readonly query: Readonly<Record<string, string | null>>;
  readonly total: string;
  readonly rounds: readonly RoundVm[];
  /** Results that finished every QA step (the only place "Quality assessed" is used). */
  readonly final: { readonly count: string; readonly pct: number };
}

/**
 * Top of the Overview: the whole cycle at a glance, with Round 1 and Round 2 side by side so they can be compared.
 * Each round lists its steps, and each step its statuses; the bar shows the whole round in the same colors.
 */
@Component({
  selector: 'qa-ov-cycle-hero',
  imports: [RouterLink],
  host: { class: 'block @container' },
  template: `
    <section
      aria-labelledby="overview-hero-title"
      class="relative flex flex-col gap-6 overflow-hidden rounded-xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) @max-[15rem]:p-3"
    >
      <!-- What the hero counts comes from the Overview's filters at the top of the page. -->
      <!-- One sentence: "1,330 results in QA, from 4 live timelines" (or one timeline's step). No Cycle link here: "Progress by timeline"
           has the page's only "Open Cycle" (Juanpa, 2026-11-11), and the counts below open Results. -->
      <div class="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
        <h2 id="overview-hero-title" class="m-0 flex flex-wrap items-baseline gap-x-3">
          <span class="text-[2rem] leading-[1.05] font-bold tracking-[-0.02em] tabular-nums text-(--text) @2xl:text-[2.75rem]">{{ data().total }}</span>
          <span class="text-(length:--fs-16) font-semibold text-(--text-2)"
            >results in QA<span class="font-normal text-(--text-3)">{{ data().detail }}</span></span
          >
        </h2>
      </div>

      <!-- Round 1 and Round 2 side by side (stacked on narrow screens). Inside each round, its steps; inside each step,
           its statuses. A row opens Results filtered by that status when Results has that filter. -->
      <div class="-mt-1 grid grid-cols-1 gap-3 @3xl:grid-cols-2">
        @for (r of data().rounds; track r.id) {
          <!-- White card with a grey outline like every Overview block; the rounds inside are outlined boxes with no fill, like the
               Assessment pace figures (2026-11-26: no grey fill inside cards), so every inner box on the page reads the same. -->
          <section [attr.aria-labelledby]="'hero-' + r.id + '-title'" class="flex min-w-0 flex-col gap-4 rounded-lg border border-(--border) p-4 @max-[15rem]:p-2.5 @2xl:p-5">
            <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <div class="flex min-w-0 flex-[1_1_6rem] flex-col gap-[2px]">
                <h3 [id]="'hero-' + r.id + '-title'" class="m-0 text-(length:--fs-16) font-bold tracking-[-0.01em] text-(--text)">{{ r.title }}</h3>
                <span class="text-(length:--fs-12) text-(--text-4)">{{ r.who }}</span>
              </div>
              <span class="flex max-w-full flex-none flex-wrap items-baseline gap-x-[6px]">
                <span class="text-(length:--fs-20) font-bold tabular-nums text-(--text)">{{ r.total }}</span>
                <span class="text-(length:--fs-12) text-(--text-muted)">results</span>
              </span>
            </div>

            <div class="flex h-2 w-full gap-[3px] overflow-hidden rounded-full" role="img" [attr.aria-label]="barLabel(r)">
              @for (step of r.steps; track step.n) {
                @for (s of step.stages; track s.key) {
                  @if (s.n > 0) {
                    <span class="h-full first:rounded-l-full last:rounded-r-full" [class]="s.color" [style.flex-grow]="s.n"></span>
                  }
                }
              }
            </div>

            <div class="flex flex-col gap-3">
              @if (!r.steps.length) {
                <p class="m-0 text-(length:--fs-13) text-(--text-3)">This timeline has no {{ r.title }} steps.</p>
              }
              @for (step of r.steps; track step.n) {
                <section [attr.aria-labelledby]="'hero-step-' + step.n" class="flex flex-col gap-1">
                  <!-- Step eyebrow, like the sidebar's group labels: no line between it and its rows, and no total (Juanpa, 2026-10-29). -->
                  <h4 [id]="'hero-step-' + step.n" class="m-0 text-(length:--fs-12) font-medium text-(--text-4)">{{ step.name }}</h4>
                  <ul class="m-0 -mx-2 flex list-none flex-col p-0">
                    @for (s of step.stages; track s.key) {
                      <li>
                        @if (s.status; as status) {
                          <!-- Under 15rem (large text on a phone) the figure drops under the label and the decorative arrow steps aside. -->
                          <a
                            routerLink="/results"
                            [queryParams]="link(status)"
                            [attr.aria-label]="step.name + ', ' + s.label + ': ' + s.count + ' results'"
                            class="group grid grid-cols-[10px_minmax(0,1fr)_auto_14px] items-center gap-x-3 gap-y-1 @max-[15rem]:grid-cols-[10px_minmax(0,1fr)] min-h-11 rounded-lg px-2 py-[7px] no-underline hover:bg-(--surface-4) focus-visible:shadow-(--focus-ring) focus-visible:outline-none"
                          >
                            <span aria-hidden="true" class="size-[10px] flex-none rounded-[3px]" [class]="s.color"></span>
                            <span class="min-w-0 break-words hyphens-auto text-(length:--fs-14) font-medium text-(--text-2)">{{ s.label }}</span>
                            <span class="text-(length:--fs-16) font-bold tabular-nums text-(--text) @max-[15rem]:col-start-2">{{ s.count }}</span>
                            <svg class="text-(--text-muted) group-hover:text-(--text-3) @max-[15rem]:hidden" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>
                          </a>
                        } @else {
                          <!-- Not a link: Results cannot filter this status on its own (e.g. pending in Round 2 vs Round 1). -->
                          <div class="grid grid-cols-[10px_minmax(0,1fr)_auto_14px] items-center gap-x-3 gap-y-1 @max-[15rem]:grid-cols-[10px_minmax(0,1fr)] min-h-11 px-2 py-[7px]">
                            <span aria-hidden="true" class="size-[10px] flex-none rounded-[3px]" [class]="s.color"></span>
                            <span class="min-w-0 break-words hyphens-auto text-(length:--fs-14) font-medium text-(--text-2)">{{ s.label }}</span>
                            <span class="text-(length:--fs-16) font-bold tabular-nums text-(--text) @max-[15rem]:col-start-2">{{ s.count }}</span>
                            <span aria-hidden="true" class="w-[14px] @max-[15rem]:hidden"></span>
                          </div>
                        }
                      </li>
                    }
                  </ul>
                </section>
              }
            </div>
          </section>
        }
      </div>

      <!-- Final state: the only place "Quality assessed" appears -->
      <a
        routerLink="/results"
        [queryParams]="link('quality_assessed')"
        [attr.aria-label]="'Quality assessed: ' + data().final.count + ' results, ' + data().final.pct + '% of results in QA'"
        class="group -mt-3 flex min-h-11 items-center gap-3 rounded-xl bg-(--tint) px-4 py-3 ring-1 ring-(--tint-border) ring-inset no-underline focus-visible:shadow-(--focus-ring) focus-visible:outline-none @2xl:px-5"
      >
        <span aria-hidden="true" class="flex size-5 flex-none items-center justify-center rounded-full bg-(--st-approved-fg)">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>
        </span>
        <span class="flex min-w-0 flex-1 flex-col gap-x-3 @xl:flex-row @xl:items-baseline">
          <span class="text-(length:--fs-14) font-semibold text-(--st-approved-fg)">Quality assessed</span>
          <span class="text-(length:--fs-12) text-(--st-approved-fg) @xl:text-(length:--fs-13)">Finished every QA step</span>
        </span>
        <span class="flex flex-none items-baseline gap-[6px]">
          <span class="text-(length:--fs-16) font-bold tabular-nums text-(--st-approved-fg)">{{ data().final.count }}</span>
          <span class="text-(length:--fs-12) tabular-nums text-(--st-approved-fg)">{{ data().final.pct }}%</span>
        </span>
        <svg class="flex-none text-(--st-approved-fg)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>
      </a>
    </section>
  `,
})
export class OvCycleHero {
  readonly data = input.required<CycleHeroVm>();


  /** Results filtered like the Overview, at one status, so the count clicked is the count Results shows. */
  protected link(status: string): Record<string, string | null> {
    return { ...this.data().query, status };
  }

  protected barLabel(r: RoundVm): string {
    return `${r.title} by status: ` + r.steps.flatMap((step) => step.stages.map((s) => `${s.label} ${s.count}`)).join(', ');
  }
}
