import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { LoadsApi } from '../../../core/api/loads-api';
import { LoadPreview } from '../../../core/api/loads.models';
import { toApiError } from '../../../core/http/api-envelope';
import { QaButtonImports, QaDrawerImports, QaLoadingImports } from '../../../ui';
import { CycleLoads } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { EarlyMove } from './early-move';
import { RoundTwoChoice, RoundTwoWay } from './round-two-choice';
import { CHOICE_COPY, CardAState, CardBState, PreviewRead, cardAState, cardBState, previewFailure } from './round-two-choice.copy';

/** What one card shows, whichever card it is: a state from the pure functions of `round-two-choice.copy.ts`, flattened for the template. */
interface CardView {
  readonly id: 'a' | 'b';
  readonly way: RoundTwoWay;
  readonly heading: string;
  readonly text: string;
  /** Always visible, whatever the state (card B's non-core note). */
  readonly note: string | null;
  readonly button: string;
  readonly loadingLabel: string;
  readonly loading: boolean;
  readonly ready: boolean;
  readonly count: string | null;
  readonly waiting: string | null;
  /** The single reason the button is disabled (the read-error message included); the button points at it. */
  readonly reason: string | null;
  /** The read failed (retryable or not): the reason is announced as an alert. */
  readonly error: boolean;
  /** The read failed and reading again can help. */
  readonly retry: boolean;
}

const countOf = (s: CardAState | CardBState): string | null => ('count' in s ? s.count : null);
const reasonOf = (s: CardAState | CardBState): string | null => {
  if (s.kind === 'read-error') return s.message;
  return 'reason' in s ? s.reason : null;
};

/**
 * @akili-spec changes/round-two-bring-in-choices (RBC-R-1..R-5, RBC-N-1, RBC-N-2; design § 5, § 7.2, § 7.5, DD-2, DD-6, DD-8)
 * "Bring results into round 2": the two ways side by side, each card saying what it takes, how many and, when its
 * button is off, the one reason why. It starts nothing: a button hands off to the drawer of its way
 * (`RoundTwoChoice.handOff`), which is where the admin confirms. Card A reads the catch-up readiness on every open and
 * shows the skeleton until THIS open's read lands (a cached answer never counts); card B reads the load preview once
 * per open, never while the drawer is closed.
 */
@Component({
  selector: 'qa-cycle-round-two-choice-drawer',
  imports: [QaButtonImports, QaDrawerImports, QaLoadingImports],
  template: `
    <qa-drawer [(open)]="choice.open" [title]="copy.title" [subtitle]="copy.subtitle" width="720px" (afterClosed)="choice.closed()">
      @if (choice.open()) {
        @if (choice.timeline(); as t) {
          <p data-testid="choice-timeline" class="m-0 text-(length:--fs-13) font-medium text-(--text-2)">{{ copy.timelineLine(t.name) }}</p>
        }
        <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          @for (c of cards(); track c.id) {
            <section
              [attr.aria-labelledby]="'round-two-choice-' + c.id + '-heading'"
              [attr.data-testid]="'choice-card-' + c.id"
              [attr.data-state]="c.loading ? 'loading' : c.ready ? 'ready' : 'off'"
              class="flex min-w-0 flex-col gap-3 rounded-xl px-5 py-4"
              [class]="c.ready ? 'bg-(--tint) ring-1 ring-(--tint-border) ring-inset' : 'border border-(--border) bg-(--surface-2)'"
            >
              <h3 [id]="'round-two-choice-' + c.id + '-heading'" class="m-0 text-(length:--fs-16) font-bold text-(--text)">{{ c.heading }}</h3>
              <p class="m-0 text-(length:--fs-13) leading-[1.55] text-pretty text-(--text-2)">{{ c.text }}</p>
              @if (c.loading) {
                <qa-loading [label]="c.loadingLabel" class="flex flex-col gap-2 border-t border-(--border) pt-3">
                  <qa-skeleton class="h-6 w-44 max-w-full" />
                  <qa-skeleton class="h-3.5 w-52 max-w-full" />
                </qa-loading>
              } @else {
                @if (c.count || c.waiting) {
                  <div class="flex flex-col gap-1 border-t pt-3" [class]="c.ready ? 'border-(--tint-border)' : 'border-(--border)'">
                    @if (c.count) {
                      <p data-testid="choice-count" class="m-0 text-(length:--fs-16) leading-[1.35] font-bold tabular-nums" [class]="c.ready ? 'text-(--text)' : 'text-(--text-3)'">{{ c.count }}</p>
                    }
                    @if (c.waiting) {
                      <p data-testid="choice-waiting" class="m-0 text-(length:--fs-12) text-(--text-3)">{{ c.waiting }}</p>
                    }
                  </div>
                }
                @if (c.note) {
                  <p data-testid="choice-note" class="m-0 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)">{{ c.note }}</p>
                }
                @if (c.reason) {
                  <p
                    [id]="'round-two-choice-' + c.id + '-reason'"
                    data-testid="choice-reason"
                    [attr.role]="c.error ? 'alert' : null"
                    class="m-0 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2 text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-2)"
                  >{{ c.reason }}</p>
                }
                @if (c.retry) {
                  <button hlmBtn qaBtn tone="link" size="sm" flush="start" type="button" class="self-start" (click)="retry(c.id)">{{ copy.tryAgain }}</button>
                }
              }
              <!-- aria-disabled, never disabled: it stays reachable by keyboard and its reason is read with it (RBC-N-2).
                   A key press still clicks it, so the handler checks the state too. -->
              <button
                hlmBtn
                qaBtn
                tone="primary"
                type="button"
                [attr.data-testid]="'choice-button-' + c.id"
                [attr.aria-disabled]="c.ready ? null : 'true'"
                [attr.aria-describedby]="!c.loading && c.reason ? 'round-two-choice-' + c.id + '-reason' : null"
                (click)="pick(c)"
                class="mt-auto self-start aria-disabled:pointer-events-none aria-disabled:opacity-50"
              >{{ c.button }}</button>
            </section>
          }
        </div>
      }
      <div qaDrawerFooter class="contents">
        <button hlmBtn qaBtn tone="secondary" type="button" (click)="choice.open.set(false)">{{ copy.cancel }}</button>
      </div>
    </qa-drawer>
  `,
})
export class RoundTwoChoiceDrawer {
  protected readonly choice = inject(RoundTwoChoice);
  private readonly early = inject(EarlyMove);
  private readonly store = inject(CycleStore);
  private readonly loads = inject(CycleLoads);
  private readonly api = inject(LoadsApi);

