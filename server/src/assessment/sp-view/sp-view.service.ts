// P2-3911: the reads of the Science Program view. Scope: a non-admin session
// sees only its own program; an admin session names one (`programId`). Anything
// outside the scope is the same 404 `SP_NOT_FOUND` as anything missing. Comments
// are visible to the program only once the programs step has started, never
// withdrawn ones, and never with the assessor's identity.
import { pickDefaultTimeline } from '../default-timeline.js';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../../admin-config/admin-config.clock.js';
import { nowInRome, type RomeMinute } from '../../admin-config/rome-date.js';
import type { TimelineStepState } from '../../admin-config/timelines/timeline-view.js';
import {
  TIMELINE_LOADS,
  type TimelineLoads,
} from '../../admin-config/timelines/timeline-loads.js';
import { spAccessConfig } from '../../config/sp-access.config.js';
import { changedFields, titleOf } from '../../ingestion/load-rules.js';
import {
  RESULTS_FEED,
  type ResultsFeed,
} from '../../ingestion/results-feed.port.js';
import { CatalogService } from '../../users/catalogs/catalog.service.js';
import { AssessmentService } from '../assessment.service.js';
import { reportingUrlFor } from '../reporting-link.js';
import {
  ASSESSMENT_UNIT_OF_WORK,
  type AssessmentUnitOfWork,
} from '../assessment.unit-of-work.js';
import {
  ASSESSMENT_STORE,
  type AssessmentStore,
  type MembershipRecord,
} from '../assessment.store.js';
import {
  buildAssessmentView,
  reportingNowOf,
  type ReportingNow,
  type ViewField,
  type ViewSection,
} from '../assessment-view.js';
import {
  QA_STATUS_LABELS,
  QA_STATUSES,
  statusOf,
  type QaStatus,
} from '../qa-status.js';
import {
  movedToStepTwoOf,
  type MovedToStepTwoMark,
} from '../moved-to-step-two.js';
import { audienceStepState, programsAnswerableFor } from '../role-steps.js';
import type { WorklistStep } from '../worklist.store.js';
import type { SpProgram } from './sp-access.service.js';
import type { SpSessionPrincipal } from './sp-access.store.js';
import {
  commentsVisibleIn,
  countsOf,
  toSpComments,
  type SpCommentView,
  type SpCounts,
} from './sp-thread.js';
import { SpNotFoundError, SpProgramRequiredError } from './sp-view.errors.js';
import {
  SP_VIEW_STORE,
  type SpOwnerRecord,
  type SpResultRecord,
  type SpTimelineRecord,
  type SpViewStore,
} from './sp-view.store.js';

/** The programs step of a timeline as the SP view shows it. */
export interface SpStepView {
  position: number;
  name: string;
  opensAt: RomeMinute;
  closesAt: RomeMinute;
  state: TimelineStepState;
}

export interface SpTimelinesResponse {
  timelines: Array<{
    id: number;
    name: string;
    kind: 'official' | 'additional';
    step: SpStepView | null;
  }>;
  defaultTimelineId: number | null;
}

export interface SpResultRow {
  resultCode: number;
  title: string | null;
  updated: boolean;
  resultType: { key: string; label: string };
  comments: number;
  answered: number;
  status: QaStatus | null;
}

export interface SpResultsResponse {
  rows: SpResultRow[];
  options: {
    statuses: Array<{ key: QaStatus; label: string }>;
    resultTypes: Array<{ key: string; label: string }>;
    centers?: Array<{ key: string; label: string }>;
  };
  step: SpStepView | null;
}

export type SpViewFieldOut = Omit<ViewField, 'comments'> & {
  comments: SpCommentView[];
  /** changes/sp-changed-in-reporting: an accepted field seen changed in Reporting. */
  changedInReporting?: { detectedAt: string } & Partial<ReportingNow>;
};

