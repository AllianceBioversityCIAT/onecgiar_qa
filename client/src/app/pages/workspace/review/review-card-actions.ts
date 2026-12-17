import { Component, computed, input, output } from '@angular/core';
import { QaButtonImports } from '../../../ui';
import { CardAction, FieldActions } from './review-model';

/**
 * Button row of a field card. The buttons depend on the role (review-model.ts `roleActions`):
 * assessor Approve / Undo / Add comment · lead assessor Mark as highlight (Edit instruction, Remove highlight) ·
 * TPB Agreed with program / Required changes (with a note for the PPU; Edit note) · PPU Mark when done. Everyone can open the comments.
 * `only`: a card draws the comments button next to its state chips ("Commented N", Léa 2.4) and the rest of the buttons on
 * the right, as two instances of this component; the one with nothing to show hides itself.
 */
@Component({
  selector: 'qa-review-card-actions',
  imports: [QaButtonImports],
  host: { class: 'flex-wrap items-center gap-2', '[class.flex]': '!empty()', '[class.hidden]': 'empty()' },
  template: `
    @let a = actions();
    @if (only() !== 'comments') {
    @if (a.approve) {
      <button hlmBtn qaBtn tone="tonal" size="sm" type="button" [attr.aria-label]="'Approve ' + label()" [loading]="busy()" (click)="act.emit('approve')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>Approve</button>
    }
    @if (a.highlight === 'mark') {
      <button hlmBtn qaBtn tone="tonal" size="sm" type="button" aria-haspopup="dialog" (click)="act.emit('highlight')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7" /></svg>Mark as highlight<span class="sr-only">: {{ label() }}</span></button>
    }
    @if (a.highlight === 'edit') {
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" aria-haspopup="dialog" (click)="act.emit('highlight')">Edit instruction<span class="sr-only"> for {{ label() }}</span></button>
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="act.emit('unhighlight')">Remove highlight<span class="sr-only"> from {{ label() }}</span></button>
    }
    @if (a.decide) {
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" (click)="act.emit('agree')">Agreed with program<span class="sr-only">: {{ label() }}</span></button>
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" aria-haspopup="dialog" (click)="act.emit('changes')">Required changes<span class="sr-only">: {{ label() }}</span></button>
    }
    @if (a.editNote) {
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" aria-haspopup="dialog" (click)="act.emit('edit-note')">Edit note<span class="sr-only"> for the PPU on {{ label() }}</span></button>
    }
    @if (a.markDone) {
      <button hlmBtn qaBtn tone="tonal" size="sm" type="button" (click)="act.emit('done')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>Mark when done<span class="sr-only">: {{ label() }}</span></button>
    }
    @if (a.undo; as undo) {
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" [attr.aria-label]="undoLabel(undo) + label()" [loading]="busy()" (click)="act.emit('undo')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" /></svg>{{ undoText(undo) }}</button>
    }
    }
    @if (a.secondary && only() !== 'rest') {
      <button hlmBtn qaBtn tone="secondary" size="sm" type="button" aria-haspopup="dialog" data-comments-button class="data-[lit=true]:shadow-[0_0_0_3px_var(--accent)] motion-safe:data-[lit=true]:animate-pulse" (click)="act.emit('comment')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="flex-none" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>{{ a.secondaryLabel }}@if (a.count > 0) {<span class="font-(family-name:--qa-mono) text-(length:--fs-12) font-bold text-(--accent) tabular-nums">{{ a.count }}</span>}<span class="sr-only"> for {{ label() }}</span></button>
    }
  `,
})
export class ReviewCardActions {
  readonly actions = input.required<FieldActions>();
  /** `rest`: every button but the comments one · `comments`: only that one · `all` (default): the whole row. */
  readonly only = input<'all' | 'rest' | 'comments'>('all');
  /** Nothing to draw in this part (e.g. a read-only card has comments but no Approve). */
  protected readonly empty = computed(() => {
    const a = this.actions();
    const rest = a.approve || a.undo !== null || a.highlight !== null || a.decide || a.editNote || a.markDone;
    return this.only() === 'comments' ? !a.secondary : this.only() === 'rest' ? !rest : !(rest || a.secondary);
  });
  /** Field label, for accessible button names. */
  readonly label = input('');
  /** The green/grey write of this card is on its way: Approve / Undo spin and a second tap does nothing. */
  readonly busy = input(false);
  readonly act = output<CardAction>();

  /**
   * UX sweep 15-Dec: a lone "Undo" next to "Commented 1" did not say what it undoes (the Approved chip gives way to the
   * comment one). The visible text names it with the card's own words: "Undo approval" / "Undo decision" / "Undo done".
   */
  protected undoText(kind: NonNullable<FieldActions['undo']>): string {
    return this.undoLabel(kind).replace(/ (of|on) $/, '');
  }

  protected undoLabel(kind: NonNullable<FieldActions['undo']>): string {
    if (kind === 'decision') return 'Undo decision on ';
    if (kind === 'done') return 'Undo done on ';
    return 'Undo approval of ';
  }
}
