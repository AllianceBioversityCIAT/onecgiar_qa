// @akili-spec changes/round-one-second-assessment
import { Component, computed, input, output } from '@angular/core';
import type { FirstEndOutcome } from '../../../core/api/assessment.models';
import { QaButtonImports } from '../../../ui';

/** How the first outcome reads in the banner. "Quality assessed" is kept for the final state (ux-ui design § 7). */
export const FIRST_OUTCOME_LABELS: Readonly<Record<FirstEndOutcome, string>> = {
  quality_assessed: 'validated',
  returned: 'with comments',
};

/**
 * Round 1, marked result with a first end and no final end: who did the first assessment and what it said. The second
 * reviewer also gets Validate first assessment; the first-end reviewer gets the banner only (no actions).
 */
@Component({
  selector: 'qa-review-second-assessment',
  imports: [QaButtonImports],
  host: { class: 'block' },
  template: `
    <div role="status" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-(--st-editing-bg) bg-(--st-editing-bg) px-[14px] py-3 text-(length:--fs-13) leading-[1.5] text-(--text)" data-testid="review-second-assessment">
      <span class="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
        <span class="text-pretty wrap-anywhere"><span class="font-semibold">First assessment by {{ firstBy() }} ({{ outcomeLabel() }})</span> — waiting for a second assessment</span>
        @if (canValidate()) {
          <span class="text-(--text-2)">or change fields / comment and Finish</span>
        }
        @if (error()) {
          <span class="font-medium text-(--danger)" role="alert">{{ error() }}</span>
        }
      </span>
      @if (canValidate()) {
        <button hlmBtn qaBtn tone="primary" size="sm" type="button" class="flex-none max-sm:w-full" data-testid="review-validate-first" [loading]="busy()" (click)="validate.emit()">Validate first assessment</button>
      }
    </div>
  `,
})
export class ReviewSecondAssessment {
  /** Display name of the first-end reviewer. */
  readonly firstBy = input.required<string>();
  readonly outcome = input<FirstEndOutcome | null>(null);
  /** The caller is a second reviewer (`canValidateFirst`). */
  readonly canValidate = input(false);
  readonly busy = input(false);
  readonly error = input('');
  readonly validate = output();

  protected readonly outcomeLabel = computed(() => {
    const o = this.outcome();
    return o ? FIRST_OUTCOME_LABELS[o] : 'recorded';
  });
}
