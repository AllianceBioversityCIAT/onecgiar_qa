// @akili-spec changes/move-ahead-early-step-two
import {
  DEADLOCK_ATTEMPTS,
  isDeadlock,
} from '../../src/assessment/assessment.unit-of-work.js';
import type {
  NewStepTwoMove,
  StepTwoCandidateRow,
  StepTwoMoveCandidate,
  StepTwoMoveRow,
  StepTwoMoveStore,
  StepTwoMoveWriteStore,
  StepTwoTimeline,
} from '../../src/assessment/step-two-move.store.js';
import type {
  StepTwoMoveRepositories,
  StepTwoMoveTransactions,
} from '../../src/assessment/step-two-move.unit-of-work.js';
import type { StepTwoMoveCell } from '../../src/database/drizzle/schema/step-two-moves.js';
import { InMemoryAssessmentWriteStore } from './in-memory-assessment.js';
import { InMemoryStepCloseWriteStore } from './in-memory-step-close.js';
import type { StepTwoMovedCell } from '../../src/assessment/step-two-readiness.js';
import type { InMemoryAssessmentWorld } from './in-memory-assessment.js';
import { isOpenRoundOne } from './in-memory-step-close.js';

const STEP_ONE = 1;

/**
 * The step-1 readiness reads over the in-memory assessment world, with the
 * semantics of the Drizzle adapter: the candidate condition is the close's own
 * (`isOpenRoundOne`), the reviewers, validations and live comments are the
 * world's rows of those assessments, and `moved` counts the round-1 memberships
 * with a move stamp.
 */
export class InMemoryStepTwoMoveStore implements StepTwoMoveStore {
  /** Statements run, one per port call, so a spec can pin the fixed cost per timeline (MAS-NFR-4). */
  statements = 0;

  constructor(private readonly world: InMemoryAssessmentWorld) {}

  findTimeline(timelineId: number): Promise<StepTwoTimeline | undefined> {
    this.statements += 1;
    const timeline = this.world.timelines.find((t) => t.id === timelineId);
    if (timeline === undefined) return Promise.resolve(undefined);
    return Promise.resolve({
      id: timeline.id,
      cycleId: timeline.cycleId ?? 1,
      cycleStatus: timeline.cycleStatus ?? 'active',
      steps: [...timeline.steps]
        .sort((x, y) => x.position - y.position)
        .map((step) => ({
          position: step.position,
          name: step.name,
          audience: step.audience,
          opensAt: step.opensAt,
          closesAt: step.closesAt,
        })),
    });
  }

  findCandidates(timelineId: number): Promise<StepTwoCandidateRow[]> {
    this.statements += 4;
    const cycleId =
      this.world.timelines.find((t) => t.id === timelineId)?.cycleId ?? 1;
    return Promise.resolve(
      this.world.memberships
        .filter(
          (m) => m.timelineId === timelineId && isOpenRoundOne(this.world, m),
        )
        .sort((x, y) => x.id - y.id)
        .map((m) => {
          const assessment = this.world.assessments.find(
            (a) => a.membershipId === m.id && a.stepPosition === STEP_ONE,
          );
          return {
            membershipId: m.id,
            programClarisaId: m.programId,
            resultTypeKey: m.resultTypeKey,
            cycleId,
            assessment:
              assessment === undefined
                ? null
                : {
                    id: assessment.id,
                    fieldConfigVersion: assessment.fieldConfigVersion ?? 1,
                    fieldConfigVersionId:
                      assessment.fieldConfigVersionId === undefined
                        ? (assessment.fieldConfigVersion ?? 1)
                        : assessment.fieldConfigVersionId,
                  },
            reviewers:
              assessment === undefined
                ? []
                : this.world.reviewers
                    .filter((r) => r.assessmentId === assessment.id)
                    .map((r) => ({
                      signedAt: r.signedAt,
                      lastChangeAt: r.lastChangeAt,
                    })),
            validations: new Map(
              assessment === undefined
                ? []
                : this.world.validations
                    .filter((v) => v.assessmentId === assessment.id)
                    .map((v) => [v.fieldKey, v.validated] as const),
            ),
            liveCommentedKeys:
              assessment === undefined
                ? []
                : [
                    ...new Set(
                      this.world.comments
                        .filter(
                          (c) =>
                            c.assessmentId === assessment.id &&
                            c.state !== 'withdrawn' &&
                            (c.deletedAt ?? null) === null &&
                            c.fieldKey !== undefined,
                        )
                        .map((c) => c.fieldKey!),
                    ),
                  ],
          };
        }),
    );
  }

  findMovedCells(timelineId: number): Promise<StepTwoMovedCell[]> {
    this.statements += 1;
    const cells = new Map<string, StepTwoMovedCell>();
    for (const m of this.world.memberships) {
      if (
        m.timelineId !== timelineId ||
        (m.round ?? 1) !== 1 ||
        (m.movedToStepTwoAt ?? null) === null
      ) {
        continue;
      }
      const key = `${m.programId}|${m.resultTypeKey}`;
      const held = cells.get(key);
      if (held) held.count += 1;
      else {
        cells.set(key, {
          programClarisaId: m.programId,
          resultTypeKey: m.resultTypeKey,
          count: 1,
        });
      }
    }
    return Promise.resolve([...cells.values()]);
  }

