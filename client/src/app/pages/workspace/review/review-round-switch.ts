// @akili-spec escalation/round-2-live-result-list
import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, output, viewChildren } from '@angular/core';
import { AssessmentStatus, AssessmentSummary } from '../../../core/api/assessment.models';
import { formatDay, todayInRome } from '../../../core/domain/rome-date';

export type ReviewRound = 1 | 2;

/**
 * The assessment of each round as the page last read it (`ReviewStore.roundSummaries`): `null` = read, nobody wrote yet;
 * absent = that round's view was never read, so its tab says nothing about how it stands.
 */
export type RoundSummaries = Readonly<Partial<Record<ReviewRound, AssessmentSummary | null>>>;

/** Rounds in the order they happened: the tabs read left to right like the result's history. */
const ROUNDS: readonly ReviewRound[] = [1, 2];

/** How an ended round closed, and the tint of its dot (the status tokens the result list uses for the same outcome). */
const ENDED: Readonly<Record<Exclude<AssessmentStatus, 'pending'>, { readonly label: string; readonly dot: string }>> = {
  returned: { label: 'Returned to program', dot: 'var(--st-editing-fg)' },
  escalated: { label: 'Escalated to TPB', dot: 'var(--st-indigo-fg)' },
  quality_assessed: { label: 'Quality Assessed', dot: 'var(--st-approved-fg)' },
};

/**
 * QA-02 (a): round 2 ended `escalated` with not-implemented decisions and no escalate: the result went straight to the
 * PPU (front contract § 4: never a TPB route from the status alone). The words of the Overview's Lead row.
 */
const SENT_TO_PPU = 'Sent to PPU';

interface RoundTab {
  readonly round: ReviewRound;
  readonly name: string;
  readonly state: string;
  /** The finish day ("30 Nov"), kept on one line; `null` when the round has not ended. */
  readonly day: string | null;
  /** CSS colour of the state dot; `null` = no dot (a round never read). */
  readonly dot: string | null;
}

/** "30 Nov": the Rome day of an instant (the QA clock), the year dropped (both rounds sit in one timeline). */
function finishDay(iso: string | null): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  return isNaN(at.getTime()) ? null : formatDay(todayInRome(at)).replace(/\s+\d{4}$/, '');
}

/**
 * What a round's tab says under its name, only from a view of that round the page read. Round 1 is behind a round 2 (the
 * switch exists only then), so an assessment of round 1 still pending ended unfinished (FR-11); round 2 is still open.
 */
function stateOf(round: ReviewRound, read: boolean, summary: AssessmentSummary | null | undefined, straightToPpu: boolean): Omit<RoundTab, 'round' | 'name'> {
  if (!read) return { state: round === 1 ? 'Earlier round, opens read only' : 'Latest round', day: null, dot: null };
  const status: string = summary?.status ?? 'pending';
  // An Admin acting as TPB reads the TPB's own assessment (pending): the result went to the PPU, nobody reviews it for the TPB.
  if (round === 2 && status === 'pending' && straightToPpu) return { state: SENT_TO_PPU, day: null, dot: ENDED.escalated.dot };
  if (status !== 'pending') {
    // A status a newer server adds shows as sent, in the neutral tint (as `qaStatusPill` does), never as "In review".
    const ended = Object.hasOwn(ENDED, status) ? ENDED[status as keyof typeof ENDED] : { label: status, dot: 'var(--st-pending-fg)' };
    // QA-02 (a): an `escalated` end with only not-implemented decisions never went to the TPB.
    const label = round === 2 && status === 'escalated' && straightToPpu ? SENT_TO_PPU : ended.label;
    return { state: label, day: finishDay(summary?.finishedAt ?? null), dot: ended.dot };
  }
  return round === 1
    ? { state: 'Not finished', day: null, dot: 'var(--st-pending-fg)' }
    : { state: 'In review', day: null, dot: 'var(--st-qa-fg)' };
}

