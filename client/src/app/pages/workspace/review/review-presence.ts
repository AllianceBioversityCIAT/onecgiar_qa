// @akili-spec changes/review-live-presence
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { PresenceAnswer } from '../../../core/api/assessment.models';
import { ReviewStore } from './review-store';

/** One beat every 20 s while the tab is visible (design DD-2). */
export const PRESENCE_BEAT_MS = 20_000;
/** Immediate beats (a new result, a new read) are at least this far from the last beat (NFR-2); a tab becoming visible is exempt. */
export const PRESENCE_MIN_IMMEDIATE_MS = 5_000;
/** This many failed beats in a row clear what the page shows (FR-5). */
const FAILED_BEATS_TO_CLEAR = 2;

interface PresenceKey {
  readonly timelineId: number;
  readonly resultCode: number;
  readonly round: 1 | 2;
}

const sameKey = (a: PresenceKey | null, b: PresenceKey | null): boolean =>
  a === b || (!!a && !!b && a.timelineId === b.timelineId && a.resultCode === b.resultCode && a.round === b.round);

/**
 * "Who else is on this result" (review-live-presence, FR-1, FR-2, FR-4, FR-5). Provided by the review view, one per page.
 * It beats while the page is open and visible, drops answers that belong to a result, round or read the page has left,
 * and tells the store when the result changed under the reader (`outdated`). A failed beat never shows anything.
 */
@Injectable()
export class ReviewPresence {
  private readonly store = inject(ReviewStore);
  private readonly api = inject(AssessmentApi);
  private readonly doc = inject(DOCUMENT);

  private readonly presentList = signal<PresenceAnswer['present']>([]);
  private readonly changeList = signal<PresenceAnswer['changes']>([]);
  /** The other reviewers here now, in arrival order (never the caller). */
  readonly present = this.presentList.asReadonly();
  /** Who changed the result since the page read it, most recent first. */
  readonly changes = this.changeList.asReadonly();

  /** The result, timeline and round on screen; null while there is no view (loading, failed). `round` is always 1 or 2. */
  private readonly key = computed<PresenceKey | null>(
    () => {
      const timelineId = this.store.timelineId();
      const resultCode = this.store.resultCode();
      const view = this.store.view();
      return timelineId === null || resultCode === null || !view ? null : { timelineId, resultCode, round: view.round === 2 ? 2 : 1 };
    },
    { equal: sameKey },
  );
  /** The server's read time of the view on screen: the baseline for "changed since". */
  private readonly readAt = computed(() => this.store.view()?.readAt ?? null);

  /** The key the service has acted on (the effect lags the signals by one tick; answers are checked against the signals). */
  private current: PresenceKey | null = null;
  private currentReadAt: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastBeatAt = Number.NEGATIVE_INFINITY;
  private failures = 0;
  private destroyed = false;

  private readonly onVisibility = () => {
    if (this.visible()) this.beat();
    else this.stopTimer();
  };

  constructor() {
    this.doc.addEventListener('visibilitychange', this.onVisibility);
    effect(() => {
      const key = this.key();
      const readAt = this.readAt();
      untracked(() => this.sync(key, readAt));
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.doc.removeEventListener('visibilitychange', this.onVisibility);
      this.stopTimer();
      if (this.current) this.sendLeave(this.current);
    });
  }

  private visible(): boolean {
    return this.doc.visibilityState === 'visible';
  }

  private sync(key: PresenceKey | null, readAt: string | null): void {
    if (!sameKey(this.current, key)) {
      // Another result, timeline or round: say so to the one left, show nothing of it, and beat for the new one.
      if (this.current) this.sendLeave(this.current);
      this.current = key;
      this.currentReadAt = readAt;
      this.stopTimer();
      this.clear();
      if (key) this.beatSoon();
      return;
    }
    if (readAt !== this.currentReadAt) {
      // The page read the result again: what changed before that read is in it now.
      this.currentReadAt = readAt;
      this.changeList.set([]);
      this.store.outdated.set(false);
      if (key) this.beatSoon();
    }
  }

  /** An immediate beat, at least `PRESENCE_MIN_IMMEDIATE_MS` after the last one (later when too soon). Nothing while hidden. */
  private beatSoon(): void {
    if (!this.current || !this.visible()) return;
    const wait = Math.max(0, this.lastBeatAt + PRESENCE_MIN_IMMEDIATE_MS - Date.now());
    if (wait === 0) {
      this.beat();
      return;
    }
    this.stopTimer();
    this.timer = setTimeout(() => this.beat(), wait);
  }

  private beat(): void {
    this.stopTimer();
    const key = this.current;
    if (!key || this.destroyed || !this.visible()) return;
    const readAt = this.currentReadAt;
    this.lastBeatAt = Date.now();
    this.timer = setTimeout(() => this.beat(), PRESENCE_BEAT_MS);
    // `round` is always sent: the server would read a missing one as the latest round.
    this.api.beat(key.timelineId, key.resultCode, key.round, readAt ?? undefined).subscribe({
      next: (answer) => {
        if (!this.isCurrent(key, readAt)) return;
        this.failures = 0;
        this.presentList.set(answer.present);
        this.changeList.set(answer.changes);
        this.store.outdated.set(answer.changes.length > 0);
      },
      error: () => {
        if (!this.isCurrent(key, readAt)) return;
        if (++this.failures >= FAILED_BEATS_TO_CLEAR) {
          this.presentList.set([]);
          this.changeList.set([]);
          this.store.outdated.set(false);
        }
      },
    });
  }

  /** The answer still belongs to the result, round and read on screen (C-5). */
  private isCurrent(key: PresenceKey, readAt: string | null): boolean {
    return !this.destroyed && sameKey(key, this.key()) && readAt === this.readAt();
  }

  private clear(): void {
    this.failures = 0;
    this.presentList.set([]);
    this.changeList.set([]);
    this.store.outdated.set(false);
  }

  private sendLeave(key: PresenceKey): void {
    this.api.leave(key.timelineId, key.resultCode, key.round).subscribe({ error: () => undefined });
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
