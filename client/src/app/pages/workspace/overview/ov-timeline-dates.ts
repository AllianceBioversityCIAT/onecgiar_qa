import { Component, input } from '@angular/core';
import { StepState } from '../../../core/api/cycles.models';
import { splitMoment, todayInRome, zoneAt } from '../../../core/domain/rome-date';
import { QaReveal } from '../../../ui';
import { OvStep, OvTimeline, shortDay } from './overview-live';

export type StepStateLabel = 'Completed' | 'In progress' | 'Upcoming';

export interface TimelineDatesStepVm {
  readonly n: number;
  readonly name: string;
  /** "23 Nov, 14:40 –": opening minute (Rome); the year shows only when it is not this year. */
  readonly from: string;
  /** "02 Dec, 23:59 CET": closing minute with its zone ("23:59 CET" when it closes the same day it opens). */
  readonly to: string;
  readonly state: StepState;
  readonly stateLabel: StepStateLabel;
  /** The step open now: gets `aria-current="step"`. */
  readonly current: boolean;
  /** The step of the role on screen ("Your step"). */
  readonly yours: boolean;
}

export interface TimelineDatesVm {
  readonly id: number;
  readonly name: string;
  /** "Main batch" / "Complementary batch". */
  readonly kind: string;
  readonly steps: readonly TimelineDatesStepVm[];
  /** The server did not send the other steps: the card says only this one is shown. */
  readonly onlyYourStep: boolean;
}

const STATE_LABEL: Readonly<Record<StepState, StepStateLabel>> = { closed: 'Completed', in_progress: 'In progress', upcoming: 'Upcoming' };

/** "09:00" and the zone of its day, or nothing when the moment is not a Rome minute. */
const clock = (moment: string) => {
  const m = splitMoment(moment);
  return m ? { day: m.day, time: m.time, zone: zoneAt(m.day, m.time) } : null;
};

/** The two lines of a step: "12 Nov, 09:00 –" / "20 Nov, 17:30 CET" (zone on both ends only when a clock change sits between them). */
function stepDates(s: OvStep, today: string): { from: string; to: string } {
  const [a, b] = [clock(s.opensAt), clock(s.closesAt)];
  if (!a || !b) return { from: s.opensAt, to: s.closesAt };
  // The dash stays glued to the time before it (no-break space): under large text a line may wrap, never leaving the dash alone.
  const from = `${shortDay(s.opensAt, today)}, ${a.time}${a.zone === b.zone ? '' : ` ${a.zone}`}\u00A0–`;
  const to = a.day === b.day ? `${b.time} ${b.zone}` : `${shortDay(s.closesAt, today)}, ${b.time} ${b.zone}`;
  return { from, to };
}

const kindOf = (t: OvTimeline) => (t.kind === 'official' ? 'Main batch' : 'Complementary batch');

/**
 * F-096: the dates card of the Overview, read-only, for every role. The Admin has every step already (`steps`); a
 * reviewing role gets them from the server's `steps` (`allSteps`), else only their own step (`steps`).
 */
export function timelineDatesVm(timelines: readonly OvTimeline[], today: string = todayInRome()): TimelineDatesVm[] {
  // A timeline with no step to show (a role with none in force, no `steps` from the server) has nothing to draw.
  return timelines.filter((t) => (t.allSteps ?? t.steps).length > 0).map((t) => ({
    id: t.id,
    name: t.name,
    kind: kindOf(t),
    onlyYourStep: !!t.onlyYourStep,
    steps: (t.allSteps ?? t.steps).map((s, i) => ({
      // The step's own number in its timeline (a timeline can have fewer than five steps); the list order only when the server sent none.
      n: s.position ?? i + 1,
      name: s.name,
      ...stepDates(s, today),
      state: s.state,
      stateLabel: STATE_LABEL[s.state],
      current: s.state === 'in_progress',
      yours: !!s.yours,
    })),
  }));
}

/**
 * "Timeline": where each timeline is and when each step opens and closes, one rail per timeline. Informative only (no
 * buttons, no writes): the editable version lives in Cycle (admin). Wide cards read left to right; narrow ones (a phone,
 * or large text) read top to bottom. State is said in words and shape, never by colour alone.
 */
