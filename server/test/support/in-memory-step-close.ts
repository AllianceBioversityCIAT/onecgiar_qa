// @akili-spec changes/round-one-shared-assessment
import type { RomeMinute } from '../../src/admin-config/rome-date.js';
import type {
  CloseMarker,
  DueTimeline,
  LockedMembership,
  OpenMembership,
  StepCloseRepositories,
  StepCloseStore,
  StepCloseUnitOfWork,
  StepCloseWriteStore,
} from '../../src/assessment/step-close.store.js';
import {
  InMemoryAssessmentWorld,
  InMemoryAssessmentWriteStore,
  type FakeMembership,
} from './in-memory-assessment.js';

// The step-1 close over the in-memory assessment world (T-5), with the
// semantics of the Drizzle adapters: the open-membership condition of the due
// query and of the keyset walk is the SQL one (`openRoundOne`), the marker is
// an INSERT IGNORE on (timeline, step, job), and the membership writes are
// conditional. Each port call is one counted statement.

const STEP_ONE = 1;

/** The open-membership condition of design 7.3, over a fake membership. */
export function isOpenRoundOne(
  world: InMemoryAssessmentWorld,
  membership: FakeMembership,
): boolean {
  if ((membership.status ?? 'pending') !== 'pending') return false;
  if (membership.ended === true) return false;
  if ((membership.round ?? 1) !== 1) return false;
  if ((membership.roundOneUnfinishedAt ?? null) !== null) return false;
  const assessment = world.assessments.find(
    (a) => a.membershipId === membership.id && a.stepPosition === STEP_ONE,
  );
  return assessment === undefined || assessment.status === 'pending';
}

export class InMemoryStepCloseStore implements StepCloseStore {
  /** The markers written, in order. */
  markers: CloseMarker[] = [];
  /** Every page the walk asked for. */
  pages: Array<{ timelineId: number; afterId: number; limit: number }> = [];
  /** A call number (1-based) after which `findOpenMemberships` throws: the guard of a walk that never ends. */
  maxPageCalls: number | null = null;
  /** Makes `recordClose` throw. */
  failMarker = false;

  constructor(private readonly world: InMemoryAssessmentWorld) {}

  findDueTimelines(now: RomeMinute): Promise<DueTimeline[]> {
    this.world.statements += 1;
    return Promise.resolve(
      this.world.timelines
        .filter((timeline) => (timeline.cycleStatus ?? 'active') === 'active')
        .filter((timeline) => {
          const step = timeline.steps.find(
            (s) => s.position === STEP_ONE && s.audience === 'assessors',
          );
          return step !== undefined && step.closesAt < now;
        })
        .filter((timeline) =>
          this.world.memberships.some(
            (m) =>
              m.timelineId === timeline.id && isOpenRoundOne(this.world, m),
          ),
        )
        .sort((x, y) => x.id - y.id)
        .map((timeline) => ({
          timelineId: timeline.id,
          cycleId: timeline.cycleId ?? 1,
        })),
    );
  }

  findOpenMemberships(
    timelineId: number,
    afterId: number,
    limit: number,
  ): Promise<OpenMembership[]> {
    this.world.statements += 1;
    this.pages.push({ timelineId, afterId, limit });
    if (this.maxPageCalls !== null && this.pages.length > this.maxPageCalls) {
      return Promise.reject(new Error('the walk did not terminate'));
    }
    const cycleId =
      this.world.timelines.find((t) => t.id === timelineId)?.cycleId ?? 1;
    return Promise.resolve(
      this.world.memberships
        .filter(
          (m) =>
            m.timelineId === timelineId &&
            m.id > afterId &&
            isOpenRoundOne(this.world, m),
        )
        .sort((x, y) => x.id - y.id)
        .slice(0, limit)
        .map((m) => {
          const assessment = this.world.assessments.find(
            (a) => a.membershipId === m.id && a.stepPosition === STEP_ONE,
          );
          return {
            membershipId: m.id,
            resultCode: m.resultCode,
            resultId: m.resultId ?? m.resultCode,
            phaseYear: m.phaseYear ?? 2026,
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
          };
        }),
    );
  }

