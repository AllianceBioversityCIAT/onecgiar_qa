import { Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QaButtonImports } from '../../../ui';

export type LaneStepState = 'done' | 'active' | 'future';

export interface LaneStepVm {
  readonly state: LaneStepState;
  /** "Third-party broker", under the bar (no number: it differs across timelines). */
  readonly label: string;
  /** "QA platform open for third-party broker", on hover. */
  readonly title: string;
}

export interface TimelineLaneVm {
  readonly id: string;
  readonly name: string;
  /** ["Main batch", "All programs", "989 results"]: shown with " · " between them, each part kept on one line. */
  readonly meta: readonly string[];
  readonly scheduled: boolean;
  /** One entry per step of this timeline (each timeline has its own steps). */
  readonly steps: readonly LaneStepVm[];
  /** Number of the open step (1-based), or null when no step is open. */
  readonly step: number | null;
  /** "Closes 23 Jul (4 days left)" / "Starts 01 Sep". */
  readonly whenText: string;
  /** Progress of the open step, or null when no step is open yet. */
  readonly progress: { readonly done: string; readonly of: string; readonly pct: number } | null;
  /** Shown instead of "Not started" when there is no progress to count ("Lead assessor step open", "Next: Programs correct", "Completed", "Your step closed"). */
  readonly note?: string;
  /** round-two-sync-guard: the note is a warning (Lead step open, Round 2 empty); it takes the warn tone. */
  readonly warn?: boolean;
}

/** Rows shown before "Show all". */
const VISIBLE = 5;

/** Track of each step: finished (light tint), open (outlined, filled by its progress) or not started (grey). */
const TRACK_CLASS: Record<LaneStepState, string> = {
  // One progress line across the steps, read left to right with no legend: done = full, open = filling, future = empty
  // (Juanpa, 2026-11-25: the outlined open step, the checks and the legend explained what the bar should show by itself).
  done: 'bg-(--primary)',
  active: 'bg-(--surface-4)',
  future: 'bg-(--surface-4)',
};
const LABEL_CLASS: Record<LaneStepState, string> = {
  done: 'text-(--text-3)',
  active: 'font-semibold text-(--text)',
  future: 'text-(--text-muted)',
};

/**
 * "Progress by timeline": one row per open or scheduled timeline, so the block reads the same with 1 timeline or with 10.
 * The page's filters can hide timelines; the count then reads "1 of 5" so it is clear the others are filtered out.
 * Each row is one bar with the timeline's steps named under it; the open step says "Now · 88%" and fills up as its results get done.
 */
