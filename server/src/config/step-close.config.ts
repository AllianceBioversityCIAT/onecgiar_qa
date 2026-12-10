import { registerAs } from '@nestjs/config';

/** The default pause between two step-close sweeps. */
export const DEFAULT_STEP_CLOSE_SWEEP_INTERVAL_MS = 60_000;

/**
 * The step-1 close sweep (spec changes/round-one-shared-assessment, design
 * 7.3): `STEP_CLOSE_SWEEP_INTERVAL_MS` is the pause between two sweeps, in
 * milliseconds (default 60000); `0` turns the sweeper off (unit and e2e tests,
 * local work). The format is checked in `validateEnv`.
 */
export const stepCloseConfig = registerAs('stepClose', () => ({
  sweepIntervalMs: process.env.STEP_CLOSE_SWEEP_INTERVAL_MS
    ? Number(process.env.STEP_CLOSE_SWEEP_INTERVAL_MS)
    : DEFAULT_STEP_CLOSE_SWEEP_INTERVAL_MS,
}));
