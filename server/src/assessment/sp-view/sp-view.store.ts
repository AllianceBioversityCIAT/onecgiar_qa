// P2-3911: the reads of the Science Program view (port + Drizzle adapter). A
// fixed number of statements per route, none per row. No statement selects an
// assessor's id, nickname, name or email: the SP view never carries one.
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { DRIZZLE } from '../../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../../database/drizzle/drizzle.module.js';
import {
  assessmentComments,
  type CommentState,
  type CommentValueCopy,
} from '../../database/drizzle/schema/assessment-comments.js';
import { commentClarificationAnswers } from '../../database/drizzle/schema/comment-clarification-answers.js';
import {
  commentDecisions,
  type CommentDecisionKind,
} from '../../database/drizzle/schema/comment-decisions.js';
import { cycles } from '../../database/drizzle/schema/cycles.js';
import {
  resultAssessments,
  type ResultAssessmentStatus,
} from '../../database/drizzle/schema/result-assessments.js';
import {
  spCommentResponses,
  type SpResponseKind,
} from '../../database/drizzle/schema/sp-comment-responses.js';
import {
  timelineResults,
  type TimelineResultEndReason,
  type TimelineResultReportingState,
  type TimelineResultStatus,
} from '../../database/drizzle/schema/timeline-results.js';
import { timelinePrograms } from '../../database/drizzle/schema/timeline-programs.js';
import { timelineSteps } from '../../database/drizzle/schema/timeline-steps.js';
import {
  timelines,
  type TimelineKind,
} from '../../database/drizzle/schema/timelines.js';
import { RoleCode } from '../../users/permissions.js';
import type { WorklistStep } from '../worklist.store.js';
import { programStateSql } from '../program-side-state.sql.js';

export const SP_VIEW_STORE = Symbol('SP_VIEW_STORE');

/** The comment states that count as answered by the program. */
export const ANSWERED_STATES: readonly CommentState[] = [
  'accepted',
  'accepted_with_comment',
  'disagreed',
];

/** A timeline of the active cycle that covers a program. */
export interface SpTimelineRecord {
  id: number;
  cycleId: number;
  name: string;
  kind: TimelineKind;
  /** Ordered by position. */
  steps: WorklistStep[];
}

export interface SpResultsCriteria {
  timelineId: number;
  programId: number;
  /** The step whose assessment feeds the status and the comments (the assessors' step); null = none. */
  assessmentStepPosition: number | null;
  /** The programs step has started: only then a comment counts as visible. */
  commentsVisible: boolean;
  /**
   * @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): comments are
   * also visible for the rows stamped `moved_to_step_two_at` (the programs step
   * is `upcoming` or later). Read per row; absent = false = today's rule.
   */
  movedCommentsVisible?: boolean;
}

/** One round-1 membership of the program, as the SP list shows it. */
export interface SpResultRecord {
  membershipId: number;
  resultCode: number;
  title: string | null;
  resultTypeKey: string;
  membershipStatus: TimelineResultStatus;
  endReason: TimelineResultEndReason | null;
  /** The stored Reporting state (LRL-R-6); null = as submitted. */
  reportingState: TimelineResultReportingState | null;
  assessmentStatus: ResultAssessmentStatus | null;
  hasClarificationThread: boolean;
  /** The result has a round-2 membership in this timeline with changed fields. */
  updated: boolean;
  /** The latest membership's lead center (DD-4); null = none. */
  leadCenterId: string | null;
  leadCenterLabel: string | null;
  /** SP-visible comments (0 while they are not visible). */
  comments: number;
  /** SP-visible comments the program accepted, accepted with a comment or disagreed with. */
  answered: number;
}

/** A comment as the SP view may read it: no author column at all. */
export interface SpCommentRecord {
  id: number;
  fieldKey: string;
  body: string;
  state: CommentState;
  valueCopy: CommentValueCopy;
  valueTruncated: boolean;
  createdAt: Date;
}

export interface SpResponseRecord {
  id: number;
  commentId: number;
  kind: SpResponseKind;
  body: string | null;
  responderName: string;
  responderEmail: string;
  programId: number;
  createdAt: Date;
}