export interface SpResultResponse {
  header: {
    resultCode: number;
    title: string | null;
    program: SpProgram;
    resultType: { key: string; label: string };
    timeline: { id: number; name: string };
    status: QaStatus | null;
    reportingUrl: string | null;
  };
  step: SpStepView | null;
  sections: Array<Omit<ViewSection, 'fields'> & { fields: SpViewFieldOut[] }>;
  other: SpViewFieldOut[];
  writable: boolean;
  readOnlyReason: 'step_not_open' | 'step_closed' | null;
  counts: SpCounts;
  /** changes/move-ahead-early-step-two (MAS-NFR-3): present only when the result was moved to step 2. */
  movedToStepTwo?: MovedToStepTwoMark;
}

export interface SpResultsFilters {
  statuses: readonly QaStatus[];
  resultTypeKeys: readonly string[];
  centers: readonly string[];
}

/** What `listed` returns: each filtered record paired with its row, and the options of the unfiltered list. */
export interface SpListed {
  program: SpProgram;
  context: SpTimelineContext;
  items: Array<{ record: SpResultRecord; row: SpResultRow }>;
  options: SpResultsResponse['options'];
}

/** A program the scope resolved, and the session it belongs to. */
interface ResolvedScope {
  program: SpProgram;
}

/** The resolved timeline of an SP route, judged at one Rome minute. */
export interface SpTimelineContext {
  timeline: SpTimelineRecord;
  step: SpStepView | null;
  stepState: TimelineStepState | null;
  /** Position of the assessors' step: the assessment the program reads the comments of. */
  assessmentStepPosition: number | null;
}

/** The access an SP read uses on the shared membership statement: every membership but `not_in_qa`. */
const READ_ALL = { admin: true, reviewerRows: [], disabledRoles: [] } as const;

@Injectable()
export class SpViewService {
  constructor(
    @Inject(SP_VIEW_STORE) private readonly store: SpViewStore,
    @Inject(ASSESSMENT_STORE) private readonly assessments: AssessmentStore,
    @Inject(AssessmentService) private readonly assessment: AssessmentService,
    @Inject(TIMELINE_LOADS) private readonly loads: TimelineLoads,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
    @Inject(spAccessConfig.KEY)
    private readonly config: ConfigType<typeof spAccessConfig>,
    @Inject(ASSESSMENT_UNIT_OF_WORK)
    private readonly unitOfWork: AssessmentUnitOfWork,
    @Optional() @Inject(RESULTS_FEED) private readonly feed?: ResultsFeed,
  ) {}

  private readonly logger = new Logger(SpViewService.name);

  /**
   * The program a request reads. A non-admin session: its own program; any
   * other `programId` is the 404 of "does not exist". An admin session: the
   * `programId` it names (400 when missing), which must be a Science Program
   * of the catalog (404 otherwise).
   */
  async resolveProgram(
    session: SpSessionPrincipal,
    programId: number | undefined,
  ): Promise<ResolvedScope> {
    const programs = await this.catalog.listSciencePrograms();
    const describe = (id: number): SpProgram => {
      const found = programs.find((p) => p.id === id);
      return found === undefined
        ? { id, code: String(id), name: String(id) }
        : { id: found.id, code: found.code, name: found.name };
    };
    if (!session.isReportingAdmin) {
      if (session.programId === null) throw new SpNotFoundError();
      if (programId !== undefined && programId !== session.programId) {
        throw new SpNotFoundError();
      }
      return { program: describe(session.programId) };
    }
    if (programId === undefined) throw new SpProgramRequiredError();
    if (!programs.some((p) => p.id === programId)) throw new SpNotFoundError();
    return { program: describe(programId) };
  }

  /** The timelines of the active cycle covering the program, with their programs step. */
  async timelines(
    session: SpSessionPrincipal,
    programId: number | undefined,
  ): Promise<SpTimelinesResponse> {
    const { program } = await this.resolveProgram(session, programId);
    const found = await this.store.findTimelines(program.id);
    const withLoad = await this.loads.withLoad(found.map((x) => x.id));
    const now = nowInRome(this.clock());
    const timelines = found.map((timeline) => ({
      id: timeline.id,
      name: timeline.name,
      kind: timeline.kind,
      step: this.judge(timeline, now, withLoad.has(timeline.id)).step,
    }));
    return {
      timelines,
      defaultTimelineId: pickDefaultTimeline(timelines),
    };
  }

