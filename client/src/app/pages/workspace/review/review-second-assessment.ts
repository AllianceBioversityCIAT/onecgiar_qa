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
 * reviewer also gets Validate first assessment. The first-end reviewer does not see it: their read-only banner
 * (`awaiting_second_reviewer`) already says it (`ReviewView.second`).
 */
@Component({
  selector: 'qa-review-second-assessment',
  imports: [QaButtonImports],
  host: { class: 'block' },
  template: `
    <!-- Border: the amber ink at 30 % over its own fill (same recipe as the danger banners, border-(--danger)/30), so it shows in light and dark. -->
    <div role="status" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-(--st-editing-fg)/30 bg-(--st-editing-bg) px-[14px] py-3 text-(length:--fs-13) leading-[1.5] text-(--text)" data-testid="review-second-assessment">
      <span class="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
        <span class="min-w-0 text-pretty wrap-anywhere"><strong class="font-semibold">First assessment by {{ firstBy() }} ({{ outcomeLabel() }}).</strong> This result is waiting for a second assessment.</span>
        @if (canValidate()) {
          <span class="min-w-0 text-pretty wrap-anywhere text-(--text-2)">Validate it as it stands, or change fields, add comments and use Finish assessment.</span>
        }
        @if (error()) {
          <span class="min-w-0 font-medium text-pretty wrap-anywhere text-(--danger)" role="alert">{{ error() }}</span>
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