export interface ClarificationAnswerRecord {
  id: number;
  commentId: number;
  responseId: number;
  body: string;
  createdAt: Date;
}

/** Where a comment lives, for the SP write and the assessor's clarification answer. */
export interface SpCommentScope {
  commentId: number;
  state: CommentState;
  authorId: number;
  fieldKey: string;
  visible: boolean;
  /** `deleted_at` is set (round-2 FR-10): the program cannot see or answer it. */
  deleted: boolean;
  assessmentId: number;
  stepPosition: number;
  membershipId: number;
  timelineId: number;
  resultCode: number;
  programId: number;
  round: number;
}

/**
 * Who owns a result in a timeline (LRL-R-3): the program of its latest
 * membership, and whether a round-2 membership exists.
 */
/** A visible comment of the program export, with its latest response and that response's answer. No author field exists (SVF-R-8). */
export interface SpExportCommentRecord {
  commentId: number;
  membershipId: number;
  /** The result the comment belongs to (its round-1 or round-2 membership). */
  resultCode: number;
  /** `timeline_results.entry_round` of the comment's membership. */
  round: number;
  /** The step the comment was written in: its audience is the role shown. */
  stepPosition: number;
  /** A QA Admin acting as the step's role wrote it. */
  actedAsAdmin: boolean;
  fieldKey: string;
  body: string;
  state: CommentState;
  createdAt: Date;
  responseKind: SpResponseKind | null;
  responseBody: string | null;
  responderName: string | null;
  respondedAt: Date | null;
  clarificationAnswer: string | null;
  /** The Lead assessor's and the TPB's decision on the comment, with their text (SP export, all rounds). */
  leadDecision: CommentDecisionKind | null;
  leadBody: string | null;
  tpbDecision: CommentDecisionKind | null;
  tpbBody: string | null;
}

export interface SpOwnerRecord {
  programId: number;
  hasRoundTwo: boolean;
}

export interface SpViewStore {
  /** One statement: the active cycle's timelines covering the program (the official one always), with their steps. */
  findTimelines(
    programId: number,
    timelineId?: number,
  ): Promise<SpTimelineRecord[]>;
  /** One statement: the program's round-1 memberships of the timeline that the worklist would list. */
  listResults(criteria: SpResultsCriteria): Promise<SpResultRecord[]>;
  /** One statement: the program of the latest membership of the code in the timeline, and whether round 2 exists; null when there is none (LRL-R-3). */
  findOwner(
    timelineId: number,
    resultCode: number,
  ): Promise<SpOwnerRecord | null>;
  /** One statement: the comments of an assessment the program may see (visible, not withdrawn), oldest first. */
  findVisibleComments(assessmentId: number): Promise<SpCommentRecord[]>;
  /** One statement (none for no id): who wrote each comment. Assessor side only; never read for the program. */
  findCommentAuthors(
    commentIds: readonly number[],
  ): Promise<Array<{ id: number; authorId: number }>>;
  /** One statement (none for no id): every response to these comments, oldest first. */
  findResponses(commentIds: readonly number[]): Promise<SpResponseRecord[]>;
  /** One statement (none for no id): every clarification answer to these comments. */
  findClarificationAnswers(
    commentIds: readonly number[],
  ): Promise<ClarificationAnswerRecord[]>;
  /**
   * One statement (none for no code): every live comment of these results (at most 200) in the
   * timeline, over all their memberships (round 1 and round 2) and steps, each with its latest
   * response, the answer to that response, and the Lead's and TPB's decisions. A comment of the
   * assessors' step counts only once visible to the program. Never an author.
   */
  findExportComments(
    timelineId: number,
    resultCodes: readonly number[],
    assessorsStepPosition: number,
  ): Promise<SpExportCommentRecord[]>;
  /** One statement: a comment with its assessment and membership; null when there is none. */
  findCommentScope(commentId: number): Promise<SpCommentScope | null>;
}

// ---- Drizzle adapter -------------------------------------------------------

type SpViewDb = Pick<DrizzleDB, 'select'>;

