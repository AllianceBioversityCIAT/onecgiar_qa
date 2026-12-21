/**
 * Shapes of the step-1 assessment API (`server/src/assessment`), copied by hand from the frozen
 * front contract (`docs/specs/assessment/step-1-assessment/front-contract.md`, branch
 * `feat/assessment-step-1`). If the server and this file disagree, the server wins: fix this file.
 *
 * Round 2 (Lead Assessor, P2-3912) adds to it from `docs/specs/escalation/round-2/front-contract.md`
 * (branch `feat/P2-3912-lead-assessor-round-2`). Every round-2 property is optional here, so a step-1
 * server that does not send it still type-checks: absent means the round-1 meaning.
 */

import type { ActingRole } from './acting-role';
import type { StepAudience } from './cycles.models';
import type { MovedToStepTwo } from './step-two-moves.models';

/** The 12 QA statuses (contract § 3.1 plus `not_finished`). Closed set, in display order. */
export const QA_STATUSES = [
  'pending',
  // F-034: the assessor finished with comments; the program sees them once step 2 starts (then Returned to program).
  'assessed',
  'returned_to_program',
  'clarification_requested',
  'pending_tpb_review',
  'pending_ppu',
  'unresolved',
  'quality_assessed',
  'auto_validated',
  'removed',
  'removed_not_submitted',
  // changes/round-one-shared-assessment FR-9: a round-1 result nobody finished before the step-1 close (Admin lists only).
  'not_finished',
] as const;
export type QaStatus = (typeof QA_STATUSES)[number];

/** Why a row cannot be written now (§ 3.2). */
export type WorklistReadOnlyReason =
  'admin_read_only' | 'step_upcoming' | 'step_closed' | 'no_step' | 'auto_validated';
/** The view adds `finished` (the assessment ended). */
export type AssessmentReadOnlyReason = WorklistReadOnlyReason | 'finished';

export type StepState = 'upcoming' | 'in_progress' | 'closed';
/**
 * `returned` ends round 1 only; `escalated` ends round 2 only: Pending for TPB review, or (QA-02 a) straight to Pending
 * PPU when the Lead's only highlights are not-implemented decisions. Never read a TPB route from this status alone.
 */
export type AssessmentStatus = 'pending' | 'quality_assessed' | 'returned' | 'escalated';
export type FieldMode = 'view' | 'assessed';
export type CommentState =
  | 'open'
  | 'withdrawn'
  | 'clarification_requested'
  | 'accepted'
  | 'accepted_with_comment'
  | 'disagreed'
  | 'escalated'
  | 'tpb_sided_program'
  | 'tpb_sided_assessor'
  | 'done'
  /** Round 2: the Lead agreed with the program (set at the end of the Lead's review). */
  | 'lead_sided_program'
  /**
   * QA-02 (a): the Lead marked an accepted comment "Not implemented" (set at the end of the Lead's review). A case for
   * the PPU (`done` once closed); context only for the TPB. The program never reads it (it keeps reading Accepted).
   */
  | 'not_implemented';
export type QuickCommentRole = 'ASSESSOR' | 'LEAD_ASSESSOR' | 'TPB' | 'PPU';

export interface ProgramRef {
  readonly id: number;
  readonly code: string;
  readonly name: string;
}

export interface KeyLabel<K extends string = string> {
  readonly key: K;
  readonly label: string;
}

export interface Person {
  readonly id: number;
  readonly nickname: string | null;
  /** A QA Admin wrote or finished it acting as a reviewer role (§ 2.1). Absent otherwise. */
  readonly admin?: true;
}

// ── Worklist (§ 4) ──────────────────────────────────────────────────────────

export interface WorklistStep {
  readonly position: number;
  readonly name: string;
  /** Rome wall-clock minutes, `YYYY-MM-DDTHH:mm`, no offset. */
  readonly opensAt: string;
  readonly closesAt: string;
  readonly state: StepState;
}

export interface WorklistTimeline {
  readonly id: number;
  readonly name: string;
  readonly kind: 'official' | 'additional';
  /** The caller's enabled reviewer roles here, plus `'ADMIN'` for an admin (beyond § 6). */
  readonly roles: readonly string[];
  /**
   * The step of the caller's role in force: among their reviewer roles, the one in progress, else the next to open,
   * else the last that closed (F-036: a Lead assessor also works step 1). `null` when the timeline has none.
   */
  readonly step: WorklistStep | null;
  /** F-036: the step of each reviewer role of the caller (a Lead: `ASSESSOR` step 1, `LEAD_ASSESSOR` step 3). Absent on an older server. */
  readonly roleSteps?: readonly (WorklistStep & { readonly role: string })[];
  /**
   * move-ahead-early (front contract § 4): `true` when the timeline holds results moved early to step 3; absent
   * otherwise. Per timeline, not per caller role: it explains "open early" while the caller's step reads `upcoming`.
   */
  readonly earlyOpen?: boolean;
  /**
   * changes/round-two-sync-guard: `true` when Round 2 holds a result on this timeline, `false` when it is empty. The server
   * always sends it, but the front never assumes it: absent means unknown and shows no notice (RSG-N-3).
   */
  readonly roundTwoHasResults?: boolean;
  /** F-096: all the timeline's steps, in any order. Absent on a server that does not send them yet (the front then shows the caller's own step only). */
  readonly steps?: readonly WorklistTimelineStep[];
}

