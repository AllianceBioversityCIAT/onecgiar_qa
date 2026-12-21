// @akili-spec assessment/step-1-assessment
import { RoleCode } from '../users/permissions.js';
import { pickDefaultTimeline } from './default-timeline.js';
import { Inject, Injectable } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { TimelineNotFoundError } from '../admin-config/admin-config.errors.js';
import { nowInRome, QA_TIME_ZONE } from '../admin-config/rome-date.js';
import type { StepAudience } from '../admin-config/timelines/default-steps.js';
import {
  viewTimeline,
  type TimelineStepState,
} from '../admin-config/timelines/timeline-view.js';
import {
  TIMELINE_LOADS,
  type TimelineLoads,
} from '../admin-config/timelines/timeline-loads.js';
import type { TimelineKind } from '../database/drizzle/schema/timelines.js';
import { AuthorizationService } from '../users/authorization.service.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { Permission } from '../users/permissions.js';
import { InvalidListQueryError } from '../users/users.errors.js';
import { QA_STATUS_LABELS, QA_STATUSES, type QaStatus } from './qa-status.js';
import {
  audienceStepState,
  currentStepPositionsOf,
  enabledReviewerRows,
  programsAnswerableFor,
  programsStepStarted,
  liveReviewerRow,
  roleStepState,
  type StepTiming,
} from './role-steps.js';
import { KP_TYPE_KEY } from '../ingestion/kp-classifier.js';
import { reviewerAuthor, type ReviewerAuthor } from './assessment-view.js';
import { resolveAccess, writeDecision, type WorklistAccess } from './scope.js';
import {
  decodeWorklistCursor,
  encodeWorklistCursor,
} from './worklist-cursor.js';
import {
  WORKLIST_STORE,
  type SortDirection,
  type WorklistKpTypeCount,
  type WorklistRecord,
  type WorklistScope,
  type LeadPendingFilter,
  type WorklistSortKey,
  type WorklistStatusCount,
  type WorklistStore,
  type WorklistTimeline,
} from './worklist.store.js';

/**
 * changes/worklist-kp-type-melia (KPM-R-6, design 7.5): one option per key. The
 * label is the most frequent stored spelling (case-exact); a tie goes to the
 * first by code unit (`a < b`, never `localeCompare`). Sorted by label, then key.
 */
function kpTypeOptions(
  groups: readonly WorklistKpTypeCount[],
): Array<{ key: string; label: string }> {
  const best = new Map<string, WorklistKpTypeCount>();
  for (const group of groups) {
    const current = best.get(group.typeKey);
    if (
      current === undefined ||
      group.count > current.count ||
      (group.count === current.count && group.type < current.type)
    ) {
      best.set(group.typeKey, group);
    }
  }
  return [...best.values()]
    .map((group) => ({ key: group.typeKey, label: group.type }))
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }) ||
        a.key.localeCompare(b.key),
    );
}

export const DEFAULT_WORKLIST_LIMIT = 25;
export const MAX_WORKLIST_LIMIT = 100;

export interface WorklistStepView {
  position: number;
  name: string;
  opensAt: string;
  closesAt: string;
  state: string;
}

/**
 * @akili-spec changes/worklist-timeline-steps (design 3, DD-1..DD-3): a step of
 * the timeline as the timeline's own date state reads it, the same for every
 * caller (never the caller's own step).
 */
export interface WorklistTimelineStepView {
  position: number;
  name: string;
  audience: StepAudience;
  opensAt: string;
  closesAt: string;
  status: TimelineStepState;
}

export interface WorklistTimelineOption {
  id: number;
  name: string;
  kind: TimelineKind;
  roles: string[];
  /**
   * The step of the caller's role in force (F-036): of the caller's reviewer
   * roles, the one whose step is in progress, else the next to open, else the
   * last that closed. One role = that role's step, as before.
   */
  step: WorklistStepView | null;
  /** F-036: the step of each reviewer role of the caller, in step order (a Lead: ASSESSOR step 1 and LEAD_ASSESSOR step 3). */
  roleSteps: (WorklistStepView & { role: string })[];
  /** changes/worklist-timeline-steps (FR-1): every step of the timeline, by position, always present. */
  steps: WorklistTimelineStepView[];
  /**
   * changes/move-ahead-early (design 7.4, S-6, DD-8): present, as `true`, only
   * on a timeline holding a membership moved early, so the front can explain why
   * rows are writable while a role step reads `upcoming`. Absent otherwise.
   */
  earlyOpen?: true;
  /**
   * changes/round-two-sync-guard (RSG-R-5, DD-3): the timeline holds at least
   * one round-2 membership of any state, whatever the caller scope. Optional on
   * the contract: a reader that does not know it treats absent as unknown.
   */
  roundTwoHasResults?: boolean;
}

