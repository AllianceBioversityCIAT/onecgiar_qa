import { registerAs } from '@nestjs/config';

/** The default pause between two release sweeps. */
export const DEFAULT_RELEASE_SWEEP_INTERVAL_MS = 60_000;

/** The default gap between the end of one send to Reporting and the start of the next (FR-8, design 7.8). */
export const DEFAULT_RELEASE_BATCH_PAUSE_MS = 3000;

/**
 * The release outbox (P2-3910; spec changes/round-one-shared-assessment, FR-8):
 * `RELEASE_SWEEP_INTERVAL_MS` is the pause between two sweeps, in milliseconds
 * (default 60000); `0` turns the sweeper off (unit and e2e tests, local work).
 * `RELEASE_BATCH_PAUSE_MS` is the gap between two sends to Reporting from this
 * process (default 3000); `0` means no pause. The format is checked in
 * `validateEnv`.
 */
export const releaseConfig = registerAs('release', () => ({
  sweepIntervalMs: process.env.RELEASE_SWEEP_INTERVAL_MS
    ? Number(process.env.RELEASE_SWEEP_INTERVAL_MS)
    : DEFAULT_RELEASE_SWEEP_INTERVAL_MS,
  batchPauseMs: process.env.RELEASE_BATCH_PAUSE_MS
    ? Number(process.env.RELEASE_BATCH_PAUSE_MS)
    : DEFAULT_RELEASE_BATCH_PAUSE_MS,
}));
