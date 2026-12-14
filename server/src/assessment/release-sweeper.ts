// @akili-spec bugfix/release-sweep
import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { type ConfigType } from '@nestjs/config';
import { releaseConfig } from '../config/release.config.js';
import { RELEASE_BATCH, ReleaseService } from './release.service.js';
import { RelockService } from './relock.service.js';

/** Each pause is the interval spread this much up or down, so instances do not sweep in step. */
const SWEEP_JITTER = 0.2;

/** The most batches one sweep sends: the guard `dispatch()` has on its own rounds. */
const MAX_BATCHES_PER_SWEEP = 50;

/** @akili-spec changes/reopen-step-one (DD-5, S-2): the most re-lock calls one sweep sends, about 500 re-locks. */
const RELOCK_ROUNDS_PER_SWEEP = 10;

/**
 * The safety net of the release outbox (P2-3910 bug). An end dispatches its row
 * once, right after the commit; if that send fails, nothing else would retry it
 * until the next end anywhere or an admin. This sweeps the outbox on a timer:
 * `ReleaseService.dispatch()` one batch at a time (the leased claim, the send with its retry, the
 * ack) and then the `release_stuck` report. The rows' own backoff (the lease)
 * decides which are due, and the lease keeps two instances from sending one row.
 *
 * A self-rescheduling `setTimeout`, never a `setInterval`: the next pause starts
 * after a sweep ends, so sweeps never overlap. The timer is `unref`ed (it never
 * keeps the process alive), an error is logged and the timer is re-armed, and
 * shutdown clears it and waits for a sweep in flight. `RELEASE_SWEEP_INTERVAL_MS=0`
 * turns it off. The requests never wait for it (NFR-6).
 */
@Injectable()
export class ReleaseSweeper
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(ReleaseSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    @Inject(ReleaseService) private readonly releases: ReleaseService,
    // @akili-spec changes/reopen-step-one
    @Inject(RelockService) private readonly relocks: RelockService,
    @Inject(releaseConfig.KEY)
    private readonly config: ConfigType<typeof releaseConfig>,
  ) {}

  /** Arms the first sweep and returns at once: the bootstrap never waits for it. */
  onApplicationBootstrap(): void {
    if (this.config.sweepIntervalMs <= 0) return;
    this.arm();
  }

  /**
   * Runs before every `onApplicationShutdown`, where the pool is closed, so a
   * sweep never loses its pool. Signals the release service first (design 7.8):
   * a round queued at its send gate or waiting out the gap ends with no claim
   * and no send, so the sweep in flight waits for at most the send in hand,
   * shorter than the lease. Then stops re-arming, clears the timer and waits for
   * the sweep. Never rejects.
   */
  async beforeApplicationShutdown(): Promise<void> {
    this.releases.stop();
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
    try {
      // One batch per call; every call goes through the release service's send gate, so the drain is paced (FR-8, P-19). A claim of fewer than 50 rows ends the drain: no call, and so no gap, follows the last batch (design 7.8).
      for (let batch = 0; batch < MAX_BATCHES_PER_SWEEP; batch++) {
        const result = await this.releases.dispatch({ maxRounds: 1 });
        if (this.stopped || !(result.attempted >= RELEASE_BATCH)) break;
      }
      // @akili-spec changes/reopen-step-one (DD-5, S-2, judgment N-5): the re-locks go after the releases, through the same send gate. Right after a mass close the release drain runs first, so the 5 to 7 minutes estimated for 2,000 re-locks assume a quiet outbox.
      if (!this.stopped) {
        await this.relocks.dispatch({ maxRounds: RELOCK_ROUNDS_PER_SWEEP });
      }
      await this.releases.reportStuck();
    } catch (error) {
      // `dispatch` and `reportStuck` never throw; this is the last line: log a fixed word, never the message (NFR-5).
      this.logger.warn(
        JSON.stringify({
          event: 'assessment_release',
          outcome: 'sweep_failed',
          kind: error instanceof Error ? error.name : 'error',
        }),
      );
    }
  }
}