/**
 * F-036: the step in force among the caller's role steps: one in progress,
 * else the earliest upcoming, else the last closed.
 */
function stepInForce<T extends WorklistStepView>(
  steps: readonly T[],
): T | null {
  return (
    steps.find((step) => step.state === 'in_progress') ??
    steps.find((step) => step.state === 'upcoming') ??
    steps.at(-1) ??
    null
  );
}

export interface WorklistTimelines {
  timelines: WorklistTimelineOption[];
  defaultTimelineId: number | null;
  timeZone: string;
}

export interface WorklistQuery {
  statuses?: readonly QaStatus[];
  programIds?: readonly number[];
  /** @akili-spec changes/worklist-assessor-filter (WAF-R-1): user ids; a row matches when its "Assessed by" holds one of them. */
  assessorIds?: readonly number[];
  resultTypeKeys?: readonly string[];
  /** changes/worklist-kp-type-melia (KPM-R-4): KP type keys; empty or absent = no filter. */
  kpTypeKeys?: readonly string[];
  /** changes/worklist-kp-type-melia (KPM-R-5): `true` lists only MELIA KP rows. */
  melia?: boolean;
  /** changes/result-origin-new-updated (DD-3): `new` = `is_replicated` false, `updated` = true; unknown rows match neither. */
  origins?: readonly ('new' | 'updated')[];
  /** changes/lead-round-two-worklist-counts (LWC-R-3): OR of the kinds; `none` = a round-2 row with nothing left to decide. */
  leadPending?: readonly LeadPendingFilter[];
  /** @akili-spec changes/lead-unsent-escalation-warning (LUE-R-3): `true` lists only the rows the Lead escalated and has not sent to the TPB. */
  unsent?: boolean;
  q?: string;
  sort?: WorklistSortKey;
  dir?: SortDirection;
  limit?: number;
  cursor?: string;
}

export interface WorklistKp {
  type: string | null;
  typeKey: string | null;
  isMelia: boolean | null;
  group: string | null;
}

export interface WorklistRow {
  membershipId: number;
  resultCode: number;
  title: string | null;
  /** F-036: the membership's round; the view link passes it as `round`, so each row opens its own round. */
  round: number;
  /** FR-6: a round-2 re-entry with changed fields; the keys never leave the store (DD-11). */
  updated: boolean;
  /** changes/result-origin-new-updated (ROU-R-3): Reporting's `is_replicated` read at load; `null` = unknown. Always present. */
  isReplicated: boolean | null;
  program: { id: number; code: string; name: string };
  resultType: { key: string; label: string };
  /** changes/worklist-kp-type-melia (KPM-R-3): the stored KP facts on a KP row, `null` on any other row. */
  kp: WorklistKp | null;
  comments: number;
  /**
   * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-1, DD-9): the
   * Lead's round-2 comments of the row by kind, on every row and for every
   * caller (the front decides who sees it); zeros on any other row.
   */
  leadPending: WorklistLeadPending;
  /**
   * @akili-spec changes/lead-unsent-escalation-warning (LUE-R-2): the Lead
   * escalated a comment of this round-2 row and has not clicked Finish, so the
   * TPB does not see it yet. On every row and for every caller.
   */
  leadUnsent: boolean;
  /** P2-3911: non-withdrawn comments the Science Program accepted, accepted with a comment, or disagreed with. */
  answeredBySp: number;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-5, design 6, 7.10): every
   * reviewer of a round-1 result in order of first action (who validated, commented
   * or signed off; never one who only opened it); a round-2 row lists its finisher.
   * `admin: true` when a QA Admin acted as the role. Empty when nobody wrote yet.
   */
  assessedBy: ReviewerAuthor[];
  status: QaStatus | null;
  canOpen: boolean;
  readOnlyReason: string | null;
}

