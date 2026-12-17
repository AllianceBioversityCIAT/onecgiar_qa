import { Component, computed, input } from '@angular/core';
import { QaTooltipImports } from '../../../ui';

/** What the alert icon of a card head says. */
export type FieldAlertKind = 'accepted_unchanged' | 'not_implemented';

const ALERTS: Readonly<Record<FieldAlertKind, { readonly testId: string; readonly title: string; readonly text: string }>> = {
  accepted_unchanged: {
    testId: 'accepted-unchanged',
    title: 'Accepted, but the value did not change',
    text: 'The program accepted a round-1 comment on this field, yet the value is the same as in round 1.',
  },
  // QA-02 (a): the Lead's "Not implemented" highlights the field until the PPU's Done.
  not_implemented: {
    testId: 'not-implemented-alert',
    title: 'Not implemented',
    text: 'The Lead marked a comment on this field as not implemented. The field stays grey until the PPU marks the case as done.',
  },
};

/**
 * QA-02 (c) (MG, 14-dic-2026): the warning icon of a core field whose round-1 comment the program accepted while the
 * value did not change (the Lead, round 2; the rule is `acceptedUnchanged` in the mapper). QA-02 (a): the same icon,
 * with its own words (`kind`), on a field with a not-implemented case still open (`notImplemented` in the mapper).
 * Shared by the field card and the ToC card, beside the field's name. Never colour alone: the triangle is aria-hidden,
 * the button carries the name and the tooltip (hover, focus, a tap on a phone) says it in words.
 */
@Component({
  selector: 'qa-review-accepted-unchanged',
  imports: [QaTooltipImports],
  host: { class: 'contents' },
  template: `
    <button
      type="button"
      [attr.data-testid]="alert().testId"
      [qaTooltip]="tip"
      [attr.aria-label]="alert().title"
      class="-my-1 flex size-6 flex-none items-center justify-center rounded-full p-0 text-(--warning) hover:bg-(--st-editing-bg) focus-visible:shadow-(--focus-ring) focus-visible:outline-none"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </svg>
    </button>
    <ng-template #tip>
      <qa-tooltip-content [title]="alert().title">{{ alert().text }}</qa-tooltip-content>
    </ng-template>
  `,
})
export class ReviewAcceptedUnchanged {
  /** Which alert the icon carries; the default is QA-02 (c)'s. */
  readonly kind = input<FieldAlertKind>('accepted_unchanged');
  protected readonly alert = computed(() => ALERTS[this.kind()]);
}
