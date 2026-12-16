/**
 * Shapes of the Science Program view API (P2-3911, `server/src/assessment/sp-view/models`), copied by
 * hand. If the server and this file disagree, the server wins: fix this file. No shape here carries an
 * assessor: the SP view never names who wrote a comment.
 */
import type { AssessmentField, QaStatus, StepState } from './assessment.models';
import type { MovedToStepTwo } from './step-two-moves.models';

export interface SpProgram {
  /** CLARISA id: what `programId` sends. */
  readonly id: number;
  readonly code: string;
  readonly name: string;
}

/** `POST /sp-access/session`. */
export interface SpSessionData {
  readonly accessToken: string;
  /** ISO date-time, 8 h after the exchange. */
  readonly expiresAt: string;
  readonly user: { readonly name: string };
  /** The code's program; null for an admin who sent none. */
  readonly program: SpProgram | null;
  readonly isReportingAdmin: boolean;
}

/** `GET /sp/me`. */
export interface SpMe {
  readonly user: { readonly name: string };
  readonly isReportingAdmin: boolean;
  readonly program: SpProgram | null;
  /** Every Science Program for an admin, else just its own. */
  readonly programs: readonly SpProgram[];
}

export interface SpStep {
  readonly position: number;
  readonly name: string;
  /** Rome wall-clock minute, `YYYY-MM-DDTHH:mm`. */
  readonly opensAt: string;
  readonly closesAt: string;
  readonly state: StepState;
}

export interface SpTimeline {
  readonly id: number;
  readonly name: string;
  readonly kind: 'official' | 'additional';
  /** The step whose audience is the programs; null when none. */
  readonly step: SpStep | null;
}

/** `GET /sp/timelines`. */
export interface SpTimelines {
  readonly timelines: readonly SpTimeline[];
  readonly defaultTimelineId: number | null;
}

export interface SpKeyLabel {
  readonly key: string;
  readonly label: string;
}

export interface SpResultRow {
  readonly resultCode: number;
  readonly title: string | null;
  /** Resubmitted with changes (round 2). */
  readonly updated: boolean;
  readonly resultType: SpKeyLabel;
  /** QA comments visible to the program. */
  readonly comments: number;
  /** Accepted, accepted with a comment, or disagreed. */
  readonly answered: number;
  readonly status: QaStatus | null;
}

/**
 * QA-24 filters (Ángel's list, 14-Dec) that need the server: only `centers` is sent today. Each key, once `options`
 * carries it, shows its filter and lets the page send its query param (`SP_EXTRA_FILTER_PARAM`); a server
 * without the key never receives the param, since it refuses unknown query params with 400.
 */
export const SP_EXTRA_FILTERS = ['mine', 'centers', 'submitters', 'editors'] as const;
export type SpExtraFilter = (typeof SP_EXTRA_FILTERS)[number];

/** The query param each QA-24 filter sends (csv, like `status`). */
export const SP_EXTRA_FILTER_PARAM = {
  mine: 'mine',
  centers: 'center',
  submitters: 'submittedBy',
  editors: 'editedBy',
} as const satisfies Record<SpExtraFilter, string>;

/** `GET /sp/timelines/:id/results`. */
export interface SpResults {
  readonly rows: readonly SpResultRow[];
  readonly options: {
    readonly statuses: readonly SpKeyLabel[];
    readonly resultTypes: readonly SpKeyLabel[];
    /** QA-24, not sent yet: the session user's own results, e.g. `created` "Created by me", `submitted` "Submitted by me". */
    readonly mine?: readonly SpKeyLabel[];
    /** QA-24: the centers of the listed results (the back already sends it). */
    readonly centers?: readonly SpKeyLabel[];
    /** QA-24, not sent yet: who submitted the listed results in Reporting. */
    readonly submitters?: readonly SpKeyLabel[];
    /** QA-24, not sent yet: who edited the listed results in Reporting. */
    readonly editors?: readonly SpKeyLabel[];
  };
  readonly step: SpStep | null;
}

export interface SpResultsQuery {
  readonly programId?: number | null;
  readonly status?: readonly string[];
  readonly resultTypeKey?: readonly string[];
  /** QA-24: send only to a server whose `options` carry the matching key (`SP_EXTRA_FILTER_PARAM`). */
  readonly mine?: readonly string[];
  readonly center?: readonly string[];
  readonly submittedBy?: readonly string[];
  readonly editedBy?: readonly string[];
}

export const SP_RESPONSE_KINDS = ['accept', 'accept_with_comment', 'disagree', 'request_clarification'] as const;
export type SpResponseKind = (typeof SP_RESPONSE_KINDS)[number];

