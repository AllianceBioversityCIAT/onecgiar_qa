import type { Assignment } from '../auth/auth.models';

/**
 * The caller leads this result type: a Lead assessor assignment for it (no type, or `all`, covers every type). The one
 * rule behind the "Lead" chip of the Results rows and the Review header, and the old-server fallback of the reader mode.
 */
export function holdsLead(assignments: readonly Assignment[], resultTypeKey: string): boolean {
  return assignments.some(
    (a) => a.role === 'LEAD_ASSESSOR' && (a.resultTypeKey === undefined || a.resultTypeKey === 'all' || a.resultTypeKey === resultTypeKey),
  );
}