/**
 * F-096 (asked to the back, additive and optional): one of the timeline's steps, so every role can read the whole
 * schedule without the admin-only timelines endpoint. A timeline can have fewer than five (each audience at most once):
 * `position` is the step's number in that timeline (1-based) and `audience` says who works it.
 */
export interface WorklistTimelineStep {
  readonly position: number;
  readonly audience: StepAudience;
  readonly name: string;
  /** Rome wall-clock minutes, `YYYY-MM-DDTHH:mm`. */
  readonly opensAt: string;
  readonly closesAt: string;
  readonly status: StepState;
}

export interface WorklistTimelines {
  readonly timelines: readonly WorklistTimeline[];
  readonly defaultTimelineId: number | null;
  readonly timeZone: 'Europe/Rome';
}

export type WorklistSort =
  'code' | 'title' | 'program' | 'resultType' | 'comments' | 'answered' | 'assessedBy' | 'status' | 'leadPending';

/** The worklist `leadPending` filter (LWC-R-3): what the Lead still has to decide on a round-2 row. `none` = 0 pending. */
export type WorklistLeadPending = 'disagreed' | 'accepted_unchanged' | 'none';

/** The worklist `origin` filter: first reported (`isReplicated` false) or updated from an earlier report (true). */
export type WorklistOrigin = 'new' | 'updated';

export interface WorklistQuery {
  readonly status?: readonly QaStatus[];
  readonly programId?: readonly number[];
  readonly resultTypeKey?: readonly string[];
  /** MG, 14-Dec: new and/or updated results (`isReplicated`). Send only to a server whose rows carry `isReplicated`. */
  readonly origin?: readonly WorklistOrigin[];
  /** F-095: user ids of the assessors (same criterion as the "Assessed by" column). Counters do not follow it. */
  readonly assessedBy?: readonly number[];
  /** LWC-R-3: round-2 rows by what the Lead still has to decide (OR inside, AND with the other filters). */
  readonly leadPending?: readonly WorklistLeadPending[];
  /** Knowledge Product type keys (`kpType`, at most 50). Send only keys `WorklistOptions.kpTypes` offers. Counters do not follow it. */
  readonly kpType?: readonly string[];
  /** MELIA Knowledge Products only. `true` or absent: the server answers 400 to anything else. */
  readonly melia?: true;
  /** changes/lead-unsent-escalation-warning: only the round-2 rows the Lead escalated and has not sent to the TPB. `true` or absent. */
  readonly unsent?: true;
  /** Result code (exact or prefix) or title (contains), at most 200 characters. */
  readonly q?: string;
  readonly sort?: WorklistSort;
  readonly dir?: 'asc' | 'desc';
  /** 1 to 100, default 25. */
  readonly limit?: number;
  /** The previous `nextCursor`; valid only with the same `sort` and `dir`. */
  readonly cursor?: string;
}

/** What a worklist row says about a Knowledge Product. Each value can be unknown (`null`). */
export interface WorklistKp {
  /** As Reporting names it: "Journal Article", "Working Paper"… */
  readonly type: string | null;
  /** The value `kpType` filters by; `null` = not filterable. Absent on an older server. */
  readonly typeKey?: string | null;
  readonly isMelia: boolean | null;
  /** Sent by the server, not shown yet. */
  readonly group: string | null;
}