  /**
   * One timeline of the program, judged at the clock's Rome minute; a timeline
   * that is not the program's is the 404 of a missing one.
   */
  async timelineFor(
    programId: number,
    timelineId: number,
    at: Date,
  ): Promise<SpTimelineContext> {
    const [timeline] = await this.store.findTimelines(programId, timelineId);
    if (timeline === undefined) throw new SpNotFoundError();
    const hasLoad = (await this.loads.withLoad([timeline.id])).has(timeline.id);
    return this.judge(timeline, nowInRome(at), hasLoad);
  }

  private judge(
    timeline: SpTimelineRecord,
    now: RomeMinute,
    hasLoad: boolean,
  ): SpTimelineContext {
    const programsStep = timeline.steps.find((s) => s.audience === 'programs');
    const stepState = audienceStepState('programs', {
      steps: timeline.steps,
      now,
      hasLoad,
    });
    return {
      timeline,
      stepState,
      step:
        programsStep === undefined || stepState === null
          ? null
          : stepViewOf(programsStep, stepState),
      assessmentStepPosition:
        timeline.steps.find((s) => s.audience === 'assessors')?.position ??
        null,
    };
  }

  /**
   * The program's listed results, filtered, each record paired with its row
   * (JS-3: no index alignment), and the options of the unfiltered list.
   */
  async listed(
    session: SpSessionPrincipal,
    timelineId: number,
    programId: number | undefined,
    filters: SpResultsFilters,
  ): Promise<SpListed> {
    const { program } = await this.resolveProgram(session, programId);
    const context = await this.timelineFor(
      program.id,
      timelineId,
      this.clock(),
    );
    const records = await this.store.listResults({
      timelineId: context.timeline.id,
      programId: program.id,
      assessmentStepPosition: context.assessmentStepPosition,
      commentsVisible: commentsVisibleIn(context.stepState),
      // @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): the rows stamped moved read it per row.
      movedCommentsVisible: commentsVisibleIn(context.stepState, true),
    });
    const resultTypes = await this.catalog.listResultTypes();
    const labelOf = (key: string) =>
      resultTypes.find((x) => x.key === key)?.name ?? key;
    const all = records.map((r) => ({
      record: r,
      row: {
        resultCode: r.resultCode,
        title: r.title,
        updated: r.updated,
        resultType: { key: r.resultTypeKey, label: labelOf(r.resultTypeKey) },
        comments: r.comments,
        answered: r.answered,
        // @akili-spec changes/round-one-shared-assessment (FR-9, FR-2, design 7.6, P-5): the
        // program never reads `roundOneUnfinished` nor `signedOff`. Left out, a not-finished
        // result reads Pending and a signed-off one never reads Assessed. Do not pass them.
        status: statusOf({
          membershipStatus: r.membershipStatus,
          endReason: r.endReason,
          // @akili-spec escalation/round-2-live-result-list (LRL-R-6)
          reportingState: r.reportingState,
          assessmentStatus: r.assessmentStatus,
          hasClarificationThread: r.hasClarificationThread,
        }),
      } satisfies SpResultRow,
    }));
    const statuses = QA_STATUSES.filter((s) =>
      all.some((x) => x.row.status === s),
    ).map((key) => ({ key, label: QA_STATUS_LABELS[key] }));
    const typeKeys = [...new Set(all.map((x) => x.row.resultType.key))].sort(
      (x, y) => labelOf(x).localeCompare(labelOf(y)),
    );
    // SVF-R-2: distinct codes, the first non-null label else the code, sorted by label.
    const centerKeys = [
      ...new Set(
        all.map((x) => x.record.leadCenterId).filter((k) => k !== null),
      ),
    ];
    const centers = centerKeys
      .map((key) => ({
        key,
        label:
          all.find(
            (x) => x.record.leadCenterId === key && x.record.leadCenterLabel,
          )?.record.leadCenterLabel ?? key,
      }))
      .sort((x, y) => x.label.localeCompare(y.label));
    const items = all.filter(
      ({ record: r, row }) =>
        (filters.statuses.length === 0 ||
          (row.status !== null && filters.statuses.includes(row.status))) &&
        (filters.resultTypeKeys.length === 0 ||
          filters.resultTypeKeys.includes(row.resultType.key)) &&
        // SVF-R-1: exact and case-sensitive (JS-8).
        (filters.centers.length === 0 ||
          (r.leadCenterId !== null &&
            filters.centers.includes(r.leadCenterId))),
    );
    return {
      program,
      context,
      items,
      options: {
        statuses,
        resultTypes: typeKeys.map((key) => ({ key, label: labelOf(key) })),
        ...(centers.length > 0 ? { centers } : {}),
      },
    };
  }

