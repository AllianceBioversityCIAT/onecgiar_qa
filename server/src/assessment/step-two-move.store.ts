// @akili-spec changes/move-ahead-early-step-two
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
} from 'drizzle-orm';
import type { RomeMinute } from '../admin-config/rome-date.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import { assessmentComments } from '../database/drizzle/schema/assessment-comments.js';
import { assessmentFieldValidations } from '../database/drizzle/schema/assessment-field-validations.js';
import { assessmentReviewers } from '../database/drizzle/schema/assessment-reviewers.js';
import { cycles, type CycleStatus } from '../database/drizzle/schema/cycles.js';
import { fieldConfigVersions } from '../database/drizzle/schema/field-config-versions.js';
import { resultAssessments } from '../database/drizzle/schema/result-assessments.js';
import {
  stepTwoMoves,
  type StepTwoMoveCell,
  type StepTwoMoveCounts,
} from '../database/drizzle/schema/step-two-moves.js';
import { timelineResults } from '../database/drizzle/schema/timeline-results.js';
import { timelineSteps } from '../database/drizzle/schema/timeline-steps.js';
import { timelines } from '../database/drizzle/schema/timelines.js';
import { users } from '../database/drizzle/schema/users.js';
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

/** One move of the history (design 6.3), with who made it. */
export interface StepTwoMoveRow {
  id: number;
  movedAt: Date;
  movedBy: { id: number; nickname: string | null };
  cells: StepTwoMoveCell[];
  counts: StepTwoMoveCounts;
}

/** The reads of the step-1 readiness and the history, on the pool (design 6.3, 7.1). */
export interface StepTwoMoveStore {
  /** The timeline with its cycle status and steps; `undefined` when there is none. */
  findTimeline(timelineId: number): Promise<StepTwoTimeline | undefined>;
  /** The open round-1 candidates of the timeline, with reviewers, validations and live comments. */
  findCandidates(timelineId: number): Promise<StepTwoCandidateRow[]>;
  /** Round-1 results already ended by a move, counted per cell. */
  findMovedCells(timelineId: number): Promise<StepTwoMovedCell[]>;
  /** The moves of the timeline, newest first (MAS-R-7). */
  findMoves(timelineId: number): Promise<StepTwoMoveRow[]>;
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
  /** Newest first: the history index is (timeline, moved at); the id breaks a tie in the same second. */
  buildMoves(timelineId: number) {
    return this.db
      .select({
        id: stepTwoMoves.id,
        movedAt: stepTwoMoves.movedAt,
        cells: stepTwoMoves.cells,
        counts: stepTwoMoves.counts,
        userId: users.id,
        nickname: users.nickname,
      })
      .from(stepTwoMoves)
      .innerJoin(users, eq(users.id, stepTwoMoves.movedBy))
      .where(eq(stepTwoMoves.timelineId, timelineId))
      .orderBy(desc(stepTwoMoves.movedAt), desc(stepTwoMoves.id));
  }

  async findMoves(timelineId: number): Promise<StepTwoMoveRow[]> {
    const rows = await this.buildMoves(timelineId);
    return rows.map((row) => ({
      id: row.id,
      movedAt: row.movedAt,
      movedBy: { id: row.userId, nickname: row.nickname },
      cells: row.cells,
      counts: row.counts,
    }));
  }
}

/** An open round-1 candidate of the chosen cells, as the move reads it under the timeline lock. */
export interface StepTwoMoveCandidate {
  membershipId: number;
  programClarisaId: number;
  resultTypeKey: string;
  resultId: number;
  phaseYear: number;
  /** The step-1 assessment; `null` when nobody ever opened the result. */
  assessment: { id: number; fieldConfigVersion: number } | null;
}

/** What a move writes besides the ends (design 5, 7.2). */
export interface NewStepTwoMove {
  timelineId: number;
  cells: StepTwoMoveCell[];
  counts: StepTwoMoveCounts;
  movedBy: number;
  movedAt: Date;
  requestId: string | null;
}

/**
 * The statements of one move that are not the shared end, bound to the move's
 * transaction (design 7.2). The assessments are locked through
 * `AssessmentWriteStore` and the memberships through `StepCloseWriteStore`,
 * the same ports the close ends through.
 */