export interface SpResponse {
  readonly id: number;
  readonly kind: SpResponseKind;
  readonly body: string | null;
  readonly respondedBy: { readonly name: string };
  readonly respondedAt: string;
}

export interface SpClarification {
  /** Id of the `request_clarification` response. */
  readonly requestId: number;
  readonly question: string;
  readonly requestedAt: string;
  readonly answer: { readonly body: string; readonly answeredAt: string } | null;
}

export type SpFieldLabels = Readonly<Record<string, Readonly<Record<string, string | null>>>>;

export interface SpComment {
  readonly id: number;
  readonly fieldKey: string;
  readonly body: string;
  readonly state: string;
  readonly createdAt: string;
  /** The field as it was when commented. */
  readonly valueCopy: { readonly value: unknown; readonly labels?: SpFieldLabels | null };
  readonly valueTruncated: boolean;
  /** The latest response, or null. */
  readonly response: SpResponse | null;
  /** Every response, oldest first (the latest included). */
  readonly history: readonly SpResponse[];
  readonly clarifications: readonly SpClarification[];
}

export interface SpField {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly type: string;
  readonly mode: 'view' | 'assessed';
  readonly core: boolean;
  readonly value: unknown;
  readonly labels: SpFieldLabels | null;
  readonly validated: boolean;
  readonly comments: readonly SpComment[];
  readonly notApplicable: boolean;
  /** QA-15, only on the complementary field: the element behind each entry of `value`, same index; absent when the back cannot pair them. */
  readonly entryElements?: readonly { readonly resultId: number; readonly label: string | null }[];
  /**
   * QA-21: the program already changed the field in Reporting after accepting a comment on it. Same shape as the review
   * page's (`detectedAt` always; `value` + `labels` only when this request read Reporting). Absent on every other field
   * and on an older server.
   */
  readonly changedInReporting?: AssessmentField['changedInReporting'];
}

export interface SpSection {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly SpField[];
}

export interface SpCounts {
  readonly comments: number;
  readonly answered: number;
}

export type SpReadOnlyReason = 'step_not_open' | 'step_closed';

/** `GET /sp/timelines/:tid/results/:code`. */
export interface SpResult {
  readonly header: {
    readonly resultCode: number;
    readonly title: string | null;
    readonly program: SpProgram;
    readonly resultType: SpKeyLabel;
    readonly timeline: { readonly id: number; readonly name: string };
    readonly status: QaStatus | null;
    /** "Open in Reporting" link; null when not configured. */
    readonly reportingUrl: string | null;
  };
  readonly step: SpStep | null;
  readonly sections: readonly SpSection[];
  readonly other: readonly SpField[];
  /** The programs step is in progress. */
  readonly writable: boolean;
  readonly readOnlyReason: SpReadOnlyReason | null;
  readonly counts: SpCounts;
  /**
   * move-ahead-early-step-two (front contract § 6): the result was moved to step 2 early. Present only when it was.
   * It is then answerable (`writable: true`) while `step` still shows the timeline's dates (step 2 upcoming).
   */
  readonly movedToStepTwo?: MovedToStepTwo;
}

/** `PUT /sp/comments/:id/response` body: `accept` carries no text, every other kind does. */
export type SpRespondBody =
  | { readonly kind: 'accept' }
  | { readonly kind: Exclude<SpResponseKind, 'accept'>; readonly body: string };

export interface SpRespondAnswer {
  readonly comment: SpComment;
  /** The result's counts after the response. */
  readonly counts: SpCounts;
}

/** The `SP_*` codes the page branches on (`server/src/common/error-codes.ts`). */
export const SP_ERROR = {
  CODE_INVALID: 'SP_CODE_INVALID',
  SESSION_INVALID: 'SP_SESSION_INVALID',
  NOT_FOUND: 'SP_NOT_FOUND',
  STEP_CLOSED: 'SP_STEP_CLOSED',
  COMMENT_NOT_RESPONDABLE: 'SP_COMMENT_NOT_RESPONDABLE',
} as const;

/** Text limit of a response (`SP_TEXT_MAX`), counted in characters (code points). */
export const SP_TEXT_MAX = 2000;

/** Comment states a program may answer (or change its answer from). */
export const SP_RESPONDABLE_STATES: readonly string[] = [
  'open',
  'accepted',
  'accepted_with_comment',
  'disagreed',
  'clarification_requested',
];

/** Why the page asks Reporting to load it again (contract § 3). */
export type SpReloadReason = 'code_invalid' | 'session_expired';