@Component({
  selector: 'qa-ov-timeline-lanes',
  imports: [QaButtonImports, RouterLink],
  host: { class: 'block @container' },
  template: `
    <section aria-labelledby="overview-lanes-title" class="flex flex-col overflow-hidden rounded-xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
      <!-- "Open Cycle" stays beside the title: wrapped onto its own row it read as a second heading (390 px, 2x text). -->
      <div data-testid="lanes-header" class="flex items-start justify-between gap-x-3 px-5 pt-5 pb-4">
        <h3 id="overview-lanes-title" class="m-0 min-w-0 flex-1 text-(length:--fs-16) font-bold tracking-[-0.01em] text-balance text-(--text)">
          Where each timeline stands
        </h3>
        <!-- Cycle is an admin screen: the other roles see the timelines without the link. -->
        @if (cycleLink()) {
          <a hlmBtn qaBtn tone="link" size="sm" routerLink="/cycle" class="-mr-2.5 -my-1 flex-none whitespace-nowrap">Open Cycle</a>
        }
      </div>

      <ul class="m-0 flex list-none flex-col p-0">
        @for (l of shown(); track l.id) {
          <li class="border-t border-(--surface-4)">
            <!-- The whole row opens the stages pop-up of that timeline. -->
            <button
              type="button"
              (click)="viewStages.emit(l.id)"
              [attr.aria-label]="l.name + (l.step ? ', step ' + l.step + ' of ' + l.steps.length + ', ' + (l.progress?.pct ?? 0) + '% done' + (l.warn ? ', ' + l.note : '') : ', ' + (l.note ?? 'Not started')) + ', ' + l.whenText + ': view stages'"
              class="grid w-full cursor-pointer grid-cols-1 items-center gap-3 border-0 bg-transparent px-5 py-3.5 text-left hover:bg-(--surface-2) focus-visible:shadow-(--focus-ring) focus-visible:outline-none @3xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_12.5rem] @3xl:gap-7"
            >
              <span class="flex min-w-0 flex-col gap-1">
                <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-(length:--fs-14) font-semibold text-(--text)">
                  <span class="min-w-0 break-words">{{ l.name }}</span>
                  @if (l.scheduled) {
                    <span class="qa-tag qa-dot qa-tag--info flex-none px-2 py-px">Scheduled</span>
                  }
                </span>
                <!-- Each part stays whole ("84 results" never splits); a narrow column wraps only between parts. -->
                <span class="text-(length:--fs-12) leading-[1.4] text-(--text-muted)"
                  >@for (part of l.meta; track $index; let first = $first) {@if (!first) {<span> · </span>}<span class="inline-block max-w-full">{{ part }}</span>}</span
                >
              </span>

              <!-- One bar: the steps of this timeline side by side, each named under it. Done steps are full, the open one fills up. -->
              <span class="flex min-w-0 gap-1" aria-hidden="true">
                @for (s of l.steps; track $index; let last = $last) {
                  <!-- The open step is a bit wider so its name fits in bold. -->
                  <span class="relative flex min-w-0 flex-col gap-1.5" [class]="s.state === 'active' ? 'flex-[1.4]' : 'flex-1'" [title]="s.title">
                    <span class="relative flex h-2 items-center justify-center overflow-hidden rounded-[3px]" [class]="trackClass[s.state]">
                      @if (s.state === 'active') {
                        <span class="absolute inset-y-0 left-0 bg-(--primary)" [style.width.%]="l.progress?.pct ?? 0"></span>
                      }
                    </span>
                    <!-- Narrow cards only name the open step (whole name, may run past its segment); wider ones name every step.
                         A name never gets cut: when its segment is narrow it wraps onto a second line. -->
                    @if (s.state === 'active') {
                      <span class="text-(length:--fs-11) leading-[1.3] whitespace-nowrap @lg:whitespace-normal" [class]="labelClass[s.state] + (last ? ' self-end text-right' : '')">{{ s.label }}</span>
                    } @else {
                      <span class="hidden text-(length:--fs-11) leading-[1.3] @lg:block" [class]="labelClass[s.state] + (last ? ' text-right' : '')">{{ s.label }}</span>
                    }
                  </span>
                }
              </span>

              <!-- What the bar can't say: how many are done in the open step, and when it closes. -->
              <span class="flex min-w-0 flex-col gap-0.5 @3xl:text-right">
                @if (l.progress; as p) {
                  <span class="text-(length:--fs-13) text-(--text-2)"><span class="font-semibold tabular-nums text-(--text)">{{ p.done }} of {{ p.of }}</span> done in this step</span>
                  <!-- Two steps open (an early move): the counted step is not the Lead one, so the warning shows too (it is in the aria-label). -->
                  @if (l.warn) {
                    <span data-testid="lane-warn" class="text-(length:--fs-13) font-medium text-pretty text-(--warning)">{{ l.note }}</span>
                  }
                } @else {
                  @if (l.warn) {
                    <span data-testid="lane-warn" class="text-(length:--fs-13) font-medium text-pretty text-(--warning)">{{ l.note }}</span>
                  } @else {
                    <span class="text-(length:--fs-13) text-(--text-2)">{{ l.note ?? 'Not started' }}</span>
                  }
                }
                <span class="text-(length:--fs-12) leading-[1.4] text-(--text-muted)">@if (l.progress; as p) {<span class="tabular-nums">{{ p.pct }}%</span> · }{{ l.whenText }}</span>
              </span>
            </button>
          </li>
        }
      </ul>

      @if (lanes().length > visible) {
        <div class="flex min-h-12 items-center justify-between gap-4 border-t border-(--surface-4) bg-(--surface-2) px-5">
          <span class="text-(length:--fs-13) text-(--text-3)">{{ open() ? 'Showing all ' + lanes().length + ' timelines' : lanes().length - visible + ' more timelines' }}</span>
          <button hlmBtn qaBtn tone="link" size="sm" type="button" class="-mr-2.5" (click)="open.set(!open())" [attr.aria-expanded]="open()">
            {{ open() ? 'Show less' : 'Show all ' + lanes().length + ' →' }}
          </button>
        </div>
      }
    </section>
  `,
})
export class OvTimelineLanes {
  readonly lanes = input.required<readonly TimelineLaneVm[]>();
  /** "Open Cycle" in the header (admin only). */
  readonly cycleLink = input(true);
  /** Open the stages pop-up of a timeline. */
  readonly viewStages = output<string>();

  protected readonly visible = VISIBLE;
  protected readonly trackClass = TRACK_CLASS;
  protected readonly labelClass = LABEL_CLASS;
  protected readonly open = signal(false);
  protected readonly shown = computed(() => (this.open() ? this.lanes() : this.lanes().slice(0, VISIBLE)));
}