export interface WorklistRow {
  readonly membershipId: number;
  readonly resultCode: number;
  readonly title: string | null;
  /**
   * F-036: the membership's round. A Lead lists one result twice (round 1 as Assessor, round 2 as Lead); the row link
   * passes it as `round` so each row opens its own round. Absent on an older server: the link opens the latest round.
   */
  readonly round?: 1 | 2;
  /** A round-2 re-entry whose fields changed since the previous round. */
  readonly updated: boolean;
  /**
   * MG, 14-Dec (contract with Santi): Reporting's `is_replicated`, true = updated from an earlier report, false = reported
   * for the first time. Not `updated` above (round 2). `null` when unknown; absent on an older server, which also does
   * not take the `origin` filter.
   */
  readonly isReplicated?: boolean | null;
  readonly program: ProgramRef;
  readonly resultType: KeyLabel;
  /**
   * Knowledge Products only (Sara, 14-Dec; worklist contract with Santi): the KP type and whether it is MELIA.
   * `null` on any other result; absent on an older server.
   */
  readonly kp?: WorklistKp | null;
  /**
   * LWC-R-6: the Lead's round-2 comments on this row. Zeros on a round-1 row; absent on an older server (no column).
   * `acceptedChanged` is not pending: it only tells "Nothing left" from "check the changes".
   */
  readonly leadPending?: WorklistLeadPendingCounts;
  /**
   * changes/lead-unsent-escalation-warning: the Lead escalated a comment of this round-2 row and has not clicked Finish,
   * so the Third-Party Broker does not see it yet. Absent on an older server.
   */
  readonly leadUnsent?: boolean;
  /** Every comment on the result, in any state. */
  readonly comments: number;
  /**
   * Comments the Science Program answered (accepted, accepted with a comment, disagreed; deleted ones left out),
   * over the row's whole chain like `comments`. Sorted with `sort=answered`.
   */
  readonly answeredBySp: number;
  /**
   * Every reviewer of a round-1 result who validated a field, commented or signed off, in order of first action; a
   * round-2 row lists its finisher. Empty when nobody has written (FR-5).
   */
  readonly assessedBy: readonly Person[];
  readonly status: QaStatus;
  readonly canOpen: true;
  /** move-ahead-early (§ 4): `null` on a moved row while the step is `upcoming`, `'step_upcoming'` on an unmoved one. */
  readonly readOnlyReason: WorklistReadOnlyReason | null;
}

export interface WorklistLeadPendingCounts {
  readonly disagreed: number;
  readonly acceptedUnchanged: number;
  readonly acceptedChanged: number;
}

/** LWC-R-5: the Lead's round-2 comments of the timeline, same scope as `total`. */
export interface WorklistLeadComments {
  readonly disagreedPending: number;
  readonly acceptedUnchangedPending: number;
  readonly decided: number;
  readonly total: number;
}

export interface WorklistCounters {
  readonly pending: number;
  /**
   * Counted by the server per caller role: `quality_assessed` + `returned_to_program` + `clarification_requested`, and
   * `pending_tpb_review` for a Lead. A TPB counts `pending_tpb_review` as pending; a PPU counts `pending_ppu` and
   * `unresolved` as pending (P2-3916 / P2-3917 contracts § 1).
   */
  readonly finished: number;
  /** Every membership in scope, Auto-validated included (F-010, 24-nov-2026). Beyond § 6. */
  readonly total: number;
  /** How many of `total` are Auto-validated KPs (not in `pending` nor `finished`). Absent on an older server. */
  readonly autoValidated?: number;
  /**
   * The memberships of `total` by QA status, every status present (0 when none); the filters, the search and the page
   * do not change it (front contract § 9.2). Absent on an older server.
   */
  readonly byStatus?: Readonly<Record<QaStatus, number>>;
  /**
   * QA-03 (changes/lead-round-two-counts, front-contract § 1): the Lead's round-2 work by result state, same scope as
   * `total` (filters and the page do not change it). `{0,0,0}` with no round 2; the three may add up to less than the
   * round-2 results (ended or Auto-validated without a Lead finish count in none). Absent on an older server.
   */
  readonly roundTwoLead?: WorklistRoundTwoLead;
  /** LWC-R-5: the Lead's round-2 comments to decide. Absent on an older server (no card, no column). */
  readonly leadComments?: WorklistLeadComments;
}

/** QA-03: Lead round-2 buckets. An escalated result stays escalated after the TPB / PPU act. */
export interface WorklistRoundTwoLead {
  readonly validated: number;
  readonly escalated: number;
  readonly notYetAssessed: number;
  /**
   * changes/lead-unsent-escalation-warning: round-2 results, open and pending, where the Lead escalated a comment and has
   * not clicked Finish (counted inside `notYetAssessed`). Absent on an older server.
   */
  readonly unsent?: number;
}

export interface Worklist {
  readonly rows: readonly WorklistRow[];
  /** Ignore the filters and the page. */
  readonly counters: WorklistCounters;
  /**
   * A UI hint, never authorization. move-ahead-early (§ 4): also `true` for a Lead or TPB while their step is
   * `upcoming` and the timeline has a moved result; each row's `readOnlyReason` then tells which rows can be worked.
   */
  readonly writable: boolean;
  /** Assigned to the timeline, but no enabled role of theirs has a worklist. Beyond § 6. */
  readonly noActiveRole: boolean;
}

/** One worklist page plus the cursor of the next one (`null` on the last page). */
export interface WorklistPage extends Worklist {
  readonly nextCursor: string | null;
}

