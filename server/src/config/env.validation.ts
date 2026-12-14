import { COGNITO_USERNAME_MODES } from './cognito-admin.config.js';

const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'AWS_REGION',
  'DYNAMODB_TABLE_NAME',
  'COGNITO_REGION',
  'COGNITO_USER_POOL_ID',
  'COGNITO_CLIENT_ID',
  'COGNITO_CLIENT_SECRET',
  'COGNITO_URL',
  'ALLOWED_ORIGINS',
  'REPORTING_API_URL',
  'CLARISA_API_URL',
  'CLARISA_API_KEY',
] as const;

/** The shortest `RELEASE_SWEEP_INTERVAL_MS` accepted besides 0 (off): a sweep every few ms would hammer the database. */
export const MIN_RELEASE_SWEEP_INTERVAL_MS = 1000;
/** The longest `RELEASE_SWEEP_INTERVAL_MS` accepted: a day. */
export const MAX_RELEASE_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** The shortest `PRESENCE_SWEEP_INTERVAL_MS` accepted besides 0 (off). */
export const MIN_PRESENCE_SWEEP_INTERVAL_MS = 1000;
/** The longest `PRESENCE_SWEEP_INTERVAL_MS` accepted: a day. */
export const MAX_PRESENCE_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** The longest `RELEASE_BATCH_PAUSE_MS` accepted (0 = no pause): a minute, so 40 batches still fit an hour. */
export const MAX_RELEASE_BATCH_PAUSE_MS = 60 * 1000;

/** The same bounds for `STEP_CLOSE_SWEEP_INTERVAL_MS` (changes/round-one-shared-assessment, design 7.3). */
export const MIN_STEP_CLOSE_SWEEP_INTERVAL_MS = 1000;
export const MAX_STEP_CLOSE_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** The same bounds for `REPORTING_STATE_SWEEP_INTERVAL_MS` (LRL-R-5, DD-4). */
export const MIN_REPORTING_STATE_SWEEP_INTERVAL_MS = 1000;
export const MAX_REPORTING_STATE_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** The shortest `SP_ACCESS_API_KEY` accepted (P2-3911 contract § 5). */
export const SP_ACCESS_API_KEY_MIN_LENGTH = 32;

/**
 * Parses the comma-separated `ALLOWED_ORIGINS` list. Every entry must be an
 * exact `https://` origin (no path, no trailing slash, no credentials), except
 * `http://localhost:<port>` for local development. Throws naming the entry.
 */
export function parseAllowedOrigins(raw: string): string[] {
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (entries.length === 0) {
    throw new Error('ALLOWED_ORIGINS must contain at least one origin');
  }

  for (const entry of entries) {
    if (!isAllowedOriginEntry(entry)) {
      throw new Error(
        `Invalid ALLOWED_ORIGINS entry "${entry}": expected an exact https:// origin (or http://localhost:<port>), without path or trailing slash`,
      );
    }
  }
  return entries;
}

