// @akili-spec changes/round-one-shared-assessment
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
import { stepCloseConfig } from '../config/step-close.config.js';
import { StepCloseService } from './step-close.service.js';

/** Each pause is the interval spread this much up or down, so instances do not sweep in step. */
const SWEEP_JITTER = 0.2;

/**
 * The timer of the step-1 close (spec changes/round-one-shared-assessment,
 * design 7.3, DD-4): a twin of `ReleaseSweeper`. Each sweep reads the clock
 * once and calls `StepCloseService.run(now)`, which ends every open round-1
 * result of a timeline whose step 1 has closed.
 *
 * A self-rescheduling `setTimeout`, never a `setInterval`: the next pause
 * starts after a sweep ends, so sweeps never overlap on one instance. The timer
 * is `unref`ed (it never keeps the process alive), an error is logged and the
 * timer is re-armed, and shutdown clears it and tells a sweep in flight to stop
 * at the membership in hand (the rest is the next sweep's). Two instances may
 * both sweep: every write of the close is conditional, so a result ends once
 * (NFR-2). `STEP_CLOSE_SWEEP_INTERVAL_MS=0` turns it off. No request waits for it.
 */
@Injectable()
export class StepCloseSweeper
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(StepCloseSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    @Inject(StepCloseService) private readonly close: StepCloseService,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(stepCloseConfig.KEY)
    private readonly config: ConfigType<typeof stepCloseConfig>,
  ) {}

  /** Arms the first sweep and returns at once: the bootstrap never waits for it. */
  onApplicationBootstrap(): void {
    if (this.config.sweepIntervalMs <= 0) return;
    this.arm();
  }

  /**
   * Runs before every `onApplicationShutdown`, where the pool is closed, so a
   * sweep never loses its pool. Stops re-arming, clears the timer and waits for
   * the sweep in flight, which stops at the membership in hand. Never rejects.
   */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  /**
   * One sweep now. A call while a sweep is in flight joins it instead of
   * starting a second one. Never rejects.
   */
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
    // One reading of the clock for the whole sweep: the close and the reminder judge the same Rome minute.
    let now: Date | undefined;
    try {
      now = this.clock();
      await this.close.run(now, { stop: () => this.stopped });
    } catch (error) {
      // `run` logs a failing timeline itself; this is the last line: a fixed word, never the message (NFR-5).
      this.logger.warn(
        JSON.stringify({
          event: 'step_close',
          outcome: 'sweep_failed',
          kind: error instanceof Error ? error.name : 'error',
        }),
      );
    }
    // The reminder rides on the same sweep (design 7.4), after the close and apart from it: a failure of one never skips the other.
    if (now === undefined) return;
    try {
      await this.close.remind(now, { stop: () => this.stopped });
    } catch (error) {
      this.logger.warn(
        JSON.stringify({
          event: 'step_close_reminder',
          outcome: 'sweep_failed',
          kind: error instanceof Error ? error.name : 'error',
        }),
      );
    }
  }
}