/** F-061: the filters of `GET /timelines/:id/comments.xlsx`; lists go as csv, empty ones are left out. */
export interface CommentsExportQuery {
  readonly status?: readonly QaStatus[];
  readonly programId?: readonly number[];
  readonly resultTypeKey?: readonly string[];
  /** 1..5; 2 (Programs) = the step-1 comments the program saw. */
  readonly step?: number;
  readonly includeDeleted?: boolean;
}

export interface WorklistOptions {
  readonly programs: readonly ProgramRef[];
  readonly resultTypes: readonly KeyLabel[];
  readonly statuses: readonly KeyLabel<QaStatus>[];
  /** F-095: the people the "Assessor" filter offers. Absent (an older server) or empty = no filter. */
  readonly assessors?: readonly Person[];
  /** The Knowledge Product types the "KP type" filter offers (sorted). Absent = an older server: no KP filters. */
  readonly kpTypes?: readonly KeyLabel[];
}

// ── Assessment view (§ 5) ───────────────────────────────────────────────────

/** `{ [controlList]: { [id]: label | null } }`; a `null` label is an id with no row. */
export type FieldLabels = Readonly<Record<string, Readonly<Record<string, string | null>>>>;

export interface AssessmentComment {
  readonly id: number;
  readonly fieldKey: string;
  readonly author: Person;
  readonly body: string;
  readonly state: CommentState;
  readonly stepPosition: number;
  readonly round: number;
  /** The field value as the author saw it. */
  readonly valueCopy: { readonly value: unknown; readonly labels?: FieldLabels | null };
  readonly valueTruncated: boolean;
  readonly createdAt: string;
  readonly withdrawnAt: string | null;
  /** Only on the answer of the delete route (round 2): when the Lead deleted it. */
  readonly deletedAt?: string;
  /** Only on the answer of the delete route (round 2): the user id of the Lead who deleted it. */
  readonly deletedBy?: number;
  // Round 2, Lead only (round-2 contract § 3.2): present on the Lead's OWN round-2 comments, absent on every other
  // comment (round 1, the Assessor's view, ADMIN, a comment another user wrote) and on a step-1 server.
  /** The Lead's live decision on its own comment (`escalate`); `null` when none, or when the comment is withdrawn. */
  readonly decision?: LeadDecision | null;
  /**
   * Takes a decision now. Already folds in the end of the review, a withdrawn comment and a read-only view: gate the
   * controls on it alone, never combined with `writable`.
   */
  readonly decidable?: boolean;
  /** `['escalate']` while decidable (no `agree_program` on one's own comment); `[]` otherwise and after the end. */
  readonly choices?: readonly LeadDecisionKind[];
}

// ── Round 2: the Lead's decisions and the round-1 thread (round-2 contract § 3.1, § 4.1) ──

/**
 * What a Lead decides on a comment (step 3). `not_implemented` (QA-02 a): only on an accepted comment of a core field,
 * on a timeline with a PPU step; the text is required and the case goes to the PPU. Offer it only where `choices` lists it.
 */
export type LeadDecisionKind = 'agree_program' | 'escalate' | 'not_implemented';
/** What a TPB decides on an escalated comment (step 4, P2-3916 contract § 5): the reason is required. */
export type TpbDecisionKind = 'tpb_agree_program' | 'tpb_agree_assessor';
/** What a PPU marks on a case (step 5, P2-3917 contract § 5): Done, the comment optional. */
export type PpuDecisionKind = 'ppu_done';
/** Any decision the route takes; the server offers the caller's own in `choices`. */
export type DecisionKind = LeadDecisionKind | TpbDecisionKind | PpuDecisionKind;

/**
 * Body of `PUT …/assessment/decisions/:commentId`. `body` is trimmed by the server, up to 2,000 characters; required
 * for an `escalate`, a `not_implemented` and a TPB decision, optional for `agree_program` (lead-review-mg-feedback item 5) and `ppu_done`
 * (the page leaves it out when empty).
 */
export interface DecisionBody {
  readonly decision: DecisionKind;
  readonly body?: string;
}

/** A decision on a comment as the server stored it (thread items, own comments, the decision answer). */
export interface Decision<K extends DecisionKind = DecisionKind> {
  readonly decision: K;
  readonly body: string | null;
  readonly decidedAt: string;
}
/** A Lead's decision (own comments, `leadDecision` of a TPB / PPU thread item). */
export type LeadDecision = Decision<LeadDecisionKind>;

/** The program's latest response inside a round-2 thread: the responder is named, never an email. */
export interface ThreadResponse {
  readonly id: number;
  readonly kind: ProgramResponseKind;
  readonly body: string | null;
  readonly respondedBy: { readonly name: string };
  readonly respondedAt: string;
}

