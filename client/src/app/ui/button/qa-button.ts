import { afterRenderEffect, booleanAttribute, Directive, effect, ElementRef, inject, input } from '@angular/core';
import { BrnButton } from '@spartan-ng/brain/button';
import { HlmButton } from '@spartan/button';

/**
 * One tone per intent. Pick by what the button does, not by how it should look:
 * - `primary`: the main action of a page, drawer or dialog. One per area ("Invite", "Load results", "Finish").
 * - `tonal`: the main action of one item inside a page that already has its primary ("Approve" on a field, under
 *   "Finish assessment"). Soft green: more weight than secondary, less than primary (Juanpa, 2026-11-25).
 * - `secondary`: supporting or exit actions ("Cancel", "Edit timeline", "Guidance"). With `aria-pressed` it works as a toggle.
 * - `danger`: confirms something that deletes or closes ("Remove", "Close timeline").
 * - `danger-quiet`: opens a destructive path without confirming it yet ("Discard all").
 * - `link`: goes somewhere or shows more ("Go to Assessors", "View all cycles", "+3 more").
 * - `ai`: acts on an AI suggestion: a text button in the AI purple, the lightest weight, so the hint never outranks the
 *   human actions ("Copy to comment", "Use as comment").
 * - `ai-tonal`: the way into the AI (a panel button that opens or jumps to the AI suggestions): soft AI tint with AI
 *   text, so the feature is easy to find without outranking the primary action (Juanpa, 2026-11-26).
 */
export type QaButtonTone = 'primary' | 'tonal' | 'secondary' | 'danger' | 'danger-quiet' | 'link' | 'ai' | 'ai-tonal';

/** `md`: page headers, drawer and dialog footers. `sm`: inside cards, tables and toolbars. */
export type QaButtonSize = 'md' | 'sm';

/** Link only: pulls the side padding out so the label lines up with the text around it. */
export type QaButtonFlush = 'start' | 'end';

const BASE =
  // Label wraps and the button may shrink to its longest word: with large text a long label ("Create complementary
  // batch") breaks onto two lines inside the screen instead of running off it. Normal text: one line, as before.
  'h-auto max-w-full shrink rounded-lg gap-1.5 whitespace-normal text-center no-underline shadow-none max-sm:min-h-10 ' +
  'focus-visible:shadow-(--focus-ring) focus-visible:ring-0 focus-visible:outline-none';

const TONES: Record<QaButtonTone, string> = {
  primary: 'border-transparent bg-(--primary) font-semibold text-(--surface) hover:bg-(--accent) hover:text-(--surface)',
  // F-068: tonal and secondary draw a contour of 3:1 or more against the page (it was 1.16–1.26:1, "the buttons can't be seen").
  tonal: 'border-(--accent) bg-(--tint-2) font-semibold text-(--accent) hover:bg-(--tint-3) hover:text-(--accent-strong)',
  secondary:
    'border-(--control-border) bg-(--surface) font-medium text-(--text-2) hover:border-(--control-border-hover) hover:bg-(--surface-2) hover:text-(--text) ' +
    'aria-pressed:border-(--accent) aria-pressed:bg-(--tint) aria-pressed:text-(--accent) aria-pressed:hover:bg-(--tint)',
  danger: 'border-transparent bg-(--danger) font-semibold text-(--surface) hover:bg-(--danger-strong) hover:text-(--surface)',
  'danger-quiet': 'border-(--control-border) bg-(--surface) font-medium text-(--danger) hover:border-(--danger) hover:bg-(--danger-bg) hover:text-(--danger)',
  link: 'border-transparent bg-transparent font-medium text-(--accent) hover:bg-(--tint) hover:text-(--accent)',
  ai: 'border-transparent bg-transparent font-medium text-(--ai) hover:bg-(--ai-tint) hover:text-(--ai-hover)',
  'ai-tonal': 'border-transparent bg-(--ai-tint-2) font-semibold text-(--ai) hover:bg-(--ai-tint-3) hover:text-(--ai-hover)',
};

const SIZES: Record<QaButtonSize, string> = {
  md: 'min-h-9 px-3.5 text-(length:--fs-14)',
  sm: 'min-h-8 px-3 text-(length:--fs-13)',
};

/** Links keep a tighter side padding (10px) so `flush` can pull it out exactly. */
const LINK_SIZES: Record<QaButtonSize, string> = {
  md: 'min-h-9 px-2.5 text-(length:--fs-14)',
  sm: 'min-h-8 px-2.5 text-(length:--fs-13)',
};

const FLUSH: Record<QaButtonFlush, string> = { start: '-ml-2.5', end: '-mr-2.5' };

export function qaButtonClasses(tone: QaButtonTone, size: QaButtonSize, flush: QaButtonFlush | null): string {
  const sizeClasses = tone === 'link' ? LINK_SIZES[size] : SIZES[size];
  const flushClasses = tone === 'link' && flush ? FLUSH[flush] : '';
  return [BASE, sizeClasses, TONES[tone], flushClasses].join(' ');
}

/**
 * The QA Platform button: spartan's button (a11y, disabled state) with the QA tones and sizes.
 * Always paired with `hlmBtn` (import `QaButtonImports`) instead of hlmBtn plus long class lists. Layout classes (`mr-auto`, `w-full`) still go in `class`.
 *
 * <button hlmBtn qaBtn tone="primary">Load results</button>
 * <button hlmBtn qaBtn tone="secondary">Cancel</button>
 * <a hlmBtn qaBtn tone="link" size="sm" flush="start" routerLink="/assessors">Go to Assessors</a>
 *
 * Fixed rule: a button that runs an action passes `[loading]` while it runs. It spins (before the label) and is
 * disabled, so a second tap does nothing. Keep the label, or say what is happening ("Saving…").
 * <button hlmBtn qaBtn tone="primary" [loading]="saving()" (click)="save()">Save</button>
 */
@Directive({
  selector: 'button[hlmBtn][qaBtn], a[hlmBtn][qaBtn]',
  host: {
    '[class.qa-btn-busy]': 'loading()',
    '[attr.aria-busy]': 'loading() || null',
  },
})
export class QaButton {
  readonly tone = input<QaButtonTone>('secondary');
  readonly size = input<QaButtonSize>('md');
  readonly flush = input<QaButtonFlush | null>(null);
  /** An action is running: spinner + disabled on top of `[disabled]`. */
  readonly loading = input(false, { transform: booleanAttribute });

  constructor() {
    const hlm = inject(HlmButton);
    effect(() => hlm.setClass(qaButtonClasses(this.tone(), this.size(), this.flush())));

    // BrnButton owns `disabled`; while loading it is forced on after each render so its own binding cannot undo it.
    const brn = inject(BrnButton);
    const el = inject<ElementRef<HTMLButtonElement | HTMLAnchorElement>>(ElementRef).nativeElement;
    const anchor = el.tagName === 'A';
    afterRenderEffect(() => {
      const off = brn.disabled() || this.loading();
      if (!anchor) el.toggleAttribute('disabled', off);
      el.toggleAttribute('data-disabled', off);
    });
    // Anchors cannot be disabled natively: swallow the click while loading.
    el.addEventListener('click', (e) => {
      if (!this.loading()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true });
  }
}

/** Everything a template needs for QA buttons: `hlmBtn` (a11y, disabled) + `qaBtn` (tones and sizes). */
export const QaButtonImports = [HlmButton, QaButton] as const;
