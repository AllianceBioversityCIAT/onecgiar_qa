import type { Assignment } from '../auth/auth.models';

/** The server stores "all result types" as '*' (`server/src/users/effective-scope.ts`); a null key is dropped there, never "all". */
const ALL_TYPES = '*';

/**
 * The caller leads this result type: a Lead assessor assignment for it (`*`, or the older `all`, covers every type; no key covers none). It is a global grant: it does not say the caller
 * leads a given timeline (see `WorklistTimeline.roles`). The one
 * rule behind the "Lead" chip of the Results rows and the Review header, and the old-server fallback of the reader mode.
 */
export function holdsLead(assignments: readonly Assignment[], resultTypeKey: string): boolean {
  return assignments.some(
    (a) => a.role === 'LEAD_ASSESSOR' && (a.resultTypeKey === ALL_TYPES || a.resultTypeKey === 'all' || a.resultTypeKey === resultTypeKey),
  );
}
