import {
  Component,
  computed,
  effect,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { QaButtonImports, QaDialogImports } from '../../../../ui';
import { AI_REASON_MAX, normalizeReason } from './ai-reason';

/**
 * Asks for an optional reason before validating IRL / IUL 2+ levels above the AI (FR-10). The reason never blocks
 * the validation (assessor feedback 14-Dec-2026): "Save and validate" emits the normalized reason (empty when the
 * box is empty), "Validate without a reason" emits an empty one. The page posts a non-empty reason (`busy`
 * meanwhile), validates either way and closes the dialog. Cancel, Esc or the X saves and validates nothing.
 */
@Component({
  selector: 'qa-ai-reason-dialog',
  imports: [QaDialogImports, QaButtonImports],
  template: `
    <qa-dialog
      [(open)]="open"
      title="Why does the reported level hold?"
      [subtitle]="subtitle()"
      width="480px"
    >
      <label for="ai-reason" class="text-(length:--fs-13) font-medium text-(--text-2)"
        >Why do you disagree with the AI? (optional)</label
      >
      <textarea
        id="ai-reason"
        rows="3"
        [maxLength]="max"
        [value]="reason()"
        (input)="reason.set($any($event.target).value)"
        [readOnly]="busy()"
        aria-describedby="ai-reason-count"
        class="box-border w-full resize-none rounded-lg border border-(--border) bg-(--field-bg) px-3 py-2 text-(length:--fs-14) leading-[1.5] text-(--text) outline-none placeholder:text-(--text-muted) focus:border-(--primary)"
        placeholder="e.g. The annex reports a second pilot in Uganda"
      ></textarea>
      <div class="flex justify-end">
        <span id="ai-reason-count" class="text-(length:--fs-12) text-(--text-3) tabular-nums"
          >{{ length() }}/{{ max }}</span
        >
      </div>
      <div qaDialogFooter class="contents">
        <button hlmBtn qaBtn tone="secondary" type="button" [disabled]="busy()" (click)="cancel()">
          Cancel
        </button>
        <button
          hlmBtn
          qaBtn
          tone="secondary"
          type="button"
          [loading]="busy() && pressed() === 'skip'"
          [disabled]="busy()"
          (click)="skip()"
        >
          Validate without a reason
        </button>
        <button
          hlmBtn
          qaBtn
          tone="primary"
          type="button"
          [loading]="busy() && pressed() === 'save'"
          [disabled]="busy()"
          (click)="save()"
        >
          Save and validate
        </button>
      </div>
    </qa-dialog>
  `,
})
export class AiReasonDialog {
  readonly open = model(false);
  readonly aiLevel = input.required<number>();
  readonly reportedLevel = input.required<number>();
  /** The page is posting the reason or validating: nothing can be pressed, the pressed button spins. */
  readonly busy = input(false);
  /** The normalized reason; empty = validate without one (nothing is posted). */
  readonly confirmed = output<string>();
  readonly cancelled = output();

  protected readonly max = AI_REASON_MAX;
  protected readonly reason = signal('');
  protected readonly pressed = signal<'save' | 'skip' | null>(null);
  protected readonly length = computed(() => normalizeReason(this.reason()).length);
  protected readonly subtitle = computed(
    () =>
      `The reported level ${this.reportedLevel()} is 2 or more above the level the AI found in the evidence (${this.aiLevel()}). A note helps us improve the AI.`,
  );

  constructor() {
    // However it closes (Save, Cancel, Esc, a click outside, the X), the next opening starts empty.
    effect(() => {
      if (!this.open()) untracked(() => this.reason.set(''));
    });
  }

  protected save(): void {
    if (this.busy()) return;
    this.pressed.set('save');
    this.confirmed.emit(normalizeReason(this.reason()));
  }

  protected skip(): void {
    if (this.busy()) return;
    this.pressed.set('skip');
    this.confirmed.emit('');
  }

  protected cancel(): void {
    this.reason.set('');
    this.open.set(false);
    this.cancelled.emit();
  }
}