  protected readonly copy = CHOICE_COPY;

  private readonly apiId = computed(() => this.choice.timeline()?.apiId ?? null);

  /** The open whose catch-up read has settled: card A is "fresh" only while it equals the current open (J-7, L-3). */
  private readonly freshSession = signal(0);
  private readonly fresh = computed(() => this.choice.session() > 0 && this.freshSession() === this.choice.session());

  /** Card B's preview of the open: params `open() ? apiId : undefined`, so a closed drawer never reads and a reopen reads again (RBC-N-1). */
  protected readonly preview = rxResource<LoadPreview, number | undefined>({
    params: () => (this.choice.open() ? (this.apiId() ?? undefined) : undefined),
    stream: ({ params }) => this.api.preview(params),
  });

  private readonly previewRead = computed<PreviewRead | null>(() => {
    if (this.preview.isLoading()) return { status: 'loading' };
    const error = this.preview.error();
    if (error) return { status: 'error', ...previewFailure(toApiError(error)) };
    return this.preview.hasValue() ? { status: 'ready', preview: this.preview.value() } : null;
  });

  protected readonly cards = computed<readonly CardView[]>(() => {
    const id = this.apiId();
    const cycleOpen = this.store.canWrite();
    const loadRunning = this.loads.running();
    const a = cardAState({ read: id == null ? null : this.early.stateOf(id), fresh: this.fresh(), cycleOpen, loadRunning });
    const b = cardBState({ read: this.previewRead(), cycleOpen, loadRunning });
    return [
      {
        id: 'a',
        way: 'catch-up',
        heading: CHOICE_COPY.cardA.heading,
        text: CHOICE_COPY.cardA.text,
        note: null,
        button: CHOICE_COPY.cardA.button,
        loadingLabel: CHOICE_COPY.cardA.loading,
        loading: a.kind === 'loading',
        ready: a.kind === 'ready',
        count: countOf(a),
        waiting: 'waiting' in a ? a.waiting : null,
        reason: reasonOf(a),
        error: a.kind === 'read-error',
        retry: a.kind === 'read-error' && a.retry,
      },
      {
        id: 'b',
        way: 'sync',
        heading: CHOICE_COPY.cardB.heading,
        text: CHOICE_COPY.cardB.text,
        note: CHOICE_COPY.cardB.note,
        button: CHOICE_COPY.cardB.button,
        loadingLabel: CHOICE_COPY.cardB.loading,
        loading: b.kind === 'loading',
        ready: b.kind === 'ready',
        count: countOf(b),
        waiting: null,
        reason: reasonOf(b),
        error: b.kind === 'read-error',
        retry: b.kind === 'read-error' && b.retry,
      },
    ];
  });

  constructor() {
    // Card A reads fresh on every open (a new `session`), whatever the strip has cached (DD-8).
    effect(() => {
      if (!this.choice.open()) return;
      this.choice.session();
      const id = this.apiId();
      if (id != null) untracked(() => this.readCatchUp(id));
    });
  }

  /**
   * `asked` is the open at the moment the read is called. When the read settles, only that same open is marked fresh:
   * a slow read of an earlier open lands after a later open started and must not mark it (L-3).
   */
  private readCatchUp(apiId: number): void {
    const asked = this.choice.session();
    void this.early.read(apiId).then(() => {
      if (asked === this.choice.session()) this.freshSession.set(asked);
    });
  }

  protected retry(card: 'a' | 'b'): void {
    if (card === 'a') {
      const id = this.apiId();
      if (id != null) this.readCatchUp(id);
    } else {
      this.preview.reload();
    }
  }

  /** Only a ready card hands off; a key press on an `aria-disabled` button still arrives here and does nothing. */
  protected pick(c: CardView): void {
    if (c.ready) this.choice.handOff(c.way);
  }
}
