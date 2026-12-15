import { Component, booleanAttribute, computed, input } from '@angular/core';
import { CLOSE_CONSEQUENCE, StepDeadline } from './step-deadline';

/** "Today, Fri 11 Dec 2026, 17:59 your time (Bogota, GMT-5)", or the Rome time when the admin is on it. */
export function deadlineLocalLine(d: StepDeadline): string {
  const day = d.dayWord ? `${d.dayWord[0].toUpperCase()}${d.dayWord.slice(1)}, ` : '';
  return d.sameAsRome ? `${day}${d.rome}, Rome time (same as your clock)` : `${day}${d.local} your time (${d.zone})`;
}

/**
 * Under a step's closing date (F-060): when the step closes on the admin's own clock, how far away that is, and
 * what happens then. Neutral while far, amber under a day, red once the moment has passed. Not a live region: it
 * changes as the admin types; the closing inputs point at it (`aria-describedby`) and the save confirmation
 * interrupts when it matters. `compact`: one line per row of the timeline editor (its section says what closing
 * means; the consequence is repeated only when the close is near).
 */
@Component({
  selector: 'qa-cycle-step-deadline-notice',
  template: `
    @let d = deadline();
    <div
      [id]="noticeId() || null"
      data-testid="cycle-step-deadline"
      [attr.data-level]="d.level"
      class="flex items-start gap-2 rounded-lg border text-(length:--fs-13) leading-[1.5] text-pretty"
      [class]="frame()"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="mt-0.5 flex-none" [class]="accent()">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      <div class="flex min-w-0 flex-col gap-0.5">
        @if (compact() && d.level === 'later') {
          <p class="m-0 text-(--text-3)"><span class="font-semibold text-(--text-2)">{{ headline() }}</span> · <span class="tabular-nums">{{ localLine() }}</span></p>
        } @else {
          <p class="m-0 font-semibold" [class]="accent()">{{ headline() }}</p>
          <p class="m-0 text-(--text-2) tabular-nums">{{ localLine() }}</p>
          @if (!d.sameAsRome && !compact()) {
            <p class="m-0 text-(--text-3) tabular-nums">{{ d.rome }} in Rome, the time set above</p>
          }
          <p class="m-0 text-(--text-2)">{{ consequence }}</p>
        }
      </div>
    </div>
  `,
})
export class StepDeadlineNotice {
  readonly deadline = input.required<StepDeadline>();
  readonly compact = input(false, { transform: booleanAttribute });
  /** For the closing inputs' `aria-describedby`. */
  readonly noticeId = input('');

  protected readonly consequence = CLOSE_CONSEQUENCE;

  protected readonly headline = computed(() => {
    const d = this.deadline();
    return d.level === 'past' ? 'This closing time has already passed' : `Closes ${d.left}`;
  });
  protected readonly localLine = computed(() => deadlineLocalLine(this.deadline()));

  protected readonly frame = computed(() => {
    const pad = this.compact() ? 'px-2.5 py-1.5' : 'px-3 py-2.5';
    switch (this.deadline().level) {
      case 'past':
        return `${pad} border-(--danger)/30 bg-(--danger-bg)`;
      case 'soon':
        return `${pad} border-(--warning)/35 bg-(--st-editing-bg)`;
      default:
        return this.compact() ? 'border-transparent px-0 py-0' : `${pad} border-(--border-soft) bg-(--surface-3)`;
    }
  });
  protected readonly accent = computed(() => {
    switch (this.deadline().level) {
      case 'past':
        return 'text-(--danger-strong)';
      case 'soon':
        return 'text-(--st-editing-fg)';
      default:
        return 'text-(--text-3)';
    }
  });
}
