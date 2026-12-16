// @akili-spec changes/worklist-kp-type-melia
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import {
  KP_TYPE_KEY,
  kpFieldsOf,
  type KpFields,
} from '../ingestion/kp-classifier.js';
import { snapshotKeyOf } from '../ingestion/load-rules.js';
import {
  SNAPSHOT_STORE,
  type SnapshotStore,
} from '../ingestion/snapshot-store.port.js';

// KP backfill (KPM-R-2, design 7.3, DD-5): KP memberships loaded before
// `kp_type`, `kp_type_key` and `kp_is_melia` existed get them from their own
// snapshot, once, with no manual SQL. It runs on application bootstrap WITHOUT
// being awaited, in pages of 50, and each write is a conditional UPDATE that
// only fills a KP row whose three columns are all still null, so a load that
// wrote them meanwhile is never overwritten and a second run writes nothing.

export const KP_BACKFILL_STORE = Symbol('KP_BACKFILL_STORE');

/** Rows read per page (design 7.3). */
export const KP_BACKFILL_PAGE_SIZE = 50;

export interface UnfilledKpMembership {
  id: number;
  resultCode: number;
  /** The whole `timeline_results.snapshot_sk` (with its prefix). */
  snapshotSk: string;
}

export interface KpBackfillStore {
  /** KP memberships with all three values null and `id > afterId`, in id order, at most `limit`. */
  unfilledAfter(
    afterId: number,
    limit: number,
  ): Promise<UnfilledKpMembership[]>;
  /** Sets the values only while the row is a KP with all three still null; false when the row was not changed. */
  setIfUnfilled(id: number, fields: KpFields): Promise<boolean>;
}

export interface KpBackfillResult {
  /** Unfilled KP rows read. */
  scanned: number;
  /** Rows given their values. */
  filled: number;
  /** Rows left null: no snapshot, nothing readable in it, or filled by another writer meanwhile. */
  missing: number;
}

@Injectable()
export class DrizzleKpBackfillStore implements KpBackfillStore {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  /** Exposed so the spec can read the generated SQL (`toSQL()`). */
  buildPage(afterId: number, limit: number) {
    return this.db
      .select({
        id: timelineResults.id,
        resultCode: timelineResults.resultCode,
        snapshotSk: timelineResults.snapshotSk,
      })
      .from(timelineResults)
      .where(
        and(
          eq(timelineResults.resultTypeKey, KP_TYPE_KEY),
          isNull(timelineResults.kpType),
          isNull(timelineResults.kpTypeKey),
          isNull(timelineResults.kpIsMelia),
          gt(timelineResults.id, afterId),
        ),
      )
      .orderBy(asc(timelineResults.id))
      .limit(limit);
  }

  /** `UPDATE … SET kp_type, kp_type_key, kp_is_melia WHERE id = ? AND KP AND all three IS NULL` (DD-5). */
  buildUpdate(id: number, fields: KpFields) {
    return this.db
      .update(timelineResults)
      .set({
        kpType: fields.kpType,
        kpTypeKey: fields.kpTypeKey,
        kpIsMelia: fields.kpIsMelia,
      })
      .where(
        and(
          eq(timelineResults.id, id),
          eq(timelineResults.resultTypeKey, KP_TYPE_KEY),
          isNull(timelineResults.kpType),
          isNull(timelineResults.kpTypeKey),
          isNull(timelineResults.kpIsMelia),
        ),
      );
  }

  unfilledAfter(
    afterId: number,
    limit: number,
  ): Promise<UnfilledKpMembership[]> {
    return this.buildPage(afterId, limit);
  }

  async setIfUnfilled(id: number, fields: KpFields): Promise<boolean> {
    const [header] = await this.buildUpdate(id, fields);
    return header.affectedRows > 0;
  }
}

@Injectable()
export class KpBackfill
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(KpBackfill.name);
  private running: Promise<void> = Promise.resolve();
  private stopRequested = false;
  /** The counts of the run in progress, kept here so a failure can still report them (KPM-R-2). */
  private progress: KpBackfillResult = { scanned: 0, filled: 0, missing: 0 };

  constructor(
    @Inject(KP_BACKFILL_STORE) private readonly store: KpBackfillStore,
    @Inject(SNAPSHOT_STORE) private readonly snapshots: SnapshotStore,
  ) {}

  /** Starts the work and returns at once: the bootstrap never waits for it. */
  onApplicationBootstrap(): void {
    this.running = this.runLogged();
  }

  /**
   * Asks the loop to stop after the row in hand, then waits for the run to
   * end. It runs before every `onApplicationShutdown`, where `DrizzleModule`
   * closes the pool, so the pool is never closed under a running backfill.
   * Never rejects.
   */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopRequested = true;
    await this.running;
  }

  /** Resolves when the started run is over; it never rejects. Used by tests. */
  whenDone(): Promise<void> {
    return this.running;
  }

  async run(): Promise<KpBackfillResult> {
    const result: KpBackfillResult = { scanned: 0, filled: 0, missing: 0 };
    this.progress = result;
    let afterId = 0;
    while (!this.stopRequested) {
      const page = await this.store.unfilledAfter(
        afterId,
        KP_BACKFILL_PAGE_SIZE,
      );
      for (const row of page) {
        if (this.stopRequested) return result;
        result.scanned++;
        afterId = row.id;
        const snapshot = await this.snapshots.get(
          row.resultCode,
          snapshotKeyOf(row.snapshotSk),
        );
        const fields = snapshot
          ? kpFieldsOf(KP_TYPE_KEY, snapshot.values)
          : null;
        const readable =
          fields !== null &&
          (fields.kpType !== null ||
            fields.kpTypeKey !== null ||
            fields.kpIsMelia !== null);
        if (readable && (await this.store.setIfUnfilled(row.id, fields))) {
          result.filled++;
        } else {
          result.missing++;
        }
      }
      if (page.length < KP_BACKFILL_PAGE_SIZE) return result;
    }
    return result;
  }

  /** Counts only (also on failure: what the run had done before it stopped); an error is reduced to its class name, never its message (it can carry a host or a value). */
  private async runLogged(): Promise<void> {
    try {
      const result = await this.run();
      this.logger.log({ event: 'assessment_kp_backfill', ...result });
    } catch (error) {
      this.logger.error({
        event: 'assessment_kp_backfill',
        outcome: 'failed',
        ...this.progress,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
