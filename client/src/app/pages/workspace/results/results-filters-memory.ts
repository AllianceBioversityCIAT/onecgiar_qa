import { Injectable } from '@angular/core';
import { ResultsFilters } from './results-store';

/**
 * The filters the list had the last time it was on screen. Opening a result and coming back by a link
 * that carries no query (`/results`) restores them; a URL with its own filters always wins.
 */
@Injectable({ providedIn: 'root' })
export class ResultsFiltersMemory {
  last: ResultsFilters | null = null;
}
