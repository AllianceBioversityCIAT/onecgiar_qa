// @akili-spec changes/sp-view-filters-export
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
import { leadCenterOf, snapshotKeyOf } from '../ingestion/load-rules.js';
import {
  SNAPSHOT_STORE,
  type SnapshotStore,
} from '../ingestion/snapshot-store.port.js';

// Lead center backfill (SVF-R-5, design 7.2, DD-2): memberships loaded before
// migration 0028 get their lead center from their snapshot, once. It copies
// the title backfill, keyed on `lead_center_read_at` so a result with no center
// is not read again on every start. It runs on bootstrap WITHOUT being awaited,
// in pages of 50, and each write is a conditional UPDATE that only marks a row
// still unread, so a load that read the row meanwhile is never overwritten.

export const LEAD_CENTER_BACKFILL_STORE = Symbol('LEAD_CENTER_BACKFILL_STORE');

/** Rows read per page (design 7.2). */
export const LEAD_CENTER_BACKFILL_PAGE_SIZE = 50;

export interface UnreadMembership {
  id: number;
  resultCode: number;
  /** The whole `timeline_results.snapshot_sk` (with its prefix). */
  snapshotSk: string;
}

export interface LeadCenterValues {
  leadCenterId: string | null;
  leadCenterLabel: string | null;
}

export interface LeadCenterBackfillStore {
  /** Memberships with `lead_center_read_at` null and `id > afterId`, in id order, at most `limit`. */
  unreadAfter(afterId: number, limit: number): Promise<UnreadMembership[]>;
  /** Writes the center and marks the row read, only while it is unread; false when the row was not changed. */
  setIfUnread(id: number, values: LeadCenterValues): Promise<boolean>;
}

export interface LeadCenterBackfillResult {
  /** Unread rows read. */
  scanned: number;
  /** Rows given a center. */
  filled: number;
  /** Rows marked read with no center (no snapshot, no usable value, or read by another writer meanwhile). */
  empty: number;
  /** Rows left unread because the snapshot read threw. */
  failed: number;
}

@Injectable()
export class DrizzleLeadCenterBackfillStore implements LeadCenterBackfillStore {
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
          isNull(timelineResults.leadCenterReadAt),
          gt(timelineResults.id, afterId),
        ),
      )
      .orderBy(asc(timelineResults.id))
      .limit(limit);
  }

  /** `UPDATE … SET lead_center_id, lead_center_label, lead_center_read_at WHERE id = ? AND lead_center_read_at IS NULL` (DD-2). */
  buildUpdate(id: number, values: LeadCenterValues, readAt: Date) {
    return this.db
      .update(timelineResults)
      .set({
        leadCenterId: values.leadCenterId,
        leadCenterLabel: values.leadCenterLabel,
        leadCenterReadAt: readAt,
      })
      .where(
        and(
          eq(timelineResults.id, id),
          isNull(timelineResults.leadCenterReadAt),
        ),
      );
  }

  unreadAfter(afterId: number, limit: number): Promise<UnreadMembership[]> {
    return this.buildPage(afterId, limit);
  }

  async setIfUnread(id: number, values: LeadCenterValues): Promise<boolean> {
    const [header] = await this.buildUpdate(id, values, new Date());
    return header.affectedRows > 0;
  }
}

@Injectable()
export class LeadCenterBackfill
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(LeadCenterBackfill.name);
  private running: Promise<void> = Promise.resolve();
  private stopRequested = false;

  constructor(
    @Inject(LEAD_CENTER_BACKFILL_STORE)
    private readonly store: LeadCenterBackfillStore,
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

  async run(): Promise<LeadCenterBackfillResult> {
    const result: LeadCenterBackfillResult = {
      scanned: 0,
      filled: 0,
      empty: 0,
      failed: 0,
    };
    let afterId = 0;
    while (!this.stopRequested) {
      const page = await this.store.unreadAfter(
        afterId,
        LEAD_CENTER_BACKFILL_PAGE_SIZE,
      );
      for (const row of page) {
        if (this.stopRequested) return result;
        result.scanned++;
        afterId = row.id;
        let center: LeadCenterValues = {
          leadCenterId: null,
          leadCenterLabel: null,
        };
        try {
          const snapshot = await this.snapshots.get(
            row.resultCode,
            snapshotKeyOf(row.snapshotSk),
          );
          if (snapshot) center = leadCenterOf(snapshot.values, snapshot.labels);
        } catch {
          // Left unread: the next start reads it again (design 7.2 step 3).
          result.failed++;
          this.logger.warn({
            event: 'lead_center_backfill_read_failed',
            id: row.id,
          });
          continue;
        }
        if (
          (await this.store.setIfUnread(row.id, center)) &&
          center.leadCenterId !== null
        ) {
          result.filled++;
        } else {
          result.empty++;
        }
      }
      if (page.length < LEAD_CENTER_BACKFILL_PAGE_SIZE) return result;
    }
    return result;
  }

  /** Counts only; an error is reduced to its class name, never its message. */
  private async runLogged(): Promise<void> {
    try {
      const result = await this.run();
      this.logger.log({ event: 'assessment_lead_center_backfill', ...result });
    } catch (error) {
      this.logger.error({
        event: 'assessment_lead_center_backfill',
        outcome: 'failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
