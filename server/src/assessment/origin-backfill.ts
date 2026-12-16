// @akili-spec changes/result-origin-new-updated
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { cycles } from '../database/drizzle/schema/cycles.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { timelines } from '../database/drizzle/schema/timelines.js';
import { listEveryPage } from '../ingestion/feed-paging.js';
import {
  RESULTS_FEED,
  type ResultsFeed,
} from '../ingestion/results-feed.port.js';

// Origin backfill (result-origin follow-up, 2026-12-16, Santi): memberships
// loaded before 0024 have `is_replicated` NULL, so the New / Updated filter
// skips them. On bootstrap, WITHOUT being awaited, it reads Reporting's results
// list once per cycle year that still has unknown rows, and fills each unknown
// row of that year's timelines with the flag Reporting gives its result code.
// Every write keeps `is_replicated IS NULL` in its predicate, so a load that
// wrote the flag meanwhile is never overwritten and a second run writes nothing.
// A result Reporting no longer lists (unsubmitted, inactive) stays unknown.

export const ORIGIN_BACKFILL_STORE = Symbol('ORIGIN_BACKFILL_STORE');

/** Result codes per UPDATE statement. */
export const ORIGIN_BACKFILL_CHUNK = 500;

export interface OriginBackfillStore {
  /** The cycle years whose timelines still hold a membership with `is_replicated` NULL, ascending. */
  yearsWithUnknown(): Promise<number[]>;
  /** Sets the flag on the year's memberships of these codes that are still NULL; returns the rows changed. */
  fillUnknown(
    year: number,
    resultCodes: readonly number[],
    isReplicated: boolean,
  ): Promise<number>;
  /** How many of the year's memberships are still NULL. */
  countUnknown(year: number): Promise<number>;
}

export interface OriginBackfillResult {
  /** Cycle years read from Reporting. */
  years: number;
  /** Results Reporting listed with a known flag, over those years. */
  listed: number;
  /** Memberships given their flag. */
  filled: number;
  /** Memberships still unknown after the run (Reporting did not list them). */
  missing: number;
}

@Injectable()
export class DrizzleOriginBackfillStore implements OriginBackfillStore {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  /** The timelines of a cycle year, as a subquery (exposed for the SQL spec). */
  private timelinesOfYear(year: number) {
    return this.db
      .select({ id: timelines.id })
      .from(timelines)
      .innerJoin(cycles, eq(cycles.id, timelines.cycleId))
      .where(eq(cycles.year, year));
  }

  buildYears() {
    return this.db
      .selectDistinct({ year: cycles.year })
      .from(timelineResults)
      .innerJoin(timelines, eq(timelines.id, timelineResults.timelineId))
      .innerJoin(cycles, eq(cycles.id, timelines.cycleId))
      .where(isNull(timelineResults.isReplicated))
      .orderBy(cycles.year);
  }

  buildFill(year: number, resultCodes: readonly number[], value: boolean) {
    return this.db
      .update(timelineResults)
      .set({ isReplicated: value })
      .where(
        and(
          isNull(timelineResults.isReplicated),
          inArray(timelineResults.resultCode, [...resultCodes]),
          inArray(timelineResults.timelineId, this.timelinesOfYear(year)),
        ),
      );
  }

  buildCount(year: number) {
    return this.db
      .select({ n: sql<number>`count(*)` })
      .from(timelineResults)
      .where(
        and(
          isNull(timelineResults.isReplicated),
          inArray(timelineResults.timelineId, this.timelinesOfYear(year)),
        ),
      );
  }

  async yearsWithUnknown(): Promise<number[]> {
    const rows = await this.buildYears();
    return rows.map((r) => r.year);
  }

  async fillUnknown(
    year: number,
    resultCodes: readonly number[],
    isReplicated: boolean,
  ): Promise<number> {
    if (resultCodes.length === 0) return 0;
    const [header] = await this.buildFill(year, resultCodes, isReplicated);
    return header.affectedRows;
  }

  async countUnknown(year: number): Promise<number> {
    const [row] = await this.buildCount(year);
    return Number(row?.n ?? 0);
  }
}

@Injectable()
export class OriginBackfill
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(OriginBackfill.name);
  private running: Promise<void> = Promise.resolve();
  private stopRequested = false;
  private progress: OriginBackfillResult = {
    years: 0,
    listed: 0,
    filled: 0,
    missing: 0,
  };

  constructor(
    @Inject(ORIGIN_BACKFILL_STORE) private readonly store: OriginBackfillStore,
    @Inject(RESULTS_FEED) private readonly feed: ResultsFeed,
  ) {}

  /** Starts the work and returns at once: the bootstrap never waits for it. */
  onApplicationBootstrap(): void {
    this.running = this.runLogged();
  }

  /** Stops after the statement in hand and waits, so the pool is never closed under it. Never rejects. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopRequested = true;
    await this.running;
  }

  /** Resolves when the started run is over; it never rejects. Used by tests. */
  whenDone(): Promise<void> {
    return this.running;
  }

  async run(): Promise<OriginBackfillResult> {
    const result: OriginBackfillResult = {
      years: 0,
      listed: 0,
      filled: 0,
      missing: 0,
    };
    this.progress = result;
    for (const year of await this.store.yearsWithUnknown()) {
      if (this.stopRequested) return result;
      // Every program and every catalogued type: the feed's own defaults.
      const items = await listEveryPage(this.feed, { phaseYear: year });
      result.years++;
      const byFlag = new Map<boolean, number[]>([
        [true, []],
        [false, []],
      ]);
      for (const item of items) {
        if (typeof item.isReplicated !== 'boolean') continue;
        byFlag.get(item.isReplicated)!.push(item.resultCode);
        result.listed++;
      }
      for (const [flag, codes] of byFlag) {
        const unique = [...new Set(codes)];
        for (let i = 0; i < unique.length; i += ORIGIN_BACKFILL_CHUNK) {
          if (this.stopRequested) return result;
          result.filled += await this.store.fillUnknown(
            year,
            unique.slice(i, i + ORIGIN_BACKFILL_CHUNK),
            flag,
          );
        }
      }
      result.missing += await this.store.countUnknown(year);
    }
    return result;
  }

  /** Counts only; an error is reduced to its class name, never its message. */
  private async runLogged(): Promise<void> {
    try {
      const result = await this.run();
      this.logger.log({ event: 'assessment_origin_backfill', ...result });
    } catch (error) {
      this.logger.error({
        event: 'assessment_origin_backfill',
        outcome: 'failed',
        ...this.progress,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