@Component({
  selector: 'qa-ov-timeline-dates',
  imports: [QaReveal],
  host: { class: 'block @container' },
  template: `
    @if (data().length) {
      <section aria-labelledby="overview-dates-title" class="flex flex-col overflow-hidden rounded-xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
        <div class="px-5 pt-5 pb-4">
          <h3 id="overview-dates-title" class="m-0 text-(length:--fs-16) font-bold tracking-[-0.01em] text-balance text-(--text)">Timeline</h3>
          <p class="m-0 mt-1 text-(length:--fs-13) text-(--text-3)">When each step opens and closes. Times are CET (Rome).</p>
        </div>
        @for (t of data(); track t.id) {
          <div class="border-t border-(--surface-4) px-5 py-4">
            <div class="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h4 class="m-0 min-w-0 text-(length:--fs-14) font-semibold break-words text-(--text)">{{ t.name }}</h4>
              <span class="text-(length:--fs-12) text-(--text-muted)">{{ t.kind }}</span>
            </div>
            @if (t.onlyYourStep) {
              <p class="m-0 mb-3 text-(length:--fs-12) text-(--text-3)">Only your step&rsquo;s dates are shown.</p>
            }
            <ol
              class="m-0 grid list-none grid-cols-1 gap-x-3 p-0 @3xl:grid-cols-[repeat(var(--n),minmax(0,1fr))]"
              [style.--n]="t.steps.length"
              [attr.aria-label]="t.name + ' steps'"
            >
              @for (s of t.steps; track s.n) {
                <li
                  [qaReveal]="$index"
                  [attr.aria-current]="s.current ? 'step' : null"
                  class="relative flex gap-3 pb-5 last:pb-0 @3xl:flex-col @3xl:gap-2 @3xl:pb-0"
                >
                  <div class="relative flex-none">
                    @switch (s.state) {
                      @case ('closed') {
                        <span class="relative z-[2] flex size-[18px] items-center justify-center rounded-full bg-(--primary)" aria-hidden="true">
                          <svg width="10" height="10" viewBox="0 0 16 16" fill="none"><path d="M3.5 8.5l3 3 6-7" stroke="var(--surface)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
                        </span>
                      }
                      @case ('in_progress') {
                        <span class="relative z-[2] block size-[18px] rounded-full bg-(--primary) shadow-[0_0_0_3px_var(--surface),0_0_0_5px_var(--primary)]" aria-hidden="true"></span>
                      }
                      @default {
                        <span class="relative z-[2] block size-[18px] rounded-full border-2 border-(--border-strong) bg-(--surface)" aria-hidden="true"></span>
                      }
                    }
                  </div>
                  @if (!$last) {
                    <!-- Connector to the next step: down on narrow cards, across on wide ones. -->
                    <span
                      aria-hidden="true"
                      class="absolute top-6 bottom-[-0.25rem] left-[8px] w-0.5 rounded-full @3xl:top-[8px] @3xl:right-[calc(6px-0.75rem)] @3xl:bottom-auto @3xl:left-6 @3xl:h-0.5 @3xl:w-auto"
                      [class]="s.state === 'closed' ? 'bg-(--primary)' : 'bg-(--surface-4)'"
                    ></span>
                  }
                  <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div class="text-(length:--fs-12) font-medium text-(--text-muted)">Step {{ s.n }}</div>
                    <div class="text-(length:--fs-14) leading-[1.3] font-semibold break-words" [class]="s.current ? 'text-(--accent)' : 'text-(--text)'">{{ s.name }}</div>
                    <!-- The dates are what the business asked to see: main text, not a caption. -->
                    <div class="flex flex-col font-(family-name:--qa-mono) text-(length:--fs-14) font-medium text-(--text) tabular-nums">
                      <span>{{ s.from }}</span>
                      <span>{{ s.to }}</span>
                    </div>
                    <!-- mt-auto: the pills share one row across the steps even when a title takes two lines. -->
                    <div class="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                      <span
                        class="qa-tag px-2 py-[2px]"
                        [class]="s.state === 'in_progress' ? 'qa-dot qa-tag--ok' : s.state === 'closed' ? 'qa-dot qa-tag--neutral' : 'qa-tag--muted'"
                        >{{ s.stateLabel }}</span
                      >
                      @if (s.yours) {
                        <span class="inline-flex items-center rounded-md border border-(--border-accent) px-1.5 py-px text-(length:--fs-12) font-semibold whitespace-nowrap text-(--accent)">Your step</span>
                      }
                    </div>
                  </div>
                </li>
              }
            </ol>
          </div>
        }
      </section>
    }
  `,
})
export class OvTimelineDates {
  readonly data = input<readonly TimelineDatesVm[]>([]);
}
