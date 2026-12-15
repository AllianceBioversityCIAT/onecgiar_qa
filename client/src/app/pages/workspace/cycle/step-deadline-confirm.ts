import { Component, computed, input, linkedSignal, model, output } from '@angular/core';
import { QaButtonImports, QaDialogImports } from '../../../ui';
import { StepDeadline, confirmTitle } from './step-deadline';
import { deadlineLocalLine } from './step-deadline-notice';

/**
 * The explicit confirmation before saving a closing moment less than a day away, or already passed (F-060). Shared
 * by the step and the timeline editors. An `alertdialog` whose focus lands on the safe action ("Change the closing
 * time"); the save button spins while the drawer saves and the drawer closes it with the server's answer.
 * `note`: the "step in progress" sentence when the same save also changes a running step, so one dialog asks both.
 */
@Component({
  selector: 'qa-cycle-step-deadline-confirm',
  imports: [QaButtonImports, QaDialogImports],
  template: `
    <qa-dialog [(open)]="open" [title]="title()" [subtitle]="subtitle()" [role]="'alertdialog'" [autoFocus]="'[data-qa-autofocus]'" width="520px">
      <ul class="m-0 flex list-none flex-col gap-2 p-0">
        @for (d of deadlines(); track d.step) {
          <li data-testid="cycle-deadline-confirm-step" class="flex flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-(length:--fs-13) leading-[1.5]" [class]="d.level === 'past' ? 'border-(--danger)/30 bg-(--danger-bg)' : 'border-(--warning)/35 bg-(--st-editing-bg)'">
            @if (many()) {
              <span class="font-semibold" [class]="d.level === 'past' ? 'text-(--danger-strong)' : 'text-(--st-editing-fg)'">Step {{ d.step }} · {{ d.level === 'past' ? 'closing time already passed' : 'closes ' + d.left }}</span>
              <span class="text-(--text-2) tabular-nums">{{ localLine(d) }}</span>
            } @else {
              <!-- One step: the title already says which and when; the card holds the moment on both clocks. -->
              <span class="font-semibold tabular-nums" [class]="d.level === 'past' ? 'text-(--danger-strong)' : 'text-(--st-editing-fg)'">{{ localLine(d) }}</span>
            }
            @if (!d.sameAsRome) {
              <span class="text-(--text-3) tabular-nums">{{ d.rome }} in Rome</span>
            }
          </li>
        }
      </ul>
      <p class="m-0 text-(length:--fs-14) leading-[1.55] text-pretty text-(--text-2)">{{ consequence() }}</p>
      @if (note()) {
        <p class="m-0 text-(length:--fs-14) leading-[1.55] text-pretty text-(--text-2)">{{ note() }}</p>
      }
      <div qaDialogFooter class="contents">
        <button hlmBtn qaBtn tone="secondary" type="button" data-qa-autofocus [disabled]="saving()" (click)="open.set(false)">Change the closing time</button>
        <button hlmBtn qaBtn [tone]="past() ? 'danger' : 'primary'" type="button" [loading]="saving()" (click)="save()">{{ saving() ? 'Saving…' : many() ? 'Save these closing times' : 'Save this closing time' }}</button>
      </div>
    </qa-dialog>
  `,
})
export class StepDeadlineConfirm {
  readonly open = model(false);
  readonly deadlines = input.required<readonly StepDeadline[]>();
  readonly saving = input(false);
  readonly note = input('');
  readonly confirm = output<void>();

  protected readonly many = computed(() => this.deadlines().length > 1);
  protected readonly past = computed(() => this.deadlines().some((d) => d.level === 'past'));
  protected readonly title = computed(() => confirmTitle(this.deadlines()));
  /** The dialog's description (`aria-describedby`): what to do. The moment itself is said once, in each step's card. */
  protected readonly subtitle = computed(() => (this.many() ? 'Check each closing time before you save.' : 'Check this closing time before you save.'));
  protected readonly localLine = deadlineLocalLine;
  /** What closing does; for one step already past, said as what that closing time does (not "when it closes"). */
  /** Only step 1 can be reopened (by an Admin, until a science program responds in step 2, step 2 closes or round 2 starts: REOPEN_PROGRAMS_RESPONDED / REOPEN_STEP_TWO_STARTED / REOPEN_ROUND_TWO_STARTED). */
  protected readonly consequence = computed(() => {
    const closed = 'its finished results go to Reporting and its dates can no longer be moved.';
    const hasStepOne = this.deadlines().some((d) => d.step === 1);
    const stepOne = 'reopen step 1 until a science program responds in step 2, step 2 closes or round 2 starts.';
    if (this.many()) {
      const undo = hasStepOne ? `Only step 1 can be reopened: an Admin can reopen it until a science program responds in step 2, step 2 closes or round 2 starts.` : "The platform can't reopen it afterwards.";
      return `When a step closes, ${closed} ${undo}`;
    }
    const after = `${closed} ${hasStepOne ? `An Admin can ${stepOne}` : "The platform can't reopen it afterwards."}`;
    return this.past() ? `A closing time that has passed closes the step: ${after}` : `When it closes, ${after}`;
  });

  /** Locked from the first click until the dialog closes (the drawer's `saving` arrives a render later). */
  private readonly sent = linkedSignal({ source: this.open, computation: () => false });

  /** One save per confirmation: a second click, even before the spinner shows, does nothing. */
  protected save(): void {
    if (this.saving() || this.sent()) return;
    this.sent.set(true);
    this.confirm.emit();
  }
}