/**
 * The Admin's Round 1 / Round 2 tabs on a result that has an earlier round (LRL-R-4). Round 1 opens read only.
 * Who may see them (an Admin, and a result with an earlier round) is decided by `canSwitchRound`, not here.
 * `round` is the round on screen: outside a load (`busy`) the tabs always draw that one as selected.
 *
 * Part of the result header, not a filter (Yeck with Angel, 11-dic: the grey pill was the twin of "Act as" and nobody saw
 * round 1): each tab carries its round's state, the selected one is a raised card with the accent bar.
 * Keyboard (APG tabs, manual activation, since opening a round is a network read): arrows, Home and End move the
 * focus; Enter or Space opens the focused round. Only the selected tab is in the Tab order.
 * Every page element below the tabs is the round's content, so there is no separate tabpanel to point at.
 */
@Component({
  selector: 'qa-review-round-switch',
  host: { class: 'block' },
  template: `
    <div data-testid="review-round-switch">
      <div
        role="tablist"
        aria-label="Assessment rounds"
        aria-orientation="horizontal"
        [attr.aria-busy]="busy()"
        class="flex items-stretch gap-1.5 border-b border-(--border-strong)"
      >
        @for (tab of tabs(); track tab.round) {
          @let selected = picked() === '' + tab.round;
          @let loading = busy() && selected;
          <button
            #tabEl
            type="button"
            role="tab"
            [id]="'qa-review-round-tab-' + tab.round"
            [attr.aria-selected]="selected"
            [tabIndex]="selected ? 0 : -1"
            [attr.aria-disabled]="busy() || null"
            [attr.data-testid]="'review-round-tab-' + tab.round"
            class="group relative -mb-px flex min-h-14 min-w-0 cursor-pointer flex-col gap-1 rounded-t-lg border border-b-0 px-3 pt-2.5 pb-3 text-left transition-colors duration-150 outline-none after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-t-sm focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--primary) focus-visible:outline-solid aria-disabled:cursor-progress max-sm:flex-1 sm:grid sm:min-w-[232px] sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-3 sm:gap-y-0.5 sm:px-4"
            [class]="
              selected
                ? 'border-(--border) bg-(--surface) text-(--text) shadow-(--shadow-card) after:bg-(--primary)'
                : 'border-transparent bg-transparent text-(--text-3) after:bg-transparent hover:bg-(--surface-4) hover:text-(--text) hover:after:bg-(--border-strong)'
            "
            (click)="activate(tab.round)"
            (keydown)="onKeydown($event)"
          >
            <!-- Phones: number, name and "Latest" flow on the first line(s); a name that does not fit beside the number moves
                 below it whole (never "Round" / "1"): the group asks only the name's width, "Latest" wraps inside it. The name
                 line is as tall as the number, so both tabs line up.
                 The state goes below across the tab. Wider (sm): a grid, the number centred beside name and state. -->
            <span class="flex flex-wrap items-start gap-x-2 gap-y-1 sm:contents">
              <span
                class="relative flex size-6 flex-none items-center justify-center rounded-full text-(length:--fs-12) font-bold tabular-nums transition-colors duration-150 sm:row-span-2 sm:size-7 sm:self-center sm:text-(length:--fs-13)"
                [class]="selected ? 'bg-(--primary) text-(--surface)' : 'border-[1.5px] border-(--text-5) bg-(--surface) text-(--text-3) group-hover:border-(--text-3)'"
                aria-hidden="true"
              >
                @if (loading) {
                  <svg data-round-busy class="size-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg>
                } @else {
                  {{ tab.round }}
                }
              </span>
              <span class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 max-sm:min-w-min max-sm:flex-1 sm:col-start-2 sm:gap-x-2">
                <!-- One weight in both states: the tab never changes width when picked (the card, bar and filled number say it). -->
                <span data-round-name class="text-(length:--fs-15) leading-6 font-semibold tracking-[-0.01em] whitespace-nowrap sm:leading-tight">{{ tab.name }}</span>
                @if (tab.round === 2) {
                  <span data-round-latest class="rounded-full border border-(--border-accent) bg-(--tint) px-1.5 py-px text-(length:--fs-10) leading-[1.4] font-bold tracking-[0.06em] text-(--accent) uppercase">Latest</span>
                }
              </span>
            </span>
            <span data-round-state class="flex min-w-0 items-start gap-1.5 text-(length:--fs-12) leading-[1.35] font-medium text-pretty sm:col-start-2" [class]="selected ? 'text-(--text-2)' : 'text-(--text-3)'">
              @if (tab.dot; as dot) {
                <span class="mt-[0.4em] size-1.5 flex-none rounded-full" [style.background]="dot" aria-hidden="true"></span>
              }
              <span class="min-w-0">{{ tab.state }}@if (tab.day; as day) { on <span class="whitespace-nowrap">{{ day }}</span>}</span>
            </span>
          </button>
        }
      </div>
      @if (round() === 1) {
        <p class="m-0 mt-3 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)" role="status" data-testid="review-round-one-note">
          Round 1 as it was when it ended. It opens read only.
        </p>
      }
    </div>
  `,
})
export class ReviewRoundSwitch {
  readonly round = input<ReviewRound>(2);
  readonly busy = input(false);
  /** How each round stands, from the views the page read (`ReviewStore.roundSummaries`). */
  readonly summaries = input<RoundSummaries>({});
  /** QA-02 (a): round 2's `escalated` end went straight to the PPU (`ReviewStore.roundTwoStraightToPpu`). */
  readonly straightToPpu = input(false);
  readonly roundChange = output<ReviewRound>();

