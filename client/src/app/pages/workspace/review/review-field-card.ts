import { Component, computed, input, output } from '@angular/core';
import { textLinks } from '../../../core/domain/text-links';
import { QaTooltipImports } from '../../../ui';
import { AiChip } from './ai/ai-chip';
import type { AiChipVm } from './ai/ai-chip.vm';
import { ReviewAiNote } from './review-ai-note';
import { ReviewCardActions } from './review-card-actions';
import { ReviewInstructionNote } from './review-instruction-note';
import { CardAction, FieldVm } from './review-model';
import { ReviewStateChips } from './review-state-chips';

/** One reviewable field: label, state, value (plain, Before/Now or 0–2 scale), AI note, actions. */
@Component({
  selector: 'qa-review-field-card',
  imports: [QaTooltipImports, AiChip, ReviewAiNote, ReviewCardActions, ReviewInstructionNote, ReviewStateChips],
  templateUrl: './review-field-card.html',
  host: {
    class:
      // A row of the section card, not a card of its own: a line between fields, edge to edge (direction A, Juanpa 2026-11-25).
      'group/field box-border -mx-6 flex flex-col items-stretch gap-2.5 border-t border-(--border-soft) px-6 py-5 first-of-type:border-t-0 first-of-type:pt-1 max-sm:-mx-4 max-sm:px-4',
    '[class]': 'toneClass()',
    '[attr.data-view]': 'field().isView',
  },
})
export class ReviewFieldCard {
  readonly field = input.required<FieldVm>();
  /** The green/grey write of this field is on its way. */
  readonly busy = input(false);
  /** Why the last green write on this field was refused, shown under its buttons ('' = none). */
  readonly error = input('');
  readonly act = output<CardAction>();
  /** P2-3918: the AI suggestion of this field (null = none), read only for TPB / ADMIN. */
  readonly aiChip = input<AiChipVm | null>(null);
  readonly aiReadOnly = input(false);
  readonly aiShown = output();
  readonly aiCopy = output();

  /** F-030: the value as text and links, so an evidence link opens (in a new tab). */
  protected readonly valueParts = computed(() => textLinks(this.field().value));

  /** F-028: an evidence field's rows, each text with its links, beside its tag chips. */
  protected readonly rows = computed(() => this.field().evidenceRows?.map((r) => ({ parts: textLinks(r.text), tags: r.tags })) ?? null);

  /** F-052: a list whose entries hold levels, entry by entry, each subfield's text as text and links beside its level number. */
  protected readonly levelRows = computed(
    () => this.field().levelEntries?.map((row) => row.map((p) => ({ label: p.label, level: p.level, parts: textLinks(p.text) }))) ?? null,
  );

  protected readonly toneClass = computed(() => {
    const f = this.field();
    if (f.highlighted) return 'border-l-[3px] border-l-(--danger) bg-(--danger-bg) pl-[21px] max-sm:pl-[13px]';
    return f.isHidden ? 'bg-(--surface-3)' : 'bg-(--surface)';
  });
}
