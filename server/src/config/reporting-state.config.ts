// @akili-spec escalation/round-2-live-result-list
import { registerAs } from '@nestjs/config';

/** The default pause between two Reporting-state sweeps: an hour (DD-4). */
export const DEFAULT_REPORTING_STATE_SWEEP_INTERVAL_MS = 3_600_000;

/**
 * The Reporting-state sweep (LRL-R-5, DD-4): `REPORTING_STATE_SWEEP_INTERVAL_MS`
 * is the pause between two sweeps, in milliseconds (default 3600000); `0` turns
 * the sweeper off (unit and e2e tests, local work). The format is checked in
 * `validateEnv`.
 */
export const reportingStateConfig = registerAs('reportingState', () => ({
  sweepIntervalMs: process.env.REPORTING_STATE_SWEEP_INTERVAL_MS
    ? Number(process.env.REPORTING_STATE_SWEEP_INTERVAL_MS)
    : DEFAULT_REPORTING_STATE_SWEEP_INTERVAL_MS,
}));
