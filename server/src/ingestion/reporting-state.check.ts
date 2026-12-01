// @akili-spec escalation/round-2-live-result-list
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import {
  LOADS_STORE,
  type LoadsStore,
  type ReportingStateWrite,
} from './loads.store.js';
import { RESULTS_FEED, type ResultsFeed } from './results-feed.port.js';

/** The load's lot size (`LOT_SIZE` of `load-runner.ts`): the same batching as every other details call (LRL-NFR-3). */
const LOT_SIZE = 50;

export const REPORTING_STATE_CHECK = Symbol('REPORTING_STATE_CHECK');

/** The check as the runner sees it. */
export interface ReportingStateCheckPort {
  check(input: {
    timelineId: number;
    phaseYear: number;
    loadId?: number;
  }): Promise<void>;
}

/**
 * LRL-R-5, design 7.5: asks Reporting, through `feed.details`, about the
 * returned round-1 memberships of a timeline that were not resubmitted, and
 * stores the answer on each: `not_found` is `removed`, `not_submitted` is
 * `not_submitted`, a result served as submitted clears the state. Any other
 * reason (`other_phase`, `not_w1w2`, ...) leaves state and check time as they
 * were (DD-5), and so does an id the answer does not mention. A round-1
 * membership that now has a round-2 membership of the same code has its state
 * cleared in one statement (D-3), with no Reporting call.
 *
 * `reporting_checked_at` is the time of the last SUCCESSFUL check of the
 * membership (design 5): it moves only with an answer that was understood, so
 * an unknown reason never makes an old state look freshly verified.
 *
 * A lot that fails (Reporting down or slow, a store error) writes nothing and
 * is logged; the next lot goes on. A failed call never marks a result removed
 * (LRL-R-5, "Reporting down"). One log line per lot: counts by reason, never a
 * result id (LRL-NFR-3).
 */
@Injectable()
export class ReportingStateCheck implements ReportingStateCheckPort {
  private readonly logger = new Logger(ReportingStateCheck.name);

  constructor(
    @Inject(LOADS_STORE)
    private readonly store: Pick<
      LoadsStore,
      | 'findReportingCheckable'
      | 'writeReportingStates'
      | 'clearReportingStatesOfResubmitted'
    >,
    @Inject(RESULTS_FEED) private readonly feed: ResultsFeed,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  async check(input: {
    timelineId: number;
    phaseYear: number;
    loadId?: number;
  }): Promise<void> {
    // D-3 (design 7.5, amended 2026-11-30): first the clear, which needs no
    // Reporting call, so a Reporting outage cannot hold it back. Its failure is
    // logged here and the lots still run.
    try {
      const cleared = await this.store.clearReportingStatesOfResubmitted(
        input.timelineId,
      );
      this.log('log', input, 'states_cleared', { cleared });
    } catch (error) {
      this.log('warn', input, 'clear_failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
    const memberships = await this.store.findReportingCheckable(
      input.timelineId,
    );
    for (let at = 0; at < memberships.length; at += LOT_SIZE) {
      const lot = memberships.slice(at, at + LOT_SIZE);
      const lotNumber = at / LOT_SIZE + 1;
      try {
        const details = await this.feed.details({
          phaseYear: input.phaseYear,
          resultIds: lot.map((m) => m.resultId),
        });
        const reasons = new Map(
          details.notEligible.map((entry) => [entry.resultId, entry.reason]),
        );
        const served = new Set(details.results.map((r) => r.resultId));
        const writes: ReportingStateWrite[] = [];
        const counts = { served: 0, removed: 0, notSubmitted: 0, other: 0 };
        for (const m of lot) {
          const reason = reasons.get(m.resultId);
          if (reason === 'not_found') {
            writes.push({ id: m.id, state: 'removed' });
            counts.removed++;
          } else if (reason === 'not_submitted') {
            writes.push({ id: m.id, state: 'not_submitted' });
            counts.notSubmitted++;
          } else if (reason !== undefined) {
            counts.other++;
          } else if (served.has(m.resultId)) {
            writes.push({ id: m.id, state: null });
            counts.served++;
          }
        }
        if (writes.length > 0) {
          await this.store.writeReportingStates(writes, this.clock());
        }
        this.log('log', input, 'lot_checked', { lot: lotNumber, ...counts });
      } catch (error) {
        this.log('warn', input, 'lot_failed', {
          lot: lotNumber,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
  }

  private log(
    level: 'log' | 'warn',
    input: { timelineId: number; loadId?: number },
    outcome: string,
    extra: Record<string, string | number>,
  ): void {
    this.logger[level](
      JSON.stringify({
        event: 'ingestion',
        route: 'reporting_check',
        ...(input.loadId !== undefined ? { loadId: input.loadId } : {}),
        timelineId: input.timelineId,
        outcome,
        ...extra,
      }),
    );
  }
}