  /** The program's results of a timeline, filtered server side; no paging. */
  async results(
    session: SpSessionPrincipal,
    timelineId: number,
    programId: number | undefined,
    filters: SpResultsFilters,
  ): Promise<SpResultsResponse> {
    const { items, options, context } = await this.listed(
      session,
      timelineId,
      programId,
      filters,
    );
    return { rows: items.map((x) => x.row), options, step: context.step };
  }

  /**
   * Who owns a result of a timeline: the program of its latest membership,
   * and whether a round-2 membership exists (LRL-R-3); null when there is none.
   */
  // @akili-spec escalation/round-2-live-result-list (LRL-R-3)
  ownerOf(
    timelineId: number,
    resultCode: number,
  ): Promise<SpOwnerRecord | null> {
    return this.store.findOwner(timelineId, resultCode);
  }

  /**
   * The membership of a result the program may read: round 1, listed by the
   * worklist's predicate, and only for the program that OWNS the result (the
   * program of its latest membership, LRL-R-3). Anything else is the 404.
   * `owner` is passed by a caller that already read it.
   */
  async membershipFor(
    programId: number,
    context: SpTimelineContext,
    resultCode: number,
    owner?: SpOwnerRecord | null,
  ): Promise<MembershipRecord> {
    // @akili-spec escalation/round-2-live-result-list (LRL-R-3)
    const latest =
      owner === undefined
        ? await this.ownerOf(context.timeline.id, resultCode)
        : owner;
    if (latest === null || latest.programId !== programId) {
      throw new SpNotFoundError();
    }
    const membership = await this.assessments.findMembership({
      timelineId: context.timeline.id,
      resultCode,
      access: READ_ALL,
      round: 1,
      // Round 1 only: the program never reads a round-2 step (round-2 FR-15).
      roundTwoStepPositions: [],
      assessmentStepPosition: context.assessmentStepPosition,
    });
    if (
      membership === null ||
      membership.round !== 1 ||
      (membership.ended &&
        membership.endReason !== 'released_qaed' &&
        membership.endReason !== 'returned')
    ) {
      throw new SpNotFoundError();
    }
    return membership;
  }

  /** The SP-visible comments of a membership with their threads (none before the programs step). */
  async commentsOf(
    membership: MembershipRecord,
    context: SpTimelineContext,
  ): Promise<SpCommentView[]> {
    const assessment = membership.assessment;
    if (
      assessment === null ||
      !commentsVisibleIn(context.stepState, membership.movedToStepTwo === true)
    ) {
      return [];
    }
    const comments = await this.store.findVisibleComments(assessment.id);
    const ids = comments.map((x) => x.id);
    const [responses, answers] = await Promise.all([
      this.store.findResponses(ids),
      this.store.findClarificationAnswers(ids),
    ]);
    return toSpComments(comments, responses, answers);
  }

