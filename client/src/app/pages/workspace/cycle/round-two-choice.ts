import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { CycleLoads } from './cycle-loads';
import { CycleStore } from './cycle-store';
import { Timeline } from './cycle.mock';
import { EarlyMove } from './early-move';

/** The two ways the choice drawer hands off to: card A (the matrix drawer in catch-up mode) and card B (the load drawer). */
export type RoundTwoWay = 'catch-up' | 'sync';

/**
 * @akili-spec changes/round-two-bring-in-choices (RBC-R-1, RBC-N-2; design § 7.1, DD-3, DD-10)
 * The "Bring results into round 2" choice drawer of the Cycle view (provided by the view, next to `EarlyMove`): which
 * timeline it is open for, and the hand-off to the way the admin picks. The two sheets never overlap: the choice sheet
 * closes first and the target opens in a microtask after it was disposed, so the app's `aria-hidden` is restored and
 * hidden again cleanly (L-1, P-14).
 */
@Injectable()
export class RoundTwoChoice {
  private readonly early = inject(EarlyMove);
  private readonly store = inject(CycleStore);
  private readonly loads = inject(CycleLoads);

  readonly open = signal(false);
  /** The whole view timeline, so both the server id (`apiId`) and the view id (`id`) are at hand. */
  readonly timeline = signal<Timeline | null>(null);
  /** Incremented on every open: card A's "fresh answer" mark belongs to one open (R-B-3). */
  readonly session = signal(0);
  /** Card B's way: the view routes it to `openLoad({ timelineId })`, as the `···` item does. Carries the view id. */
  readonly openLoad = new Subject<string>();

  private opener: HTMLElement | null = null;
  /** The way picked, only between a card click and the choice sheet's disposal. */
  private next: RoundTwoWay | null = null;

  /**
   * From the catch-up strip, which knows only the server id. A missing timeline opens nothing. While a hand-off is
   * pending (the sheet still exits) it does nothing either: the exiting sheet's close would shut the reopened drawer.
   */
  openFor(apiId: number, opener: HTMLElement | null): void {
    if (this.next) return;
    const t = this.store.timelines().find((x) => x.apiId === apiId);
    if (!t) return;
    this.opener = opener;
    this.timeline.set(t);
    this.session.update((n) => n + 1);
    this.open.set(true);
  }

  /** A card was clicked. A second click while the sheet exits does nothing. */
  handOff(way: RoundTwoWay): void {
    if (this.next) return;
    // Focus first: the target records the focused element (the strip button) as its return target (P-13).
    if (this.opener?.isConnected) this.opener.focus();
    else document.getElementById('mainTitle')?.focus();
    this.next = way;
    this.open.set(false);
  }

  /**
   * The choice sheet was disposed (the drawer's `afterClosed`, which fires before the CDK restores the app's
   * `aria-hidden`). Never opens a drawer here: it schedules the open for after this emission has finished.
   */
  closed(): void {
    const way = this.next;
    this.next = null;
    const t = this.timeline();
    if (!way || !t) return;
    queueMicrotask(() => {
      if (way === 'catch-up') {
        if (this.early.canMove() && t.apiId != null) this.early.openDrawerFor(t.apiId, true);
      } else if (this.store.canWrite() && !this.loads.running()) {
        this.openLoad.next(t.id);
      }
    });
  }
}
