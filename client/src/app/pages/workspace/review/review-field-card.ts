import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { textLinks } from '../../../core/domain/text-links';
import { QaTooltipImports } from '../../../ui';
import { AiChip } from './ai/ai-chip';
import type { AiChipVm } from './ai/ai-chip.vm';
import { ReviewAcceptedUnchanged } from './review-accepted-unchanged';
import { ReviewAiNote } from './review-ai-note';
import { ReviewComplementaryTable } from './review-complementary-table';
import { ReviewCardActions } from './review-card-actions';
import { ReviewEvidenceLink, ReviewFieldEvidence } from './review-field-evidence';
import { ReviewInstructionNote } from './review-instruction-note';
import { CardAction, FieldVm } from './review-model';
import { ReviewStateChips } from './review-state-chips';

/** F-067: how long a field that has just been validated keeps its green rail. */
const SETTLE_MS = 1600;

/** One reviewable field: label, state, value (plain, Before/Now or 0–2 scale), AI note, actions. */
@Component({
  selector: 'qa-review-field-card',
  imports: [NgTemplateOutlet, QaTooltipImports, AiChip, ReviewAcceptedUnchanged, ReviewAiNote, ReviewCardActions, ReviewComplementaryTable, ReviewEvidenceLink, ReviewFieldEvidence, ReviewInstructionNote, ReviewStateChips],
  templateUrl: './review-field-card.html',
  host: {
    class:
      // A row of the section card, not a card of its own: a line between fields, edge to edge (direction A, Juanpa 2026-11-25).
      'group/field box-border -mx-6 flex flex-col items-stretch gap-2.5 border-t border-(--border-soft) px-6 py-5 transition-shadow first-of-type:border-t-0 first-of-type:pt-1 max-sm:-mx-4 max-sm:px-4 data-[flash=true]:shadow-[inset_0_0_0_2px_var(--accent)]',
    '[class]': 'toneClass()',
    '[attr.data-view]': 'field().isView',
    // F-067: the reader still has to review this field / has just validated it (read by the specs and the captures).
    '[attr.data-pending]': 'field().pending || null',
    '[attr.data-settled]': 'settled() || null',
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

  /**
   * F-067: the field was pending and the reader has just validated it: for a moment its rail is green and its mark
   * lands, so the eye sees the card change. Not when the mark leaves for another reason (a comment, the page turning
   * read only), nor on a card that opens already validated.
   */
  protected readonly settled = signal(false);
  private settleTimer: ReturnType<typeof setTimeout> | undefined;

  /** F-030: the value as text and links, so an evidence link opens (in a new tab). */
  protected readonly valueParts = computed(() => textLinks(this.field().value));

  /** F-028: an evidence field's rows, each text with its links, beside its tag chips. */
  protected readonly rows = computed(() => this.field().evidenceRows?.map((r) => ({ parts: textLinks(r.text), tags: r.tags })) ?? null);

  /** F-052: a list whose entries hold levels, entry by entry, each subfield's text as text and links beside its level number. */
  protected readonly levelRows = computed(
    () => this.field().levelEntries?.map((row) => row.map((p) => ({ label: p.label, level: p.level, parts: textLinks(p.text) }))) ?? null,
  );

  /** A list whose rows carry their own evidence link: each row's text as text and links, beside its evidence link. */
  protected readonly linkRows = computed(() => this.field().linkRows?.map((r) => ({ parts: textLinks(r.text), evidence: r.evidence })) ?? null);

  protected readonly toneClass = computed(() => {
    const f = this.field();
    if (f.highlighted) return 'border-l-[3px] border-l-(--danger) bg-(--danger-bg) pl-[21px] max-sm:pl-[13px] data-[flash=true]:shadow-[inset_0_0_0_2px_var(--accent)]';
    // F-067: a rail on the left edge, amber while the field still needs the reader, green for a moment once validated.
    // An inset shadow, so nothing moves and a card at rest is drawn exactly as before; the ring is where "Next to
    // validate" lands (`data-flash`), over the rail.
    const rail = f.pending
      ? 'shadow-[inset_3px_0_0_var(--st-editing-fg)] data-[flash=true]:shadow-[inset_3px_0_0_var(--st-editing-fg),inset_0_0_0_2px_var(--accent)]'
      : this.settled()
        ? 'shadow-[inset_3px_0_0_var(--st-approved-fg)] data-[flash=true]:shadow-[inset_3px_0_0_var(--st-approved-fg),inset_0_0_0_2px_var(--accent)]'
        : 'data-[flash=true]:shadow-[inset_0_0_0_2px_var(--accent)]';
    return `${rail} transition-shadow duration-500 motion-reduce:transition-none ${f.isHidden ? 'bg-(--surface-3)' : 'bg-(--surface)'}`;
  });

  constructor() {
    let wasPending = false;
    effect(() => {
      const f = this.field();
      const pending = !!f.pending;
      const validated = f.states.some((s) => s.kind === 'ok');
      untracked(() => {
        if (wasPending && !pending && validated) this.settle();
        wasPending = pending;
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.settleTimer));
  }

  private settle(): void {
    clearTimeout(this.settleTimer);
    this.settled.set(true);
    this.settleTimer = setTimeout(() => this.settled.set(false), SETTLE_MS);
  }
}
