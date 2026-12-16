// @akili-spec assessment/step-1-assessment
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { StepAudience } from '../admin-config/timelines/default-steps.js';
import type { ResultAssessmentStatus } from '../database/drizzle/schema/result-assessments.js';
import type {
  TimelineResultEndReason,
  TimelineResultReportingState,
  TimelineResultStatus,
} from '../database/drizzle/schema/timeline-results.js';

// The QA status vocabulary and its mapping (FR-5, design 7.2, DD-4). The status
// is computed on read and never stored: the table below is the one source, and
// `statusOf` (TS) and `statusSqlCase` (SQL) both read it, so they cannot drift.

/** Every status the API may name, filters included (FR-5). */
export const QA_STATUSES = [
  'pending',
  // F-034 (QA lead, 2026-12-02): finished with comments while step 2 has not started.
  'assessed',
  'returned_to_program',
  'clarification_requested',
  'pending_tpb_review',
  'pending_ppu',
  'unresolved',
  'quality_assessed',
  'auto_validated',
  // @akili-spec escalation/round-2-live-result-list (LRL-R-6)
  'removed',
  'removed_not_submitted',
  // @akili-spec changes/round-one-shared-assessment (FR-9): a round-1 result nobody finished before the step-1 close.
  'not_finished',
] as const;
export type QaStatus = (typeof QA_STATUSES)[number];

/**
 * The statuses the program (SP) view documents and filters by. `not_finished` is
 * an internal QA state: the program reads such a result as Pending, never by that
 * name (changes/round-one-shared-assessment FR-9, design 7.6, P-5).
 */
export const SP_QA_STATUSES: readonly QaStatus[] = QA_STATUSES.filter(
  (status) => status !== 'not_finished',
);

export const QA_STATUS_LABELS: Readonly<Record<QaStatus, string>> = {
  pending: 'Pending',
  assessed: 'Assessed',
  returned_to_program: 'Returned to program',
  clarification_requested: 'Clarification requested',
  pending_tpb_review: 'Pending for TPB review',
  pending_ppu: 'Pending PPU',
  unresolved: 'Unresolved',
  quality_assessed: 'Quality Assessed',
  auto_validated: 'Auto-validated',
  // @akili-spec escalation/round-2-live-result-list (LRL-R-6)
  removed: 'Removed',
  removed_not_submitted: 'Removed from QA process (Not submitted)',
  // @akili-spec changes/round-one-shared-assessment (FR-9)
  not_finished: 'Not finished in round 1',
};

/**
 * One row of the FR-5 table. A key left out means "any". `null` inside a list
 * is "no assessment" or "not ended". Rows are read top to bottom, first match
 * wins.
 */
export interface StatusRule {
  readonly status: QaStatus;
  /** `timeline_results.status`. */
  readonly membershipStatus?: readonly TimelineResultStatus[];
  /** `timeline_results.end_reason`; `null` = the membership has not ended. */
  readonly endReason?: readonly (TimelineResultEndReason | null)[];
  /** `result_assessments.status` of the membership's current step (DD-3); `null` = no row. */
  readonly assessmentStatus?: readonly (ResultAssessmentStatus | null)[];
  /** Whether any comment thread of the assessment is `clarification_requested`. */
  readonly clarificationThread?: boolean;
  /**
   * The audience of the step the current assessment belongs to (escalation/round-2-tpb DD-T3).
   * A row that names it never matches an input without it (`undefined` or `null`).
   */
  readonly currentStep?: readonly StepAudience[];
  /**
   * P2-3917 (DD-P5): the timeline's `ppu` step is closed. A row that names it
   * never matches an input that leaves it out.
   */
  readonly ppuStepClosed?: boolean;
  /**
   * @akili-spec escalation/round-2-live-result-list (LRL-R-6): the stored
   * `timeline_results.reporting_state`. A row that names it never matches an
   * input that leaves it out or reads NULL.
   */
  readonly reportingState?: readonly TimelineResultReportingState[];
  /**
   * F-034: the timeline's `programs` step (step 2) has started, the moment the
   * program sees the comments (`commentsVisibleIn`). A row that names it never
   * matches an input that leaves it out.
   */
  readonly programsStepStarted?: boolean;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-9, design 7.6):
   * `timeline_results.round_one_unfinished_at` is set. A row that names it never
   * matches an input that leaves it out (the SP view).
   */
  readonly roundOneUnfinished?: boolean;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-2, design 7.6): the
   * assessment holds at least one sign-off (`assessment_reviewers.signed_at`).
   * A row that names it never matches an input that leaves it out (the SP view).
   */
  readonly signedOff?: boolean;
}