function isAllowedOriginEntry(entry: string): boolean {
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return false;
  }
  // `origin` drops path, query, credentials and a trailing slash; requiring it
  // to equal the entry guarantees the entry is a bare origin and that the
  // exact-match comparison used by CORS can work.
  if (url.origin !== entry) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && url.hostname === 'localhost' && !!url.port;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const missing = REQUIRED_ENV_VARS.filter((key) => !config[key]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`,
    );
  }
  parseAllowedOrigins(config.ALLOWED_ORIGINS as string);
  const openApi = config.OPENAPI_ENABLED;
  if (
    openApi !== undefined &&
    openApi !== '' &&
    openApi !== 'true' &&
    openApi !== 'false'
  ) {
    throw new Error('Invalid OPENAPI_ENABLED: expected "true" or "false"');
  }
  // IAM keys of a local service user: both or neither (local development only).
  for (const keys of [
    ['DYNAMODB_ACCESS_KEY_ID', 'DYNAMODB_SECRET_ACCESS_KEY'],
    ['COGNITO_ADMIN_ACCESS_KEY_ID', 'COGNITO_ADMIN_SECRET_ACCESS_KEY'],
  ] as const) {
    const present = keys.filter((key) => !!config[key]);
    if (present.length === 1) {
      const absent = keys.find((key) => !config[key]);
      throw new Error(
        `Missing ${absent}: ${keys[0]} and ${keys[1]} go together`,
      );
    }
  }
  // Passwords, SECRET_HASH and the client secret travel to these (FR-18).
  for (const key of ['COGNITO_URL', 'COGNITO_USER_POOL_URL'] as const) {
    const value = config[key];
    if (value !== undefined && value !== '' && !isHttpsUrl(value as string)) {
      throw new Error(`Invalid ${key}: expected an https:// URL`);
    }
  }
  // The Hosted UI provider name goes into the authorize URL as is: when set,
  // it must be a name, not blank and without spaces (Cognito names have none).
  const ssoProvider = config.COGNITO_SSO_PROVIDER;
  if (
    ssoProvider !== undefined &&
    (typeof ssoProvider !== 'string' ||
      ssoProvider === '' ||
      /\s/.test(ssoProvider))
  ) {
    throw new Error(
      'Invalid COGNITO_SSO_PROVIDER: expected a provider name, not empty and without spaces',
    );
  }
  // How QA names the Cognito accounts it creates (P2-4258): a typo must not
  // silently fall back to `email`, which PROD's alias pool refuses.
  const usernameMode = config.COGNITO_USERNAME_MODE;
  if (
    usernameMode !== undefined &&
    !(COGNITO_USERNAME_MODES as readonly unknown[]).includes(usernameMode)
  ) {
    throw new Error(
      `Invalid COGNITO_USERNAME_MODE: expected ${COGNITO_USERNAME_MODES.join(' or ')}`,
    );
  }
  // Catalog sources (FR-11): their answers decide who may be granted what.
  for (const key of ['REPORTING_API_URL', 'CLARISA_API_URL'] as const) {
    if (!isHttpsUrl(config[key] as string)) {
      throw new Error(`Invalid ${key}: expected an https:// URL`);
    }
  }
  // The notification service receives the CLARISA API key.
  const notificationUrl = config.NOTIFICATION_API_URL;
  if (
    notificationUrl !== undefined &&
    notificationUrl !== '' &&
    !isHttpsUrl(notificationUrl as string)
  ) {
    throw new Error('Invalid NOTIFICATION_API_URL: expected an https:// URL');
  }
  const emailEnabled = config.NOTIFICATION_EMAIL_ENABLED;
  if (
    emailEnabled !== undefined &&
    emailEnabled !== '' &&
    emailEnabled !== 'true' &&
    emailEnabled !== 'false'
  ) {
    throw new Error(
      'Invalid NOTIFICATION_EMAIL_ENABLED: expected "true" or "false"',
    );
  }
  // Linked from the emails: an exact origin, like ALLOWED_ORIGINS entries.
  const appUrl = config.APP_URL;
  if (
    appUrl !== undefined &&
    appUrl !== '' &&
    !isAllowedOriginEntry(appUrl as string)
  ) {
    throw new Error(
      'Invalid APP_URL: expected an exact https:// origin (or http://localhost:<port>)',
    );
  }
  // Release sweep (P2-3910): whole milliseconds, 0 = off.
  const sweepInterval = config.RELEASE_SWEEP_INTERVAL_MS;
  if (
    sweepInterval !== undefined &&
    sweepInterval !== '' &&
    (!/^\d+$/.test(String(sweepInterval as string | number)) ||
      Number(sweepInterval) > MAX_RELEASE_SWEEP_INTERVAL_MS ||
      (Number(sweepInterval) !== 0 &&
        Number(sweepInterval) < MIN_RELEASE_SWEEP_INTERVAL_MS))
  ) {
    throw new Error(
      `Invalid RELEASE_SWEEP_INTERVAL_MS: expected 0 (off) or whole milliseconds from ${MIN_RELEASE_SWEEP_INTERVAL_MS} to ${MAX_RELEASE_SWEEP_INTERVAL_MS}`,
    );
  }
  // Presence sweep (changes/review-live-presence H-2): whole milliseconds, 0 = off.
  const presenceInterval = config.PRESENCE_SWEEP_INTERVAL_MS;
  if (
    presenceInterval !== undefined &&
    presenceInterval !== '' &&
    (!/^\d+$/.test(String(presenceInterval as string | number)) ||
      Number(presenceInterval) > MAX_PRESENCE_SWEEP_INTERVAL_MS ||
      (Number(presenceInterval) !== 0 &&
        Number(presenceInterval) < MIN_PRESENCE_SWEEP_INTERVAL_MS))
  ) {
    throw new Error(
      `Invalid PRESENCE_SWEEP_INTERVAL_MS: expected 0 (off) or whole milliseconds from ${MIN_PRESENCE_SWEEP_INTERVAL_MS} to ${MAX_PRESENCE_SWEEP_INTERVAL_MS}`,
    );
  }
  // Pause between two release sends (round-one-shared-assessment, FR-8): whole milliseconds, 0 = no pause.
  const batchPause = config.RELEASE_BATCH_PAUSE_MS;
  if (
    batchPause !== undefined &&
    batchPause !== '' &&
    (!/^\d+$/.test(String(batchPause as string | number)) ||
      Number(batchPause) > MAX_RELEASE_BATCH_PAUSE_MS)
  ) {
    throw new Error(
      `Invalid RELEASE_BATCH_PAUSE_MS: expected 0 (no pause) or whole milliseconds up to ${MAX_RELEASE_BATCH_PAUSE_MS}`,
    );
  }
  // Step-1 close sweep (round-one-shared-assessment): whole milliseconds, 0 = off.
  const closeSweepInterval = config.STEP_CLOSE_SWEEP_INTERVAL_MS;
  if (
    closeSweepInterval !== undefined &&
    closeSweepInterval !== '' &&
    (!/^\d+$/.test(String(closeSweepInterval as string | number)) ||
      Number(closeSweepInterval) > MAX_STEP_CLOSE_SWEEP_INTERVAL_MS ||
      (Number(closeSweepInterval) !== 0 &&
        Number(closeSweepInterval) < MIN_STEP_CLOSE_SWEEP_INTERVAL_MS))
  ) {
    throw new Error(
      `Invalid STEP_CLOSE_SWEEP_INTERVAL_MS: expected 0 (off) or whole milliseconds from ${MIN_STEP_CLOSE_SWEEP_INTERVAL_MS} to ${MAX_STEP_CLOSE_SWEEP_INTERVAL_MS}`,
    );
  }
  // Reporting-state sweep (round-2-live-result-list): whole milliseconds, 0 = off.
  const stateSweepInterval = config.REPORTING_STATE_SWEEP_INTERVAL_MS;
  if (
    stateSweepInterval !== undefined &&
    stateSweepInterval !== '' &&
    (!/^\d+$/.test(String(stateSweepInterval as string | number)) ||
      Number(stateSweepInterval) > MAX_REPORTING_STATE_SWEEP_INTERVAL_MS ||
      (Number(stateSweepInterval) !== 0 &&
        Number(stateSweepInterval) < MIN_REPORTING_STATE_SWEEP_INTERVAL_MS))
  ) {
    throw new Error(
      `Invalid REPORTING_STATE_SWEEP_INTERVAL_MS: expected 0 (off) or whole milliseconds from ${MIN_REPORTING_STATE_SWEEP_INTERVAL_MS} to ${MAX_REPORTING_STATE_SWEEP_INTERVAL_MS}`,
    );
  }
  // SP view (P2-3911): the key is a shared secret of at least 32 characters;
  // the link template must be https:// and carry the result code.
  const spKey = config.SP_ACCESS_API_KEY;
  if (
    spKey !== undefined &&
    spKey !== '' &&
    (spKey as string).length < SP_ACCESS_API_KEY_MIN_LENGTH
  ) {
    throw new Error(
      `Invalid SP_ACCESS_API_KEY: expected at least ${SP_ACCESS_API_KEY_MIN_LENGTH} characters`,
    );
  }
  const spResultUrl = config.SP_REPORTING_RESULT_URL;
  if (
    spResultUrl !== undefined &&
    spResultUrl !== '' &&
    (!isHttpsUrl(spResultUrl as string) ||
      !(spResultUrl as string).includes('{resultCode}'))
  ) {
    throw new Error(
      'Invalid SP_REPORTING_RESULT_URL: expected an https:// URL containing {resultCode}',
    );
  }
  // @akili-spec bugfix/open-in-reporting-ipsr (NFR-1)
  const spIpsrResultUrl = config.SP_REPORTING_IPSR_RESULT_URL;
  if (
    spIpsrResultUrl !== undefined &&
    spIpsrResultUrl !== '' &&
    (!isHttpsUrl(spIpsrResultUrl as string) ||
      !(spIpsrResultUrl as string).includes('{resultCode}'))
  ) {
    throw new Error(
      'Invalid SP_REPORTING_IPSR_RESULT_URL: expected an https:// URL containing {resultCode}',
    );
  }
  return config;
}