  private readonly injector = inject(Injector);
  private readonly tabEls = viewChildren<ElementRef<HTMLButtonElement>>('tabEl');

  protected readonly tabs = computed<readonly RoundTab[]>(() => {
    const summaries = this.summaries();
    const straightToPpu = this.straightToPpu();
    return ROUNDS.map((round) => ({ round, name: `Round ${round}`, ...stateOf(round, Object.hasOwn(summaries, round), summaries[round], straightToPpu) }));
  });

  /**
   * The option drawn as picked: the Admin's pick while its round loads (`busy`), else the round on screen. A read that
   * fails leaves `round` as it was, so the switch goes back to it (the clicked tab alone would keep the pick).
   */
  protected readonly picked = linkedSignal<{ readonly round: ReviewRound; readonly busy: boolean }, string>({
    source: () => ({ round: this.round(), busy: this.busy() }),
    computation: (now, before) => (now.busy && before ? before.value : String(now.round)),
  });

  /** A click, Enter or Space on a tab. While a round loads the tabs only say so (`aria-disabled`): a second pick waits. */
  protected activate(round: ReviewRound): void {
    if (this.busy()) return;
    this.pick(String(round));
  }

  /** Arrows (wrapping), Home and End move the focus between the tabs; opening waits for Enter or Space. */
  protected onKeydown(event: KeyboardEvent): void {
    const tabs = this.tabEls().map((ref) => ref.nativeElement);
    const at = tabs.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const last = tabs.length - 1;
    const to =
      event.key === 'ArrowRight' ? (at === last ? 0 : at + 1)
      : event.key === 'ArrowLeft' ? (at === 0 ? last : at - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1;
    if (to < 0) return;
    event.preventDefault();
    tabs[to].focus();
  }

  protected pick(value: string | null): void {
    const next: ReviewRound | null = value === '1' ? 1 : value === '2' ? 2 : null;
    if (next === null || next === this.round()) return;
    this.picked.set(String(next));
    this.roundChange.emit(next);
    // A pick whose load never showed (refused or failed before the page drew it busy) goes back once drawn. A signal
    // write that redraws the control: the `write` phase (`read` is for DOM reads only).
    afterNextRender({ write: () => this.settle() }, { injector: this.injector });
  }

  private settle(): void {
    if (!this.busy()) this.picked.set(String(this.round()));
  }
}