/** FR-5, row by row, in the order of the requirement's table. */
export const STATUS_RULES: readonly StatusRule[] = [
  { status: 'auto_validated', membershipStatus: ['auto_validated'] },
  // P2-3916 (DD-T3): the TPB's step-4 assessment. While it is open the result is
  // still Pending for TPB review; ended `escalated` it waits for the PPU. These
  // come first: the generic `pending` and `pending_tpb_review` rows would catch them.
  {
    status: 'pending_tpb_review',
    currentStep: ['tpb'],
    assessmentStatus: ['pending'],
  },
  // P2-3917 (FR-8, DD-P5): Pending PPU while step 5 is closed is Unresolved,
  // before and after the PPU's first Done. First, so the Pending PPU rows never catch it.
  {
    status: 'unresolved',
    currentStep: ['tpb'],
    assessmentStatus: ['escalated'],
    ppuStepClosed: true,
  },
  {
    status: 'unresolved',
    currentStep: ['ppu'],
    assessmentStatus: ['pending'],
    ppuStepClosed: true,
  },
  {
    status: 'pending_ppu',
    currentStep: ['tpb'],
    assessmentStatus: ['escalated'],
  },
  // P2-3917: the PPU's step-5 row is open (it has marked a case Done, not all).
  {
    status: 'pending_ppu',
    currentStep: ['ppu'],
    assessmentStatus: ['pending'],
  },
  // @akili-spec escalation/round-2-live-result-list (LRL-R-6): the Reporting
  // Tool's stored answer for a returned, not-resubmitted membership. Both rows
  // sit before the generic `pending` row (a returned membership may have no
  // assessment row) and before `clarification_requested` and
  // `returned_to_program`, which would otherwise catch a returned assessment.
  { status: 'removed', endReason: ['returned'], reportingState: ['removed'] },
  {
    status: 'removed_not_submitted',
    endReason: ['returned'],
    reportingState: ['not_submitted'],
  },
  // @akili-spec changes/round-one-shared-assessment (FR-9, design 7.6): a round-1
  // result nobody finished before the step-1 close. First of the three rows below,
  // because a result with a sign-off can still be not finished ("Finish anyway"
  // with a grey non-core field); then the sign-off `assessed`, then `pending`.
  {
    status: 'not_finished',
    membershipStatus: ['pending'],
    endReason: [null],
    assessmentStatus: [null, 'pending'],
    roundOneUnfinished: true,
  },
  // FR-2: a round-1 sign-off ends nothing, so the assessment stays `pending`; the
  // result reads Assessed. Rule `assessed` below (F-034) is untouched.
  {
    status: 'assessed',
    membershipStatus: ['pending'],
    endReason: [null],
    assessmentStatus: ['pending'],
    signedOff: true,
  },
  {
    status: 'pending',
    membershipStatus: ['pending'],
    assessmentStatus: [null, 'pending'],
  },
  {
    status: 'clarification_requested',
    membershipStatus: ['pending'],
    endReason: [null, 'returned'],
    assessmentStatus: ['returned'],
    clarificationThread: true,
  },
  // F-034: the assessor finished with comments but step 2 has not started, so
  // the program does not see them yet: the result is Assessed, not Returned to
  // program. A reader that leaves the step out (the SP view) reads the row below.
  {
    status: 'assessed',
    membershipStatus: ['pending'],
    endReason: [null],
    assessmentStatus: ['returned'],
    programsStepStarted: false,
  },
  {
    status: 'returned_to_program',
    membershipStatus: ['pending'],
    endReason: [null, 'returned'],
    assessmentStatus: ['returned'],
    clarificationThread: false,
  },
  // FR-14: the Lead's assessment of a round-2 membership ended `escalated`.
  { status: 'pending_tpb_review', assessmentStatus: ['escalated'] },
  { status: 'quality_assessed', assessmentStatus: ['quality_assessed'] },
];

