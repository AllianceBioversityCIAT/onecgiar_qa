// UI model of the Assessors view. Built from the user-management API by `assessors.mapper.ts`.

export type TeamRole = 'Assessor' | 'Lead assessor' | 'Third-party broker' | 'PPU' | 'QA lead';
export type TeamActivity = 'week' | 'stale' | 'never';

export interface BlockedProgram {
  /** Program code (e.g. "SP05"). */
  readonly code: string;
  readonly reason: string;
  /** Display date, e.g. "12 Feb 2026". */
  readonly date: string;
  /** API exclusion id (needed to remove it). */
  readonly id?: number;
  /** `reporting` blocks come from the Reporting Tool: they are dismissed with a reason, not removed. */
  readonly origin?: 'manual' | 'reporting';
}

/** Review progress for one result type. Empty until the results module exists (no API yet). */
export interface TypeProgress {
  readonly label: string;
  readonly reviewed: number;
  readonly assigned: number;
}

/** What the invitation badge and the "Resend invitation" action show. */
export type InviteState = 'pending' | 'existing_account' | null;

export interface TeamMember {
  readonly id: string;
  readonly nick: string;
  /** First and last name joined (the API keeps them apart). */
  readonly name: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly role: TeamRole;
  /** Every result type this person covers, as Assessor or as Lead assessor (union of the two below). */
  readonly types: readonly string[];
  /** Result types they hold the ASSESSOR grant on (P2-4107: per role, never shared with leadTypes). */
  readonly assessTypes: readonly string[];
  /** Result types they hold the LEAD_ASSESSOR grant on. */
  readonly leadTypes: readonly string[];
  readonly prog: readonly TypeProgress[];
  /** Science program codes they are limited to; empty = all programs. */
  readonly programs: readonly string[];
  /** Holds a LEAD_ASSESSOR grant on at least one result type (the "Lead" chip and filter). */
  readonly lead: boolean;
  readonly blocked: readonly BlockedProgram[];
  readonly act: TeamActivity;
  /** "1 hour ago", "Never signed in"… */
  readonly last: string;
  /** Minutes since last sign-in, used to sort. */
  readonly rank: number;
  readonly invite: InviteState;
  /** Resend is allowed (active custom account, invitation sent, never signed in). */
  readonly canResend: boolean;
  readonly active: boolean;
  /** The API holds grants this screen cannot show exactly (e.g. QA lead + PPU): saving roles replaces them. */
  readonly otherRoles: boolean;
  /** The API holds no grant at all: shown as "No role" (the form still edits it as an Assessor). */
  readonly noRole: boolean;
  /** Names can change only until the first sign-in. */
  readonly namesLocked: boolean;
}

export interface RoleOption {
  readonly role: TeamRole;
  readonly description: string;
}

export const ROLE_OPTIONS: readonly RoleOption[] = [
  { role: 'Assessor', description: 'Approves and comments on fields' },
  { role: 'Lead assessor', description: 'Agrees with the program or escalates core fields to the TPB' },
  { role: 'Third-party broker', description: 'Decides escalated comments: program or assessor' },
  { role: 'PPU', description: 'Closes results at the end of the cycle' },
  { role: 'QA lead', description: 'Administers the platform' },
];

/** Roles granted per result type (Assessor, Lead assessor); the others are global. */
export const TYPE_ROLES: readonly TeamRole[] = ['Assessor', 'Lead assessor'];

export function isTypeRole(role: TeamRole): boolean {
  return TYPE_ROLES.includes(role);
}

export const ACTIVITY_LABELS: Readonly<Record<TeamActivity, string>> = {
  week: 'Active this week',
  stale: 'Inactive 3+ days',
  never: 'Never signed in',
};

/** "S. Restrepo" -> "SR". */
export function initials(name: string): string {
  return name
    .replace(/\./g, '')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function fmt(n: number): string {
  return n.toLocaleString('en-US');
}