const t = timelineResults;
const a = resultAssessments;
const c = assessmentComments;
const id = (name: string) => sql.identifier(name);

/** Drizzle adapter of `SpViewStore`: read-only. */
@Injectable()
export class DrizzleSpViewStore implements SpViewStore {
  constructor(@Inject(DRIZZLE) private readonly db: SpViewDb) {}

  buildTimelinesQuery(programId: number, timelineId?: number) {
    return this.db
      .select({
        id: timelines.id,
        cycleId: timelines.cycleId,
        name: timelines.name,
        kind: timelines.kind,
        position: timelineSteps.position,
        stepName: timelineSteps.name,
        audience: timelineSteps.audience,
        opensAt: timelineSteps.opensAt,
        closesAt: timelineSteps.closesAt,
      })
      .from(timelines)
      .innerJoin(
        cycles,
        and(eq(cycles.id, timelines.cycleId), eq(cycles.status, 'active')),
      )
      .innerJoin(timelineSteps, eq(timelineSteps.timelineId, timelines.id))
      .where(
        and(
          timelineId === undefined ? undefined : eq(timelines.id, timelineId),
          or(
            eq(timelines.kind, 'official'),
            eq(timelines.allPrograms, true),
            exists(
              this.db
                .select({ one: sql`1` })
                .from(timelinePrograms)
                .where(
                  and(
                    eq(timelinePrograms.timelineId, timelines.id),
                    eq(timelinePrograms.programId, programId),
                  ),
                ),
            ),
          ),
        ),
      )
      .orderBy(asc(timelines.id), asc(timelineSteps.position));
  }

  async findTimelines(
    programId: number,
    timelineId?: number,
  ): Promise<SpTimelineRecord[]> {
    const rows = await this.buildTimelinesQuery(programId, timelineId);
    const byId = new Map<number, SpTimelineRecord>();
    for (const row of rows) {
      let timeline = byId.get(row.id);
      if (timeline === undefined) {
        timeline = {
          id: row.id,
          cycleId: row.cycleId,
          name: row.name,
          kind: row.kind,
          steps: [],
        };
        byId.set(row.id, timeline);
      }
      timeline.steps.push({
        position: row.position,
        name: row.stepName,
        audience: row.audience,
        opensAt: row.opensAt,
        closesAt: row.closesAt,
      });
    }
    return [...byId.values()];
  }

  /**
   * The correlated counts are spelled with table-qualified identifiers, so the
   * outer `result_assessments` row is never confused with an inner table.
   */
  private visibleCount(states: readonly CommentState[] | null): SQL<number> {
    const stateFilter =
      states === null
        ? sql``
        : sql` AND ${programStateSql()} IN (${sql.join(
            states.map((s) => sql`${s}`),
            sql.raw(', '),
          )})`;
    return sql<number>`(SELECT COUNT(*) FROM ${id('assessment_comments')} WHERE ${id('assessment_comments')}.${id('assessment_id')} = ${id('result_assessments')}.${id('id')} AND ${id('assessment_comments')}.${id('visible_to_program_at')} IS NOT NULL AND ${id('assessment_comments')}.${id('deleted_at')} IS NULL AND ${id('assessment_comments')}.${id('state')} <> 'withdrawn'${stateFilter})`;
  }

  /**
   * LRL-R-3: the program of the latest membership of the row's code is the
   * asked one: the round-2 membership's program when one exists, else the
   * row's own.
   */
  // @akili-spec escalation/round-2-live-result-list (LRL-R-3)
  private ownerIs(programId: number): SQL {
    return sql`COALESCE((SELECT ${id('latest')}.${id('program_clarisa_id')} FROM ${id('timeline_results')} AS ${id('latest')} WHERE ${id('latest')}.${id('timeline_id')} = ${id('timeline_results')}.${id('timeline_id')} AND ${id('latest')}.${id('result_code')} = ${id('timeline_results')}.${id('result_code')} AND ${id('latest')}.${id('entry_round')} = 2 ORDER BY ${id('latest')}.${id('id')} DESC LIMIT 1), ${id('timeline_results')}.${id('program_clarisa_id')}) = ${programId}`;
  }

