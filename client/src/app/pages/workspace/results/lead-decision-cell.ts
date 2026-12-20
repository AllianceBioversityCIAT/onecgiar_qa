import { Component, computed, input, numberAttribute } from '@angular/core';

/**
 * LWC-R-6: what the Lead still has to decide on one result, as chips. Text plus colour, never colour alone: every chip
 * says its count in words, the icons are aria-hidden. Empty on a round-1 row. Used by the table column and the phone
 * card row, so both say the same.
 */
@Component({
  selector: 'qa-lead-decision-cell',
  host: { class: 'block' },
  template: `
    @if (round() === 2) {
      <div data-testid="lead-decision-cell" class="flex flex-wrap items-center gap-1.5">
        @if (disagreed() > 0) {
          <span
            data-testid="lead-chip-disagreed"
            class="inline-flex items-center rounded-full bg-(--st-indigo-bg) px-2 py-0.5 text-(length:--fs-12) font-medium whitespace-nowrap text-(--st-indigo-fg)"
          >
            {{ disagreed() }} disagreed
          </span>
        }
        @if (acceptedUnchanged() > 0) {
          <span
            data-testid="lead-chip-accepted-unchanged"
            class="inline-flex items-center gap-1 rounded-full bg-(--st-editing-bg) px-2 py-0.5 text-(length:--fs-12) font-medium whitespace-nowrap text-(--warning)"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none">
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
            </svg>
            {{ acceptedUnchanged() }} accepted, unchanged
          </span>
        }
        @if (state() === 'done') {
          <span
            data-testid="lead-chip-done"
            class="inline-flex items-center gap-1 rounded-full bg-(--st-approved-bg) px-2 py-0.5 text-(length:--fs-12) font-medium whitespace-nowrap text-(--st-approved-fg)"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="flex-none">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            Nothing left
          </span>
        } @else if (state() === 'check') {
          <span data-testid="lead-text-check" class="text-(length:--fs-12) text-pretty text-(--text-3)">Nothing to decide · check the changes</span>
        }
      </div>
    }
  `,
})
export class LeadDecisionCell {
  readonly disagreed = input(0, { transform: numberAttribute });
  readonly acceptedUnchanged = input(0, { transform: numberAttribute });
  /** Accepted comments whose value did change: they decide between "Nothing left" and "check the changes". */
  readonly acceptedChanged = input(0, { transform: numberAttribute });
  /** The row's round; only round 2 has anything for the Lead to decide. */
  readonly round = input(2, { transform: numberAttribute });

  protected readonly state = computed<'pending' | 'done' | 'check'>(() => {
    if (this.disagreed() + this.acceptedUnchanged() > 0) return 'pending';
    return this.acceptedChanged() > 0 ? 'check' : 'done';
  });
}