/** What the status reads: the same inputs in TS and in SQL (design 7.2). */
export interface StatusInputs {
  membershipStatus: TimelineResultStatus;
  endReason: TimelineResultEndReason | null;
  assessmentStatus: ResultAssessmentStatus | null;
  hasClarificationThread: boolean;
  /** The audience of the current assessment's step (DD-T3); left out by readers that never see a round-2 step (the SP view). */
  currentStep?: StepAudience | null;
  /** The timeline's `ppu` step is closed (DD-P5); left out by readers that never see step 5 (the SP view). */
  ppuStepClosed?: boolean;
  /** The stored Reporting state of the membership (LRL-R-6); left out or NULL = as submitted. */
  reportingState?: TimelineResultReportingState | null;
  /** The timeline's `programs` step has started (F-034); left out by the SP view, which shows comments only from step 2 on. */
  programsStepStarted?: boolean;
  /** `round_one_unfinished_at` is set (FR-9); left out by the SP view, which reads such a result as Pending. */
  roundOneUnfinished?: boolean;
  /** The assessment holds a sign-off (FR-2); left out by the SP view, which never reads a round-1 sign-off. */
  signedOff?: boolean;
}

function holds<T>(allowed: readonly T[] | undefined, value: T): boolean {
  return allowed === undefined || allowed.includes(value);
}

/**
 * The QA status of a membership, or `null` when no row of the table matches
 * (a membership that is not in QA has no status; the worklist never lists it).
 */
export function statusOf(inputs: StatusInputs): QaStatus | null {
  const rule = STATUS_RULES.find(
    (row) =>
      holds(row.membershipStatus, inputs.membershipStatus) &&
      holds(row.endReason, inputs.endReason) &&
      holds(row.assessmentStatus, inputs.assessmentStatus) &&
      (row.clarificationThread === undefined ||
        row.clarificationThread === inputs.hasClarificationThread) &&
      (row.currentStep === undefined ||
        (inputs.currentStep != null &&
          row.currentStep.includes(inputs.currentStep))) &&
      (row.ppuStepClosed === undefined ||
        row.ppuStepClosed === (inputs.ppuStepClosed ?? null)) &&
      (row.reportingState === undefined ||
        (inputs.reportingState != null &&
          row.reportingState.includes(inputs.reportingState))) &&
      (row.programsStepStarted === undefined ||
        row.programsStepStarted === (inputs.programsStepStarted ?? null)) &&
      (row.roundOneUnfinished === undefined ||
        row.roundOneUnfinished === (inputs.roundOneUnfinished ?? null)) &&
      (row.signedOff === undefined ||
        row.signedOff === (inputs.signedOff ?? null)),
  );
  return rule?.status ?? null;
}

/**
 * The column expressions `statusSqlCase` reads, bound by the worklist query
 * (T-7). `hasClarificationThread` is any expression that is 1 or 0 (an
 * `EXISTS (...)`), the others are nullable columns of the joined row.
 */
export interface StatusSqlColumns {
  membershipStatus: SQLWrapper;
  endReason: SQLWrapper;
  assessmentStatus: SQLWrapper;
  hasClarificationThread: SQLWrapper;
  /** The audience of the current assessment's step, or NULL (DD-T3). Left out: no row that names a step matches. */
  currentStep?: SQLWrapper;
  /** 1 or 0: the timeline's `ppu` step is closed (DD-P5). Left out: no row that names it matches. */
  ppuStepClosed?: SQLWrapper;
  /** `timeline_results.reporting_state`, nullable (LRL-R-6). Left out: no row that names it matches. */
  reportingState?: SQLWrapper;
  /** 1 or 0: the timeline's `programs` step has started (F-034). Left out: no row that names it matches. */
  programsStepStarted?: SQLWrapper;
  /**
   * @akili-spec changes/move-ahead-early-step-two (P-12): 1 or 0, the row is
   * stamped `moved_to_step_two_at`. A stamped row reads as "step 2 started"
   * whatever the timeline's flag says, so it is also what the rule's
   * `programsStepStarted` is judged against. Left out: the timeline flag alone.
   */
  programsStepMoved?: SQLWrapper;
  /** 1 or 0: `round_one_unfinished_at IS NOT NULL` (FR-9). Left out: no row that names it matches. */
  roundOneUnfinished?: SQLWrapper;
  /** 1 or 0: an `EXISTS` over the assessment's reviewers with `signed_at` (FR-2). Left out: no row that names it matches. */
  signedOff?: SQLWrapper;
}

