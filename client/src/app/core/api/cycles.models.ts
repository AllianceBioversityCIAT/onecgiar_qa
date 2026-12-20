/**
 * Cycles and QA timelines of the admin config API (`/api/v1/cycles`, `/timelines`, ADMIN only).
 * Copied by hand from the server contracts (`docs/specs/archive/2026-10-21-admin-config--cycle-timelines/front-contract.md`,
 * `docs/specs/admin-config/timeline-edit/front-contract.md` and
 * `docs/specs/archive/2026-10-27-admin-config--timeline-step-times/front-contract.md`, Juanda): keep in sync.
 *
 * Step moments (`opensAt`, `closesAt`) are Rome wall-clock minutes `YYYY-MM-DDTHH:mm` (no offset, no
 * seconds); cycle days (`startsOn`, `endsOn`) are `YYYY-MM-DD` Rome calendar days. Keep both as strings
 * and format them with `core/domain/rome-date` (never `new Date(...)`). Instants (`createdAt`,
 * `assignedAt`) are ISO 8601 UTC.
 */

export type CycleStatus = 'draft' | 'active' | 'closed';

export interface Cycle {
  readonly id: number;
  readonly year: number;
  /** e.g. "2027 cycle". */
  readonly name: string;
  readonly status: CycleStatus;
  readonly timelineCount: number;
  /** Earliest opening over its timelines' steps; null without timelines. */
  readonly startsOn: string | null;
  readonly endsOn: string | null;
  readonly createdAt: string;
  /** PRMS phase id of this cycle; absent on an older server, null when not set. */
  readonly reportingPhaseId?: number | null;
  /** PRMS IPSR phase id of this cycle (Innovation Package links); absent on an older server, null when not set. */
  readonly reportingIpsrPhaseId?: number | null;
}

/** Workflow order; each audience at most once per timeline, in this order. */
export const STEP_AUDIENCES = ['assessors', 'programs', 'lead_assessors', 'tpb', 'ppu'] as const;
export type StepAudience = (typeof STEP_AUDIENCES)[number];

export const ASSIGNABLE_ROLES = ['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export interface DefaultStep {
  readonly position: number;
  readonly name: string;
  readonly audience: StepAudience;
  readonly round: number;
  readonly requiresLoad: boolean;
}

/**
 * One step as the front sends it: Rome moments only. The server also takes the day-only keys
 * (`opensOn` = 00:00, `closesOn` = 23:59) but never both for one boundary, and they will be dropped.
 */
export interface TimelineStepInput {
  readonly name: string;
  readonly audience: StepAudience;
  /** First open minute. */
  readonly opensAt: string;
  /** Last open minute: open until second :59 of it. */
  readonly closesAt: string;
  readonly round: number;
  readonly requiresLoad: boolean;
}

/** From the step's moments and the current Rome minute, on every read. All `upcoming` while the timeline waits for its load. */
export type StepState = 'closed' | 'in_progress' | 'upcoming';

export interface TimelineStep extends TimelineStepInput {
  readonly position: number;
  readonly state: StepState;
  /** @deprecated Date part of `opensAt`; still returned, will be dropped. */
  readonly opensOn?: string;
  /** @deprecated Date part of `closesAt`; still returned, will be dropped. */
  readonly closesOn?: string;
}

/**
 * Scope is explicit: `allPrograms: true` = every program, now and future (list empty or left
 * out); `false` needs at least one id. Same for result types. `kind` is never sent.
 */
export interface TimelineCreate {
  readonly name: string;
  readonly allPrograms: boolean;
  readonly programIds?: readonly number[];
  readonly allResultTypes: boolean;
  readonly resultTypeKeys?: readonly string[];
  /** 1 to 5, never reordered. */
  readonly steps: readonly TimelineStepInput[];
}

export type TimelineKind = 'official' | 'additional';
/**
 * `waiting_for_load`: step 1 has opened and nothing is loaded yet. It wins over the dates (even after
 * the last closing day), no step is in progress and `currentStep` is null. Show it as "waiting for
 * results to be loaded", never as live or finished. Every TEST timeline reads it once step 1 opens.
 */
export type TimelineStatus = 'scheduled' | 'waiting_for_load' | 'live' | 'finished';

