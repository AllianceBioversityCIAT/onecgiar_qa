// @akili-spec assessment/ai-suggestions
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import {
  FieldConfigNoVersionError,
  FieldConfigTypeNotInTimelineError,
  TimelineNotFoundError,
} from '../admin-config/admin-config.errors.js';
import {
  FIELD_CONFIG_EFFECTIVE,
  type FieldConfigEffective,
} from '../admin-config/field-config/field-config.module.js';
import {
  AI_ELIGIBLE_STATUS,
  aiRunIdOf,
  eligibleFields,
  productionFieldOf,
} from '../ai-suggestions/ai-config.js';
import {
  AI_JOBS_PUBLISHER,
  type AiJobMessage,
  type AiJobsPublisher,
} from '../ai-suggestions/ai-jobs.port.js';
import {
  AI_RUN_STORE,
  type AiRunStore,
} from '../ai-suggestions/ai-run.store.js';
import { snapshotKeyOf } from './load-rules.js';
import { AiJobsDisabledError } from '../ai-suggestions/ai-errors.js';
import { LoadNotFoundError } from './loads.errors.js';
import { LOADS_STORE, type LoadsStore } from './loads.store.js';

/** The load fields the jobs need. */
export interface AiEnqueueLoad {
  id: number;
  cycleId: number;
  timelineId: number;
}

/** A membership of a lot, as the runner planned it. */
export interface AiLotMembership {
  resultCode: number;
  resultTypeKey: string;
  snapshotSk: string;
  status: string;
}

/** Why a resolution gave no job (FR-2): a closed set, never a message. */
export type SkipReason =
  | 'no_version'
  | 'type_not_in_timeline'
  | 'timeline_not_found'
  | 'pinned_version_missing'
  | 'error';

/** The eligible fields of one resolution, or the reason it has none. */
export type Resolution = { fields: readonly string[] } | { reason: SkipReason };

/** The pin of a membership (`listAiJobMemberships`); absent on the lot route, which reads none (DD-2). */
interface Pinnable {
  pinnedVersion?: number | null;
  pinnedVersionId?: number | null;
}

// @akili-spec bugfix/ai-enqueue-field-version
/** DD-1: `latest:<type>` | `pinned:<type>:<versionId>` | `missing:<type>:<number>`. */
function resolutionKeyOf(
  membership: Pinnable & { resultTypeKey: string },
): string {
  const type = membership.resultTypeKey;
  if (membership.pinnedVersion == null) return `latest:${type}`;
  if (membership.pinnedVersionId == null) {
    return `missing:${type}:${membership.pinnedVersion}`;
  }
  return `pinned:${type}:${membership.pinnedVersionId}`;
}

function reasonOf(error: unknown): SkipReason {
  if (error instanceof FieldConfigNoVersionError) return 'no_version';
  if (error instanceof FieldConfigTypeNotInTimelineError) {
    return 'type_not_in_timeline';
  }
  if (error instanceof TimelineNotFoundError) return 'timeline_not_found';
  return 'error';
}

/**
 * What one load keeps between its lots (DD-1, DD-4): the jobs counted per result
 * code (SET, so a lot sent twice counts once) and one resolution per key (one
 * configuration read per resolution and load; an entry holds the eligible
 * fields or the skip reason, so every later lot counts it again).
 */
export class AiTally {
  readonly jobsByCode = new Map<number, number>();
  readonly resolutions = new Map<string, Resolution>();

  get expected(): number {
    let total = 0;
    for (const count of this.jobsByCode.values()) total += count;
    return total;
  }
}

/** FR-3: the answer of a re-enqueue. */
export interface AiRequeueResult {
  expected: number;
  sent: number;
  failed: number;
}

/** FR-3: the counters of a load's AI run. */
export interface AiRunStatus {
  runId: string;
  expected: number;
  produced: number;
  unavailable: number;
  failed: number;
  /** `produced + unavailable == expected` and `failed == 0` (the worker's rule). */
  complete: boolean;
}

export const AI_ENQUEUE = Symbol('AI_ENQUEUE');

/** The runner's view of the hook: never throws (NFR-1). */
export interface AiEnqueuePort {
  enqueueLot(
    load: AiEnqueueLoad,
    memberships: readonly AiLotMembership[],
    tally: AiTally,
  ): Promise<void>;
}

