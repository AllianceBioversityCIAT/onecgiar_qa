import { FlexibleConnectedPositionStrategy, PositionStrategy } from '@angular/cdk/overlay';
import { Directive, forwardRef } from '@angular/core';
import { BrnOverlay, provideBrnOverlayDefaultOptions } from '@spartan-ng/brain/overlay';
import { BRN_POPOVER_OVERLAY_DEFAULT_OPTIONS, BrnPopover, BrnPopoverContent, BrnPopoverTrigger } from '@spartan-ng/brain/popover';

/** Gap kept between a panel moved inside the screen and the screen edge, in px. */
export const POPOVER_VIEWPORT_MARGIN = 8;

/**
 * `brnPopover` whose panel stays whole on a narrow screen. Same inputs (`align`, `sideOffset`, `offsetX`), same
 * trigger and content (`brnPopoverTrigger`, `brnPopoverContent`), exported as `qaPopover`.
 *
 * spartan anchors the panel to the trigger's `align` edge, then to the opposite edge, and never pushes it (spartan
 * #955). When neither edge leaves room (a 280 px calendar opened from a button in the middle of a 320–390 px phone),
 * the CDK squeezes the panel into the space that is left: the calendar lost its Monday column and its "‹" arrow. Here,
 * when no anchored position fits, the panel keeps its size and moves inside the screen. When one fits (desktop), the
 * panel opens exactly where spartan puts it.
 */
@Directive({
  selector: '[qaPopover]',
  exportAs: 'qaPopover',
  providers: [
    { provide: BrnOverlay, useExisting: forwardRef(() => QaPopover) },
    // brnSelect on the same element asks for BrnPopover by name.
    { provide: BrnPopover, useExisting: forwardRef(() => QaPopover) },
    provideBrnOverlayDefaultOptions(BRN_POPOVER_OVERLAY_DEFAULT_OPTIONS),
  ],
})
export class QaPopover extends BrnPopover {
  protected override getPositionStrategy(): PositionStrategy | null | undefined {
    const strategy = super.getPositionStrategy();
    return strategy instanceof FlexibleConnectedPositionStrategy
      ? strategy.withFlexibleDimensions(false).withPush(true).withViewportMargin(POPOVER_VIEWPORT_MARGIN)
      : strategy;
  }
}

/** `QaPopover` + spartan's trigger and content, for a component's `imports`. */
export const QaPopoverImports = [QaPopover, BrnPopoverTrigger, BrnPopoverContent] as const;