/** A round-1 comment of a core field as the Lead reads it (neither withdrawn nor deleted), ordered by comment. */
export interface ThreadItem {
  readonly commentId: number;
  readonly author: Person;
  readonly createdAt: string;
  readonly body: string;
  /** The value when the assessor wrote the comment; the value now is the field's own `value`. */
  readonly valueCopy: { readonly value: unknown; readonly labels?: FieldLabels | null };
  readonly valueTruncated: boolean;
  /** Changes only at the end of the Lead's review; until then the thread shows `decision`. */
  readonly state: CommentState;
  /** Absent when the program never responded. */
  readonly response?: ThreadResponse;
  /** Every request with its answer, oldest first. */
  readonly clarifications: readonly CommentClarification[];
  /** The reading role's current decision (the Lead's; the TPB's for a TPB; the PPU's Done for a PPU); absent when none. */
  readonly decision?: Decision;
  /**
   * This caller may decide it now. Already folds in the end of the review and a read-only view (`false` then): gate
   * every decision control on it alone, never combined with `writable`.
   */
  readonly decidable: boolean;
  /**
   * Exactly the decisions to offer: `[]` when not decidable, always for an ADMIN and after the end; `['escalate']`
   * while ANOTHER live comment on the field carries an `escalate`. Never add `agree_program` back (409).
   */
  readonly choices: readonly DecisionKind[];
  /**
   * The decision is due (lead-review-mg-feedback item 1): `true` for a `disagreed` / `open` / `clarification_requested`
   * comment, `false` for an accepted one (escalate and not-implemented optional) and when not decidable. Only undecided `decisionRequired`
   * items block a green write or Finish. Absent on a server before that change: read it as `decidable`
   * (`isPendingItem`).
   */
  readonly decisionRequired?: boolean;
  /** TPB and PPU views only: 1 for an assessor's round-1 comment, 2 for the Lead's own escalated one. */
  readonly round?: 1 | 2;
  /**
   * TPB and PPU views only: the Lead's ruling; on an escalated or a not-implemented item `body` is the Lead's reason.
   * Absent when none. QA-02 (a): `not_implemented` here (and no `tpbDecision`) tells a PPU the case came straight from the Lead.
   */
  readonly leadDecision?: LeadDecision;
  /** PPU view only: the TPB's decision and its justification. Absent when none. */
  readonly tpbDecision?: Decision<TpbDecisionKind>;
}

/** QA-15: the element behind one entry of the complementary field (`entryElements[i]` goes with `value[i]`). */
export interface EntryElement {
  readonly resultId: number;
  readonly label: string | null;
}

export interface AssessmentField {
  readonly key: string;
  readonly label: string;
  /** `unknown` under `other`. */
  readonly type: string;
  readonly mode: FieldMode;
  /** Only meaningful on an `assessed` field. */
  readonly core: boolean;
  /** Any JSON value; `null` when `notApplicable`. */
  readonly value: unknown;
  readonly labels: FieldLabels | null;
  /** IRL / IUL only: the PRMS level number (integer 0-9) the server read from the snapshot; `null` when it has none. Absent on other fields and on an older server. */
  readonly reportedLevel?: number | null;
  /**
   * QA-15, only on `ipsr_step_3.complementary_components`: the complementary innovation / enabler / solution behind each
   * entry of `value`, SAME INDEX. `label` is "<result_code> - <title>", or null when the snapshot has none. Absent when the
   * back cannot trust the pairing, and on an older server: then the rows keep their plain numbering.
   */
  readonly entryElements?: readonly EntryElement[];
  /** Subfield key -> the list in `labels` its option ids belong to (e.g. `actor_type` -> `actor_types`). Absent when none. */
  readonly subfieldLists?: Readonly<Record<string, string>>;
  /** Always `false` on a `view` field. */
  readonly validated: boolean;
  readonly comments: readonly AssessmentComment[];
  readonly notApplicable: boolean;
  /** Reporting's help text for the field tooltip. Absent when the catalog has none, and always under `other`. */
  readonly description?: string;
  /**
   * F-033: Reporting requires the field for this result (`required`, or a `required_when` that holds). Absent under
   * `other` and on an older server: then the field is always shown.
   */
  readonly required?: boolean;
  // Round 2 (absent on a step-1 server; read absent as the round-1 value noted on each).
  /** The key changed since round 1. Round 1: `false`. */
  readonly updated?: boolean;
  /**
   * F-064, round 2, only with `updated: true`: what the previous load held for the field. `value` is raw (`null` with
   * `notApplicable` when that load had no key); `labels` are that load's, in the field's own lists. Absent otherwise,
   * when the server could not read the earlier load, and on an older server: read absent as "no previous value".
   */
  readonly previous?: {
    readonly value: unknown;
    readonly labels: FieldLabels | null;
    readonly notApplicable: boolean;
  };
  /**
   * Round 2, Lead (FR-12): nobody reviewed the field in round 1 ("Not reviewed in round 1"), from the keys kept at the
   * round-1 end. Only an actionable field carries it. Absent or `false` otherwise, and always in round 1.
   */
  readonly notReviewedInRoundOne?: boolean;
  /** Takes a validation, comment or decision. Round 2: an Assessed core field only. Round 1: any Assessed field. */
  readonly actionable?: boolean;
  /** The stored mark, else the green carried from round 1: draw the check from it. Round 1: equals `validated`. */
  readonly effectiveValidated?: boolean;
  /** The green is the round-1 one, because the Lead stored nothing ("Green in round 1, unchanged"). Round 1: `false`. */
  readonly carried?: boolean;
  /** The round-1 thread of a core field. Round 1: `[]`. */
  readonly thread?: readonly ThreadItem[];
  /**
   * The field's Reporting value differs from the one QA holds ("Changed in Reporting Tool on <detectedAt>").
   * - Round 2 (P2-3917): it differs from the one the Lead and the TPB judged; on actionable fields only, from step 5.
   * - Round 1 (reopen-step-one FR-6): only on a result Reporting locked again after a reopen of step 1, on each field
   *   the program changed in between. It can sit on ANY field of the view (Assessed or View only, a section or `other`).
   * Absent otherwise.
   */
  readonly changedInReporting?: {
    readonly detectedAt: string;
    /**
     * The raw current Reporting value, present only when this request read it (the PPU at step 5; round 1 on a re-locked
     * result). Absent when Reporting could not be read: the tag then shows alone. Any JSON shape: an id, a list or an
     * object, never assumed to be text.
     */
    readonly value?: unknown;
    /** The labels of `value`, from the same Reporting read, in the field's own lists and shape; only with `value`. */
    readonly labels?: FieldLabels | null;
  };
}

