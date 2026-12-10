// @akili-spec changes/round-one-shared-assessment
// The guard of the opt-in MySQL spec of the step-1 close (`step-close.mysql.spec.ts`).
// Pure: it judges the connection URL only and never connects, so it is checked by a
// spec that always runs (`step-close.it-guard.spec.ts`) and every check happens
// before the MySQL spec writes a single row (G-1: never TEST, never PROD).

/**
 * The only hosts a scratch run may use. `docs/infrastructure.md` (sections 2 and 6)
 * names the shared dev MySQL (`192.168.20.210`, schema `qadb`) and says "TEST/PROD
 * instances to confirm", so no TEST or PROD database host is documented to deny by
 * name: anything that is not this machine is refused, which covers them whatever
 * their name turns out to be. UNVERIFIED: confirm the TEST/PROD hosts at source.
 */
const LOCAL_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
]);

/** A scratch schema is named `<anything>_it`; "test" in a name proves nothing (`qatest` is TEST). */
const SCRATCH_SCHEMA = /_it$/i;

/**
 * Returns why the URL may not be used for the opt-in run, or `null` when it may.
 * The message never carries the user or the password of the URL.
 */
export function refuseScratchDatabase(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'refusing to run: ASSESSMENT_IT_DATABASE_URL is not a valid URL';
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!LOCAL_HOSTS.has(host)) {
    return `refusing to run against host "${host}": only localhost, 127.0.0.1 or ::1 are allowed (never the shared dev, TEST or PROD hosts)`;
  }
  let schemaName: string;
  try {
    schemaName = decodeURIComponent(parsed.pathname.slice(1));
  } catch {
    return 'refusing to run: the schema name of ASSESSMENT_IT_DATABASE_URL is not valid';
  }
  if (!SCRATCH_SCHEMA.test(schemaName)) {
    return `refusing to run against schema "${schemaName}": a scratch schema name must end in _it (for example qa_it)`;
  }
  return null;
}
