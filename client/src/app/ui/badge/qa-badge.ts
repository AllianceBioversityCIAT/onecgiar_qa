import { Component, computed, input } from '@angular/core';

export type QaBadgeStatus =
  | 'pending'
  | 'in-review'
  | 'awaiting'
  | 'answered'
  | 'assessed'
  | 'approved'
  | 'rejected'
  | 'editing'
  | 'submitted'
  | 'indigo'
  | 'qa'
  | 'neutral';

export type QaBadgeSize = 'md' | 'sm';

/**
 * Mapping taken from the mockup's STATUS table (QA Platform.dc.html) and the static views:
 * Pending → surface-3/text-muted · In review → indigo · Awaiting response → editing (amber) ·
 * Answered → submitted (blue) · Quality assessed → approved (green). `neutral` = mockup "Automatic".
 */
/**
 * Each status has its own tint, with its dot (qa-tag, styles.css; Yeck 2026-11-30, F-008). `neutral` has no dot (a plain
 * tag such as "Official").
 */
const DOT = 'qa-tag qa-dot';
const TONES: Record<QaBadgeStatus, string> = {
  pending: `${DOT} qa-tag--neutral`,
  'in-review': `${DOT} qa-tag--indigo`,
  awaiting: `${DOT} qa-tag--warn`,
  answered: `${DOT} qa-tag--info`,
  assessed: `${DOT} qa-tag--ok`,
  approved: `${DOT} qa-tag--ok`,
  rejected: `${DOT} qa-tag--danger`,
  editing: `${DOT} qa-tag--warn`,
  submitted: `${DOT} qa-tag--info`,
  indigo: `${DOT} qa-tag--indigo`,
  qa: `${DOT} qa-tag--cyan`,
  neutral: 'qa-tag qa-tag--muted',
};

/**
 * Status badge (tinted by status, with its dot). `size="md"` = table status (10px/3px padding), `size="sm"` = chips inside pickers ("Live").
 *
 * <qa-badge status="awaiting">Awaiting response</qa-badge>
 */
@Component({
  selector: 'qa-badge',
  host: { '[class]': 'classes()' },
  template: `<ng-content />`,
})
export class QaBadge {
  readonly status = input<QaBadgeStatus>('neutral');
  readonly size = input<QaBadgeSize>('md');

  protected readonly classes = computed(
    () =>
      `inline-flex flex-none items-center gap-[5px] rounded-md font-medium whitespace-nowrap text-(length:--fs-12) ${
        this.size() === 'sm' ? 'px-2 py-0.5' : 'px-[10px] py-[3px]'
      } ${TONES[this.status()]}`,
  );
}
