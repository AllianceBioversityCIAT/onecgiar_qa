import { Component, DestroyRef, ElementRef, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';
import { UnsavedChanges } from '../../../core/forms/unsaved-changes';
import { QaButtonImports, QaDrawerCloseGuard, QaDrawerImports, QaMenuImports } from '../../../ui';
import { ReviewDeleteComment } from './review-delete-comment';
import { ReviewInstructionNote } from './review-instruction-note';
import { FieldComment } from './review.mock';
import { matchesText } from '../../../core/list/text-match';

/**
 * What the form at the bottom does: the assessor adds a comment, the lead assessor writes the instruction for the
 * third-party broker (and marks the field as highlight), the TPB writes the note for the PPU with "Required changes",
 * and otherwise the TPB and the PPU only read. `clarify`: the author of a comment answers the clarification the
 * program requested on it (P2-3911), which works on an assessment that is otherwise read only.
 */
export type CommentsDrawerMode = 'comment' | 'instruction' | 'note' | 'read' | 'clarify';

export interface CommentsDrawerVm {
  readonly label: string;
  readonly section: string;
  readonly value: string;
  readonly highlighted: boolean;
  readonly comments: readonly FieldComment[];
  readonly mode: CommentsDrawerMode;
  /** Lead assessor's instruction, shown above the thread while the field is highlighted (read modes). */
  readonly instruction: string;
  /** Third-party broker's note for the PPU, shown above the thread after "Required changes". */
  readonly ppuNote: string;
  /** The assessor's comment that can still be withdrawn (the program has not answered it), or -1. */
  readonly withdrawIndex: number;
  /** The clarification the caller has to answer on this field (mode `clarify`), or null. */
  readonly clarify?: { readonly commentId: number; readonly question: string } | null;
}

const REPLY_LABELS: Readonly<Record<NonNullable<FieldComment['reply']>, string>> = {
  accepted: 'Accepted',
  rejected: 'Rejected',
  accepted_with_comment: 'Accepted with comment',
  disagreed: 'Disagreed',
  clarification: 'Requested clarification',
};

/** The character counter shows from this share of the limit (UX-19). */
const COUNTER_FROM = 0.8;

/** A text saved for the whole role (FR-12). */
export interface QuickCommentVm {
  readonly id: number;
  readonly text: string;
}

/** 480px drawer with the comment thread of one field, quick comments and the comment form. */
@Component({
  selector: 'qa-review-comments-drawer',
  imports: [FormField, QaButtonImports, QaDrawerImports, QaMenuImports, ReviewDeleteComment, ReviewInstructionNote],
  templateUrl: './review-comments-drawer.html',
  host: { class: 'contents' },
})
export class ReviewCommentsDrawer {
  readonly open = model(false);
  readonly field = input<CommentsDrawerVm | null>(null);
  /** Signal Forms field bound to the textarea (owned by the view). */
  readonly text = input.required<FieldTree<string>>();
  /** Show the empty-comment error (after an Add attempt). */
  readonly showError = input(false);
  /** Bumped by the view to move focus back to the textarea (open, quick comment, failed submit). */
  readonly focusTick = input(0);
  /** Texts the role saved, newest first. */
  readonly quickComments = input<readonly QuickCommentVm[]>([]);
  /** The comment is on its way: the button spins and a second tap does nothing. */
  readonly adding = input(false);
  /** Id of the comment being withdrawn. */
  readonly withdrawingId = input<number | null>(null);
  /** Why a withdraw did not go through, shown above the thread (a toast would sit behind this drawer). */
  readonly threadError = input('');
  readonly savingQuick = input(false);
  /** The text in the box is already a quick comment of the role. */
  readonly quickSaved = input(false);
  /** What the server said about the text (too long…), shown under the box. */
  readonly serverError = input('');
  /** Longest text the API takes, counted by character (0: no counter). */
  readonly maxLength = input(0);
  /** F-051: id of the comment the finder chose; it is marked and scrolled into view. */
  readonly highlightId = input<number | null>(null);

  readonly add = output();
  readonly quickPick = output<string>();
  /** Save the draft as a quick comment of the role. */
  readonly saveQuick = output();
  /** Index of the comment the assessor withdraws (the mockup's comments, which have no id). */
  readonly withdraw = output<number>();
  /** Id of the comment the author withdraws. */
  readonly withdrawId = output<number>();

  protected readonly query = signal('');
  /** "Discard what you wrote?" step, asked before Esc / overlay / X close a drawer with a draft. */
  protected readonly confirmDiscard = signal(false);
  // Tab close / reload / leaving the view ask first while a comment draft is open.
  private readonly unregisterUnsaved = inject(UnsavedChanges).register(() => this.open() && !!this.text()().value().trim());
  private readonly unsavedCleanup = inject(DestroyRef).onDestroy(this.unregisterUnsaved);

  protected readonly closeGuard: QaDrawerCloseGuard = () => {
    if (!this.text()().value().trim()) return true;
    if (this.confirmDiscard()) {
      this.discardDraft();
      return true;
    }
    this.confirmDiscard.set(true);
    return false;
  };
  protected readonly matches = computed(() => {
    return this.quickComments().filter((c) => matchesText(this.query(), c.text));
  });
  protected readonly hasDraft = computed(() => !!this.text()().value().trim());
  /** Characters of the draft as the API counts them (trimmed, by code point). */
  private readonly draftLength = computed(() => [...this.text()().value().trim()].length);
  /** UX-19: "1,950 / 2,000" under the box from 80% of the limit, so the limit is known before Add. */
  protected readonly counter = computed(() => {
    const max = this.maxLength();
    const n = this.draftLength();
    if (!max || n < max * COUNTER_FROM) return null;
    return { text: `${n.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`, over: n > max };
  });
  /**
   * What a screen reader hears about the limit: it changes once per 100 characters (and at the limit), never per key,
   * so it does not talk over the typing.
   */
  protected readonly counterNotice = computed(() => {
    const max = this.maxLength();
    if (!this.counter()) return '';
    const left = max - this.draftLength();
    if (left < 0) return `Over the limit of ${max.toLocaleString('en-US')} characters.`;
    if (left === 0) return 'Character limit reached.';
    if (left <= 100) return '100 characters or fewer left.';
    return `About ${(Math.ceil(left / 100) * 100).toLocaleString('en-US')} characters left.`;
  });

  protected replyLabel(reply: NonNullable<FieldComment['reply']>): string {
    return REPLY_LABELS[reply];
  }

  /** Accepted reads as done; a rejection, a disagreement or a question still asks something of the assessor. */
  protected replyTone(reply: NonNullable<FieldComment['reply']>): string {
    return reply === 'accepted' || reply === 'accepted_with_comment' ? 'text-(--st-submitted-fg)' : 'text-(--st-editing-fg)';
  }

  private readonly textarea = viewChild<ElementRef<HTMLTextAreaElement>>('draftBox');
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('qcSearch');

  constructor() {
    // Typing again, or another open / field, hides the discard question.
    effect(() => {
      this.text()().value();
      this.open();
      this.field();
      untracked(() => this.confirmDiscard.set(false));
    });
    effect(() => {
      if (!this.open() || !this.focusTick()) return;
      // Wait for the sheet's own initial focus, then put the caret at the end of the draft.
      setTimeout(() => {
        const hit = this.highlightId();
        const el = this.textarea()?.nativeElement;
        if (el) {
          // The finder (F-051) wants the chosen comment in view, so the focus does not scroll to the box.
          el.focus({ preventScroll: hit !== null });
          el.setSelectionRange(el.value.length, el.value.length);
        }
        if (hit !== null) {
          const reduce = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          document.getElementById(`review-comment-${hit}`)?.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
        }
      }, 80);
    });
  }

  protected discardAndClose(): void {
    this.discardDraft();
    this.open.set(false);
  }

  private discardDraft(): void {
    this.text()().value.set('');
    this.confirmDiscard.set(false);
  }

  protected onQuickOpened(): void {
    this.query.set('');
    setTimeout(() => this.search()?.nativeElement.focus());
  }

  /** Keep typing in the search box from triggering the menu's typeahead / item navigation. */
  protected onSearchKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' && event.key !== 'Tab' && event.key !== 'ArrowDown') event.stopPropagation();
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.add.emit();
  }
}
