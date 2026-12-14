// @akili-spec changes/move-ahead-early-step-two
import { Inject, Injectable } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../admin-config/admin-config.clock.js';
import { TimelineNotFoundError } from '../admin-config/admin-config.errors.js';
import {
  FIELD_CONFIG_EFFECTIVE,
  type FieldConfigEffective,
} from '../admin-config/field-config/field-config.module.js';
import { nowInRome } from '../admin-config/rome-date.js';
import { CatalogService } from '../users/catalogs/catalog.service.js';
import { assessedKeysOf } from './step-close.service.js';
import {
  STEP_TWO_MOVE_STORE,
  type StepTwoMoveStore,
} from './step-two-move.store.js';
import {
  stepTwoReadiness,
  stepTwoTimeGate,
  stepTwoTotals,
  type StepTwoCandidate,
  type StepTwoTarget,
  type StepTwoUnavailableReason,
} from './step-two-readiness.js';

/** Design 6.1: one cell of the matrix, a science program (the round-1 lead) by a result type. */
export interface StepTwoReadinessCellView {
  /** The CLARISA id of the round-1 lead program. */
  programId: number;
  /** From the catalog; `null` when it does not know the program. */
  programCode: string | null;
  resultTypeKey: string;
  assessed: number;
  notAssessed: number;
  wouldNotFinish: number;
  moved: number;
  ready: boolean;
}

/**
 * Design 6.1: whether a move to step 2 may start now and the candidates of
 * each cell. The matrix is returned also when no move is possible, so the
 * admin can read it.
 */
export interface StepTwoReadinessView {
  available: boolean;
  /** Left out when `available`. */
  reason?: StepTwoUnavailableReason;
  /** The programs step; `null` with `NO_PROGRAMS_STEP`. */
  target: StepTwoTarget | null;
  cells: StepTwoReadinessCellView[];
  totals: {
    assessed: number;
    notAssessed: number;
    wouldNotFinish: number;
    moved: number;
  };
}

/** The early move of step-1 results to step 2 (spec changes/move-ahead-early-step-two). */
@Injectable()
export class StepTwoMoveService {
  constructor(
    @Inject(STEP_TWO_MOVE_STORE) private readonly store: StepTwoMoveStore,
    @Inject(FIELD_CONFIG_EFFECTIVE)
    private readonly fieldConfig: FieldConfigEffective,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /**
   * MAS-R-1, design 6.1, 7.1. Never refuses for a time reason: the matrix is
   * always read (candidates with reviewers in a fixed number of statements, the
   * pinned configurations cached per version and type, no Reporting read,
   * MAS-NFR-4) and `available` / `reason` say whether a move may start.
   * Writes nothing.
   */
  async readiness(timelineId: number): Promise<StepTwoReadinessView> {
    const now = nowInRome(this.clock());
    const timeline = await this.store.findTimeline(timelineId);
    if (!timeline) throw new TimelineNotFoundError(timelineId);

    const gate = stepTwoTimeGate({
      cycleStatus: timeline.cycleStatus,
      steps: timeline.steps,
      now,
    });

    const rows = await this.store.findCandidates(timeline.id);
    const cache = new Map<string, readonly string[]>();
    const candidates: StepTwoCandidate[] = [];
    for (const row of rows) {
      // A result nobody opened is never Assessed: its configuration is not read.
      const assessedKeys =
        row.assessment === null
          ? []
          : await assessedKeysOf(
              this.fieldConfig,
              { cycleId: timeline.cycleId, timelineId: timeline.id },
              { resultTypeKey: row.resultTypeKey, assessment: row.assessment },
              cache,
            );
      candidates.push({
        programClarisaId: row.programClarisaId,
        resultTypeKey: row.resultTypeKey,
        opened: row.assessment !== null,
        reviewers: row.reviewers,
        validations: row.validations,
        liveCommentedKeys: row.liveCommentedKeys,
        assessedKeys,
      });
    }
    const moved = await this.store.findMovedCells(timeline.id);
    const cells = stepTwoReadiness({ candidates, moved });
    const codes = await this.programCodes();

    return {
      available: gate.reason === null,
      ...(gate.reason === null ? {} : { reason: gate.reason }),
      target: gate.target,
      cells: cells.map((cell) => ({
        ...cell,
        programCode: codes.get(cell.programId) ?? null,
      })),
      totals: stepTwoTotals(cells),
    };
  }

  /** The program catalog, only to name a cell's program; an outage never fails the read. */
  private async programCodes(): Promise<Map<number, string>> {
    try {
      return new Map(
        (await this.catalog.listSciencePrograms()).map((p) => [p.id, p.code]),
      );
    } catch {
      return new Map();
    }
  }
}