/** Key of the Theory of Change section: always sent complete, whatever the field configuration (FR-9). */
export const TOC_SECTION_KEY = 'theory_of_change';
export const TOC_SECTION_LABEL = 'Theory of Change';

/**
 * The fields of the Theory of Change group (OQ-7): every `toc.*` field plus `contributors.science_programs`. Same
 * rule as the server's `isTocField` (`server/src/assessment/assessment-view.ts`), which builds Review's ToC section;
 * Fields groups its rows with it so both screens show the same section.
 */
export function isTocField(key: string): boolean {
  return key.startsWith('toc.') || key === 'contributors.science_programs';
}

export interface AssessmentSection {
  /** `theory_of_change` for the ToC group. */
  readonly key: string;
  readonly label: string;
  readonly fields: readonly AssessmentField[];
}

/** A round-1 sign-off (FR-2, FR-4): who finished, when, and who changed the assessment after it. */
export interface Signoff extends Person {
  readonly signedAt: string;
  readonly changedLaterBy: readonly Person[];
}

export interface AssessmentSummary {
  readonly status: AssessmentStatus;
  /** Every reviewer in order of first action (round 1), or the finisher (round 2); empty when nobody has written. */
  readonly assessedBy: readonly Person[];
  /** Round 1 only: the sign-offs, oldest first. Absent in round 2 and on an older server. */
  readonly signoffs?: readonly Signoff[];
  readonly finishedAt: string | null;
}

/** How far the Lead's round-2 review reaches (FR-11): `all` for a result not finished in round 1, else `core`. */
export type LeadScope = 'core' | 'all';

/** Answer of a presence beat (review-live-presence design § 6): who is on the result now and who changed it since `since`. */
export interface PresenceAnswer {
  readonly present: readonly Person[];
  readonly changes: readonly { readonly author: Person; readonly at: string }[];
}

