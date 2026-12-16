// F-061: the reads of the timeline comments export. One statement per page of
// the worklist (never one per result or per comment), plus the cycle year of
// the timeline once per file. No email column is ever selected.
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import { alias, type AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import { DRIZZLE } from '../../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../../database/drizzle/drizzle.module.js';
import { assessmentComments } from '../../database/drizzle/schema/assessment-comments.js';
import { assessmentFieldValidations } from '../../database/drizzle/schema/assessment-field-validations.js';
import { commentClarificationAnswers } from '../../database/drizzle/schema/comment-clarification-answers.js';
import { commentDecisions } from '../../database/drizzle/schema/comment-decisions.js';
import { cycles } from '../../database/drizzle/schema/cycles.js';
import { resultAssessments } from '../../database/drizzle/schema/result-assessments.js';
import { spCommentResponses } from '../../database/drizzle/schema/sp-comment-responses.js';
import { timelineResults } from '../../database/drizzle/schema/timeline-results.js';
import { timelines } from '../../database/drizzle/schema/timelines.js';
import { users } from '../../database/drizzle/schema/users.js';
import { RoleCode } from '../../users/permissions.js';
import type { CommentExportRecord } from './comments-export.rows.js';

/**
 * A decision body as the readers see it (LRM-R-6, DD-5): an agree with no text
 * is stored as `''` (the table's CHECK refuses NULL for it), read back as null.
 */
const nullIfEmpty = (column: AnyMySqlColumn) =>
  sql<string | null>`nullif(${column}, '')`;

export const COMMENTS_EXPORT_STORE = Symbol('COMMENTS_EXPORT_STORE');

export interface CommentsExportFilter {
  /** 1..5: the comments written at that step position. Absent = every step. */
  step?: number;
  /**
   * The asked step is the timeline's Programs step (found by audience, never by
   * position: a timeline may have a gap). Programs writes no comments: `step` is
   * then the assessors step and only its comments made visible to the program are read.
   */
  programsView?: boolean;
  /** Withdrawn and deleted comments too (marked in the sheet). Default false. */
  includeDeleted?: boolean;
}

export interface CommentsExportStore {
  /** The year of the timeline's cycle (the catalog year), `null` when the timeline is gone. */
  findCycleYear(timelineId: number): Promise<number | null>;
  /** Every comment of these memberships' chains (the membership and its `previous_membership_id`, as the worklist counts them) that passes the filter, keyed by the listed membership, with its latest response, that response's clarification answer, decisions and field validation. */
  findRows(
    membershipIds: readonly number[],
    filter: CommentsExportFilter,
  ): Promise<CommentExportRecord[]>;
}

type CommentsExportDb = Pick<DrizzleDB, 'select'>;

@Injectable()
export class DrizzleCommentsExportStore implements CommentsExportStore {
  constructor(@Inject(DRIZZLE) private readonly db: CommentsExportDb) {}

  async findCycleYear(timelineId: number): Promise<number | null> {
    const [row] = await this.db
      .select({ year: cycles.year })
      .from(timelines)
      .innerJoin(cycles, eq(cycles.id, timelines.cycleId))
      .where(eq(timelines.id, timelineId))
      .limit(1);
    return row?.year ?? null;
  }

  /** The page statement; public so a spec can read its SQL. */
  buildRowsQuery(
    membershipIds: readonly number[],
    filter: CommentsExportFilter,
  ) {
    // Latest program response of the comment, as a scalar inside this
    // statement (the pattern of `buildRoundOneThreadQuery`).
    const latestResponse = sql.identifier('latest_response');
    const latestResponseId = sql`(SELECT MAX(${latestResponse}.${sql.identifier('id')}) FROM ${sql.identifier('sp_comment_responses')} ${latestResponse} WHERE ${latestResponse}.${sql.identifier('comment_id')} = ${assessmentComments.id})`;
    const lead = alias(commentDecisions, 'lead_decision');
    const tpb = alias(commentDecisions, 'tpb_decision');
    const ppu = alias(commentDecisions, 'ppu_decision');
    const listed = alias(timelineResults, 'listed_row');
    const decisionOf = (
      table: { commentId: SQLWrapper; roleCode: SQLWrapper },
      role: string,
    ) =>
      and(eq(table.commentId, assessmentComments.id), eq(table.roleCode, role));

    const step = filter.step;
    const stepCondition =
      step === undefined
        ? undefined
        : filter.programsView === true
          ? and(
              eq(assessmentComments.stepPosition, step),
              isNotNull(assessmentComments.visibleToProgramAt),
            )
          : eq(assessmentComments.stepPosition, step);

    return (
      this.db
        .select({
          commentId: assessmentComments.id,
          // The LISTED row the comment belongs to: a round-2 row also carries its round-1 comments.
          membershipId: listed.id,
          fieldKey: assessmentComments.fieldKey,
          stepPosition: assessmentComments.stepPosition,
          body: assessmentComments.body,
          state: assessmentComments.state,
          authorNickname: users.nickname,
          authorAsAdmin: assessmentComments.actedAsAdmin,
          createdAt: assessmentComments.createdAt,
          withdrawnAt: assessmentComments.withdrawnAt,
          deletedAt: assessmentComments.deletedAt,
          validated: assessmentFieldValidations.validated,
          responseKind: spCommentResponses.kind,
          responseBody: spCommentResponses.body,
          responderName: spCommentResponses.responderName,
          respondedAt: spCommentResponses.createdAt,
          clarificationAnswer: commentClarificationAnswers.body,
          leadDecision: lead.decision,
          leadBody: nullIfEmpty(lead.body),
          tpbDecision: tpb.decision,
          tpbBody: nullIfEmpty(tpb.body),
          ppuDecision: ppu.decision,
        })
        .from(assessmentComments)
        .innerJoin(
          resultAssessments,
          eq(resultAssessments.id, assessmentComments.assessmentId),
        )
        // LRL-R-2 (design 7.2): a row's chain is its own membership and its
        // `previous_membership_id`, the same rule as the worklist's comment count.
        .innerJoin(
          listed,
          or(
            eq(listed.id, resultAssessments.timelineResultId),
            eq(listed.previousMembershipId, resultAssessments.timelineResultId),
          ),
        )
        .innerJoin(users, eq(users.id, assessmentComments.authorId))
        .leftJoin(
          assessmentFieldValidations,
          and(
            eq(
              assessmentFieldValidations.assessmentId,
              assessmentComments.assessmentId,
            ),
            eq(
              assessmentFieldValidations.fieldKey,
              assessmentComments.fieldKey,
            ),
          ),
        )
        .leftJoin(
          spCommentResponses,
          and(
            eq(spCommentResponses.commentId, assessmentComments.id),
            eq(spCommentResponses.id, latestResponseId),
          ),
        )
        // The answer to THAT response (one per request, `response_id` unique):
        // a newer response after an answered request shows no stale answer.
        .leftJoin(
          commentClarificationAnswers,
          eq(commentClarificationAnswers.responseId, spCommentResponses.id),
        )
        .leftJoin(lead, decisionOf(lead, RoleCode.LEAD_ASSESSOR))
        .leftJoin(tpb, decisionOf(tpb, RoleCode.TPB))
        .leftJoin(ppu, decisionOf(ppu, RoleCode.PPU))
        .where(
          and(
            inArray(listed.id, [...membershipIds]),
            filter.includeDeleted === true
              ? undefined
              : and(
                  isNull(assessmentComments.withdrawnAt),
                  isNull(assessmentComments.deletedAt),
                ),
            stepCondition,
          ),
        )
        .orderBy(
          asc(listed.id),
          asc(assessmentComments.stepPosition),
          asc(assessmentComments.createdAt),
          asc(assessmentComments.id),
        )
    );
  }

  async findRows(
    membershipIds: readonly number[],
    filter: CommentsExportFilter,
  ): Promise<CommentExportRecord[]> {
    if (membershipIds.length === 0) return [];
    const rows = await this.buildRowsQuery(membershipIds, filter);
    return rows.map(({ withdrawnAt, deletedAt, ...row }) => ({
      ...row,
      withdrawn: withdrawnAt !== null,
      deleted: deletedAt !== null,
    }));
  }
}