/** The Lead's round-2 comments of one row (changes/lead-round-two-worklist-counts). */
export interface WorklistLeadPending {
  /** Comments the program disagreed with that the Lead still has to decide. */
  disagreed: number;
  /** Accepted comments on an unchanged core field with no Lead decision. */
  acceptedUnchanged: number;
  /** Accepted comments on a changed core field with no Lead decision. */
  acceptedChanged: number;
}

/** The Lead's round-2 comments over the caller scope (changes/lead-round-two-worklist-counts). */
export interface WorklistLeadComments {
  disagreedPending: number;
  acceptedUnchangedPending: number;
  /** Decided by the Lead, approved, or the Lead review finished (S-1, Q-1, Q-6). */
  decided: number;
  /** `disagreedPending + acceptedUnchangedPending + decided` (design 7). */
  total: number;
}

export interface WorklistCounters {
  /** QA status `pending`. */
  pending: number;
  /** `quality_assessed`, `returned_to_program` and `clarification_requested`. */
  finished: number;
  /** Every membership of the scope, Auto-validated included (F-010); filters ignored. */
  total: number;
  /** F-010: the Auto-validated memberships among `total` (not assessed, never pending nor finished). */
  autoValidated: number;
  /**
   * The memberships of `total` by QA status, every status present (0 when
   * none). Same scope as `total`: filters and the page do not change it.
   */
  byStatus: Record<QaStatus, number>;
  /**
   * @akili-spec changes/lead-round-two-counts (RTL-R-1..3): the Lead's round-2
   * work by result state. Same scope as `total` and every caller kind gets it;
   * filters and the page do not change it.
   */
  roundTwoLead: WorklistRoundTwoLead;
  /**
   * @akili-spec changes/lead-round-two-worklist-counts (LWC-R-2): the Lead's
   * comments to decide over the round-2 rows of the scope. Same scope as
   * `total`; every caller gets it, filters and the page do not change it.
   */
  leadComments: WorklistLeadComments;
}

/** The Lead's round-2 outcomes over the caller scope (changes/lead-round-two-counts). */
export interface WorklistRoundTwoLead {
  /** Round-2 memberships whose Lead row ended `quality_assessed`. */
  validated: number;
  /** Round-2 memberships whose Lead row ended `escalated` (whatever the TPB/PPU did after). */
  escalated: number;
  /** Round-2 memberships still open and pending with no finished Lead row. */
  notYetAssessed: number;
  /**
   * @akili-spec changes/lead-unsent-escalation-warning (LUE-R-1): round-2
   * memberships, open and pending, where the Lead escalated a live comment and
   * has not finished: the TPB does not see them until the Lead clicks Finish.
   */
  unsent: number;
}

/** Every QA status at 0: the empty `byStatus`. */
export function emptyByStatus(): Record<QaStatus, number> {
  return Object.fromEntries(QA_STATUSES.map((key) => [key, 0])) as Record<
    QaStatus,
    number
  >;
}

export interface WorklistPage {
  rows: WorklistRow[];
  nextCursor: string | null;
  counters: WorklistCounters;
  writable: boolean;
  /** FR-1: the caller is assigned but no enabled role of theirs has a worklist. */
  noActiveRole: boolean;
}

export interface WorklistOptions {
  programs: Array<{ id: number; code: string; name: string }>;
  resultTypes: Array<{ key: string; label: string }>;
  statuses: Array<{ key: QaStatus; label: string }>;
  /** changes/worklist-kp-type-melia (KPM-R-6): the KP types of the caller's scope, sorted by label. */
  kpTypes: Array<{ key: string; label: string }>;
  /** @akili-spec changes/worklist-assessor-filter (WAF-R-2): the users in "Assessed by" of a row in scope; nickname only, never an email. */
  assessors: Array<{ id: number; nickname: string | null }>;
}