/** Informational "still missing" items: show them as to-dos, never as errors. New codes may appear. */
export const READINESS = {
  NO_RESULTS_LOADED: 'NO_RESULTS_LOADED',
  NO_ASSESSOR_ASSIGNED: 'NO_ASSESSOR_ASSIGNED',
  NO_LEAD_ASSESSOR_ASSIGNED: 'NO_LEAD_ASSESSOR_ASSIGNED',
  NO_TPB_ASSIGNED: 'NO_TPB_ASSIGNED',
  NO_PPU_ASSIGNED: 'NO_PPU_ASSIGNED',
} as const;

export interface Timeline {
  readonly id: number;
  readonly cycleId: number;
  readonly name: string;
  readonly kind: TimelineKind;
  readonly allPrograms: boolean;
  /** CLARISA ids, empty when all: resolve names with the science-programs catalog. */
  readonly programIds: readonly number[];
  readonly allResultTypes: boolean;
  readonly resultTypeKeys: readonly string[];
  readonly steps: readonly TimelineStep[];
  /** Computed on every read from today in Rome: refetch to refresh. */
  readonly status: TimelineStatus;
  readonly currentStep: number | null;
  readonly nextStep: number | null;
  readonly readiness: readonly string[];
  /** Round 2 holds at least one result. Absent while the server does not send it: unknown, never "empty". */
  readonly roundTwoHasResults?: boolean;
  readonly assignedCount: Readonly<Record<AssignableRole, number>>;
  /** Starts at 1, +1 per applied edit: send it back in the next `TimelineUpdate`. */
  readonly version: number;
  /** Always `Europe/Rome`: the zone of every moment and day of the timeline. Show it, never convert. */
  readonly timeZone: string;
  readonly createdAt: string;
}

/**
 * Only the name and the two moments of a step can change; it is picked by `position` (1 to 5). A
 * boundary left out keeps its stored minute (resending a day over a stored time would rewrite it).
 */
export interface TimelineStepUpdate {
  readonly position: number;
  readonly name?: string;
  readonly opensAt?: string;
  readonly closesAt?: string;
}

/**
 * `PATCH /timelines/:id`: `version` plus only what changed (a key left out keeps its value; `null`
 * never clears). A scope change sends its flag and its list together. Steps cannot be added, dropped
 * or reordered; `kind`, `audience`, `round`, `requiresLoad` and `state` are refused.
 */
export interface TimelineUpdate {
  readonly version: number;
  readonly name?: string;
  readonly allPrograms?: boolean;
  readonly programIds?: readonly number[];
  readonly allResultTypes?: boolean;
  readonly resultTypeKeys?: readonly string[];
  readonly steps?: readonly TimelineStepUpdate[];
  /** Asked by the screen first, or resent after `TIMELINES_IN_PROGRESS_UNCONFIRMED`. */
  readonly confirmInProgress?: boolean;
}

export interface TimelineUser {
  readonly assignmentId: number;
  readonly userId: number;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly email: string;
  readonly role: AssignableRole;
  readonly assignedAt: string;
}

export interface TimelineDetail extends Timeline {
  readonly users: readonly TimelineUser[];
}

/** `error.code` values of these routes (besides the shared ones). */
export const CYCLE_ERROR = {
  CYCLES_NOT_FOUND: 'CYCLES_NOT_FOUND',
  CYCLES_YEAR_TAKEN: 'CYCLES_YEAR_TAKEN',
  CYCLES_NOT_DRAFT: 'CYCLES_NOT_DRAFT',
  CYCLES_CLOSED: 'CYCLES_CLOSED',
  TIMELINES_NOT_FOUND: 'TIMELINES_NOT_FOUND',
  TIMELINES_NAME_TAKEN: 'TIMELINES_NAME_TAKEN',
  TIMELINES_USER_NOT_ELIGIBLE: 'TIMELINES_USER_NOT_ELIGIBLE',
  TIMELINES_ASSIGNMENT_NOT_FOUND: 'TIMELINES_ASSIGNMENT_NOT_FOUND',
  /** Someone edited since it was read: reload, tell the admin and let them redo it (never auto-resend). */
  TIMELINES_VERSION_STALE: 'TIMELINES_VERSION_STALE',
  /** A question, not an error: confirm, then resend the same body with `confirmInProgress: true`. */
  TIMELINES_IN_PROGRESS_UNCONFIRMED: 'TIMELINES_IN_PROGRESS_UNCONFIRMED',
  /** Reopen step 1 (409, and the preview's `reason`): step 1 is not closed. */
  REOPEN_NOT_CLOSED: 'REOPEN_NOT_CLOSED',
  /** Reopen step 1: step 2 has closed, or a later step has started (T-12: an open step 2 alone no longer refuses). */
  REOPEN_STEP_TWO_STARTED: 'REOPEN_STEP_TWO_STARTED',
  /** Reopen step 1: step 2 is open and a science program already responded on the timeline (T-12). */
  REOPEN_PROGRAMS_RESPONDED: 'REOPEN_PROGRAMS_RESPONDED',
  /** Reopen step 1: round 2 has started for the timeline (a round-2 load, or results carried to round 2). */
  REOPEN_ROUND_TWO_STARTED: 'REOPEN_ROUND_TWO_STARTED',
} as const;