export interface AssessmentView {
  /** ISO time the server read this view, minus a 2 s margin; sent back as `since` by the presence beat. Absent on an older server. */
  readonly readAt?: string;
  /** The membership's round: 1 for an assessor, 2 for a Lead Assessor (an ADMIN reads the latest). Absent = 1. */
  readonly round?: 1 | 2;
  /** The membership this one replaced (round 2 only); the Round 1 / Round 2 switch is offered when it is set. */
  readonly previousMembershipId: number | null;
  /**
   * Round 2, Lead only: `all` = every Assessed field takes a validation and a comment (a result not finished in round
   * 1, FR-11); `core` = core fields only. Absent in round 1, for a TPB or PPU reader and on an older server (= `core`).
   * Escalation stays core-only whatever the scope (design § 7.7).
   */
  readonly leadScope?: LeadScope;
  readonly header: {
    readonly resultCode: number;
    readonly title: string | null;
    readonly program: ProgramRef;
    readonly resultType: KeyLabel;
    readonly timeline: { readonly id: number; readonly name: string };
    readonly step: { readonly position: number; readonly name: string } | null;
    readonly status: QaStatus;
    /**
     * The reviewer role the view was built for (front contract § 9.1, DD-T11): the role whose step the result is at,
     * among the caller's roles (an Admin: the acting role when it fits the round). `null` = no role (an Admin without
     * Act as, or an acting role outside the round): read only. Absent on an older server.
     */
    readonly reviewerRole?: ActingRole | null;
    /** Link to the result in Reporting; `null` when not configured. Absent on an older server. */
    readonly reportingUrl?: string | null;
    /**
     * F-036 (step-1 front contract 6.3b): the caller may delete another reviewer's comment on this view (the Lead of the
     * result type in round 1, or an Admin acting as `ASSESSOR`; the Lead in round 2). It never looks at a comment: the
     * route still refuses one's own, a withdrawn or an answered one (409). Absent on an older server = `false`.
     */
    readonly canDeleteComments?: boolean;
  };
  readonly sections: readonly AssessmentSection[];
  /** Snapshot keys missing from the catalog, read only. */
  readonly other: readonly AssessmentField[];
  readonly writable: boolean;
  readonly readOnlyReason: AssessmentReadOnlyReason | null;
  /** `null` until the first write creates the assessment. */
  readonly assessment: AssessmentSummary | null;
  /** ADMIN only (§ 2.1): the roles the Admin may act as on this result. Absent for anyone else. */
  readonly actingRoles?: readonly ActingRole[];
  /** ADMIN only (§ 2.1): the `X-Acting-Role` the view was built for; `null` = read only. */
  readonly actingRole?: ActingRole | null;
  /**
   * move-ahead-early-step-two (front contract § 6): the result was moved to step 2 early. Present only when it was;
   * otherwise the key is absent. The assessor's writes on it are refused (409), the round-1 withdraw included.
   */
  readonly movedToStepTwo?: MovedToStepTwo;
}

// ── Writes (§ 6) ────────────────────────────────────────────────────────────

/** Send exactly one of `fieldKeys` and `all`. */
export type ValidationsBody =
  | { readonly validated: boolean; readonly fieldKeys: readonly string[] }
  | { readonly validated: boolean; readonly all: true };

/** Answer of `PUT …/validations` and `POST …/finish`. */
export interface ValidationSummary extends AssessmentSummary {
  /** Every row the assessment holds; empty when it does not exist yet. */
  readonly validations: readonly { readonly fieldKey: string; readonly validated: boolean }[];
  /** Round 2 only: the effective state of every core field (stored mark, else carried green), sorted by key. */
  readonly effectiveValidated?: readonly { readonly fieldKey: string; readonly validated: boolean }[];
}

/**
 * Answer of `PUT` and `DELETE …/assessment/decisions/:commentId`: the summary plus the decision as stored
 * (`null` after a clear). `status` tells whether the call ended the review; `effectiveValidated` is absent here.
 */
export interface DecisionResult extends ValidationSummary {
  readonly decision: Decision | null;
}

// ── Quick comments (§ 7) ────────────────────────────────────────────────────

export interface QuickComment {
  readonly id: number;
  readonly body: string;
  readonly createdAt: string;
  /** True only on a text the caller saved: it can be edited and deleted. False on a colleague's text and on every fixed text (F-006). */
  readonly editable: boolean;
}

/** Answer of `DELETE /quick-comments/:id`: the id that went. */
export interface QuickCommentDeleted {
  readonly id: number;
}

// ── Release outbox (§ 8, admin) ─────────────────────────────────────────────

export interface AssessmentRelease {
  readonly id: number;
  readonly timeline: { readonly id: number; readonly name: string };
  readonly resultCode: number;
  readonly outcome: 'qaed' | 'not_qaed';
  readonly status: 'pending' | 'sent' | 'refused';
  readonly attempts: number;
  /** On a refused row, Reporting's word (`not_found`, `other_phase`, `not_submitted`). */
  readonly reason: string | null;
  readonly createdAt: string;
}

export interface ReleaseRetryResult {
  readonly attempted: number;
  readonly sent: number;
  readonly refused: number;
  /** Only claimed rows; call again until `attempted` is 0. */
  readonly stillPending: number;
}

// ── The program's responses, as the assessor reads them (P2-3911, `docs/sp-view/README.md`) ──

/** What a Science Program answered to a comment in step 2. */
export type ProgramResponseKind = 'accept' | 'accept_with_comment' | 'disagree' | 'request_clarification';

export interface ProgramResponse {
  readonly id: number;
  readonly kind: ProgramResponseKind;
  /** No text on a plain `accept`. */
  readonly body: string | null;
  readonly respondedBy: { readonly name: string; readonly email: string };
  readonly respondedAt: string;
}

export interface CommentClarification {
  /** Id of the `request_clarification` response it belongs to. */
  readonly requestId: number;
  readonly question: string;
  readonly requestedAt: string;
  /** The comment author's answer, or null while it is pending. */
  readonly answer: { readonly body: string; readonly answeredAt: string } | null;
}