const FINISHED_STATUSES: readonly QaStatus[] = [
  'quality_assessed',
  // F-034: finished with comments, step 2 not started yet. A round-1 SIGN-OFF also reads
  // `assessed` while its assessment is still `pending`: that one is NOT finished
  // (design 7.6, P-22), see `isSignoffAssessed`.
  'assessed',
  'returned_to_program',
  'clarification_requested',
  // Round-2 FR-14: the Lead's review has ended.
  'pending_tpb_review',
  // P2-3916: the TPB's review has ended too.
  'pending_ppu',
  // P2-3917: so has an Unresolved one's (only the PPU's work is left).
  'unresolved',
  // @akili-spec escalation/round-2-live-result-list (D-2): a result Reporting no longer holds is no pending work.
  'removed',
  'removed_not_submitted',
];

/**
 * P2-3916 (FR-2): a TPB's counters. Its work is the results Pending for TPB
 * review; it has finished one once it ends Quality Assessed or Pending PPU.
 */
const TPB_PENDING_STATUSES: readonly QaStatus[] = ['pending_tpb_review'];
const TPB_FINISHED_STATUSES: readonly QaStatus[] = [
  'quality_assessed',
  'pending_ppu',
  'unresolved',
];

/**
 * P2-3917 (FR-10): a PPU's counters. Its work is Pending PPU and Unresolved;
 * it has finished a result once it ends Quality Assessed.
 */
const PPU_PENDING_STATUSES: readonly QaStatus[] = ['pending_ppu', 'unresolved'];
const PPU_FINISHED_STATUSES: readonly QaStatus[] = ['quality_assessed'];

/**
 * @akili-spec changes/round-one-shared-assessment (design 7.6, P-22): the `assessed`
 * that a round-1 sign-off gives. Its assessment is still `pending`, unlike the
 * F-034 `assessed` (ended `returned`), so it stays out of the finished count and
 * is still pending work while step 1 is open.
 */
export function isSignoffAssessed(group: WorklistStatusCount): boolean {
  return group.status === 'assessed' && group.assessmentStatus === 'pending';
}

/**
 * changes/lead-round-two-worklist-counts (LWC-R-2, design 7): the Lead's comment
 * totals over every group. The store already turned MySQL's string `SUM`s into
 * numbers; an absent field reads 0. `total` is computed here, from its parts.
 */
function leadComments(groups: WorklistStatusCount[]): WorklistLeadComments {
  const add = (pick: (group: WorklistStatusCount) => number | undefined) =>
    groups.reduce((n, group) => n + (pick(group) ?? 0), 0);
  const disagreedPending = add((group) => group.leadDisagreedPending);
  const acceptedUnchangedPending = add(
    (group) => group.leadAcceptedUnchangedPending,
  );
  const decided = add((group) => group.leadDecided);
  return {
    disagreedPending,
    acceptedUnchangedPending,
    decided,
    total: disagreedPending + acceptedUnchangedPending + decided,
  };
}

