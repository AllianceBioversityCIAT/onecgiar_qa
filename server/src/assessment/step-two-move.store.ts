// @akili-spec changes/move-ahead-early-step-two
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { assessmentComments } from '../database/drizzle/schema/assessment-comments.js';
import { assessmentFieldValidations } from '../database/drizzle/schema/assessment-field-validations.js';
import { assessmentReviewers } from '../database/drizzle/schema/assessment-reviewers.js';
import { cycles, type CycleStatus } from '../database/drizzle/schema/cycles.js';
import { fieldConfigVersions } from '../database/drizzle/schema/field-config-versions.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { timelineSteps } from '../database/drizzle/schema/timeline-steps.js';
import { timelines } from '../database/drizzle/schema/timelines.js';
import type { StepTwoMovedCell, StepTwoStep } from './step-two-readiness.js';
import { CLOSE_STEP_POSITION, openRoundOne } from './step-close.store.js';

export const STEP_TWO_MOVE_STORE = Symbol('STEP_TWO_MOVE_STORE');

/** The timeline as the time gate needs it. */
export interface StepTwoTimeline {
  id: number;
  cycleId: number;
  cycleStatus: CycleStatus;
  /** Ordered by position. */
  steps: StepTwoStep[];
}

/** One reviewer row of a candidate's step-1 assessment. */
export interface StepTwoReviewerRow {
  signedAt: Date | null;
  lastChangeAt: Date | null;
}

/**
 * An open round-1 candidate of a timeline (the close's own condition, P-4) with
 * everything the readiness reads, in a fixed number of statements per timeline
 * (MAS-NFR-4): its cell, the pinned configuration, its reviewer rows, its
 * validations and its live commented field keys.
 */
export interface StepTwoCandidateRow {
  membershipId: number;
  programClarisaId: number;
  resultTypeKey: string;
  cycleId: number;
  /** The step-1 assessment; `null` when nobody ever opened the result. */
  assessment: {
    id: number;
    fieldConfigVersion: number;
    fieldConfigVersionId: number | null;
  } | null;
  reviewers: StepTwoReviewerRow[];
  /** Field key to validated. */
  validations: Map<string, boolean>;
  liveCommentedKeys: string[];
}

/** The reads of the step-1 readiness, on the pool (design 7.1). */
export interface StepTwoMoveStore {
  /** The timeline with its cycle status and steps; `undefined` when there is none. */
  findTimeline(timelineId: number): Promise<StepTwoTimeline | undefined>;
  /** The open round-1 candidates of the timeline, with reviewers, validations and live comments. */
  findCandidates(timelineId: number): Promise<StepTwoCandidateRow[]>;
  /** Round-1 results already ended by a move, counted per cell. */
  findMovedCells(timelineId: number): Promise<StepTwoMovedCell[]>;
}

const t = timelineResults;
const a = resultAssessments;

type StepTwoReadDb = Pick<DrizzleDB, 'select' | 'selectDistinct'>;

/** Drizzle adapter of `StepTwoMoveStore`, on the pool. The `build*` methods are public so a spec can read each statement's SQL. */
@Injectable()
export class DrizzleStepTwoMoveStore implements StepTwoMoveStore {
  constructor(@Inject(DRIZZLE) private readonly db: StepTwoReadDb) {}

  buildTimeline(timelineId: number) {
    return this.db
      .select({
        id: timelines.id,
        cycleId: timelines.cycleId,
        cycleStatus: cycles.status,
        position: timelineSteps.position,
        name: timelineSteps.name,
        audience: timelineSteps.audience,
        opensAt: timelineSteps.opensAt,
        closesAt: timelineSteps.closesAt,
      })
      .from(timelines)
      .innerJoin(cycles, eq(cycles.id, timelines.cycleId))
      .innerJoin(timelineSteps, eq(timelineSteps.timelineId, timelines.id))
      .where(eq(timelines.id, timelineId))
      .orderBy(asc(timelineSteps.position));
  }

  async findTimeline(timelineId: number): Promise<StepTwoTimeline | undefined> {
    const rows = await this.buildTimeline(timelineId);
    const first = rows[0];
    if (first === undefined) return undefined;
    return {
      id: first.id,
      cycleId: first.cycleId,
      cycleStatus: first.cycleStatus,
      steps: rows.map((row) => ({
        position: row.position,
        name: row.name,
        audience: row.audience,
        opensAt: row.opensAt as RomeMinute,
        closesAt: row.closesAt as RomeMinute,
      })),
    };
  }

