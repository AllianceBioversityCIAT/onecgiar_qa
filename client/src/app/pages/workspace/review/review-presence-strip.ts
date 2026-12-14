// @akili-spec changes/review-live-presence
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { reviewerLabel, reviewersLabel } from '../../../core/api/acting-role';
import { formatDay, todayInRome } from '../../../core/domain/rome-date';
import { QaButtonImports } from '../../../ui';
import { ReviewPresence } from './review-presence';
import { ReviewStore } from './review-store';

const MINUTE_MS = 60_000;

/**
 * "Also here: A, B" and, in round 1, "A, C changed this result 1 min ago." with a Refresh button (review-live-presence,
 * FR-1, FR-2, NFR-4). Same frame and tokens as the sign-off strip. Absent when nobody else is here and nothing changed;
 * no loading state and no error state (a failed read shows nothing). One polite live region: announced only on change.
 */
@Component({
  selector: 'qa-review-presence-strip',
  host: { class: 'contents' },
  imports: [QaButtonImports],
  template: `
    @if (alsoHere() || notice()) {
      <div role="status" aria-live="polite" class="mb-4 flex flex-col gap-2 rounded-lg border border-(--border) bg-(--surface) px-[14px] py-3 text-(length:--fs-13) leading-[1.5] text-(--text-2)" data-testid="review-presence">
        @if (alsoHere(); as who) {
          <p class="m-0 min-w-0 text-pretty wrap-anywhere" data-testid="review-presence-here">Also here: {{ who }}</p>
        }
        @if (notice(); as text) {
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="review-presence-changed">
            <!-- The ticking "N min ago" is visual only; screen readers get the names-only sentence, which changes only when the changers do. -->
            <p class="m-0 min-w-0 flex-[1_1_240px] text-pretty wrap-anywhere" aria-hidden="true">{{ text }}</p>
            <span class="sr-only">{{ changers() }} changed this result.</span>
            <button hlmBtn qaBtn tone="secondary" size="sm" type="button" class="flex-none max-sm:w-full" [loading]="store.refreshing()" (click)="store.refresh()">Refresh</button>
          </div>
        }
      </div>
    }
  `,
})
export class ReviewPresenceStrip {
  protected readonly store = inject(ReviewStore);
  private readonly presence = inject(ReviewPresence);
  /** The clock of "N min ago": moves every 30 s so the words stay true while the page sits open. */
  private readonly now = signal(Date.now());

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), MINUTE_MS / 2);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** "A, Admin · B" or '' when nobody else is here. */
  protected readonly alsoHere = computed(() => {
    const people = this.presence.present();
    return people.length ? reviewersLabel(people, 'Assessor') : '';
  });

  /** "A, C" (most recent first) or '' (no change, or round 2); round 1 only. */
  protected readonly changers = computed(() => {
    const changes = this.presence.changes();
    if (!changes.length || this.store.view()?.round === 2) return '';
    return changes.map((c) => reviewerLabel(c.author, 'Assessor')).join(', ');
  });

  /** The visible change notice with its relative time; round 1 only. */
  protected readonly notice = computed(() => {
    const who = this.changers();
    return who ? `${who} changed this result ${this.ago(this.presence.changes()[0].at, this.now())}.` : '';
  });

  /** "just now" under 1 min, "N min ago" up to 1 h, then the Rome day ("on 12 Dec 2026"). */
  private ago(at: string, now: number): string {
    const then = Date.parse(at);
    if (Number.isNaN(then)) return 'just now';
    const mins = Math.floor(Math.max(0, now - then) / MINUTE_MS);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    return `on ${formatDay(todayInRome(new Date(then)))}`;
  }
}