@Injectable()
export class WorklistService {
  constructor(
    @Inject(WORKLIST_STORE) private readonly store: WorklistStore,
    @Inject(TIMELINE_LOADS) private readonly loads: TimelineLoads,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    private readonly authorization: AuthorizationService,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /**
   * FR-3: the timelines of the active cycle the caller may read a worklist
   * from (ADMIN: all; otherwise those with an enabled reviewer row), and the
   * default (the official one, else the earliest step-1 opening). A caller with
   * no reviewer row on a timeline reads its live step (`liveReviewerRow`). Two
   * statements: the timelines, then which of them hold a load.
   */
  async timelines(user: AuthenticatedUser): Promise<WorklistTimelines> {
    const all = await this.store.findTimelines(user.id);
    const admin = this.authorization.can(user, Permission.ADMIN_ACCESS);
    const offered = all
      .map((timeline) => ({
        timeline,
        access: resolveAccess(user, timeline.roleCodes, admin),
      }))
      .filter(({ access }) => admin || access.reviewerRows.length > 0);
    const withLoad =
      offered.length === 0
        ? new Set<number>()
        : await this.loads.withLoad(offered.map(({ timeline }) => timeline.id));
    const now = nowInRome(this.clock());

    const options = offered.map(({ timeline, access }) => {
      const timing: StepTiming = {
        steps: timeline.steps,
        now,
        hasLoad: withLoad.has(timeline.id),
      };
      // F-096 (DD-1): the timeline's own state per step, once per timeline.
      const timelineStates = viewTimeline({
        steps: timing.steps,
        assignedRoles: [],
        now: timing.now,
        hasLoad: timing.hasLoad,
      }).stepStates;
      const stepOf = (audience: string | null): WorklistStepView | null => {
        const step = timeline.steps.find((s) => s.audience === audience);
        const roleRow = enabledReviewerRows().find(
          (row) => row.audience === audience,
        );
        const state =
          step === undefined || roleRow === undefined
            ? null
            : roleStepState(roleRow, timing);
        return step === undefined || state === null
          ? null
          : {
              position: step.position,
              name: step.name,
              opensAt: step.opensAt,
              closesAt: step.closesAt,
              state: state.state,
            };
      };
      const roleSteps = access.reviewerRows.flatMap((row) => {
        const step = stepOf(row.audience);
        return step === null ? [] : [{ role: row.role as string, ...step }];
      });
      // No reviewer row (an Admin that only reads): the step that is live on
      // this timeline now, so a batch past step 1 does not read as Closed.
      const inForce =
        access.reviewerRows.length === 0
          ? stepOf(liveReviewerRow(timing)?.audience ?? null)
          : stepInForce(roleSteps);
      const option: WorklistTimelineOption = {
        id: timeline.id,
        name: timeline.name,
        kind: timeline.kind,
        roles: [
          ...access.reviewerRows.map((row) => row.role as string),
          ...(admin ? ['ADMIN'] : []),
        ],
        step:
          inForce === null
            ? null
            : {
                position: inForce.position,
                name: inForce.name,
                opensAt: inForce.opensAt,
                closesAt: inForce.closesAt,
                state: inForce.state,
              },
        roleSteps,
        steps: timeline.steps.map((step) => ({
          position: step.position,
          name: step.name,
          audience: step.audience,
          opensAt: step.opensAt,
          closesAt: step.closesAt,
          status: timelineStates[step.position],
        })),
        ...(timeline.movedEarly === true ? { earlyOpen: true as const } : {}),
        roundTwoHasResults: timeline.roundTwoHasResults === true,
      };
      return { option, opensAt: timeline.steps[0]?.opensAt ?? '' };
    });
    options.sort(
      (a, b) =>
        (a.opensAt < b.opensAt ? -1 : a.opensAt > b.opensAt ? 1 : 0) ||
        a.option.id - b.option.id,
    );
    const timelines = options.map(({ option }) => option);
    return {
      timelines,
      defaultTimelineId: pickDefaultTimeline(timelines),
      timeZone: QA_TIME_ZONE,
    };
  }

  /**
   * FR-1, FR-3..FR-7, FR-19: one page of the worklist. Statements: the
   * timeline and the caller's rows, whether it holds a load, the page, the
   * counters; four, whatever the page or the size (NFR-1). Nothing is counted
   * or fetched per row.
   */
  async list(
    user: AuthenticatedUser,
    timelineId: number,
    query: WorklistQuery = {},
  ): Promise<WorklistPage> {
    const sort = query.sort ?? 'code';
    const dir = query.dir ?? 'asc';
    const limit = query.limit ?? DEFAULT_WORKLIST_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_WORKLIST_LIMIT) {
      throw new InvalidListQueryError('limit');
    }
    const cursor =
      query.cursor === undefined
        ? null
        : decodeWorklistCursor(query.cursor, { sort, dir });

    const { timeline, admin, access } = await this.offered(user, timelineId);
    if (!admin && access.reviewerRows.length === 0) {
      // Assigned, but no enabled role with a live grant (FR-1): empty, not 403.
      return {
        rows: [],
        nextCursor: null,
        counters: {
          pending: 0,
          finished: 0,
          total: 0,
          autoValidated: 0,
          byStatus: emptyByStatus(),
          roundTwoLead: {
            validated: 0,
            escalated: 0,
            notYetAssessed: 0,
            unsent: 0,
          },
          leadComments: {
            disagreedPending: 0,
            acceptedUnchangedPending: 0,
            decided: 0,
            total: 0,
          },
        },
        writable: false,
        noActiveRole: true,
      };
    }

    const hasLoad = (await this.loads.withLoad([timeline.id])).has(timeline.id);
    const statuses = query.statuses ?? [];
    const { scope, timing } = this.scopeFor(
      user,
      timeline,
      access,
      statuses,
      hasLoad,
    );
    const [programs, resultTypes] = await Promise.all([
      this.catalog.listSciencePrograms(),
      this.catalog.listResultTypes(),
    ]);
    const programOrder = [...programs]
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
          a.id - b.id,
      )
      .map((program) => program.id);
    const resultTypeOrder = [...resultTypes]
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
          a.key.localeCompare(b.key),
      )
      .map((type) => type.key);

    const q = query.q?.trim();
    const [records, groups] = await Promise.all([
      this.store.findPage({
        ...scope,
        filters: {
          statuses,
          programIds: query.programIds ?? [],
          resultTypeKeys: query.resultTypeKeys ?? [],
          kpTypeKeys: [...new Set(query.kpTypeKeys ?? [])],
          meliaOnly: query.melia === true,
          origins: [...new Set(query.origins ?? [])],
          // @akili-spec changes/worklist-assessor-filter (WAF-R-1)
          assessorIds: [...new Set(query.assessorIds ?? [])],
          // @akili-spec changes/lead-round-two-worklist-counts (LWC-R-3)
          leadPending: [...new Set(query.leadPending ?? [])],
          // @akili-spec changes/lead-unsent-escalation-warning (LUE-R-3)
          unsentOnly: query.unsent === true,
          q: q ? q : null,
        },
        sort: { key: sort, dir, programOrder, resultTypeOrder },
        after:
          cursor === null
            ? null
            : {
                value: cursor.v,
                resultCode: cursor.c,
                membershipId: cursor.i,
              },
        take: limit + 1,
      }),
      // F-010: the counters ignore the filters, Auto-validated included.
      this.store.countByStatus({ ...scope, hideAutoValidated: false }),
    ]);

    const page = records.slice(0, limit);
    // P2-3916: a caller whose only rows are TPB rows counts its own work (an Admin keeps the general counters).
    const tpbOnly =
      !admin &&
      access.reviewerRows.length > 0 &&
      access.reviewerRows.every((row) => row.role === RoleCode.TPB);
    // P2-3917: likewise for a PPU.
    const ppuOnly =
      !admin &&
      access.reviewerRows.length > 0 &&
      access.reviewerRows.every((row) => row.role === RoleCode.PPU);
    const last = page[page.length - 1];
    const programById = new Map(programs.map((p) => [p.id, p]));
    const typeByKey = new Map(resultTypes.map((t) => [t.key, t]));
    const sumWhere = (keep: (group: WorklistStatusCount) => boolean) =>
      groups.filter(keep).reduce((total, group) => total + group.count, 0);
    const sum = (wanted: readonly (QaStatus | null)[]) =>
      sumWhere((group) => wanted.includes(group.status));
    return {
      rows: page.map((record) =>
        this.toRow(record, access, timing, programById, typeByKey),
      ),
      nextCursor:
        records.length > limit && last !== undefined
          ? encodeWorklistCursor({
              s: sort,
              d: dir,
              v: last.sortValue,
              c: last.resultCode,
              i: last.membershipId,
            })
          : null,
      counters: {
        pending:
          ppuOnly || tpbOnly
            ? sum(ppuOnly ? PPU_PENDING_STATUSES : TPB_PENDING_STATUSES)
            : // Design 7.6: a sign-off ends nothing, so it is still pending work in step 1; `not_finished` is the Admin's pending only.
              sumWhere(
                (group) =>
                  group.status === 'pending' ||
                  isSignoffAssessed(group) ||
                  (admin && group.status === 'not_finished'),
              ),
        finished:
          ppuOnly || tpbOnly
            ? sum(ppuOnly ? PPU_FINISHED_STATUSES : TPB_FINISHED_STATUSES)
            : sumWhere(
                (group) =>
                  group.status !== null &&
                  FINISHED_STATUSES.includes(group.status) &&
                  !isSignoffAssessed(group),
              ),
        total: groups.reduce((total, group) => total + group.count, 0),
        autoValidated: sum(['auto_validated']),
        byStatus: groups.reduce((byStatus, group) => {
          if (group.status !== null) byStatus[group.status] += group.count;
          return byStatus;
        }, emptyByStatus()),
        // changes/lead-round-two-counts: summed over every group, an absent field reads 0.
        roundTwoLead: {
          validated: groups.reduce(
            (n, group) => n + (group.leadValidated ?? 0),
            0,
          ),
          escalated: groups.reduce(
            (n, group) => n + (group.leadEscalated ?? 0),
            0,
          ),
          notYetAssessed: groups.reduce(
            (n, group) => n + (group.leadNotYet ?? 0),
            0,
          ),
          unsent: groups.reduce((n, group) => n + (group.leadUnsent ?? 0), 0),
        },
        // changes/lead-round-two-worklist-counts (LWC-R-2): `total` has one source, the sum of its three parts (design 7).
        leadComments: leadComments(groups),
      },
      writable: access.reviewerRows.some((row) =>
        enabledReviewerRows().some((candidate) => {
          if (candidate.role !== row.role) return false;
          const state = roleStepState(candidate, timing)?.state;
          // changes/move-ahead-early (design 7.4): an `earlyOpen` role whose step
          // is upcoming writes the moved memberships of a timeline that holds some.
          return (
            state === 'in_progress' ||
            (state === 'upcoming' &&
              candidate.earlyOpen === true &&
              timeline.movedEarly === true)
          );
        }),
      ),
      noActiveRole: false,
    };
  }

  /**
   * The filter options of the worklist (FR-4): the programs and result types
   * inside the caller's scope, and every status. No per-row work: the catalog
   * lookups, the load check of the scope's timing and the two assessor reads
   * (changes/worklist-assessor-filter, WAF-R-2). An assigned caller with no
   * enabled role gets empty lists, like the page.
   */
  async options(
    user: AuthenticatedUser,
    timelineId: number,
  ): Promise<WorklistOptions> {
    const { timeline, admin, access } = await this.offered(user, timelineId);
    const [programs, resultTypes] = await Promise.all([
      this.catalog.listSciencePrograms(),
      this.catalog.listResultTypes(),
    ]);
    const rows = access.reviewerRows;
    if (!admin && rows.length === 0) {
      return {
        programs: [],
        resultTypes: [],
        statuses: [],
        kpTypes: [],
        assessors: [],
      };
    }
    // Design 7.5, P-14: a timeline with a `timeline_results` row has a load, and
    // with none the statement returns nothing whatever the windows say, so
    // `withLoad` is not asked: options adds one statement, not two.
    const { scope } = this.scopeFor(user, timeline, access, [], true);
    const kpTypes = kpTypeOptions(await this.store.kpTypes(scope));
    // @akili-spec changes/worklist-assessor-filter (WAF-R-2, DD-2): the users of the rows in scope, filters ignored, Auto-validated included.
    const found = await this.store.findAssessors(scope);
    const byName = (name: string | null) => name?.toLowerCase() ?? null;
    const assessors = found
      .map(({ id, nickname }) => ({ id, nickname }))
      .sort((x, y) => {
        const nx = byName(x.nickname);
        const ny = byName(y.nickname);
        if (nx !== ny) {
          if (nx === null) return 1;
          if (ny === null) return -1;
          return nx < ny ? -1 : 1;
        }
        return x.id - y.id;
      });
    const programAllowed = (id: number) =>
      admin ||
      rows.some((row) =>
        row.programs.mode === 'all'
          ? !row.programs.excluded.includes(id)
          : row.programs.ids.includes(id),
      );
    const typeAllowed = (key: string) =>
      admin ||
      rows.some(
        (row) => row.resultTypes === 'all' || row.resultTypes.includes(key),
      );
    return {
      programs: programs
        .filter((program) => programAllowed(program.id))
        .map(({ id, code, name }) => ({ id, code, name })),
      resultTypes: resultTypes
        .filter((type) => typeAllowed(type.key))
        .map((type) => ({ key: type.key, label: type.name })),
      statuses: QA_STATUSES.map((key) => ({
        key,
        label: QA_STATUS_LABELS[key],
      })),
      kpTypes,
      assessors,
    };
  }

  /**
   * The store scope of a caller on a timeline and the step timing it was built
   * from: the page and the options read the same memberships (design 7.5).
   */
  private scopeFor(
    user: AuthenticatedUser,
    timeline: WorklistTimeline,
    access: WorklistAccess,
    statuses: readonly QaStatus[],
    hasLoad: boolean,
  ): { scope: WorklistScope; timing: StepTiming } {
    const timing: StepTiming = {
      steps: timeline.steps,
      now: nowInRome(this.clock()),
      hasLoad,
    };
    const scope: WorklistScope = {
      timelineId: timeline.id,
      userId: user.id,
      access,
      ...currentStepPositionsOf(timeline.steps),
      clarificationWindowOpen:
        audienceStepState('programs', timing) === 'in_progress',
      // @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): the rows stamped moved read it per row (SQL).
      clarificationWindowEarly: programsAnswerableFor(
        audienceStepState('programs', timing),
        true,
      ),
      // P2-3917 (DD-P5): Pending PPU reads Unresolved once step 5 is closed.
      ppuStepClosed: audienceStepState('ppu', timing) === 'closed',
      // F-034: a returned assessment reads Assessed until the program sees its comments.
      programsStepStarted: programsStepStarted(timing),
      // changes/lead-round-two-worklist-counts (DD-11): the Lead step's state, from the loaded timing (no statement).
      leadStepState: audienceStepState('lead_assessors', timing),
      // FR-4 as amended by F-010: listed with no status filter; a status filter
      // that does not name it leaves it out like any other status.
      hideAutoValidated:
        statuses.length > 0 && !statuses.includes('auto_validated'),
    };
    return { scope, timing };
  }

  /** FR-3: the timeline when it is offered to the caller (ADMIN: any of the active cycle; otherwise one they are assigned to), else the 404. */
  private async offered(user: AuthenticatedUser, timelineId: number) {
    const [timeline] = await this.store.findTimelines(user.id, timelineId);
    if (!timeline) throw new TimelineNotFoundError(timelineId);
    const admin = this.authorization.can(user, Permission.ADMIN_ACCESS);
    // No assignment and no admin right: the timeline is not offered (FR-3).
    if (!admin && timeline.roleCodes.length === 0) {
      throw new TimelineNotFoundError(timelineId);
    }
    return {
      timeline,
      admin,
      access: resolveAccess(user, timeline.roleCodes, admin),
    };
  }

  private toRow(
    record: WorklistRecord,
    access: WorklistAccess,
    timing: StepTiming,
    programs: Map<number, { id: number; code: string; name: string }>,
    types: Map<string, { key: string; name: string }>,
  ): WorklistRow {
    const program = programs.get(record.programId);
    const decision = writeDecision(
      access,
      {
        resultType: record.resultTypeKey,
        programId: record.programId,
        round: record.round,
        status: record.membershipStatus,
        ended: record.ended,
        endReason: record.endReason,
        leadEscalated: record.leadEscalated,
        tpbEscalated: record.tpbEscalated,
        ppuStraight: record.ppuStraight,
        movedEarly: record.movedEarly === true,
      },
      timing,
    );
    return {
      membershipId: record.membershipId,
      resultCode: record.resultCode,
      title: record.title,
      round: record.round,
      updated: record.updated,
      isReplicated: record.isReplicated ?? null,
      program: {
        id: record.programId,
        code: program?.code ?? String(record.programId),
        name: program?.name ?? String(record.programId),
      },
      resultType: {
        key: record.resultTypeKey,
        label: types.get(record.resultTypeKey)?.name ?? record.resultTypeKey,
      },
      kp:
        record.resultTypeKey === KP_TYPE_KEY
          ? {
              type: record.kpType ?? null,
              typeKey: record.kpTypeKey ?? null,
              isMelia: record.kpIsMelia ?? null,
              group: record.kpGroup ?? null,
            }
          : null,
      comments: record.comments,
      answeredBySp: record.answeredBySp,
      leadPending: {
        disagreed: record.leadDisagreed ?? 0,
        acceptedUnchanged: record.leadAcceptedUnchanged ?? 0,
        acceptedChanged: record.leadAcceptedChanged ?? 0,
      },
      leadUnsent: record.leadUnsent === true,
      assessedBy: record.assessedBy.map((r) =>
        reviewerAuthor(r.userId, r.nickname, r.asAdmin),
      ),
      status: record.status,
      canOpen: true,
      readOnlyReason: decision.writable ? null : decision.reason,
    };
  }
}