/*
 * Reopen step 1 after its close (F-060, `docs/specs/changes/reopen-step-one/design.md` § 6, Santi). ADMIN only.
 * Copied by hand from the server (`server/src/assessment/step-reopen.service.ts`,
 * `server/src/database/drizzle/schema/timeline-reopens.ts`): keep in sync.
 */

/** Why step 1 cannot be reopened now; new codes may appear (show them with a generic sentence). */
export type ReopenRefusal = 'REOPEN_NOT_CLOSED' | 'REOPEN_STEP_TWO_STARTED' | 'REOPEN_PROGRAMS_RESPONDED' | 'REOPEN_ROUND_TWO_STARTED';

/** What a reopen does (preview) or did (save): counts only, never names (NFR-5). */
export interface ReopenCounts {
  /** Results that go back to step 1 (Pending again). */
  readonly back: number;
  /** Of `back`, the ones the close had marked not finished. */
  readonly notFinished: number;
  /** Of `back`, releases not sent yet: cancelled. */
  readonly cancelled: number;
  /** Of `back`, releases already sent to Reporting: locked again (re-lock queued). */
  readonly relockQueued: number;
  /** Already Quality Assessed in Reporting: they stay final, not moved back. */
  readonly keptQaed: number;
  /** Active in another timeline of the cycle: left as they are. */
  readonly activeElsewhere: number;
}

/** `GET /timelines/:id/steps/1/reopen-preview`: no lock, no write; the save recomputes under the lock. */
export interface ReopenPreview {
  readonly eligible: boolean;
  /** Only when not eligible. */
  readonly reason?: ReopenRefusal | string;
  readonly counts: ReopenCounts;
  /** Send it back as `version` in the reopen. */
  readonly timelineVersion: number;
}

/** `POST /timelines/:id/steps/1/reopen` (`Idempotency-Key`): Rome minutes `YYYY-MM-DDTHH:mm`, like the timeline edit. */
export interface ReopenStepOneBody {
  readonly version: number;
  /** Step 1's new closing minute: from now on (`BEFORE_TODAY`). */
  readonly closesAt: string;
  /** Step 2's new opening, only when it moves (it must open after the new closing). */
  readonly step2OpensAt?: string;
}

/** 200 of the reopen: the counts at save time (they may differ from the preview) and the whole timeline. */
export interface ReopenOutcome {
  readonly reopenId: number;
  readonly counts: ReopenCounts;
  readonly timeline: Timeline;
}

/** Written once Reporting answered every re-lock. */
export interface ReopenSettledCounts {
  readonly relocked: number;
  readonly notRelocked: number;
  readonly relockSuperseded: number;
}

/** A result Reporting refused to lock again: it stays released (FR-5). */
export interface ReopenNotRelocked {
  readonly resultCode: number;
  /**
   * A reason code, never a sentence (NFR-5): Reporting's own (`not_submitted`, `other_phase`…, cut to 32 characters), or
   * `qaed_in_reporting` when Reporting had already made the result Quality Assessed. `null` when none was stored.
   */
  readonly reason: string | null;
}

/**
 * `GET /timelines/:id/reopens/latest`: the latest reopen of step 1 until the next close, else `null`.
 * Poll it every 30 s while `pendingRelocks > 0` (up to 15 min, NFR-2).
 */
export interface ReopenLatest {
  readonly reopenId: number;
  /** ISO 8601 UTC instant. */
  readonly createdAt: string;
  readonly counts: ReopenCounts;
  readonly settledCounts: ReopenSettledCounts | null;
  readonly pendingRelocks: number;
  readonly notRelocked: readonly ReopenNotRelocked[];
}
