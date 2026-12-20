// @akili-spec escalation/round-2
import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { DecisionKind } from '../../../core/api/assessment.models';
import { QaButtonImports, QaTooltipImports } from '../../../ui';
import { ReviewDeleteComment } from './review-delete-comment';
import { ReviewQuickComments } from './review-quick-comments';
import { ResponseTone, ThreadItemVm } from './review-model';
import { ReviewStore, commentOptional } from './review-store';

/** The editor's question, by decision (Lead step 3, TPB step 4, PPU step 5). */
const EDITOR_TITLES: Readonly<Record<DecisionKind, string>> = {
  agree_program: 'Why do you agree with the program?',
  escalate: 'Why escalate to TPB?',
  not_implemented: 'Why is it not implemented?',
  tpb_agree_program: 'Why side with the program?',
  tpb_agree_assessor: 'Why side with the assessor?',
  ppu_done: 'Note (optional)',
};

/**
 * R2-6 / R2-7 (Mariagiulia, 19-dic-2026): what each Lead and TPB choice does, in the ⓘ next to the buttons. Behavior from
 * docs/qa-context.md § Flow 3 and the server's decide-comment.body.ts. A kind with no text gets no line.
 */
const CHOICE_TIPS: Readonly<Partial<Record<DecisionKind, string>>> = {
  agree_program: "The program's answer stands. The field turns green and the comment closes when the review ends.",
  escalate: 'Sends the comment to the Third-Party Broker (TPB), who decides between the program and the assessor. The field stays grey until then.',
  not_implemented:
    'The program accepted the change, but it is not in the Reporting Tool. It goes to the PPU (the team that applies changes in the Reporting Tool), not to the TPB. The field stays grey until the PPU marks it done.',
  // R2-7: the TPB's choices (qa-context § Flow 4, decide-comment.body.ts, assessment.service.ts applyTpbDecisions).
  tpb_agree_program: "The program's answer stands. The comment closes, and the field turns green once every escalated comment on it sides with the program.",
  tpb_agree_assessor:
    "The assessor's comment stands. The field stays grey, and when you finish it goes to the PPU (the team that applies changes in the Reporting Tool) as Pending PPU.",
};

/** The decision being written: on which comment, which kind. */
interface Editing {
  readonly commentId: number;
  readonly kind: DecisionKind;
}

/**
 * Round 2 (Lead, P2-3912): the round-1 thread of a core field inside its card, and the Lead's decision on each
 * comment ("Agree with the program", comment optional / "Escalate to TPB", comment required; "Change" and "Clear" once
 * decided). QA-02 (a): "Not implemented" on an accepted comment, where the server lists it in `choices`, comment
 * required; the TPB reads such a comment as context and the PPU as a case (`item.caseTag` says which kind).
 * The TPB (P2-3916) reads the escalated comments with the Lead's reason and sides with the program or the assessor
 * (reason required); the PPU (P2-3917) reads the cases with the TPB's decision and marks each Done (note optional,
 * "Undo" while the result is open). Same block, the words follow `item.mode`.
 * Controls follow the view model only (`choices`, which the mapper takes from the server's `decidable` / `choices`);
 * every write and its refusal live in `ReviewStore`. This component holds only the open editor and its text.
 *
 * The TPB's editor also offers the TPB role's quick comments and saves new ones to that list (P2-3916). The Lead's and
 * the PPU's stories do not ask for them, so their editors do not show them.
 *
 * TODO(design): Juanpa — provisional look. It reuses the card's existing tokens and the drawer's thread styles; no
 * mockup exists yet. Restyle freely in `review-lead-thread.html`; the logic does not depend on the markup.
 */
@Component({
  selector: 'qa-review-lead-thread',
  imports: [FormField, QaButtonImports, QaTooltipImports, ReviewDeleteComment, ReviewQuickComments],
  templateUrl: './review-lead-thread.html',
  host: { class: 'block' },
})
export class ReviewLeadThread {
  private readonly store = inject(ReviewStore);

  readonly items = input.required<readonly ThreadItemVm[]>();
  /** The field's label, for accessible names. */
  readonly fieldLabel = input('');
  /** The block's heading: the round-1 thread, or the Lead's own round-2 comments (tramo 4). */
  readonly title = input('Round 1 comments');
  /** `data-testid` of the block (`lead-thread` / `lead-own`). */
  readonly testId = input('lead-thread');
  /** Open by default while a comment waits for a decision. Once open it stays open (deciding never folds it away). */
  readonly open = input(false);

  protected readonly expanded = linkedSignal<boolean, boolean>({
    source: this.open,
    computation: (now, previous) => (previous?.value ?? false) || now,
  });
  protected readonly pendingCount = computed(() => this.items().filter((i) => i.pending).length);
  /** The PPU's cases are "open"; the Lead's and the TPB's comments are "to decide". */
  protected readonly pendingWord = computed(() => (this.items()[0]?.mode === 'ppu' ? 'open' : 'to decide'));
  protected readonly errors = this.store.decisionErrors;

