import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, Injector, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { QaButtonImports, QaProgress } from '../../../ui';

export type FooterMode = 'normal' | 'warn' | 'confirm';

/** Sticky footer: Back / Next section, attention counter, Finish assessment (+ warn / confirm steps). */
@Component({
  selector: 'qa-review-footer',
  imports: [NgTemplateOutlet, QaButtonImports, QaProgress],
  templateUrl: './review-footer.html',
  host: {
    class:
      // Padding and row gap in px: with large text they do not grow, so the bar stays as short as it can (same look at 100 %).
      '@container flex min-h-[72px] flex-none flex-wrap items-center gap-y-[10px] border-t border-(--border) bg-(--surface) px-6 py-[12px] max-sm:px-4',
    // UX-20: Escape leaves the confirm step like "Keep working". On the document: the button that opened the step
    // ("Finish anyway") is gone by then, so the focus is usually not inside the footer.
    '(document:keydown.escape)': 'onEscape($event)',
  },
})
export class ReviewFooter {
  readonly mode = input<FooterMode>('normal');
  readonly sectionNum = input(1);
  readonly sectionTotal = input(1);
  /** Fields that still need the assessor. */
  readonly openCount = input(0);
  readonly canFinish = input(true);
  /** Finish warning: "2 theory of change contributions still need your review." */
  readonly warnCount = input(0);
  readonly warnText = input('');
  /** False in round 1 with step 1 open or unknown: the warn step offers only "Review them" (RFA-R-2; an acting Admin's unknown step with no core field open is the one exception). */
  readonly canFinishAnyway = input(true);
  /** Confirm step. */
  readonly resolvedCount = input(0);
  readonly commentedCount = input(0);
  /** Round 2, Lead: core fields escalated to the TPB (null = not the Lead's round 2: the count above is used). */
  readonly escalated = input<number | null>(null);
  /** Round 2, Lead (QA-02 a): core fields marked not implemented and not escalated (they go to the PPU); null like `escalated`. */
  readonly notImplemented = input<number | null>(null);
  readonly skipped = input(0);
  /** Status the result takes when it is finished now: "Quality Assessed" or "Assessed" (round 1, F-034). */
  readonly finishTo = input('');
  /**
   * Round 1, step 1 open (FR-2): Finish is a sign-off, not an end. The confirm says the reviewer and the other assessors
   * can keep editing the result until step 1 closes, and does not announce a status or "cannot be undone".
   */
  readonly signoff = input(false);
  /** The day step 1 closes ("9 Dec 2026"), '' when not known. Only the sign-off confirm reads it. */
  readonly closesOn = input('');
  /** The finish call is on its way. */
  readonly finishing = input(false);
  /** Why the server did not finish it (core fields still open…), shown in the confirm step. */
  readonly finishError = input('');
  /**
   * P2-4138: why the server would refuse Finish now ("Validate or comment this core field first: …"). While set,
   * the confirm step names it instead of an outcome and its Finish button is off.
   */
  readonly finishBlocked = input('');
  /** The fields named by `finishBlocked` or `finishError`, each a link to its card (P2-4138, round 2 tramo 5). */
  readonly blockedFields = input<readonly { readonly key: string; readonly label: string }[]>([]);
  /**
   * F-067: how far the reviewer is ("12 of 16 approved · 4 to go", a bar, "Next to approve"), from the same count as
   * `openCount`. Null = not shown (read only, the TPB, the PPU, nothing to assess): the footer reads as before.
   */
  readonly progress = input<{
    /** Approved: the number the text shows. */
    readonly approved: number;
    /** Handled (approved, commented or escalated): drives the bar and "K to go", as the Finish rules do. */
    readonly resolved: number;
    readonly total: number;
    /** Handled but not approved, and what to call them. */
    readonly extra: number;
    readonly extraLabel: string;
  } | null>(null);
  /** The word of the confirm count: "approved" for who approves, "reviewed" for the judges (Santi, 15-Dec). */
  readonly countWord = input<'approved' | 'reviewed'>('approved');

  readonly back = output();
  readonly next = output();
  readonly finish = output();
  readonly reviewThem = output();
  readonly finishAnyway = output();
  readonly keepWorking = output();
  readonly confirmFinish = output();
  /** Go to the card of a field named in the reason (its key). */
  readonly goField = output<string>();
  /** F-067: "Next to approve": to the next field that still needs the reviewer. */
  readonly nextPending = output();

  /** What a screen reader says for the bar: "12 of 16 fields approved", not a percentage. */
  protected readonly progressLabel = (approved: number) => (_value: number, max: number): string => `${approved} of ${max} fields approved`;

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly finishButton = viewChild<string, ElementRef<HTMLElement>>('finishButton', { read: ElementRef });

  protected onEscape(event: Event): void {
    if (this.mode() !== 'confirm' || this.finishing() || event.defaultPrevented) return;
    // An Escape meant for something on top (a drawer, a dialog, a menu: all in the CDK overlay) is theirs.
    const target = event.target instanceof Element ? event.target : null;
    if (target && !this.host.nativeElement.contains(target) && target.closest('.cdk-overlay-container, [role="dialog"], [role="menu"]')) return;
    this.cancelConfirm();
  }

  /** "Keep working" (button or Escape): back to the normal footer, focus on the Finish button that started it. */
  protected cancelConfirm(): void {
    this.keepWorking.emit();
    afterNextRender(() => this.finishButton()?.nativeElement.focus(), { injector: this.injector });
  }
}
