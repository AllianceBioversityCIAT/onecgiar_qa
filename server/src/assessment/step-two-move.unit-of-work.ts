// @akili-spec changes/move-ahead-early-step-two
import { Inject, Injectable } from '@nestjs/common';
import { TimelineNotFoundError } from '../admin-config/admin-config.errors.js';
import { CycleClosedError } from '../admin-config/admin-config.errors.js';
import { nowInRome } from '../admin-config/rome-date.js';
import { DRIZZLE } from '../database/drizzle/drizzle.constants.js';
import type { DrizzleDB } from '../database/drizzle/drizzle.module.js';
import type {
  StepTwoMoveCell,
  StepTwoMoveCounts,
} from '../database/drizzle/schema/step-two-moves.js';
import { LoadWindowClosedError } from '../ingestion/loads.errors.js';
import { EarlyCellsNotReadyError } from '../ingestion/loads.errors.js';
import { DrizzleAssessmentWriteStore } from './assessment.store.js';
import type { AssessmentWriteStore } from './assessment.store.js';
import { DEADLOCK_ATTEMPTS, isDeadlock } from './assessment.unit-of-work.js';
import {
  EarlyNoProgramsStepError,
  EarlyStepNotAssessorsError,
} from './assessment.errors.js';
import { endMembershipByOutcome } from './step-close.service.js';
import {
  CLOSE_STEP_POSITION,
  DrizzleStepCloseWriteStore,
  type StepCloseWriteStore,
} from './step-close.store.js';
import {
  DrizzleStepTwoMoveWriteStore,
  type StepTwoMoveWriteStore,
} from './step-two-move.store.js';
import {
  classifyCandidate,
  stepTwoTimeGate,
  type StepTwoUnavailableReason,
} from './step-two-readiness.js';

export const STEP_TWO_MOVE_TRANSACTIONS = Symbol('STEP_TWO_MOVE_TRANSACTIONS');

/** The stores of one move transaction (design 7.2). */
export interface StepTwoMoveRepositories {
  assessments: AssessmentWriteStore;
  closing: StepCloseWriteStore;
  moves: StepTwoMoveWriteStore;
}

/** Runs `work` in one database transaction: it commits when `work` resolves, rolls back when it throws. */
export interface StepTwoMoveTransactions {
  run<T>(
    work: (repositories: StepTwoMoveRepositories) => Promise<T>,
  ): Promise<T>;
}

/**
 * One MySQL transaction for a move (design 7.2, P-8): READ COMMITTED, the
 * stores bound to it. A deadlock victim is rolled back whole and the work runs
 * again, at most `DEADLOCK_ATTEMPTS` times, as the close and every assessment
 * write do. Nothing here has a rule; the sequence is `StepTwoMoveUnitOfWork`'s.
 */
@Injectable()
export class DrizzleStepTwoMoveTransactions implements StepTwoMoveTransactions {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async run<T>(
    work: (repositories: StepTwoMoveRepositories) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.transaction(
          (tx) =>
            work({
              assessments: new DrizzleAssessmentWriteStore(tx),
              closing: new DrizzleStepCloseWriteStore(tx),
              moves: new DrizzleStepTwoMoveWriteStore(tx),
            }),
          { isolationLevel: 'read committed' },
        );
      } catch (error) {
        if (attempt >= DEADLOCK_ATTEMPTS || !isDeadlock(error)) throw error;
      }
    }
  }
}

/** The Assessed field keys of one candidate as the service read them before the transaction. */
export interface StepTwoPinnedKeys {
  /** The step-1 assessment the keys belong to; `null` when nobody had opened the result. */
  assessmentId: number | null;
  fieldConfigVersion: number | null;
  keys: readonly string[];
}

export interface StepTwoMoveCommand {
  timelineId: number;
  /** The admin who moves: recorded on the `step_two_moves` row only (DD-7). */
  actorId: number;
  requestId: string | null;
  /** The clock, read once by the service: the gate, the end instant and every stamp use it. */
  now: Date;
  /** The chosen cells, distinct, as the request named them. */
  cells: readonly StepTwoMoveCell[];
  /** By membership id, read before the transaction (P-7). */
  assessedKeys: ReadonlyMap<number, StepTwoPinnedKeys>;
}