  /** "Change" pressed on a decided comment: its choices show again. */
  protected readonly changing = signal<number | null>(null);
  protected readonly editing = signal<Editing | null>(null);
  protected readonly draft = signal({ text: '' });
  protected readonly draftForm = form(this.draft);
  protected readonly length = computed(() => [...this.draft().text.trim()].length);

  protected busy(commentId: number, action: 'decide' | 'clear'): boolean {
    const d = this.store.deciding();
    return d?.commentId === commentId && d.action === action;
  }

  /** Any decision of the page is on its way: the other controls wait (the store refuses a second write anyway). */
  protected readonly anyBusy = computed(() => this.store.deciding() !== null);

  // ---------- Quick comments of the TPB (P2-3916) ----------

  /** Only the TPB's story asks for quick comments in the decision editor. */
  protected offersQuick(item: ThreadItemVm): boolean {
    return item.mode === 'tpb';
  }

  protected readonly savingQuick = this.store.savingQuick;
  /** The last text this block saved as a quick comment; the link says "Saved" until the text changes. */
  private readonly quickSavedText = signal<string | null>(null);
  protected readonly quickSaved = computed(() => {
    const text = this.draft().text.trim();
    return !!text && (this.quickSavedText() === text || this.store.quickComments().some((q) => q.body === text));
  });

  protected pickQuick(text: string): void {
    this.draft.update(({ text: cur }) => ({ text: cur.trim() ? cur.replace(/\s+$/, '') + '\n' + text : text }));
  }

  protected async saveQuick(): Promise<void> {
    const text = this.draft().text.trim();
    if (await this.store.saveQuickComment(text)) this.quickSavedText.set(text);
  }

  protected start(item: ThreadItemVm, kind: DecisionKind): void {
    if (this.offersQuick(item)) void this.store.loadQuickComments();
    this.store.forgetDecisionError(item.commentId);
    this.editing.set({ commentId: item.commentId, kind });
    // Changing to the same kind keeps the text the Lead wrote; another kind starts empty.
    this.draft.set({ text: item.decision?.kind === kind ? item.decision.text : '' });
  }

  protected change(item: ThreadItemVm): void {
    this.editing.set(null);
    this.changing.set(item.commentId);
  }

  protected cancel(): void {
    const open = this.editing()?.commentId ?? this.changing();
    if (open !== null) this.store.forgetDecisionError(open);
    this.editing.set(null);
    this.changing.set(null);
    this.draft.set({ text: '' });
  }

  protected async save(): Promise<void> {
    const editing = this.editing();
    if (!editing) return;
    const outcome = await this.store.decide(editing.commentId, editing.kind, this.draft().text);
    if (outcome.ok && this.editing() === editing) this.cancel();
  }

  protected clear(item: ThreadItemVm): void {
    this.cancel();
    void this.store.clearDecision(item.commentId);
  }

  protected isEditing(item: ThreadItemVm): boolean {
    return this.editing()?.commentId === item.commentId;
  }

  /** R2-6 / R2-7: the offered choices that have an explanation, in the order of the buttons. */
  protected choiceTips(item: ThreadItemVm): readonly { readonly label: string; readonly text: string }[] {
    return item.choices.flatMap((c) => (CHOICE_TIPS[c.kind] ? [{ label: c.label, text: CHOICE_TIPS[c.kind] as string }] : []));
  }

  /** The choice buttons show on a comment with no decision, or after "Change". */
  protected showChoices(item: ThreadItemVm): boolean {
    return item.choices.length > 0 && !this.isEditing(item) && (!item.decision || this.changing() === item.commentId);
  }

  /** The label is the box's accessible name, so it says whether the comment may stay empty (item 5). */
  protected editorTitle(kind: DecisionKind): string {
    const title = EDITOR_TITLES[kind];
    if (kind === 'ppu_done') return title;
    return `${title} ${this.optional(kind) ? '(optional)' : '(required)'}`;
  }

  /** The comment may stay empty: a PPU's Done, a Lead's agree (lead-review-mg-feedback item 5). Same rule as the store. */
  protected optional(kind: DecisionKind): boolean {
    return commentOptional(kind);
  }

  protected placeholder(kind: DecisionKind): string {
    if (kind === 'ppu_done') return 'Add a note for this case (optional)';
    return this.optional(kind) ? 'Add a comment (optional)' : 'Write a comment (required)';
  }

  protected saveLabel(item: ThreadItemVm, kind: DecisionKind): string {
    if (kind === 'ppu_done') return 'Mark as done';
    return kind === 'agree_program' && item.agreeEnds ? 'Agree and finish' : 'Save decision';
  }

  /** The program's answer, coloured by what it said (lead-review-mg-feedback item 2). */
  protected answerTone(tone: ResponseTone): string {
    return tone === 'disagreed' ? 'text-(--danger)' : tone === 'agreed' ? 'text-(--st-approved-fg)' : 'text-(--st-editing-fg)';
  }

  /**
   * The decided state reads red when it keeps the field grey (escalated, marked not implemented: QA-02 a, or the TPB
   * sided with the assessor). The same kinds draw their choice as a secondary button.
   */
  protected againstProgram(kind: DecisionKind): boolean {
    return kind === 'escalate' || kind === 'not_implemented' || kind === 'tpb_agree_assessor';
  }
}