  /** The view of one result for the program (P2-3911). */
  async result(
    session: SpSessionPrincipal,
    timelineId: number,
    resultCode: number,
    programId: number | undefined,
  ): Promise<SpResultResponse> {
    const { program } = await this.resolveProgram(session, programId);
    const context = await this.timelineFor(
      program.id,
      timelineId,
      this.clock(),
    );
    const owner = await this.ownerOf(context.timeline.id, resultCode);
    const membership = await this.membershipFor(
      program.id,
      context,
      resultCode,
      owner,
    );
    const { config, catalog, snapshot } = await this.assessment.viewInputsFor(
      context.timeline,
      membership,
    );
    const comments = await this.commentsOf(membership, context);
    const validations =
      membership.assessment === null
        ? []
        : await this.assessments.findValidations(membership.assessment.id);
    const view = buildAssessmentView({
      catalog,
      resultType: membership.resultTypeKey,
      config,
      values: snapshot.values,
      labels: snapshot.labels,
      validated: new Map(validations.map((v) => [v.fieldKey, v.validated])),
      // The assessor's comments never enter the view: the SP shape replaces them below.
      comments: [],
    });
    const byField = new Map<string, SpCommentView[]>();
    for (const comment of comments) {
      byField.set(comment.fieldKey, [
        ...(byField.get(comment.fieldKey) ?? []),
        comment,
      ]);
    }
    const state = context.stepState;
    const answersClosed =
      owner?.hasRoundTwo === true || isRemovedInReporting(membership);
    // @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): a stamped membership also answers while step 2 is upcoming; `closed` never opens.
    const open = programsAnswerableFor(state, membership.movedToStepTwo === true);
    const writable = open && !answersClosed;
    // @akili-spec changes/sp-changed-in-reporting (CIR-R-1..R-6)
    const accepted = [
      ...new Set(
        comments
          .filter(
            (c) =>
              c.state === 'accepted' || c.state === 'accepted_with_comment',
          )
          .map((c) => c.fieldKey),
      ),
    ].sort();
    const reporting = await this.reportingChangesOf(
      membership,
      snapshot.values,
      accepted,
      writable,
      (key) => catalog.fields.find((f) => f.key === key)?.controlLists ?? [],
    );
    const withComments = (field: ViewField): SpViewFieldOut => {
      const detectedAt = reporting.stored.get(field.key);
      return {
        ...field,
        comments:
          field.mode === 'assessed' ? (byField.get(field.key) ?? []) : [],
        ...(detectedAt === undefined ||
        field.mode !== 'assessed' ||
        !accepted.includes(field.key)
          ? {}
          : {
              changedInReporting: {
                detectedAt: detectedAt.toISOString(),
                ...reporting.now.get(field.key),
              },
            }),
      };
    };
    const resultTypes = await this.catalog.listResultTypes();
    return {
      header: {
        resultCode: membership.resultCode,
        title: membership.title ?? titleOf(snapshot.values),
        program,
        resultType: {
          key: membership.resultTypeKey,
          label:
            resultTypes.find((x) => x.key === membership.resultTypeKey)?.name ??
            membership.resultTypeKey,
        },
        timeline: { id: context.timeline.id, name: context.timeline.name },
        // Design 7.6: no `roundOneUnfinished` / `signedOff` here either (see the list above).
        status: statusOf({
          membershipStatus: membership.status,
          endReason: membership.endReason,
          // @akili-spec escalation/round-2-live-result-list (LRL-R-6): the header reads the list's status.
          reportingState: membership.reportingState,
          assessmentStatus: membership.assessment?.status ?? null,
          hasClarificationThread: comments.some(
            (x) => x.state === 'clarification_requested',
          ),
        }),
        reportingUrl: this.reportingUrlOf(
          membership.resultCode,
          membership.resultTypeKey,
          membership.reportingPhaseId,
          membership.reportingIpsrPhaseId,
        ),
      },
      step: context.step,
      sections: view.sections.map((section) => ({
        ...section,
        fields: section.fields.map(withComments),
      })),
      other: view.other.map(withComments),
      // @akili-spec escalation/round-2-live-result-list (LRL-R-3): once round 2 exists the program's step is over for the result.
      // LRL-R-6: a returned row the Reporting Tool removed (or did not receive) opens read only too.
      writable,
      readOnlyReason:
        open
          ? answersClosed
            ? 'step_closed'
            : null
          : state === 'closed'
            ? 'step_closed'
            : 'step_not_open',
      counts: countsOf(comments),
      // MAS-NFR-3 (W-4): only when stamped; absent otherwise.
      ...movedToStepTwoOf(membership),
    };
  }

