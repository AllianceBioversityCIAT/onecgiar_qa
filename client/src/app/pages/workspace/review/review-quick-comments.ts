import { Component, ElementRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { matchesText } from '../../../core/list/text-match';
import { QaButtonImports, QaMenuImports } from '../../../ui';
import { ReviewStore } from './review-store';

/** Longest text the API takes, counted by character (code point), as the column counts. */
const MAX_LENGTH = 2000;

/** The refusal under a row: which quick comment, and what the server said. */
interface RowError {
  readonly id: number;
  readonly message: string;
}

/**
 * The "Quick comment" picker: a button that opens the role's saved texts (search box on top, newest first, then the
 * old platform's fixed texts). Picking one emits its text. F-006: a text the caller saved (`editable`) also offers
 * Edit (inline text box, Save / Cancel) and Delete (inline question first); texts of a colleague and the fixed ones
 * offer neither. Used by the assessor's comment drawer and by the Lead / TPB decision editor, so both behave alike.
 *
 * The list and both writes live in `ReviewStore` (one write at a time, `quickBusy`); this component only holds which
 * row is being edited or asked about, and the last refusal. A refusal shows under its row, inside the panel: a toast
 * would sit behind it.
 */
@Component({
  selector: 'qa-review-quick-comments',
  imports: [FormField, QaButtonImports, QaMenuImports],
  templateUrl: './review-quick-comments.html',
  host: { class: 'contents' },
})
export class ReviewQuickComments {
  private readonly store = inject(ReviewStore);

  /** The text of the picked quick comment, to put in the box. */
  readonly pick = output<string>();

  protected readonly maxLength = MAX_LENGTH;
  protected readonly query = signal('');
  protected readonly matches = computed(() => this.store.quickComments().filter((c) => matchesText(this.query(), c.body)));
  protected readonly hasList = computed(() => this.store.quickComments().length > 0);

  /** The row whose text is open for editing, and the row asking "Delete this quick comment?". At most one of them. */
  protected readonly editingId = signal<number | null>(null);
  protected readonly confirmingId = signal<number | null>(null);
  protected readonly error = signal<RowError | null>(null);
  protected readonly editModel = signal({ text: '' });
  protected readonly editForm = form(this.editModel);

  /** Characters of the new text as the API counts them (trimmed, by code point). */
  protected readonly editLength = computed(() => [...this.editModel().text.trim()].length);
  protected readonly editTooLong = computed(() => this.editLength() > MAX_LENGTH);
  /** Save waits for a text that is not empty, not over the limit and not the one already saved. */
  protected readonly canSaveEdit = computed(() => {
    const id = this.editingId();
    const current = this.store.quickComments().find((q) => q.id === id)?.body ?? '';
    const text = this.editModel().text.trim();
    return !!text && !this.editTooLong() && text !== current;
  });

  /** A write of the picker is on its way: every row waits (the store refuses a second one anyway). */
  protected readonly anyBusy = computed(() => this.store.quickBusy() !== null);
  protected isBusy(id: number, kind: 'edit' | 'delete'): boolean {
    const busy = this.store.quickBusy();
    return busy?.id === id && busy.kind === kind;
  }
  /** The start of a text, for the accessible name of its Edit and Delete buttons (the full text can be 2,000 characters). */
  protected shortLabel(body: string): string {
    const chars = [...body];
    return chars.length > 60 ? chars.slice(0, 60).join('').trimEnd() + '…' : body;
  }
  protected rowError(id: number): string {
    const e = this.error();
    return e?.id === id ? e.message : '';
  }

  private readonly search = viewChild<ElementRef<HTMLInputElement>>('qcSearch');
  private readonly editBox = viewChild<ElementRef<HTMLTextAreaElement>>('editBox');

  protected onOpened(): void {
    this.query.set('');
    this.resetRow();
    this.focusSearch();
  }

  /** Keep typing in the search box from triggering the menu's typeahead / item navigation. */
  protected onSearchKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' && event.key !== 'Tab' && event.key !== 'ArrowDown') event.stopPropagation();
  }

  protected startEdit(id: number, body: string): void {
    this.resetRow();
    this.editModel.set({ text: body });
    this.editingId.set(id);
    setTimeout(() => {
      const el = this.editBox()?.nativeElement;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  /**
   * Inside the edit box and its buttons every key stays out of the menu (typeahead, arrows, Tab closing it). Esc
   * leaves the edit and nothing else; Ctrl / Cmd + Enter saves.
   */
  protected onEditKeydown(event: KeyboardEvent, id: number): void {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelEdit();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void this.saveEdit(id);
    }
  }

  protected cancelEdit(): void {
    if (this.isEditingBusy()) return;
    this.resetRow();
    this.focusSearch();
  }

  protected async saveEdit(id: number): Promise<void> {
    if (this.editingId() !== id || !this.canSaveEdit() || this.anyBusy()) return;
    this.error.set(null);
    const outcome = await this.store.editQuickComment(id, this.editModel().text);
    if (outcome.ok) {
      this.resetRow();
      this.focusSearch();
    } else if (outcome.message) {
      this.error.set({ id, message: outcome.message });
    }
  }

  protected askDelete(id: number): void {
    this.resetRow();
    this.confirmingId.set(id);
  }

  protected cancelDelete(): void {
    if (this.anyBusy()) return;
    this.resetRow();
    this.focusSearch();
  }

  protected async confirmDelete(id: number): Promise<void> {
    if (this.confirmingId() !== id || this.anyBusy()) return;
    this.error.set(null);
    const outcome = await this.store.deleteQuickComment(id);
    if (outcome.ok) {
      this.resetRow();
      this.focusSearch();
    } else if (outcome.message) {
      this.error.set({ id, message: outcome.message });
    }
  }

  private isEditingBusy(): boolean {
    return this.store.quickBusy()?.kind === 'edit';
  }

  private resetRow(): void {
    this.editingId.set(null);
    this.confirmingId.set(null);
    this.error.set(null);
  }

  /** After a row leaves (saved, deleted, cancelled) the focus goes back into the panel, so Esc still closes it. */
  private focusSearch(): void {
    setTimeout(() => this.search()?.nativeElement.focus());
  }
}