  findMoves(timelineId: number): Promise<StepTwoMoveRow[]> {
    this.statements += 1;
    return Promise.resolve(
      this.world.stepTwoMoves
        .filter((move) => move.timelineId === timelineId)
        .sort(
          (a, b) => b.movedAt.getTime() - a.movedAt.getTime() || b.id - a.id,
        )
        .map((move) => ({
          id: move.id,
          movedAt: move.movedAt,
          movedBy: {
            id: move.movedBy,
            nickname:
              this.world.users.find((u) => u.id === move.movedBy)?.nickname ??
              null,
          },
          cells: move.cells.map((cell) => ({ ...cell })),
          counts: { ...move.counts },
        })),
    );
  }
}

/** The move's own statements over the world, with the undo log of its transaction. */
export class InMemoryStepTwoMoveWriteStore implements StepTwoMoveWriteStore {
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly undo: Array<() => void>,
  ) {}

  lockTimeline(timelineId: number): Promise<StepTwoTimeline | undefined> {
    this.world.statements += 1;
    this.world.writeLog.push('lockTimelineExclusive');
    return new InMemoryStepTwoMoveStore(this.world).findTimeline(timelineId);
  }

  findCandidatesOfCells(
    timelineId: number,
    cells: readonly StepTwoMoveCell[],
  ): Promise<StepTwoMoveCandidate[]> {
    this.world.statements += 1;
    // Like the SQL: the open round-1 condition and the chosen cells, by membership id.
    return Promise.resolve(
      this.world.memberships
        .filter(
          (m) =>
            m.timelineId === timelineId &&
            isOpenRoundOne(this.world, m) &&
            cells.some(
              (c) =>
                c.programId === m.programId &&
                c.resultTypeKey === m.resultTypeKey,
            ),
        )
        .sort((x, y) => x.id - y.id)
        .map((m) => {
          const assessment = this.world.assessments.find(
            (a) => a.membershipId === m.id && a.stepPosition === STEP_ONE,
          );
          return {
            membershipId: m.id,
            programClarisaId: m.programId,
            resultTypeKey: m.resultTypeKey,
            resultId: m.resultId ?? m.resultCode,
            phaseYear: m.phaseYear ?? 2026,
            assessment:
              assessment === undefined
                ? null
                : {
                    id: assessment.id,
                    fieldConfigVersion: assessment.fieldConfigVersion ?? 1,
                  },
          };
        }),
    );
  }

  insertMove(move: NewStepTwoMove): Promise<number> {
    this.world.statements += 1;
    this.world.writeLog.push('insertStepTwoMove');
    const row = {
      id: this.world.nextStepTwoMoveId++,
      timelineId: move.timelineId,
      cells: move.cells.map((cell) => ({ ...cell })),
      counts: { ...move.counts },
      movedBy: move.movedBy,
      movedAt: move.movedAt,
      requestId: move.requestId,
    };
    this.world.stepTwoMoves.push(row);
    this.undo.push(() => {
      this.world.stepTwoMoves = this.world.stepTwoMoves.filter(
        (r) => r !== row,
      );
    });
    return Promise.resolve(row.id);
  }

  stampMoved(
    membershipIds: readonly number[],
    moveId: number,
    at: Date,
  ): Promise<number> {
    this.world.statements += 1;
    this.world.writeLog.push('stampMoved');
    let stamped = 0;
    for (const id of membershipIds) {
      const row = this.world.memberships.find((m) => m.id === id);
      // The conditional UPDATE: only a membership not stamped yet.
      if (row === undefined || (row.movedToStepTwoAt ?? null) !== null)
        continue;
      const before = { at: row.movedToStepTwoAt, move: row.stepTwoMoveId };
      row.movedToStepTwoAt = at;
      row.stepTwoMoveId = moveId;
      this.undo.push(() => {
        row.movedToStepTwoAt = before.at;
        row.stepTwoMoveId = before.move;
      });
      stamped += 1;
    }
    return Promise.resolve(stamped);
  }
}

/**
 * One transaction over the world, like `InMemoryStepCloseUnitOfWork`: what
 * `work` wrote is kept when it resolves and put back when it throws. A spec
 * sets `beforeLock` to let something commit AFTER the service read and BEFORE
 * the timeline lock (an assessor edit between the matrix and the move), and
 * `deadlocks` to make the first attempts lose a deadlock.
 */
export class InMemoryStepTwoMoveTransactions implements StepTwoMoveTransactions {
  /** Runs once, at the start of the first attempt, before anything is locked. */
  beforeLock: (() => void) | null = null;
  /** Attempts that end in a deadlock before one is let through. */
  deadlocks = 0;

  constructor(private readonly world: InMemoryAssessmentWorld) {}

  async run<T>(
    work: (repositories: StepTwoMoveRepositories) => Promise<T>,
  ): Promise<T> {
    const hook = this.beforeLock;
    this.beforeLock = null;
    hook?.();
    for (let attempt = 1; ; attempt++) {
      this.world.transactions += 1;
      const undo: Array<() => void> = [];
      try {
        if (this.deadlocks > 0) {
          this.deadlocks -= 1;
          throw Object.assign(new Error('deadlock'), { errno: 1213 });
        }
        return await work({
          assessments: new InMemoryAssessmentWriteStore(this.world, undo),
          closing: new InMemoryStepCloseWriteStore(this.world, undo),
          moves: new InMemoryStepTwoMoveWriteStore(this.world, undo),
        });
      } catch (error) {
        for (const revert of undo.reverse()) revert();
        const deadlock = isDeadlock(error);
        if (attempt >= DEADLOCK_ATTEMPTS || !deadlock) throw error;
      }
    }
  }
}
