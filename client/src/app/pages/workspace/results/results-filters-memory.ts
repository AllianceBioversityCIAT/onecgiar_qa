import { Injectable } from '@angular/core';
import type { ResultsFilters, ResultsSort } from './results-store';

/** Where the list was left: which list (filters + order), how many rows it had loaded and how far down it was. */
export interface ResultsListPlace {
  /** The filters and order of that list, without the timeline (see `listKey` in results-view.ts). */
  readonly key: string;
  /** The timeline it showed (the default one resolved). */
  readonly timelineId: number;
  readonly rows: number;
  /** `scrollTop` of the shell's scrolling `<main>`. */
  readonly scrollTop: number;
}

/**
 * The filters the list had the last time it was on screen. Opening a result and coming back by a link
 * that carries no query (`/results`) restores them; a URL with its own filters always wins.
 * The order travels the same way. The rows loaded and the scroll position are kept only here (not in the
 * URL): they come back only to the same list (UX-02).
 */
@Injectable({ providedIn: 'root' })
export class ResultsFiltersMemory {
  last: ResultsFilters | null = null;
  sort: ResultsSort | null = null;
  place: ResultsListPlace | null = null;
  /**
   * The viewer picked an order themselves (header, picker, "Default order" included). `sort: null` alone cannot tell
   * "chose the default order" from "never chose", and only the second may get the Lead's default (LWC-R-4).
   */
  sortChosen = false;
  /** The server's rows carry `isReplicated` (MG, 14-Dec): coming back to the list sends a kept Origin filter at once. */
  originSupported = false;

  /** Whose list this is: `undefined` until someone claims it. */
  private owner: number | null | undefined;

  /**
   * The signed-in user takes the memory. Another user on the same tab (sign-out does not reload the app), or the
   * session ending, starts from an empty one: nobody opens Results on someone else's timeline, filters or search.
   */
  claim(userId: number | null): void {
    if (this.owner === userId) return;
    if (this.owner !== undefined) {
      this.last = null;
      this.sort = null;
      this.sortChosen = false;
      this.place = null;
      this.originSupported = false;
    }
    this.owner = userId;
  }
}