  /**
   * CIR-R-1..R-6: one `details` call for the accepted fields while the program
   * can still answer, the changed ones stored with the first date (insert-ignore),
   * then the stored dates of the round-1 membership. A failure is logged with
   * ids only and skipped (NFR-4). No accepted field: no call, no read (DD-6).
   */
  private async reportingChangesOf(
    membership: MembershipRecord,
    snapshotValues: Readonly<Record<string, unknown>>,
    accepted: readonly string[],
    writable: boolean,
    listsOf: (fieldKey: string) => readonly string[],
  ): Promise<{
    stored: ReadonlyMap<string, Date>;
    now: ReadonlyMap<string, ReportingNow>;
  }> {
    if (accepted.length === 0) return { stored: new Map(), now: new Map() };
    let now: ReadonlyMap<string, ReportingNow> = new Map();
    if (writable && this.feed !== undefined) {
      try {
        const details = await this.feed.details({
          phaseYear: membership.phaseYear,
          resultIds: [membership.resultId],
          fieldKeys: [...accepted],
        });
        const current = details.results.find(
          (r) => r.resultId === membership.resultId,
        );
        if (current !== undefined) {
          const pick = (values: Readonly<Record<string, unknown>>) =>
            Object.fromEntries(
              accepted.filter((k) => k in values).map((k) => [k, values[k]]),
            );
          const read = pick(current.values);
          const changed = changedFields(pick(snapshotValues), read);
          if (changed.length > 0) {
            // DD-5: a datetime column keeps whole seconds.
            const at = new Date(
              Math.floor(this.clock().getTime() / 1000) * 1000,
            );
            await this.unitOfWork.run(({ assessments }) =>
              assessments.recordReportingChanges(
                membership.membershipId,
                changed,
                at,
              ),
            );
          }
          now = reportingNowOf(
            new Map(Object.entries(read)),
            current.labels,
            listsOf,
          );
        }
      } catch (error) {
        this.logger.warn(
          `sp_reporting_change_check_failed membership=${membership.membershipId} ${error instanceof Error ? error.name : 'error'}`,
        );
        now = new Map();
      }
    }
    const rows = await this.assessments.findReportingChanges(
      membership.membershipId,
    );
    return {
      stored: new Map(rows.map((r) => [r.fieldKey, r.detectedAt])),
      now,
    };
  }

  /** "Open in Reporting": the configured template (by result type) with the result code, or null. */
  reportingUrlOf(
    resultCode: number,
    resultTypeKey: string,
    phaseId: number | null,
    ipsrPhaseId: number | null,
  ): string | null {
    return reportingUrlFor({
      templates: {
        result: this.config.reportingResultUrl,
        ipsr: this.config.reportingIpsrResultUrl,
      },
      resultCode,
      resultTypeKey,
      phaseId,
      ipsrPhaseId,
    });
  }
}

/** LRL-R-6: the Reporting Tool's stored state of a returned membership is `removed` or `not_submitted`. */
// @akili-spec escalation/round-2-live-result-list (LRL-R-6)
export function isRemovedInReporting(
  membership: Pick<MembershipRecord, 'reportingState'>,
): boolean {
  return membership.reportingState !== null;
}

function stepViewOf(step: WorklistStep, state: TimelineStepState): SpStepView {
  return {
    position: step.position,
    name: step.name,
    opensAt: step.opensAt,
    closesAt: step.closesAt,
    state,
  };
}
