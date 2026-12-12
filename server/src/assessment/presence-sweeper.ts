// @akili-spec changes/review-live-presence H-2
import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { type ConfigType } from '@nestjs/config';
import { presenceConfig } from '../config/presence.config.js';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { PRESENCE_STORE, type PresenceStore } from './presence.store.js';

/** Each pause is the interval spread this much up or down, so instances do not sweep in step (H-2). */
const SWEEP_JITTER = 0.2;

/** A row idle for longer than this is deleted (design 5, NFR-2). */
export const PRESENCE_IDLE_MS = 10 * 60 * 1000;

/**
 * Keeps `review_presence` small (NFR-2): every `PRESENCE_SWEEP_INTERVAL_MS`
 * (default 5 minutes, `0` = off, each pause spread ±20 %, H-2), deletes the rows last
 * seen more than 10 minutes ago. Liveness never depends on it (the list filters
 * by `seen_at`). Same shape as the release sweeper: a self-rescheduling
 * `setTimeout`, never a `setInterval`, `unref`ed, re-armed after an error and
 * cleared on shutdown. Time comes only through the module clock.
 */
@Injectable()
export class PresenceSweeper
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(PresenceSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    @Inject(PRESENCE_STORE) private readonly store: PresenceStore,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(presenceConfig.KEY)
    private readonly config: ConfigType<typeof presenceConfig>,
  ) {}

  /** Arms the first sweep and returns at once; an interval of 0 arms nothing. */
  onApplicationBootstrap(): void {
    if (this.config.sweepIntervalMs <= 0) return;
    this.arm();
  }

  /** Stops re-arming, clears the timer and waits for a sweep in flight. Never rejects. */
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
      const before = new Date(this.clock().getTime() - PRESENCE_IDLE_MS);
      await this.store.deleteIdle(before);
    } catch (error) {
      // A fixed word, never the message or any row (NFR-3).
      this.logger.warn(
        JSON.stringify({
          event: 'review_presence',
          outcome: 'sweep_failed',
          kind: error instanceof Error ? error.name : 'error',
        }),
      );
    }
  }
}
