// @akili-spec changes/move-ahead-early-step-two
import type {
  StepTwoCandidateRow,
  StepTwoMoveStore,
  StepTwoTimeline,
} from '../../src/assessment/step-two-move.store.js';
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
}
