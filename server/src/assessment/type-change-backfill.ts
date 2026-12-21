// @akili-spec bugfix/round-two-type-change-updated
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { snapshotKeyOf, typeChangeFields } from '../ingestion/load-rules.js';
import {
  SNAPSHOT_STORE,
  type SnapshotStore,
} from '../ingestion/snapshot-store.port.js';

// Type change backfill (FR-3, design Backend 3, DD-3): a round-2 membership
// that changed type before the loader stored the changed fields holds only the
// marker `result_type_key`. It is recomputed once from its two snapshots. It
// copies the lead center backfill: runs on bootstrap WITHOUT being awaited, in
// pages of 50, and each write is a conditional UPDATE that only touches a row
// still marker-only, so a load that rewrote the row meanwhile is never
// overwritten. A row that stays marker-only is read again on the next start.

export const TYPE_CHANGE_BACKFILL_STORE = Symbol('TYPE_CHANGE_BACKFILL_STORE');

/** Rows read per page. */
export const TYPE_CHANGE_BACKFILL_PAGE_SIZE = 50;

export interface MarkerOnlyMembership {
  id: number;
  resultCode: number;
  /** The whole `timeline_results.snapshot_sk` (with its prefix). */
  snapshotSk: string;
  /** The previous membership's `snapshot_sk` (with its prefix). */
  previousSnapshotSk: string;
}

export interface TypeChangeBackfillStore {
  /** Round-2 memberships with a previous whose list is the marker alone and `id > afterId`, in id order, at most `limit`. */
  markerOnlyAfter(
    afterId: number,
    limit: number,
  ): Promise<MarkerOnlyMembership[]>;
  /** Writes the list only while it is still the marker alone; false when the row was not changed. */
  setIfMarkerOnly(id: number, fields: string[]): Promise<boolean>;
}

export interface TypeChangeBackfillResult {
  /** Marker-only rows read. */
  scanned: number;
  /** Rows given a longer list. */
  repaired: number;
  /** Rows still the marker alone after the recompute (not written). */
  still_marker: number;
  /** Rows left unchanged because a read threw or a snapshot was missing. */
  failed: number;
}

const MARKER = 'result_type_key';

/** The list is exactly the marker: one entry and it is `result_type_key`. */
const markerOnly = sql`JSON_LENGTH(${timelineResults.changedFields}) = 1 AND JSON_CONTAINS(${timelineResults.changedFields}, '"result_type_key"')`;

@Injectable()
export class DrizzleTypeChangeBackfillStore implements TypeChangeBackfillStore {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  /** Exposed so the spec can read the generated SQL (`toSQL()`). */
  buildPage(afterId: number, limit: number) {
    const previous = alias(timelineResults, 'previous');
    return this.db
      .select({
        id: timelineResults.id,
        resultCode: timelineResults.resultCode,
        snapshotSk: timelineResults.snapshotSk,
        previousSnapshotSk: previous.snapshotSk,
      })
      .from(timelineResults)
      .innerJoin(
        previous,
        eq(previous.id, timelineResults.previousMembershipId),
      )
      .where(
        and(
          eq(timelineResults.entryRound, 2),
          isNotNull(timelineResults.previousMembershipId),
          markerOnly,
          gt(timelineResults.id, afterId),
        ),
      )
      .orderBy(asc(timelineResults.id))
      .limit(limit);
  }

  /** `UPDATE … SET changed_fields WHERE id = ? AND <marker only>`. */
  buildWrite(id: number, fields: string[]) {
    return this.db
      .update(timelineResults)
      .set({ changedFields: fields })
      .where(and(eq(timelineResults.id, id), markerOnly));
  }

  markerOnlyAfter(
    afterId: number,
    limit: number,
  ): Promise<MarkerOnlyMembership[]> {
    return this.buildPage(afterId, limit);
  }

  async setIfMarkerOnly(id: number, fields: string[]): Promise<boolean> {
    const [header] = await this.buildWrite(id, fields);
    return header.affectedRows > 0;
  }
}

// @akili-spec bugfix/round-two-type-change-updated
function isPlainObject(v: unknown): boolean {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

@Injectable()
export class TypeChangeBackfill
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(TypeChangeBackfill.name);
  private running: Promise<void> = Promise.resolve();
  private stopRequested = false;

  constructor(
    @Inject(TYPE_CHANGE_BACKFILL_STORE)
    private readonly store: TypeChangeBackfillStore,
    @Inject(SNAPSHOT_STORE) private readonly snapshots: SnapshotStore,
  ) {}

  /** Starts the work and returns at once: the bootstrap never waits for it. */
  onApplicationBootstrap(): void {
    this.running = this.runLogged();
  }

  /**
   * Asks the loop to stop after the row in hand, then waits for the run to
   * end. It runs before every `onApplicationShutdown`, where `DrizzleModule`
   * closes the pool. Never rejects.
   */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopRequested = true;
    await this.running;
  }

  /** Resolves when the started run is over; it never rejects. Used by tests. */
  whenDone(): Promise<void> {
    return this.running;
  }

  async run(): Promise<TypeChangeBackfillResult> {
    const result: TypeChangeBackfillResult = {
      scanned: 0,
      repaired: 0,
      still_marker: 0,
      failed: 0,
    };
    let afterId = 0;
    while (!this.stopRequested) {
      const page = await this.store.markerOnlyAfter(
        afterId,
        TYPE_CHANGE_BACKFILL_PAGE_SIZE,
      );
      for (const row of page) {
        if (this.stopRequested) return result;
        result.scanned++;
        afterId = row.id;
        let current: Awaited<ReturnType<SnapshotStore['get']>>;
        let previous: Awaited<ReturnType<SnapshotStore['get']>>;
        try {
          current = await this.snapshots.get(
            row.resultCode,
            snapshotKeyOf(row.snapshotSk),
          );
          previous = await this.snapshots.get(
            row.resultCode,
            snapshotKeyOf(row.previousSnapshotSk),
          );
        } catch {
          // Left unchanged: the next start reads it again. Ids only, never a value.
          result.failed++;
          this.logger.warn({
            event: 'type_change_backfill_failed',
            id: row.id,
          });
          continue;
        }
        // N-4: a snapshot that is not there (null, not thrown) is a failed read, not an empty one.
        // @akili-spec bugfix/round-two-type-change-updated
        // Same test as the loader: values that is not a plain object counts as a missing snapshot.
        if (
          !current ||
          !previous ||
          !isPlainObject(current.values) ||
          !isPlainObject(previous.values)
        ) {
          result.failed++;
          this.logger.warn({
            event: 'type_change_backfill_failed',
            id: row.id,
          });
          continue;
        }
        const fields = typeChangeFields(previous.values, current.values);
        if (fields.length === 1 && fields[0] === MARKER) {
          result.still_marker++;
        } else if (await this.store.setIfMarkerOnly(row.id, fields)) {
          result.repaired++;
        }
      }
      if (page.length < TYPE_CHANGE_BACKFILL_PAGE_SIZE) return result;
    }
    return result;
  }

  /** Counts only; an error is reduced to its class name, never its message. */
  private async runLogged(): Promise<void> {
    try {
      const result = await this.run();
      this.logger.log({ event: 'type_change_backfill_done', ...result });
    } catch (error) {
      this.logger.error({
        event: 'type_change_backfill_done',
        outcome: 'failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
