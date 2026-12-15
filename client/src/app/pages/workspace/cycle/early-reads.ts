import { signal } from '@angular/core';
import { ApiError, toApiError } from '../../../core/http/api-envelope';

/** The readiness matrix of one timeline. A re-read keeps the last answer on screen while it runs. */
export type ReadState<R> =
  | { readonly status: 'loading'; readonly readiness: R | null }
  | { readonly status: 'ready'; readonly readiness: R }
  | { readonly status: 'error'; readonly message: string; readonly retry: boolean; readonly absent?: true };

/** What a failed read says, and whether reading again can help. */
export interface ReadFailure {
  readonly message: string;
  readonly retry: boolean;
  /** The server does not serve this read at all (an older back): the screen shows nothing for it. */
  readonly absent?: true;
}

/**
 * The readiness reads of an early move, one per timeline (server id): read once when its card shows, read again on
 * demand, and an older answer that lands after a newer one is dropped. Shared by both moves (step 2 → 3 `EarlyMove`,
 * step 1 → 2 `StepTwoMove`); each gives its own GET and its own words for a failure.
 */
export class ReadinessReads<R> {
  private readonly reads = signal<ReadonlyMap<number, ReadState<R>>>(new Map());
  /** Latest read per timeline: an older answer that lands later is dropped. */
  private readonly generation = new Map<number, number>();

  /** Every timeline read so far. */
  readonly all = this.reads.asReadonly();

  constructor(
    private readonly fetch: (apiId: number) => Promise<R>,
    private readonly explain: (error: ApiError, apiId: number) => ReadFailure,
  ) {}

  stateOf(apiId: number): ReadState<R> | null {
    return this.reads().get(apiId) ?? null;
  }

  /** Read once per timeline (the strip calls it when its card shows). */
  async ensure(apiId: number): Promise<void> {
    if (!this.reads().has(apiId)) await this.read(apiId);
  }

  /**
   * `quiet`: a refresh nobody asked for (after a lost answer). If it is lost too (network, timeout, 5xx), the answer
   * that was on screen stays: the screen already tells what went wrong, and the matrix is not swapped for a read
   * error. A real answer of the server (4xx) always shows.
   */
  async read(apiId: number, quiet = false): Promise<void> {
    const gen = (this.generation.get(apiId) ?? 0) + 1;
    this.generation.set(apiId, gen);
    const before = this.stateOf(apiId);
    this.set(apiId, { status: 'loading', readiness: before && before.status !== 'error' ? before.readiness : null });
    try {
      const readiness = await this.fetch(apiId);
      if (this.generation.get(apiId) === gen) this.set(apiId, { status: 'ready', readiness });
    } catch (error) {
      if (this.generation.get(apiId) !== gen) return;
      const e = toApiError(error);
      const last = before && before.status !== 'error' ? before.readiness : null;
      if (quiet && last && (e.status === 0 || e.status >= 500)) this.set(apiId, { status: 'ready', readiness: last });
      else this.set(apiId, { status: 'error', ...this.explain(e, apiId) });
    }
  }

  private set(apiId: number, state: ReadState<R>): void {
    this.reads.update((m) => new Map(m).set(apiId, state));
  }
}