  /**
   * The visible count of a row: the timeline's flag lets every row count; else,
   * while the programs step is `upcoming`, only a row stamped
   * `moved_to_step_two_at` (changes/move-ahead-early-step-two, DD-5); else 0.
   */
  private countFor(
    criteria: SpResultsCriteria,
    states: readonly CommentState[] | null,
  ): SQL<number> {
    if (criteria.commentsVisible) return this.visibleCount(states);
    if (criteria.movedCommentsVisible === true) {
      return sql<number>`(CASE WHEN ${id('timeline_results')}.${id('moved_to_step_two_at')} IS NOT NULL THEN ${this.visibleCount(states)} ELSE 0 END)`;
    }
    return sql<number>`0`;
  }

  buildResultsQuery(criteria: SpResultsCriteria) {
    const latest = alias(t, 'latest_round');
    // DD-4, JD-2: a round-2 row decides once its center is read; until then round 1 stands.
    const centerOf = (column: 'lead_center_id' | 'lead_center_label') =>
      sql<
        string | null
      >`CASE WHEN ${id('latest_round')}.${id('lead_center_read_at')} IS NOT NULL THEN ${id('latest_round')}.${id(column)} ELSE ${id('timeline_results')}.${id(column)} END`;
    return this.db
      .select({
        membershipId: t.id,
        resultCode: t.resultCode,
        title: t.title,
        resultTypeKey: t.resultTypeKey,
        membershipStatus: t.status,
        endReason: t.endReason,
        // @akili-spec escalation/round-2-live-result-list (LRL-R-6)
        reportingState: t.reportingState,
        assessmentStatus: a.status,
        hasClarificationThread: sql<number>`EXISTS (SELECT 1 FROM ${id('assessment_comments')} WHERE ${id('assessment_comments')}.${id('assessment_id')} = ${id('result_assessments')}.${id('id')} AND ${programStateSql()} = 'clarification_requested')`,
        // DD-11: a boolean only; `changed_fields` itself is never selected.
        updated: sql<number>`EXISTS (SELECT 1 FROM ${id('timeline_results')} AS ${id('round_two')} WHERE ${id('round_two')}.${id('timeline_id')} = ${id('timeline_results')}.${id('timeline_id')} AND ${id('round_two')}.${id('result_code')} = ${id('timeline_results')}.${id('result_code')} AND ${id('round_two')}.${id('entry_round')} = 2 AND COALESCE(JSON_LENGTH(${id('round_two')}.${id('changed_fields')}), 0) > 0)`,
        leadCenterId: centerOf('lead_center_id'),
        leadCenterLabel: centerOf('lead_center_label'),
        comments: this.countFor(criteria, null),
        answered: this.countFor(criteria, ANSWERED_STATES),
      })
      .from(t)
      .leftJoin(
        latest,
        and(
          eq(latest.timelineId, t.timelineId),
          eq(latest.resultCode, t.resultCode),
          eq(latest.entryRound, 2),
        ),
      )
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          // Position 0 never exists (positions are 1 to 5): no step, no assessment.
          eq(a.stepPosition, criteria.assessmentStepPosition ?? 0),
        ),
      )
      .where(
        and(
          eq(t.timelineId, criteria.timelineId),
          // @akili-spec escalation/round-2-live-result-list (LRL-R-3): the owner is the program of the latest membership.
          this.ownerIs(criteria.programId),
          eq(t.entryRound, 1),
          ne(t.status, 'not_in_qa'),
          // The worklist's listed predicate (design 7.2).
          or(
            sql`${t.endedAt} IS NULL`,
            inArray(t.endReason, ['released_qaed', 'returned']),
          ),
        ),
      )
      .orderBy(asc(t.resultCode), asc(t.id));
  }

  async listResults(criteria: SpResultsCriteria): Promise<SpResultRecord[]> {
    const rows = await this.buildResultsQuery(criteria);
    return rows.map((row) => ({
      membershipId: row.membershipId,
      resultCode: row.resultCode,
      title: row.title,
      resultTypeKey: row.resultTypeKey,
      membershipStatus: row.membershipStatus,
      endReason: row.endReason,
      reportingState: row.reportingState,
      assessmentStatus: row.assessmentStatus,
      hasClarificationThread: Number(row.hasClarificationThread) === 1,
      updated: Number(row.updated) === 1,
      leadCenterId: row.leadCenterId,
      leadCenterLabel: row.leadCenterLabel,
      comments: Number(row.comments),
      answered: Number(row.answered),
    }));
  }

  /** The owner statement (LRL-R-3); public so a spec can read its SQL. */
  buildOwnerQuery(timelineId: number, resultCode: number) {
    return this.db
      .select({ programId: t.programClarisaId, round: t.entryRound })
      .from(t)
      .where(and(eq(t.timelineId, timelineId), eq(t.resultCode, resultCode)))
      .orderBy(desc(t.entryRound), desc(t.id))
      .limit(1);
  }

  async findOwner(
    timelineId: number,
    resultCode: number,
  ): Promise<SpOwnerRecord | null> {
    const [row] = await this.buildOwnerQuery(timelineId, resultCode);
    if (row === undefined) return null;
    return { programId: row.programId, hasRoundTwo: row.round >= 2 };
  }

  buildVisibleCommentsQuery(assessmentId: number) {
    return this.db
      .select({
        id: c.id,
        fieldKey: c.fieldKey,
        body: c.body,
        state: c.state,
        valueCopy: c.valueCopy,
        valueTruncated: c.valueTruncated,
        createdAt: c.createdAt,
      })
      .from(c)
      .where(
        and(
          eq(c.assessmentId, assessmentId),
          isNotNull(c.visibleToProgramAt),
          ne(c.state, 'withdrawn'),
          // Round-2 FR-10: a comment the Lead deleted is not shown to the program.
          isNull(c.deletedAt),
        ),
      )
      .orderBy(asc(c.createdAt), asc(c.id));
  }

  async findVisibleComments(assessmentId: number): Promise<SpCommentRecord[]> {
    return await this.buildVisibleCommentsQuery(assessmentId);
  }

  buildCommentAuthorsQuery(commentIds: readonly number[]) {
    return this.db
      .select({ id: c.id, authorId: c.authorId })
      .from(c)
      .where(inArray(c.id, [...commentIds]));
  }

  async findCommentAuthors(
    commentIds: readonly number[],
  ): Promise<Array<{ id: number; authorId: number }>> {
    if (commentIds.length === 0) return [];
    return await this.buildCommentAuthorsQuery(commentIds);
  }

  buildResponsesQuery(commentIds: readonly number[]) {
    const r = spCommentResponses;
    return this.db
      .select({
        id: r.id,
        commentId: r.commentId,
        kind: r.kind,
        body: r.body,
        responderName: r.responderName,
        responderEmail: r.responderEmail,
        programId: r.programId,
        createdAt: r.createdAt,
      })
      .from(r)
      .where(inArray(r.commentId, [...commentIds]))
      .orderBy(asc(r.commentId), asc(r.id));
  }

  async findResponses(
    commentIds: readonly number[],
  ): Promise<SpResponseRecord[]> {
    if (commentIds.length === 0) return [];
    return await this.buildResponsesQuery(commentIds);
  }

  buildClarificationAnswersQuery(commentIds: readonly number[]) {
    const x = commentClarificationAnswers;
    return this.db
      .select({
        id: x.id,
        commentId: x.commentId,
        responseId: x.responseId,
        body: x.body,
        createdAt: x.createdAt,
      })
      .from(x)
      .where(inArray(x.commentId, [...commentIds]))
      .orderBy(asc(x.id));
  }

  async findClarificationAnswers(
    commentIds: readonly number[],
  ): Promise<ClarificationAnswerRecord[]> {
    if (commentIds.length === 0) return [];
    return await this.buildClarificationAnswersQuery(commentIds);
  }

  buildExportCommentsQuery(
    timelineId: number,
    resultCodes: readonly number[],
    assessorsStepPosition: number,
  ) {
    const r = spCommentResponses;
    const lead = alias(commentDecisions, 'lead_decision');
    const tpb = alias(commentDecisions, 'tpb_decision');
    // The latest response of the comment, as one scalar (the admin export's pattern).
    const latestResponseId = sql`(SELECT MAX(${id('latest_response')}.${id('id')}) FROM ${id('sp_comment_responses')} ${id('latest_response')} WHERE ${id('latest_response')}.${id('comment_id')} = ${c.id})`;
    return (
      this.db
        .select({
          commentId: c.id,
          membershipId: a.timelineResultId,
          resultCode: t.resultCode,
          round: t.entryRound,
          stepPosition: c.stepPosition,
          actedAsAdmin: c.actedAsAdmin,
          fieldKey: c.fieldKey,
          body: c.body,
          state: c.state,
          createdAt: c.createdAt,
          responseKind: r.kind,
          responseBody: r.body,
          responderName: r.responderName,
          respondedAt: r.createdAt,
          clarificationAnswer: commentClarificationAnswers.body,
          leadDecision: lead.decision,
          leadBody: sql<string | null>`nullif(${lead.body}, '')`,
          tpbDecision: tpb.decision,
          tpbBody: sql<string | null>`nullif(${tpb.body}, '')`,
        })
        .from(c)
        .innerJoin(a, eq(a.id, c.assessmentId))
        .innerJoin(t, eq(t.id, a.timelineResultId))
        .leftJoin(r, and(eq(r.commentId, c.id), eq(r.id, latestResponseId)))
        // The answer to THAT response only (JD-7): an older response's answer never shows.
        .leftJoin(
          commentClarificationAnswers,
          eq(commentClarificationAnswers.responseId, r.id),
        )
        .leftJoin(
          lead,
          and(
            eq(lead.commentId, c.id),
            eq(lead.roleCode, RoleCode.LEAD_ASSESSOR),
          ),
        )
        .leftJoin(
          tpb,
          and(eq(tpb.commentId, c.id), eq(tpb.roleCode, RoleCode.TPB)),
        )
        .where(
          and(
            eq(t.timelineId, timelineId),
            inArray(t.resultCode, [...resultCodes]),
            // An assessors' comment the program has not been shown yet stays out.
            or(
              ne(c.stepPosition, assessorsStepPosition),
              isNotNull(c.visibleToProgramAt),
            ),
            isNull(c.deletedAt),
            ne(c.state, 'withdrawn'),
          ),
        )
        .orderBy(
          asc(t.resultCode),
          asc(t.entryRound),
          asc(c.stepPosition),
          asc(c.createdAt),
          asc(c.id),
        )
    );
  }

  async findExportComments(
    timelineId: number,
    resultCodes: readonly number[],
    assessorsStepPosition: number,
  ): Promise<SpExportCommentRecord[]> {
    if (resultCodes.length === 0) return [];
    return await this.buildExportCommentsQuery(
      timelineId,
      resultCodes,
      assessorsStepPosition,
    );
  }

  buildCommentScopeQuery(commentId: number) {
    return this.db
      .select({
        commentId: c.id,
        state: c.state,
        authorId: c.authorId,
        fieldKey: c.fieldKey,
        visibleAt: c.visibleToProgramAt,
        deletedAt: c.deletedAt,
        assessmentId: a.id,
        stepPosition: a.stepPosition,
        membershipId: t.id,
        timelineId: t.timelineId,
        resultCode: t.resultCode,
        programId: t.programClarisaId,
        round: t.entryRound,
      })
      .from(c)
      .innerJoin(a, eq(a.id, c.assessmentId))
      .innerJoin(t, eq(t.id, a.timelineResultId))
      .where(eq(c.id, commentId))
      .limit(1);
  }

  async findCommentScope(commentId: number): Promise<SpCommentScope | null> {
    const [row] = await this.buildCommentScopeQuery(commentId);
    if (row === undefined) return null;
    const { visibleAt, deletedAt, ...rest } = row;
    return {
      ...rest,
      visible: visibleAt !== null,
      deleted: deletedAt !== null,
    };
  }
}