  recordClose(marker: CloseMarker): Promise<boolean> {
    this.world.statements += 1;
    if (this.failMarker) return Promise.reject(new Error('marker store down'));
    // INSERT IGNORE on the UNIQUE (timeline, step, job).
    if (
      this.markers.some(
        (m) =>
          m.timelineId === marker.timelineId &&
          m.stepPosition === marker.stepPosition,
      )
    ) {
      return Promise.resolve(false);
    }
    this.markers.push({ ...marker, counts: { ...marker.counts } });
    return Promise.resolve(true);
  }
}

/** `timeline_results` writes of one close transaction, with the undo log of its transaction. */
export class InMemoryStepCloseWriteStore implements StepCloseWriteStore {
  constructor(
    private readonly world: InMemoryAssessmentWorld,
    private readonly undo: Array<() => void>,
  ) {}

  lockMembership(membershipId: number): Promise<LockedMembership | undefined> {
    this.world.statements += 1;
    this.world.writeLog.push('lockMembership');
    const row = this.world.memberships.find((m) => m.id === membershipId);
    return Promise.resolve(
      row === undefined
        ? undefined
        : {
            status: row.status ?? 'pending',
            ended: row.ended === true,
            entryRound: row.round ?? 1,
            unfinished: (row.roundOneUnfinishedAt ?? null) !== null,
          },
    );
  }

  keepUnreviewedKeys(
    membershipId: number,
    keys: readonly string[],
  ): Promise<void> {
    this.world.statements += 1;
    this.world.writeLog.push('keepUnreviewedKeys');
    const row = this.world.memberships.find((m) => m.id === membershipId);
    if (row !== undefined) {
      const before = row.roundOneUnreviewedKeys;
      row.roundOneUnreviewedKeys = [...keys];
      this.undo.push(() => {
        row.roundOneUnreviewedKeys = before;
      });
    }
    return Promise.resolve();
  }

  markUnfinished(
    membershipId: number,
    keys: readonly string[],
    at: Date,
  ): Promise<boolean> {
    this.world.statements += 1;
    this.world.writeLog.push('markUnfinished');
    const row = this.world.memberships.find((m) => m.id === membershipId);
    // The conditional UPDATE: still unmarked, pending and not ended.
    if (
      row === undefined ||
      (row.roundOneUnfinishedAt ?? null) !== null ||
      row.ended === true ||
      (row.status ?? 'pending') !== 'pending'
    ) {
      return Promise.resolve(false);
    }
    const beforeAt = row.roundOneUnfinishedAt;
    const beforeKeys = row.roundOneUnreviewedKeys;
    row.roundOneUnfinishedAt = at;
    row.roundOneUnreviewedKeys = [...keys];
    this.undo.push(() => {
      row.roundOneUnfinishedAt = beforeAt;
      row.roundOneUnreviewedKeys = beforeKeys;
    });
    return Promise.resolve(true);
  }
}

/**
 * One transaction over the world, like `InMemoryAssessmentUnitOfWork`: what
 * `work` wrote is kept when it resolves and put back (by the transaction's own
 * undo log) when it throws.
 */
export class InMemoryStepCloseUnitOfWork implements StepCloseUnitOfWork {
  constructor(private readonly world: InMemoryAssessmentWorld) {}

  async run<T>(
    work: (repositories: StepCloseRepositories) => Promise<T>,
  ): Promise<T> {
    this.world.transactions += 1;
    const undo: Array<() => void> = [];
    try {
      return await work({
        assessments: new InMemoryAssessmentWriteStore(this.world, undo),
        closing: new InMemoryStepCloseWriteStore(this.world, undo),
      });
    } catch (error) {
      for (const revert of undo.reverse()) revert();
      throw error;
    }
  }
}
