// @akili-spec changes/review-live-presence
import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { PRESENCE_STORE, type PresenceStore } from './presence.store.js';

/** The pause between two sweeps (design 5). */
export const PRESENCE_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

/** A row idle for longer than this is deleted (design 5, NFR-2). */
export const PRESENCE_IDLE_MS = 10 * 60 * 1000;

/**
 * Keeps `review_presence` small (NFR-2): every 5 minutes, deletes the rows last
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
  ) {}

  /** Arms the first sweep and returns at once. */
  onApplicationBootstrap(): void {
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
    const timer = setTimeout(() => {
      this.timer = undefined;
      void this.sweepOnce().finally(() => this.arm());
    }, PRESENCE_SWEEP_INTERVAL_MS);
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
