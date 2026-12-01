// @akili-spec escalation/round-2-live-result-list
import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { type ConfigType } from '@nestjs/config';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { nowInRome } from '../admin-config/rome-date.js';
import { reportingStateConfig } from '../config/reporting-state.config.js';
import { LOADS_STORE, type LoadsStore } from './loads.store.js';
import {
  REPORTING_STATE_CHECK,
  type ReportingStateCheckPort,
} from './reporting-state.check.js';

/** Each pause is the interval spread this much up or down, so instances do not sweep in step. */
const SWEEP_JITTER = 0.2;

/**
 * LRL-R-5, design 7.6 (DD-4, D-4, D-6): the periodic Reporting-state check. A
 * closed timeline gets no more loads, so without this its removed or
 * not-submitted results would never be seen. Each sweep asks the store for the
 * timelines of the active cycle that have a completed round-2 load or whose
 * last step has closed, and runs the SAME `ReportingStateCheck` the load hook
 * runs on each, one after the other. An open timeline with no round-2 load is
 * never checked.
 *
 * Same pattern as `assessment/release-sweeper.ts`: a self-rescheduling
 * `setTimeout`, never a `setInterval` (the next pause starts after a sweep
 * ends, so sweeps never overlap), `unref`ed, an error is logged and the timer
 * re-armed, shutdown clears it and waits for a sweep in flight.
 * `REPORTING_STATE_SWEEP_INTERVAL_MS=0` turns it off. No request waits for it.
 */
@Injectable()
export class ReportingStateSweeper
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(ReportingStateSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    @Inject(LOADS_STORE)
    private readonly store: Pick<LoadsStore, 'findReportingSweepTimelines'>,
    @Inject(REPORTING_STATE_CHECK)
    private readonly check: ReportingStateCheckPort,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(reportingStateConfig.KEY)
    private readonly config: ConfigType<typeof reportingStateConfig>,
  ) {}

  /** Arms the first sweep and returns at once: the bootstrap never waits for it. */
  onApplicationBootstrap(): void {
    if (this.config.sweepIntervalMs <= 0) return;
    this.arm();
  }

  /** Stops re-arming, clears the timer and waits for the sweep in flight. Never rejects. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  /** One sweep now; a call while one is in flight joins it. Never rejects. */
  sweepOnce(): Promise<void> {
    this.running ??= this.sweep().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private arm(): void {
    if (this.stopped) return;
    const spread = 1 + (Math.random() * 2 - 1) * SWEEP_JITTER;
    const timer = setTimeout(
      () => {
        this.timer = undefined;
        void this.sweepOnce().finally(() => this.arm());
      },
      Math.round(this.config.sweepIntervalMs * spread),
    );
    timer.unref();
    this.timer = timer;
  }

  private async sweep(): Promise<void> {
    try {
      const timelines = await this.store.findReportingSweepTimelines(
        nowInRome(this.clock()),
      );
      for (const { timelineId, phaseYear } of timelines) {
        if (this.stopped) break;
        try {
          await this.check.check({ timelineId, phaseYear });
        } catch (error) {
          this.fail('check_failed', error, timelineId);
        }
      }
    } catch (error) {
      this.fail('sweep_failed', error);
    }
  }

  /** A fixed word and the error's class, never its message (LRL-NFR-3). */
  private fail(outcome: string, error: unknown, timelineId?: number): void {
    this.logger.warn(
      JSON.stringify({
        event: 'ingestion',
        route: 'reporting_state_sweep',
        outcome,
        ...(timelineId !== undefined ? { timelineId } : {}),
        kind: error instanceof Error ? error.name : 'error',
      }),
    );
  }
}
