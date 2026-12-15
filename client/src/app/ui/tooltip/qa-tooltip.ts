import { Component, DOCUMENT, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { BrnTooltip, BrnTooltipPosition, provideBrnTooltipDefaultOptions } from '@spartan-ng/brain/tooltip';
import { injectQaTokens } from '../tokens/qa-tokens';

export type QaTooltipPosition = BrnTooltipPosition;

const QA_TOOLTIP_CLASSES = [
  'qa-tokens z-50 box-border flex w-max max-w-[min(22rem,calc(100vw-2rem))] flex-col gap-1.5 rounded-xl border border-(--border-raised)',
  'bg-(--surface-raised) p-3 text-(length:--fs-13) leading-[1.55] font-normal text-pretty text-(--text-2) shadow-(--shadow-pop)',
  'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0',
  'data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
].join(' ');

/**
 * Hover / focus tooltip styled as the mockup ⓘ popovers (white card, 12px radius, shadow-pop).
 * Accepts plain text or an <ng-template> (use <qa-tooltip-content title="…"> for title + body).
 * Esc closes it; the trigger gets aria-describedby.
 * Touch: spartan opens tooltips only on hover/focus, so a finger never saw them (iOS does not even focus a tapped
 * button). Here a tap on the trigger toggles it and a tap anywhere else closes it; `qaTooltipTouch="false"` opts out.
 *
 * <button type="button" qaTooltip="CGIAR centers that contributed staff or funding." aria-label="Field documentation">ⓘ</button>
 */
@Directive({
  selector: '[qaTooltip]',
  providers: [
    provideBrnTooltipDefaultOptions({
      showDelay: 150,
      hideDelay: 100,
      position: 'bottom',
      tooltipContentClasses: QA_TOOLTIP_CLASSES,
      arrowClasses: () => 'hidden',
      svgClasses: 'hidden',
    }),
  ],
  hostDirectives: [
    {
      directive: BrnTooltip,
      inputs: [
        'brnTooltip: qaTooltip',
        'position: qaTooltipPosition',
        'tooltipDisabled: qaTooltipDisabled',
        'showDelay',
        'hideDelay',
      ],
      outputs: ['show', 'hide'],
    },
  ],
  host: { '(pointerup)': 'onPointerUp($event)' },
})
export class QaTooltip {
  /** A tap opens / closes the tooltip (touch only; mouse and pen keep hover). */
  readonly touch = input(true, { alias: 'qaTooltipTouch' });

  private readonly brn = inject(BrnTooltip);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private open = false;

  constructor() {
    injectQaTokens();
    const onShow = this.brn.show.subscribe(() => (this.open = true));
    const onHide = this.brn.hide.subscribe(() => (this.open = false));
    // A tap outside the trigger closes a tooltip a tap opened (hover and focus close it themselves).
    const doc = inject(DOCUMENT);
    const outside = (event: PointerEvent): void => {
      if (this.open && event.pointerType === 'touch' && !this.host.nativeElement.contains(event.target as Node)) this.toggle(false);
    };
    doc.addEventListener('pointerdown', outside, true);
    inject(DestroyRef).onDestroy(() => {
      onShow.unsubscribe();
      onHide.unsubscribe();
      doc.removeEventListener('pointerdown', outside, true);
    });
  }

  protected onPointerUp(event: PointerEvent): void {
    if (event.pointerType !== 'touch' || !this.touch()) return;
    this.toggle(!this.open);
  }

  /** brain's own open / close path (delay timer, group, aria-describedby). Typed private there; the spec guards it. */
  private toggle(show: boolean): void {
    (this.brn as unknown as { delay(isShow: boolean, delay: number): void }).delay(show, 0);
  }
}

/** Title + body layout for rich tooltips, used inside the template passed to [qaTooltip]. */
@Component({
  selector: 'qa-tooltip-content',
  host: { class: 'flex flex-col gap-1.5', '[attr.title]': 'null' },
  template: `
    @if (title()) {
      <span class="text-(length:--fs-14) leading-normal font-semibold text-(--text)">{{ title() }}</span>
    }
    <span class="text-(length:--fs-13) leading-[1.55] font-normal text-pretty text-(--text-2)"><ng-content /></span>
  `,
})
export class QaTooltipContent {
  readonly title = input('');
}

export const QaTooltipImports = [QaTooltip, QaTooltipContent] as const;