export interface StepTwoMoveResult {
  id: number;
  counts: StepTwoMoveCounts;
  cells: StepTwoMoveCell[];
}

const cellKey = (cell: StepTwoMoveCell) =>
  JSON.stringify([cell.programId, cell.resultTypeKey]);

/** A datetime column keeps whole seconds. */
const wholeSecond = (at: Date): Date =>
  new Date(Math.floor(at.getTime() / 1000) * 1000);

/** The refusal a closed time gate answers (design 6.2): the same errors the service raises before the lock. */
export function throwForGate(reason: StepTwoUnavailableReason | null): void {
  if (reason === null) return;
  if (reason === 'CYCLE_CLOSED') throw new CycleClosedError();
  if (reason === 'WINDOW_CLOSED') throw new LoadWindowClosedError();
  if (reason === 'STEP_NOT_ASSESSORS') throw new EarlyStepNotAssessorsError();
  throw new EarlyNoProgramsStepError();
}

/**
 * The write of a move to step 2 (design 7.2, DD-1, DD-2): ONE transaction, all
 * or nothing. In order: the timeline `FOR UPDATE` (every assessor write, the
 * close's per-membership work and the SP respond take it `FOR SHARE`, so they
 * wait, P-9), the time gate again, the candidates of the chosen cells by
 * membership id, each assessment then its membership `FOR UPDATE`, readiness
 * judged again on the locked rows (D3), and only then the ends: the close's own
 * end (`endMembershipByOutcome`, system actor) per candidate, the move row and
 * the stamp. A cell that is not ready, has no candidate or is outside the
 * scope refuses the whole move with nothing written.
 */
@Injectable()
export class StepTwoMoveUnitOfWork {
  constructor(
    @Inject(STEP_TWO_MOVE_TRANSACTIONS)
    private readonly transactions: StepTwoMoveTransactions,
  ) {}

