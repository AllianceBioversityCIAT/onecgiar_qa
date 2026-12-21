import { DEFAULT_DIALOG_CONFIG, Dialog, DialogConfig } from '@angular/cdk/dialog';
import { Component, Directive, computed, contentChild, inject, input, model, output, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { BrnDialogService, BrnDialogState } from '@spartan-ng/brain/dialog';
import { BrnSheet, BrnSheetImports } from '@spartan-ng/brain/sheet';
import { injectQaTokens } from '../tokens/qa-tokens';

/** 880px: forms with a wide table (the timeline steps, date + time per boundary). */
export type QaDrawerWidth = '480px' | '720px' | '880px';

/** Returns true to let the drawer close, false to keep it open (e.g. to ask "Discard what you wrote?"). */
export type QaDrawerCloseGuard = () => boolean | Promise<boolean>;

/** Marks the element projected into the drawer footer (right-aligned action row). */
@Directive({ selector: '[qaDrawerFooter]' })
export class QaDrawerFooter {}

/**
 * Element shown in the header row, next to the title: before it by default (avatar), or after it
 * with qaDrawerHeader="end" (tags such as "Highlighted").
 */
@Directive({
  selector: '[qaDrawerHeader]',
  host: { '[class]': "position() === 'end' ? 'order-last flex-none' : 'flex-none'" },
})
export class QaDrawerHeader {
  readonly position = input<'start' | 'end' | ''>('start', { alias: 'qaDrawerHeader' });
}

/**
 * Side sheet from the right, as in the "QA Platform" mockup (Invite assessor, person drawers).
 * Built on BrnSheet: overlay, Esc / overlay click to close, focus trap and focus return.
 * `closeGuard` runs before Esc / overlay click / X close it; returning false keeps it open without
 * any close-and-reopen flicker. Setting `open` to false from code always closes (no guard).
 * Browser Back (or the header arrow) never closes it by itself: the route guard asks about unsaved
 * changes first; "Cancel" keeps the drawer and what was typed, and a Back that does go through
 * closes it if the view stays on screen. Any other close from outside puts `open` back to false,
 * so the button that opens the drawer always opens it again.
 *
 * <qa-drawer [(open)]="inviteOpen" title="Invite assessor" subtitle="They get an email…" width="720px" [closeGuard]="askDiscard">
 *   <span qaDrawerHeader>…avatar…</span>
 *   …body…
 *   <div qaDrawerFooter>…buttons…</div>
 * </qa-drawer>
 */
@Component({
  selector: 'qa-drawer',
  imports: [BrnSheetImports],
  host: { class: 'contents', '[attr.title]': 'null' },
  providers: [
    // The sheet's CDK dialog disposes itself on every popstate by default (closeOnNavigation), before
    // the route guard runs: "Cancel" on "You have unsaved changes" kept the page but lost the drawer.
    // This drawer gets its own dialog stack without that; leaving is the router's call.
    { provide: DEFAULT_DIALOG_CONFIG, useValue: { ...new DialogConfig(), closeOnNavigation: false } },
    Dialog,
    BrnDialogService,
  ],
  template: `
    <brn-sheet
      #sheet="brnSheet"
      side="right"
      [state]="open() ? 'open' : 'closed'"
      (stateChanged)="onStateChanged($event)"
      (closed)="onClosed()"
    >
      <brn-sheet-overlay
        class="qa-tokens bg-(--overlay) data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
      />
      <ng-template brnSheetContent>
        <!-- Large text on a phone (or any short window): the panel is under 36rem tall (rem grows with the text:
             844 px at 200% = 26rem; 844 px at 100% = 53rem; 900 px desktop = 56rem). Then the title scrolls away with
             the body, so the content gets the height, and the footer and paddings get tighter. The panel is a size
             container named qa-drawer; content that uses unnamed @container queries declares its own container. -->
        <div
          [attr.data-state]="sheet.stateComputed()"
          class="qa-tokens @container-size/qa-drawer fixed inset-y-0 right-0 flex h-dvh max-w-[100vw] flex-col border-l border-(--border-raised) bg-(--surface-raised) shadow-(--shadow-pop) duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right"
          [class]="widthClass()"
        >
          <div data-drawer-scroll class="flex min-h-0 flex-1 flex-col [@container_qa-drawer_(max-height:36rem)]:overflow-y-auto">
            <!-- The X. Normal text: no box of its own (display: contents), the button sits on the header's corner
                 (absolute on the panel), as always. Short panel: its own full-width strip pinned to the top of the
                 scroll area (sticky, panel background, soft bottom border); content scrolls under the strip, never
                 under the button. Sized in rem (grows with the text); the ::before ring makes the tap target 44 px. -->
            <div data-drawer-close-bar class="contents [@container_qa-drawer_(max-height:36rem)]:sticky [@container_qa-drawer_(max-height:36rem)]:top-0 [@container_qa-drawer_(max-height:36rem)]:z-20 [@container_qa-drawer_(max-height:36rem)]:flex [@container_qa-drawer_(max-height:36rem)]:flex-none [@container_qa-drawer_(max-height:36rem)]:justify-end [@container_qa-drawer_(max-height:36rem)]:border-b [@container_qa-drawer_(max-height:36rem)]:border-(--surface-4) [@container_qa-drawer_(max-height:36rem)]:bg-(--surface-raised) [@container_qa-drawer_(max-height:36rem)]:px-2 [@container_qa-drawer_(max-height:36rem)]:py-1">
              <button
                brnSheetClose
                type="button"
                [attr.aria-label]="closeLabel()"
                class="absolute top-5 right-6 z-20 flex size-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-0 text-(--text-3) before:absolute before:-inset-2 before:content-[''] hover:bg-(--surface-3) focus-visible:shadow-(--focus-ring) focus-visible:outline-none [@container_qa-drawer_(max-height:36rem)]:relative [@container_qa-drawer_(max-height:36rem)]:top-auto [@container_qa-drawer_(max-height:36rem)]:right-auto [@container_qa-drawer_(max-height:36rem)]:before:inset-0"
              >
                <svg aria-hidden="true" class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
            <div class="flex flex-none items-start gap-3 border-b border-(--surface-4) py-5 pr-16 pl-6 [@container_qa-drawer_(max-height:36rem)]:pt-3 [@container_qa-drawer_(max-height:36rem)]:pb-4 [@container_qa-drawer_(max-height:36rem)]:pr-4 [@container_qa-drawer_(max-height:36rem)]:pl-4">
              <div class="flex min-h-7 min-w-0 flex-1 items-start gap-3">
                <ng-content select="[qaDrawerHeader]" />
                <div class="flex min-w-0 flex-1 flex-col gap-[3px]">
                  <h2 brnSheetTitle class="m-0 text-(length:--fs-16) font-bold tracking-[-0.01em] text-(--text)">{{ title() }}</h2>
                  @if (subtitle()) {
                    <p brnSheetDescription class="m-0 text-(length:--fs-13) font-normal text-(--text-3)">{{ subtitle() }}</p>
                  }
                </div>
              </div>
            </div>
            <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6 [@container_qa-drawer_(max-height:36rem)]:flex-none [@container_qa-drawer_(max-height:36rem)]:overflow-visible [@container_qa-drawer_(max-height:36rem)]:p-4">
              <ng-content />
            </div>
          </div>
          @if (footer()) {
            <!-- Buttons side by side while they fit, one per row (full width) when they do not; never a fixed height. -->
            <div data-drawer-footer class="flex flex-none flex-wrap items-center justify-end gap-2.5 border-t border-(--surface-4) px-6 py-4 [@container_qa-drawer_(max-height:36rem)]:gap-2 [@container_qa-drawer_(max-height:36rem)]:px-4 [@container_qa-drawer_(max-height:36rem)]:py-3 [@container_qa-drawer_(max-height:36rem)]:[&_button]:grow">
              <ng-content select="[qaDrawerFooter]" />
            </div>
          }
        </div>
      </ng-template>
    </brn-sheet>
  `,
})
export class QaDrawer {
  /** Two-way open state: `[(open)]="signal"`. Set to false by Esc, overlay click and the X button. */
  readonly open = model(false);
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
  readonly width = input<QaDrawerWidth>('480px');
  readonly closeLabel = input('Close');
  /** Asked before Esc / overlay click / X close the drawer. */
  readonly closeGuard = input<QaDrawerCloseGuard | null>(null);
  /**
   * The sheet was disposed, whatever closed it (Esc, overlay, X, `open` set to false, a close from outside). Emitted
   * from the sheet's own `closed`, before the CDK restores the app's `aria-hidden`: a handler that opens another
   * drawer must defer it (a microtask), never open it here.
   */
  readonly afterClosed = output<void>();

  protected readonly footer = contentChild(QaDrawerFooter);
  protected readonly widthClass = computed(() => ({ '480px': 'w-[480px]', '720px': 'w-[720px]', '880px': 'w-[880px]' })[this.width()]);
  private readonly sheet = viewChild.required(BrnSheet);

  constructor() {
    injectQaTokens();
    // A Back the guard let through (nothing typed, or "OK") while this view stays mounted (same
    // component, other params): close as the CDK default did, but only once the navigation is done.
    let backId = -1;
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart) backId = event.navigationTrigger === 'popstate' ? event.id : -1;
        else if (event instanceof NavigationEnd && event.id === backId && this.open()) this.open.set(false);
      });
  }

  /**
   * The sheet is gone (CDK disposed it) while `open` still says open: closed from outside, not by
   * Esc / overlay / X (those go through onStateChanged). Sync the model so the next open works.
   */
  protected onClosed(): void {
    if (this.open()) this.open.set(false);
    this.afterClosed.emit();
  }

  protected onStateChanged(state: BrnDialogState): void {
    // Closed from code (open already false), or opened: nothing to do.
    if (state !== 'closed' || !this.open()) return;
    const guard = this.closeGuard();
    const verdict = guard ? guard() : true;
    if (verdict === true) {
      this.open.set(false);
      return;
    }
    // The sheet just started closing (Esc / overlay / X): cancel it in the same task, before any
    // frame is painted, so the drawer never visibly closes and reopens.
    this.sheet().open();
    if (verdict !== false) void verdict.then((ok) => ok && this.open.set(false));
  }
}

export const QaDrawerImports = [QaDrawer, QaDrawerFooter, QaDrawerHeader] as const;