type Outcome = 'ok' | 'failed' | 'disabled';

/**
 * FR-2 and FR-3 of spec assessment/ai-suggestions: one SQS job per (pending
 * membership, eligible field) and the run's `expected` counter. Called by the
 * runner after a lot is recorded (DD-2: never for a snapshot without its
 * membership). Nothing here fails a lot or a load: every error is caught and
 * written as one `event:'ai_enqueue'` line with ids and counts only (NFR-1,
 * NFR-2); what was not sent is sent again with the re-enqueue route.
 */
@Injectable()
export class AiEnqueueService implements AiEnqueuePort {
  private readonly logger = new Logger(AiEnqueueService.name);

  constructor(
    @Inject(AI_JOBS_PUBLISHER) private readonly publisher: AiJobsPublisher,
    @Inject(AI_RUN_STORE) private readonly runs: AiRunStore,
    @Inject(FIELD_CONFIG_EFFECTIVE)
    private readonly fieldConfig: FieldConfigEffective,
    @Inject(LOADS_STORE) private readonly loads: LoadsStore,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  async enqueueLot(
    load: AiEnqueueLoad,
    memberships: readonly AiLotMembership[],
    tally: AiTally,
  ): Promise<void> {
    try {
      if (!this.publisher.enabled) {
        this.log(load.id, 'lot', 'disabled', { jobs: 0 });
        return;
      }
      const pending = memberships.filter(
        (m) => m.status === AI_ELIGIBLE_STATUS,
      );
      const result = await this.sendFor(load, pending, tally);
      this.log(
        load.id,
        'lot',
        result.failed > 0 || result.counterFailed || result.skippedTypes > 0
          ? 'failed'
          : 'ok',
        {
          memberships: pending.length,
          jobs: result.jobs,
          sent: result.sent,
          failed: result.failed,
          expected: tally.expected,
          skippedTypes: result.skippedTypes,
          ...(result.skipReasons ? { skipReasons: result.skipReasons } : {}),
          counterFailed: result.counterFailed ? 1 : 0,
        },
      );
    } catch (error) {
      // A defect of this hook still never reaches the lot.
      this.log(load.id, 'lot', 'failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  /** FR-3: the run counters of a load (one GetItem). 404 for a load not of the timeline; 409 with no queue. */
  async status(timelineId: number, loadId: number): Promise<AiRunStatus> {
    await this.loadOf(timelineId, loadId);
    const runId = aiRunIdOf(loadId);
    const run = await this.runs.get(runId);
    // The route answers the counters only (F-027 added `createdAt` to the record).
    const counters = {
      expected: run?.expected ?? 0,
      produced: run?.produced ?? 0,
      unavailable: run?.unavailable ?? 0,
      failed: run?.failed ?? 0,
    };
    // A run nobody wrote is not complete, even at 0 = 0 + 0.
    const written = counters.expected > 0;
    return {
      runId,
      ...counters,
      complete:
        written &&
        counters.produced + counters.unavailable === counters.expected &&
        counters.failed === 0,
    };
  }

  /** FR-3: the jobs of the load's current pending memberships, sent again. The worker skips what it already stored. */
  async requeue(timelineId: number, loadId: number): Promise<AiRequeueResult> {
    const load = await this.loadOf(timelineId, loadId);
    const memberships = await this.loads.listAiJobMemberships(loadId);
    const tally = new AiTally();
    const result = await this.sendFor(load, memberships, tally);
    const outcome: Outcome =
      result.failed > 0 || result.counterFailed || result.skippedTypes > 0
        ? 'failed'
        : 'ok';
    this.log(load.id, 'requeue', outcome, {
      memberships: memberships.length,
      jobs: result.jobs,
      sent: result.sent,
      failed: result.failed,
      expected: tally.expected,
      skippedTypes: result.skippedTypes,
      ...(result.skipReasons ? { skipReasons: result.skipReasons } : {}),
      counterFailed: result.counterFailed ? 1 : 0,
    });
    return {
      expected: tally.expected,
      sent: result.sent,
      failed: result.failed,
    };
  }

  /** The load of the timeline: 404 first (as every load route), then 409 when no queue is configured (no silent no-op). */
  private async loadOf(
    timelineId: number,
    loadId: number,
  ): Promise<AiEnqueueLoad> {
    const row = await this.loads.findLoad(timelineId, loadId);
    if (row === undefined) throw new LoadNotFoundError(loadId);
    if (!this.publisher.enabled) throw new AiJobsDisabledError();
    return {
      id: row.load.id,
      cycleId: row.load.cycleId,
      timelineId: row.load.timelineId,
    };
  }

  private async sendFor(
    load: AiEnqueueLoad,
    memberships: readonly (Omit<AiLotMembership, 'status'> & Pinnable)[],
    tally: AiTally,
  ) {
    const runId = aiRunIdOf(load.id);
    const jobs: AiJobMessage[] = [];
    // @akili-spec bugfix/ai-enqueue-field-version
    // FR-1/FR-2: resolve each distinct key once per load (the tally caches it);
    // a skipped entry counts its reason again on every later lot.
    let skippedTypes = 0;
    const skipCounts = new Map<SkipReason, number>();
    const seen = new Set<string>();
    for (const membership of memberships) {
      const key = resolutionKeyOf(membership);
      if (seen.has(key)) continue;
      seen.add(key);
      let entry = tally.resolutions.get(key);
      if (entry === undefined) {
        entry = await this.resolve(load, membership);
        tally.resolutions.set(key, entry);
      }
      if ('reason' in entry) {
        skippedTypes += 1;
        skipCounts.set(entry.reason, (skipCounts.get(entry.reason) ?? 0) + 1);
      }
    }
    const skipReasons = [...skipCounts]
      .map(([reason, count]) => `${reason}=${count}`)
      .join(',');
    for (const membership of memberships) {
      const entry = tally.resolutions.get(resolutionKeyOf(membership));
      if (entry === undefined || 'reason' in entry) continue;
      const fields = entry.fields;
      tally.jobsByCode.set(membership.resultCode, fields.length);
      const snapKey = snapshotKeyOf(membership.snapshotSk);
      for (const fieldKey of fields) {
        jobs.push({
          runId,
          resultCode: String(membership.resultCode),
          snapKey,
          fieldKey,
          // Contract 2.0.0: the version is per field (eligible ⇒ in production).
          promptVersion: productionFieldOf(fieldKey)!.promptVersion,
        });
      }
    }
    const sent =
      jobs.length === 0
        ? { sent: 0, failed: 0 }
        : await this.publisher.send(jobs);
    let counterFailed = false;
    if (jobs.length > 0) {
      try {
        await this.runs.setExpected(runId, tally.expected, this.clock());
      } catch {
        counterFailed = true;
      }
    }
    return {
      jobs: jobs.length,
      ...sent,
      skippedTypes,
      skipReasons,
      counterFailed,
    };
  }

  /**
   * FR-1 for one resolution: the eligible fields of what the reviewer sees
   * (the pinned version, else the cycle's latest), or the reason it has none.
   * Never throws: the type gets no job and the lot goes on.
   */
  private async resolve(
    load: AiEnqueueLoad,
    membership: Pinnable & { resultTypeKey: string },
  ): Promise<Resolution> {
    const type = membership.resultTypeKey;
    if (membership.pinnedVersion != null) {
      if (membership.pinnedVersionId == null) {
        return { reason: 'pinned_version_missing' };
      }
      try {
        return {
          fields: eligibleFields(
            await this.fieldConfig.versionItems(
              membership.pinnedVersionId,
              type,
            ),
          ),
        };
      } catch (error) {
        return { reason: reasonOf(error) };
      }
    }
    try {
      const config = await this.fieldConfig.currentFor(
        load.cycleId,
        load.timelineId,
        type,
      );
      return { fields: eligibleFields(config.items) };
    } catch (error) {
      return { reason: reasonOf(error) };
    }
  }

  private log(
    loadId: number,
    route: 'lot' | 'requeue',
    outcome: Outcome,
    extra: Record<string, number | string>,
  ): void {
    const line = JSON.stringify({
      event: 'ai_enqueue',
      route,
      loadId,
      outcome,
      ...extra,
    });
    if (outcome === 'failed') this.logger.warn(line);
    else this.logger.log(line);
  }
}