export interface StepTwoMoveWriteStore {
  /**
   * Two statements: the timeline row `FOR UPDATE`, then its cycle status and
   * steps (stable under that lock, as a timeline edit takes the row first).
   * `undefined` when the timeline is gone.
   */
  lockTimeline(timelineId: number): Promise<StepTwoTimeline | undefined>;
  /** One statement: the open round-1 candidates of these cells, by membership id. */
  findCandidatesOfCells(
    timelineId: number,
    cells: readonly StepTwoMoveCell[],
  ): Promise<StepTwoMoveCandidate[]>;
  /** One statement: the `step_two_moves` row. Returns its id. */
  insertMove(move: NewStepTwoMove): Promise<number>;
  /**
   * One conditional statement: stamps these memberships as moved where they are
   * not stamped yet. Returns the rows it stamped; a caller that gets fewer than
   * it asked for rolls back.
   */
  stampMoved(
    membershipIds: readonly number[],
    moveId: number,
    at: Date,
  ): Promise<number>;
}

type StepTwoMoveWriteDb = Pick<
  DrizzleDB,
  'select' | 'selectDistinct' | 'insert' | 'update'
>;

/** Drizzle adapter of `StepTwoMoveWriteStore`, built ON a transaction by the move's unit of work. */
export class DrizzleStepTwoMoveWriteStore implements StepTwoMoveWriteStore {
  private readonly reads: DrizzleStepTwoMoveStore;

  constructor(private readonly db: StepTwoMoveWriteDb) {
    this.reads = new DrizzleStepTwoMoveStore(db);
  }

  buildTimelineLock(timelineId: number) {
    return this.db
      .select({ id: timelines.id })
      .from(timelines)
      .where(eq(timelines.id, timelineId))
      .limit(1)
      .for('update');
  }

  async lockTimeline(timelineId: number): Promise<StepTwoTimeline | undefined> {
    const [row] = await this.buildTimelineLock(timelineId);
    if (row === undefined) return undefined;
    return this.reads.findTimeline(timelineId);
  }

  buildCandidatesOfCells(
    timelineId: number,
    cells: readonly StepTwoMoveCell[],
  ) {
    return this.db
      .select({
        membershipId: t.id,
        programClarisaId: t.programClarisaId,
        resultTypeKey: t.resultTypeKey,
        resultId: t.resultId,
        phaseYear: t.phaseYear,
        assessmentId: a.id,
        fieldConfigVersion: a.fieldConfigVersion,
      })
      .from(t)
      .leftJoin(
        a,
        and(
          eq(a.timelineResultId, t.id),
          eq(a.stepPosition, CLOSE_STEP_POSITION),
        ),
      )
      .where(
        and(
          eq(t.timelineId, timelineId),
          openRoundOne(),
          // The chosen cells only: a candidate of any other cell is never read, so never ended.
          or(
            ...cells.map((cell) =>
              and(
                eq(t.programClarisaId, cell.programId),
                eq(t.resultTypeKey, cell.resultTypeKey),
              ),
            ),
          ),
        ),
      )
      .orderBy(asc(t.id));
  }

  async findCandidatesOfCells(
    timelineId: number,
    cells: readonly StepTwoMoveCell[],
  ): Promise<StepTwoMoveCandidate[]> {
    const rows = await this.buildCandidatesOfCells(timelineId, cells);
    return rows.map((row) => ({
      membershipId: row.membershipId,
      programClarisaId: row.programClarisaId,
      resultTypeKey: row.resultTypeKey,
      resultId: row.resultId,
      phaseYear: row.phaseYear,
      assessment:
        row.assessmentId === null || row.fieldConfigVersion === null
          ? null
          : {
              id: row.assessmentId,
              fieldConfigVersion: row.fieldConfigVersion,
            },
    }));
  }

  buildInsertMove(move: NewStepTwoMove) {
    return this.db.insert(stepTwoMoves).values({
      timelineId: move.timelineId,
      cells: move.cells,
      counts: move.counts,
      movedBy: move.movedBy,
      movedAt: move.movedAt,
      requestId: move.requestId,
    });
  }

  async insertMove(move: NewStepTwoMove): Promise<number> {
    const [header] = await this.buildInsertMove(move);
    return header.insertId;
  }

  buildStampMoved(membershipIds: readonly number[], moveId: number, at: Date) {
    return this.db
      .update(t)
      .set({ movedToStepTwoAt: at, stepTwoMoveId: moveId })
      .where(
        and(
          inArray(t.id, [...membershipIds]),
          // The guard: a membership already moved matches nothing.
          isNull(t.movedToStepTwoAt),
        ),
      );
  }

  async stampMoved(
    membershipIds: readonly number[],
    moveId: number,
    at: Date,
  ): Promise<number> {
    if (membershipIds.length === 0) return 0;
    const [header] = await this.buildStampMoved(membershipIds, moveId, at);
    return header.affectedRows;
  }
}