  buildCandidates(timelineId: number) {
    return this.db
      .select({
        membershipId: t.id,
        programClarisaId: t.programClarisaId,
        resultTypeKey: t.resultTypeKey,
        cycleId: t.cycleId,
        assessmentId: a.id,
        fieldConfigVersion: a.fieldConfigVersion,
        fieldConfigVersionId: fieldConfigVersions.id,
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, CLOSE_STEP_POSITION),
        ),
      )
      .leftJoin(
        fieldConfigVersions,
        and(
          eq(fieldConfigVersions.cycleId, t.cycleId),
          eq(fieldConfigVersions.number, a.fieldConfigVersion),
        ),
      )
      .where(and(eq(t.timelineId, timelineId), openRoundOne()))
      .orderBy(asc(t.id));
  }

  /** The reviewer rows of every candidate assessment of the timeline: one statement. */
  buildReviewers(timelineId: number) {
    return this.db
      .select({
        assessmentId: assessmentReviewers.assessmentId,
        signedAt: assessmentReviewers.signedAt,
        lastChangeAt: assessmentReviewers.lastChangeAt,
      })
      .from(assessmentReviewers)
      .innerJoin(a, eq(a.id, assessmentReviewers.assessmentId))
      .innerJoin(t, eq(t.id, a.timelineResultId))
      .where(
        and(
          eq(t.timelineId, timelineId),
          eq(a.stepPosition, CLOSE_STEP_POSITION),
          openRoundOne(),
        ),
      );
  }

  buildValidations(timelineId: number) {
    return this.db
      .select({
        assessmentId: assessmentFieldValidations.assessmentId,
        fieldKey: assessmentFieldValidations.fieldKey,
        validated: assessmentFieldValidations.validated,
      })
      .from(assessmentFieldValidations)
      .innerJoin(a, eq(a.id, assessmentFieldValidations.assessmentId))
      .innerJoin(t, eq(t.id, a.timelineResultId))
      .where(
        and(
          eq(t.timelineId, timelineId),
          eq(a.stepPosition, CLOSE_STEP_POSITION),
          openRoundOne(),
        ),
      );
  }

  buildLiveCommentedKeys(timelineId: number) {
    return this.db
      .selectDistinct({
        assessmentId: assessmentComments.assessmentId,
        fieldKey: assessmentComments.fieldKey,
      })
      .from(assessmentComments)
      .innerJoin(a, eq(a.id, assessmentComments.assessmentId))
      .innerJoin(t, eq(t.id, a.timelineResultId))
      .where(
        and(
          eq(t.timelineId, timelineId),
          eq(a.stepPosition, CLOSE_STEP_POSITION),
          openRoundOne(),
          ne(assessmentComments.state, 'withdrawn'),
          isNull(assessmentComments.deletedAt),
        ),
      );
  }

  async findCandidates(timelineId: number): Promise<StepTwoCandidateRow[]> {
    const rows = await this.buildCandidates(timelineId);
    if (rows.length === 0) return [];
    const [reviewers, validations, commented] = await Promise.all([
      this.buildReviewers(timelineId),
      this.buildValidations(timelineId),
      this.buildLiveCommentedKeys(timelineId),
    ]);
    const group = <R extends { assessmentId: number }>(list: R[]) => {
      const byId = new Map<number, R[]>();
      for (const row of list) {
        byId.set(row.assessmentId, [
          ...(byId.get(row.assessmentId) ?? []),
          row,
        ]);
      }
      return byId;
    };
    const reviewersOf = group(reviewers);
    const validationsOf = group(validations);
    const commentedOf = group(commented);
    return rows.map((row) => {
      const id = row.assessmentId;
      return {
        membershipId: row.membershipId,
        programClarisaId: row.programClarisaId,
        resultTypeKey: row.resultTypeKey,
        cycleId: row.cycleId,
        assessment:
          id === null || row.fieldConfigVersion === null
            ? null
            : {
                id,
                fieldConfigVersion: row.fieldConfigVersion,
                fieldConfigVersionId: row.fieldConfigVersionId,
              },
        reviewers: (id === null ? [] : (reviewersOf.get(id) ?? [])).map(
          (r) => ({ signedAt: r.signedAt, lastChangeAt: r.lastChangeAt }),
        ),
        validations: new Map(
          (id === null ? [] : (validationsOf.get(id) ?? [])).map((v) => [
            v.fieldKey,
            v.validated,
          ]),
        ),
        liveCommentedKeys: (id === null ? [] : (commentedOf.get(id) ?? [])).map(
          (c) => c.fieldKey,
        ),
      };
    });
  }

  buildMovedCells(timelineId: number) {
    return this.db
      .select({
        programClarisaId: t.programClarisaId,
        resultTypeKey: t.resultTypeKey,
        count: count(),
      })
      .from(t)
      .where(
        and(
          eq(t.timelineId, timelineId),
          eq(t.entryRound, 1),
          isNotNull(t.movedToStepTwoAt),
        ),
      )
      .groupBy(t.programClarisaId, t.resultTypeKey);
  }

  async findMovedCells(timelineId: number): Promise<StepTwoMovedCell[]> {
    const rows = await this.buildMovedCells(timelineId);
    return rows.map((row) => ({
      programClarisaId: row.programClarisaId,
      resultTypeKey: row.resultTypeKey,
      count: Number(row.count),
    }));
  }
}