// The literals come from the closed constants above, never from a request, so
// they are written into the text instead of bound; this guard keeps it so.
function literal(value: string): SQL {
  if (!/^[a-z_]+$/.test(value)) {
    throw new Error(`status literal out of alphabet: ${value}`);
  }
  return sql.raw(`'${value}'`);
}

function listCondition(
  column: SQLWrapper,
  allowed: readonly (string | null)[],
): SQL {
  const values = allowed.filter((value): value is string => value !== null);
  const parts: SQL[] = [];
  if (allowed.includes(null)) parts.push(sql`${column} IS NULL`);
  if (values.length === 1) {
    parts.push(sql`${column} = ${literal(values[0])}`);
  } else if (values.length > 1) {
    parts.push(
      sql`${column} IN (${sql.join(values.map(literal), sql.raw(', '))})`,
    );
  }
  return parts.length === 1
    ? parts[0]
    : sql`(${sql.join(parts, sql.raw(' OR '))})`;
}

function ruleCondition(rule: StatusRule, columns: StatusSqlColumns): SQL {
  const conditions: SQL[] = [];
  if (rule.membershipStatus) {
    conditions.push(
      listCondition(columns.membershipStatus, rule.membershipStatus),
    );
  }
  if (rule.endReason) {
    conditions.push(listCondition(columns.endReason, rule.endReason));
  }
  if (rule.assessmentStatus) {
    conditions.push(
      listCondition(columns.assessmentStatus, rule.assessmentStatus),
    );
  }
  if (rule.clarificationThread !== undefined) {
    conditions.push(
      sql`${columns.hasClarificationThread} = ${sql.raw(rule.clarificationThread ? '1' : '0')}`,
    );
  }
  if (rule.ppuStepClosed !== undefined) {
    conditions.push(
      columns.ppuStepClosed === undefined
        ? sql.raw('1 = 0')
        : sql`${columns.ppuStepClosed} = ${sql.raw(rule.ppuStepClosed ? '1' : '0')}`,
    );
  }
  if (rule.programsStepStarted !== undefined) {
    const moved = columns.programsStepMoved;
    if (columns.programsStepStarted === undefined) {
      conditions.push(sql.raw('1 = 0'));
    } else if (moved !== undefined && rule.programsStepStarted) {
      // Started = the timeline's flag OR the row's own stamp (P-12).
      conditions.push(
        sql`(${columns.programsStepStarted} = 1 OR ${moved} = 1)`,
      );
    } else {
      // Not started = the flag is 0 AND the row is not stamped.
      if (moved !== undefined) conditions.push(sql`${moved} = 0`);
      conditions.push(
        sql`${columns.programsStepStarted} = ${sql.raw(rule.programsStepStarted ? '1' : '0')}`,
      );
    }
  }
  if (rule.roundOneUnfinished !== undefined) {
    conditions.push(
      columns.roundOneUnfinished === undefined
        ? sql.raw('1 = 0')
        : sql`${columns.roundOneUnfinished} = ${sql.raw(rule.roundOneUnfinished ? '1' : '0')}`,
    );
  }
  if (rule.signedOff !== undefined) {
    conditions.push(
      columns.signedOff === undefined
        ? sql.raw('1 = 0')
        : sql`${columns.signedOff} = ${sql.raw(rule.signedOff ? '1' : '0')}`,
    );
  }
  if (rule.reportingState) {
    conditions.push(
      columns.reportingState === undefined
        ? sql.raw('1 = 0')
        : listCondition(columns.reportingState, rule.reportingState),
    );
  }
  if (rule.currentStep) {
    conditions.push(
      columns.currentStep === undefined
        ? sql.raw('1 = 0')
        : listCondition(columns.currentStep, rule.currentStep),
    );
  }
  return conditions.length === 0
    ? sql.raw('TRUE')
    : sql.join(conditions, sql.raw(' AND '));
}

/**
 * The SQL `CASE` of the same table `statusOf` reads (DD-4): filter, count and
 * sort in the database with the status the view shows. No row matching gives
 * NULL, like `statusOf`.
 */
export function statusSqlCase(columns: StatusSqlColumns): SQL {
  const branches = STATUS_RULES.map(
    (rule) =>
      sql`WHEN ${ruleCondition(rule, columns)} THEN ${literal(rule.status)}`,
  );
  return sql`CASE ${sql.join(branches, sql.raw(' '))} ELSE NULL END`;
}
