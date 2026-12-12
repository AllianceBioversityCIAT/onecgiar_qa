// @akili-spec changes/review-live-presence H-2
import { registerAs } from '@nestjs/config';

/** The default pause between two presence sweeps: 5 minutes. */
export const DEFAULT_PRESENCE_SWEEP_INTERVAL_MS = 300_000;

/**
 * The live presence of the review page (spec changes/review-live-presence, H-2):
 * `PRESENCE_SWEEP_INTERVAL_MS` is the pause between two sweeps of idle
 * `review_presence` rows, in milliseconds (default 300000); `0` turns the
 * sweeper off (e2e tests, local work). The format is checked in `validateEnv`.
 */
export const presenceConfig = registerAs('presence', () => ({
  sweepIntervalMs: process.env.PRESENCE_SWEEP_INTERVAL_MS
    ? Number(process.env.PRESENCE_SWEEP_INTERVAL_MS)
    : DEFAULT_PRESENCE_SWEEP_INTERVAL_MS,
}));
