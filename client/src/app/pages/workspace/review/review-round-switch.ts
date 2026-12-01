// @akili-spec escalation/round-2-live-result-list
import { Component, input, output } from '@angular/core';
import { QaSegmented, QaSegmentedOption } from '../../../ui';

export type ReviewRound = 1 | 2;

const OPTIONS: readonly QaSegmentedOption[] = [
  { value: '2', label: 'Round 2' },
  { value: '1', label: 'Round 1' },
];

/**
 * The Admin's "Round 1 / Round 2" switch on a result that has an earlier round (LRL-R-4). Round 1 opens read only.
 * Who may see it (an Admin, and a result with an earlier round) is decided by `canSwitchRound`, not here.
 */
@Component({
  selector: 'qa-review-round-switch',
  imports: [QaSegmented],
  host: { class: 'block' },
  template: `
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-(--border) pb-3" data-testid="review-round-switch">
      <span id="qa-review-round-label" class="text-(length:--fs-12) font-medium text-(--text-3)">Round</span>
      <qa-segmented
        size="compact"
        [options]="options"
        [value]="'' + round()"
        [disabled]="busy()"
        [attr.aria-busy]="busy()"
        aria-labelledby="qa-review-round-label"
        (valueChange)="pick($event)"
      />
      @if (round() === 1) {
        <span class="min-w-0 flex-[1_1_220px] text-(length:--fs-12) leading-[1.45] text-pretty text-(--text-3)" role="status" data-testid="review-round-one-note">
          Round 1 as it was when it ended. It opens read only.
        </span>
      }
    </div>
  `,
})
export class ReviewRoundSwitch {
  readonly round = input<ReviewRound>(2);
  readonly busy = input(false);
  readonly roundChange = output<ReviewRound>();

  protected readonly options = OPTIONS;

  protected pick(value: string | null): void {
    const next: ReviewRound | null = value === '1' ? 1 : value === '2' ? 2 : null;
    if (next !== null && next !== this.round()) this.roundChange.emit(next);
  }
}
