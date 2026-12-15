import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { QaTooltipImports } from '../../../ui';
import { ReviewAcceptedUnchanged } from './review-accepted-unchanged';
import { ReviewAiNote } from './review-ai-note';
import { ReviewCardActions } from './review-card-actions';
import { ReviewInstructionNote } from './review-instruction-note';
import { ReviewLeadThread } from './review-lead-thread';
import { CardAction, TocCardVm, TocGroupVm } from './review-model';
import { ReviewStateChips } from './review-state-chips';
import { TOC_TIP } from './review.mock';

export interface TocCardAction {
  readonly id: string;
  readonly action: CardAction;
}

/** "Theory of change" section: contributions grouped by science program (or the ToC mapping card). */
@Component({
  selector: 'qa-review-toc-section',
  imports: [NgTemplateOutlet, QaTooltipImports, ReviewAcceptedUnchanged, ReviewAiNote, ReviewCardActions, ReviewInstructionNote, ReviewLeadThread, ReviewStateChips],
  templateUrl: './review-toc-section.html',
  host: { class: 'contents' },
})
export class ReviewTocSection {
  readonly groups = input.required<readonly TocGroupVm[]>();
  /** Real contributions (0 when the result only has the ToC mapping card). */
  readonly count = input(0);
  readonly programs = input(0);
  /** Fields approved, and (extra) the ones handled another way: "2 approved · 1 with comments". */
  readonly approved = input(0);
  readonly extra = input(0);
  readonly extraLabel = input('with comments');
  /** Section name as the API sends it. */
  readonly title = input('Theory of change');
  /** At least one field of the section is Assessed (false = shown for context only: no "Required review"). */
  readonly requiredReview = input(true);
  /** Field keys with a green/grey write on its way (`*` = all of them). */
  readonly busyKeys = input<ReadonlySet<string>>(new Set());
  /** Why the last green write on a field was refused, by field key (shown on the field's first card). */
  readonly errors = input<ReadonlyMap<string, string>>(new Map());
  /** F-064: previous entries gone in Reporting (TocVm.removed), listed once at the end of the section. */
  readonly removed = input<readonly string[]>([]);
  readonly act = output<TocCardAction>();

  protected readonly tip = TOC_TIP;

  protected cardClass(card: TocCardVm): string {
    if (card.highlighted) return 'border-l-[3px] border-l-(--danger) bg-(--danger-bg) pl-[13px] hover:border-l-(--danger) data-[flash=true]:shadow-[inset_0_0_0_2px_var(--accent)]';
    // F-067: the same amber rail as a field card while the reader still has to review the field (an inset shadow, so
    // the card keeps its size); the ring is where "Next to validate" lands (`data-flash`), over the rail.
    const rail = card.pending
      ? 'shadow-[inset_3px_0_0_var(--st-editing-fg)] data-[flash=true]:shadow-[inset_3px_0_0_var(--st-editing-fg),inset_0_0_0_2px_var(--accent)]'
      : 'data-[flash=true]:shadow-[inset_0_0_0_2px_var(--accent)]';
    return `${rail} bg-(--surface)`;
  }
}
