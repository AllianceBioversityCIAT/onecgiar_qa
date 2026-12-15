import { Service, computed, signal } from '@angular/core';
import { SP_EXTRA_FILTERS, SpExtraFilter, SpMe, SpResults } from '../../core/api/sp.models';

/**
 * What the SP pages share while the iframe lives (memory only): who is in, the chosen program, the
 * chosen timeline and the list filters, so going back from a result keeps them.
 */
@Service()
export class SpContext {
  readonly me = signal<SpMe | null>(null);
  /** The program picked by a Reporting admin; a non-admin always uses its own. */
  readonly chosenProgramId = signal<number | null>(null);
  readonly timelineId = signal<number | null>(null);
  readonly statuses = signal<readonly string[]>([]);
  readonly resultTypes = signal<readonly string[]>([]);
  /** QA-24 picks (my results, center, submitted by, edited by); sent only for a filter the server offers. */
  readonly extraFilters = signal<Readonly<Partial<Record<SpExtraFilter, readonly string[]>>>>({});
  /**
   * The QA-24 filters the last answer offered (its `options` carried the key). Kept here so a page opened again
   * (back from a result) sends a kept pick with its first request; equal lists do not notify.
   */
  readonly serverFilters = signal<readonly SpExtraFilter[]>([], { equal: (a, b) => a.join() === b.join() });

  readonly isAdmin = computed(() => this.me()?.isReportingAdmin ?? false);

  /** The program the pages read: the admin's pick, else the session's own. Null until known. */
  readonly programId = computed<number | null>(() => {
    const me = this.me();
    if (!me) return null;
    if (me.isReportingAdmin) return this.chosenProgramId();
    return me.program?.id ?? me.programs[0]?.id ?? null;
  });

  readonly program = computed(() => {
    const id = this.programId();
    return this.me()?.programs.find((p) => p.id === id) ?? this.me()?.program ?? null;
  });

  /** `programId` to send: always for an admin (required there), never needed for a non-admin. */
  readonly programParam = computed<number | null>(() => (this.isAdmin() ? this.programId() : null));

  /**
   * Remembers which QA-24 filters an answer of the results list offered with something to pick: the same rule that
   * shows the filter, so a pick is never sent from a filter the screen hides.
   */
  learnFilters(options: SpResults['options']): void {
    this.serverFilters.set(SP_EXTRA_FILTERS.filter((key) => (options[key]?.length ?? 0) > 0));
  }

  /**
   * H6: a kept pick of a filter the answer offers lets go of the values the answer does not offer (another timeline has
   * other centers), so no phantom pick is sent and no "No results" is left behind. A filter the answer does not offer
   * keeps its pick (it is not sent; `learnFilters` hides it).
   */
  pruneExtraPicks(options: SpResults['options']): void {
    const picks = this.extraFilters();
    let next: Partial<Record<SpExtraFilter, readonly string[]>> | null = null;
    for (const key of SP_EXTRA_FILTERS) {
      const offered = options[key];
      const picked = picks[key];
      if (!offered?.length || !picked?.length) continue;
      const kept = picked.filter((value) => offered.some((o) => o.key === value));
      if (kept.length !== picked.length) (next ??= { ...picks })[key] = kept;
    }
    if (next) this.extraFilters.set(next);
  }

  /** First time `me` lands: an admin opens on the program Reporting named, if any. */
  setMe(me: SpMe): void {
    this.me.set(me);
    if (me.isReportingAdmin && this.chosenProgramId() === null && me.program) {
      this.chosenProgramId.set(me.program.id);
    }
  }

  /** Another program: its timelines and filters start over. */
  chooseProgram(id: number | null): void {
    if (id === this.chosenProgramId()) return;
    this.chosenProgramId.set(id);
    this.timelineId.set(null);
    this.statuses.set([]);
    this.resultTypes.set([]);
    this.extraFilters.set({});
  }
}