  move(command: StepTwoMoveCommand): Promise<StepTwoMoveResult> {
    return this.transactions.run(
      async ({ assessments, closing, moves }): Promise<StepTwoMoveResult> => {
        const timeline = await moves.lockTimeline(command.timelineId);
        if (timeline === undefined) {
          throw new TimelineNotFoundError(command.timelineId);
        }
        throwForGate(
          stepTwoTimeGate({
            cycleStatus: timeline.cycleStatus,
            steps: timeline.steps,
            now: nowInRome(command.now),
          }).reason,
        );

        const chosen = new Set(command.cells.map(cellKey));
        // The store reads the chosen cells only; an unchosen candidate is also dropped here, so no read can ever hand one to the end.
        const candidates = (
          await moves.findCandidatesOfCells(command.timelineId, command.cells)
        )
          .filter((candidate) =>
            chosen.has(
              cellKey({
                programId: candidate.programClarisaId,
                resultTypeKey: candidate.resultTypeKey,
              }),
            ),
          )
          .sort((a, b) => a.membershipId - b.membershipId);

        // 1. Lock and judge, in membership order. Nothing is written yet.
        const notReady = new Set<string>();
        const judged: Array<{
          membershipId: number;
          resultId: number;
          phaseYear: number;
          assessmentId: number;
          cell: string;
          validations: Map<string, boolean>;
          liveCommentedKeys: string[];
          assessedKeys: readonly string[];
        }> = [];
        const withCandidates = new Set<string>();
        for (const candidate of candidates) {
          const cell = cellKey({
            programId: candidate.programClarisaId,
            resultTypeKey: candidate.resultTypeKey,
          });
          withCandidates.add(cell);
          // Nobody opened it: never Assessed, so nothing to lock.
          if (candidate.assessment === null) {
            notReady.add(cell);
            continue;
          }
          const locked = await assessments.lockAssessment(
            candidate.membershipId,
            CLOSE_STEP_POSITION,
          );
          const row = await closing.lockMembership(candidate.membershipId);
          const stillOpen =
            row !== undefined &&
            row.status === 'pending' &&
            !row.ended &&
            row.entryRound === 1 &&
            !row.unfinished &&
            locked !== undefined &&
            locked.status === 'pending' &&
            locked.id === candidate.assessment.id;
          const pinned = command.assessedKeys.get(candidate.membershipId);
          // A candidate the service did not read (loaded since), or one whose assessment or pinned version differs, was never judged: not ready.
          if (
            !stillOpen ||
            pinned === undefined ||
            pinned.assessmentId !== candidate.assessment.id ||
            pinned.fieldConfigVersion !==
              candidate.assessment.fieldConfigVersion
          ) {
            notReady.add(cell);
            continue;
          }
          const validations = new Map(
            (await assessments.findValidations(locked.id)).map((v) => [
              v.fieldKey,
              v.validated,
            ]),
          );
          const liveCommentedKeys =
            await assessments.findLiveCommentedFieldKeys(locked.id);
          const reviewers = await assessments.findReviewers(locked.id);
          const verdict = classifyCandidate({
            programClarisaId: candidate.programClarisaId,
            resultTypeKey: candidate.resultTypeKey,
            opened: true,
            reviewers,
            validations,
            liveCommentedKeys,
            assessedKeys: pinned.keys,
          });
          if (verdict !== 'assessed') {
            notReady.add(cell);
            continue;
          }
          judged.push({
            membershipId: candidate.membershipId,
            resultId: candidate.resultId,
            phaseYear: candidate.phaseYear,
            assessmentId: locked.id,
            cell,
            validations,
            liveCommentedKeys,
            assessedKeys: pinned.keys,
          });
        }
        // A chosen cell with no candidate is unknown, out of scope or already all moved.
        const refused = command.cells.filter((cell) => {
          const key = cellKey(cell);
          return notReady.has(key) || !withCandidates.has(key);
        });
        if (refused.length > 0) {
          throw new EarlyCellsNotReadyError(
            refused.map(({ programId, resultTypeKey }) => ({
              programId,
              resultTypeKey,
            })),
          );
        }

        // 2. Every cell is ready under the locks: end each candidate as the close does.
        const at = wholeSecond(command.now);
        const requestId = `step-two-move-${command.timelineId}-${command.now.getTime()}`;
        const counts: StepTwoMoveCounts = { returned: 0, qualityAssessed: 0 };
        for (const item of judged) {
          const { outcome } = await endMembershipByOutcome(
            { assessments, closing },
            {
              assessmentId: item.assessmentId,
              membership: {
                membershipId: item.membershipId,
                resultId: item.resultId,
                phaseYear: item.phaseYear,
              },
              validations: item.validations,
              liveCommentedKeys: item.liveCommentedKeys,
              assessedKeys: item.assessedKeys,
              at: command.now,
              requestId,
            },
          );
          if (outcome === 'returned') counts.returned += 1;
          else if (outcome === 'quality_assessed') counts.qualityAssessed += 1;
          else {
            // Judged ready a moment ago from the same rows: the close would not finish it. Nothing may stay written.
            const [programId, resultTypeKey] = JSON.parse(item.cell) as [
              number,
              string,
            ];
            throw new EarlyCellsNotReadyError([{ programId, resultTypeKey }]);
          }
        }

        // 3. The move row, then the stamp (its foreign key).
        const cells = command.cells.map(({ programId, resultTypeKey }) => ({
          programId,
          resultTypeKey,
        }));
        const id = await moves.insertMove({
          timelineId: command.timelineId,
          cells,
          counts,
          movedBy: command.actorId,
          movedAt: at,
          requestId: command.requestId,
        });
        const ids = judged.map((item) => item.membershipId);
        if ((await moves.stampMoved(ids, id, at)) !== ids.length) {
          throw new Error('step_two_move_stamp_mismatch');
        }
        return { id, counts, cells };
      },
    );
  }
}