/** One comment's thread with the program (`GET …/sp-responses`, `POST …/clarification-answer`). */
export interface CommentThread {
  readonly commentId: number;
  readonly fieldKey: string;
  readonly state: CommentState;
  /** The latest response, or null. */
  readonly response: ProgramResponse | null;
  /** Every response, oldest first (the latest included). */
  readonly history: readonly ProgramResponse[];
  readonly clarifications: readonly CommentClarification[];
  /**
   * The caller can answer the pending clarification now: they wrote the comment, can write on the timeline, the
   * comment is `clarification_requested` and the programs step is in progress (the checks of the answer POST).
   * Absent on a server older than 2026-11-19.
   */
  readonly answerable?: boolean;
}

// ── Error codes (§ 9.1) ─────────────────────────────────────────────────────

export const ASSESSMENT_ERROR = {
  /** The timeline does not exist or the caller is not on it (worklist and assessment routes). */
  TIMELINES_NOT_FOUND: 'TIMELINES_NOT_FOUND',
  NOT_FOUND: 'ASSESSMENT_NOT_FOUND',
  READ_ONLY: 'ASSESSMENT_READ_ONLY',
  STEP_CLOSED: 'ASSESSMENT_STEP_CLOSED',
  FINISHED: 'ASSESSMENT_FINISHED',
  NO_FIELD_CONFIG: 'ASSESSMENT_NO_FIELD_CONFIG',
  /** `ApiError.fieldKeys` names the core fields still to validate or comment on. */
  CORE_UNCOMMENTED: 'ASSESSMENT_CORE_UNCOMMENTED',
  NOT_COMMENT_AUTHOR: 'ASSESSMENT_NOT_COMMENT_AUTHOR',
  COMMENT_NOT_OPEN: 'ASSESSMENT_COMMENT_NOT_OPEN',
  /** The clarification was already answered, or the program responded again. */
  CLARIFICATION_NOT_PENDING: 'CLARIFICATION_NOT_PENDING',
  // Round 2 (Lead Assessor), all 409.
  /** A validation or comment on an Assessed field that is not core: context only for the Lead. */
  FIELD_NOT_CORE: 'ASSESSMENT_FIELD_NOT_CORE',
  /**
   * Validating an escalated field, an agree on a field another comment escalated, or Check all with one escalated.
   * QA-02 (a): the same code for a field with a live not-implemented decision (one highlight rule on the server).
   */
  FIELD_ESCALATED: 'ASSESSMENT_FIELD_ESCALATED',
  /** Validating green a core field with an undecided round-1 comment; `ApiError.fieldKeys` names them. */
  CORE_COMMENT_UNDECIDED: 'ASSESSMENT_CORE_COMMENT_UNDECIDED',
  /** The comment is not decidable, or the choice is not in its `choices`. */
  DECISION_INVALID: 'ASSESSMENT_DECISION_INVALID',
  /** Finish with grey core fields and no `escalate` on them; `ApiError.fieldKeys` names them. */
  CORE_UNDECIDED: 'ASSESSMENT_CORE_UNDECIDED',
  /** QA-02 (a): Finish with a live not-implemented decision on a timeline whose PPU step was removed (409, nothing written). */
  PPU_STEP_MISSING: 'ASSESSMENT_PPU_STEP_MISSING',
  /** The Lead's own comment (withdraw it), one already deleted or withdrawn, or one the program answered. */
  COMMENT_NOT_DELETABLE: 'ASSESSMENT_COMMENT_NOT_DELETABLE',
  // Round 1, the Admin after the step-1 close (changes/round-one-shared-assessment), both 409.
  /** Finish with Assessed fields still grey and uncommented; `ApiError.fieldKeys` names them (FR-10). */
  FIELDS_UNREVIEWED: 'ASSESSMENT_FIELDS_UNREVIEWED',
  /** "Release as is" on a result that is not "Not finished in round 1", or whose round-1 membership already ended. */
  NOT_UNFINISHED: 'ASSESSMENT_NOT_UNFINISHED',
  // Quick comments, edit and delete (F-006).
  /** 404: the entry is gone (deleted by its author meanwhile). */
  QUICK_COMMENT_NOT_FOUND: 'ASSESSMENT_QUICK_COMMENT_NOT_FOUND',
  /** 403: a text another user saved. */
  QUICK_COMMENT_NOT_OWNER: 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER',
  /** 409: a fixed text of the old platform. */
  QUICK_COMMENT_FIXED: 'ASSESSMENT_QUICK_COMMENT_FIXED',
  /** 409: the new text is already another entry of the role. */
  QUICK_COMMENT_DUPLICATE: 'ASSESSMENT_QUICK_COMMENT_DUPLICATE',
} as const;
