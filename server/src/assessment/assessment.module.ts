// @akili-spec assessment/step-1-assessment
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ADMIN_CONFIG_CLOCK } from '../admin-config/admin-config.clock.js';
import { FieldConfigModule } from '../admin-config/field-config/field-config.module.js';
import {
  IDEMPOTENCY_REPLAY_READER,
  type IdempotencyReplayReader,
} from '../common/idempotency/idempotency.interceptor.js';
import {
  DrizzleIdempotencyStore,
  IDEMPOTENCY_CLOCK,
  IDEMPOTENCY_STORE,
} from '../common/idempotency/idempotency.store.js';
import { catalogsConfig } from '../config/catalogs.config.js';
import { DrizzleModule } from '../database/drizzle/drizzle.module.js';
import { DynamoDbModule } from '../database/dynamodb/dynamodb.module.js';
import { DynamoSnapshotStore } from '../ingestion/dynamo-snapshot-store.js';
import { DrizzleLoadsStore, LOADS_STORE } from '../ingestion/loads.store.js';
import { ReportingResultsFeedClient } from '../ingestion/reporting-results-feed.client.js';
import { RESULTS_FEED } from '../ingestion/results-feed.port.js';
import { SNAPSHOT_STORE } from '../ingestion/snapshot-store.port.js';
import {
  DrizzleTimelineLoads,
  TIMELINE_LOADS,
} from '../admin-config/timelines/timeline-loads.js';
import { UsersModule } from '../users/users.module.js';
import {
  DrizzleLeadCenterBackfillStore,
  LEAD_CENTER_BACKFILL_STORE,
  LeadCenterBackfill,
} from './lead-center-backfill.js';
import {
  DrizzleTypeChangeBackfillStore,
  TYPE_CHANGE_BACKFILL_STORE,
  TypeChangeBackfill,
} from './type-change-backfill.js';
import {
  DrizzleKpBackfillStore,
  KP_BACKFILL_STORE,
  KpBackfill,
} from './kp-backfill.js';
import {
  DrizzleOriginBackfillStore,
  ORIGIN_BACKFILL_STORE,
  OriginBackfill,
} from './origin-backfill.js';
import {
  DrizzleTitleBackfillStore,
  TITLE_BACKFILL_STORE,
  TitleBackfill,
} from './title-backfill.js';
import {
  AI_SUGGESTION_STORE,
  DynamoAiSuggestionStore,
} from '../ai-suggestions/ai-suggestion.store.js';
import {
  AiAnalysisController,
  AiSuggestionsController,
} from './ai-suggestions.controller.js';
import { AiSuggestionsService } from './ai-suggestions.service.js';
import {
  AI_RUN_STORE,
  DynamoAiRunStore,
} from '../ai-suggestions/ai-run.store.js';
import { AI_USAGE_STORE, DrizzleAiUsageStore } from './ai-usage.store.js';
import { AssessmentController } from './assessment.controller.js';
import { AssessmentService } from './assessment.service.js';
import {
  ASSESSMENT_UNIT_OF_WORK,
  DrizzleAssessmentUnitOfWork,
} from './assessment.unit-of-work.js';
import {
  ASSESSMENT_STORE,
  DrizzleAssessmentStore,
} from './assessment.store.js';
import { QuickCommentsController } from './quick-comments.controller.js';
import {
  RELEASE_DISPATCHER,
  RELEASE_PAUSE,
  ReleaseService,
  defaultReleasePause,
} from './release.service.js';
import { DrizzleReleaseStore, RELEASE_STORE } from './release.store.js';
import { DrizzleRelockStore, RELOCK_STORE } from './relock.store.js';
import { RelockService } from './relock.service.js';
import { ReleasesController } from './releases.controller.js';
import { QuickCommentsService } from './quick-comments.service.js';
import { WorklistController } from './worklist.controller.js';
import { WorklistService } from './worklist.service.js';
import { DrizzleWorklistStore, WORKLIST_STORE } from './worklist.store.js';
import { spAccessConfig } from '../config/sp-access.config.js';
import { releaseConfig } from '../config/release.config.js';
import { ReleaseSweeper } from './release-sweeper.js';
import { stepCloseConfig } from '../config/step-close.config.js';
import { notificationsConfig } from '../config/notifications.config.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { StepCloseService } from './step-close.service.js';
import { StepCloseSweeper } from './step-close-sweeper.js';
import {
  DrizzleStepCloseStore,
  DrizzleStepCloseUnitOfWork,
  STEP_CLOSE_STORE,
  STEP_CLOSE_UNIT_OF_WORK,
} from './step-close.store.js';
import { StepTwoMoveController } from './step-two-move.controller.js';
import { StepTwoMoveService } from './step-two-move.service.js';
import {
  DrizzleStepTwoMoveTransactions,
  STEP_TWO_MOVE_TRANSACTIONS,
  StepTwoMoveUnitOfWork,
} from './step-two-move.unit-of-work.js';
import {
  DrizzleStepTwoMoveStore,
  STEP_TWO_MOVE_STORE,
} from './step-two-move.store.js';
import { AuthThrottlerModule } from '../auth/auth-throttle.js';
import { SpAccessController } from './sp-view/sp-access.controller.js';
import { SpAccessService } from './sp-view/sp-access.service.js';
import {
  DrizzleSpAccessStore,
  SP_ACCESS_STORE,
} from './sp-view/sp-access.store.js';
import { SpApiKeyGuard } from './sp-view/sp-api-key.guard.js';
import { SpSessionGuard } from './sp-view/sp-session.guard.js';
import { SpViewController } from './sp-view/sp-view.controller.js';
import { SpCommentsExportService } from './sp-view/sp-export.service.js';
import { SpViewService } from './sp-view/sp-view.service.js';
import { SpAssessorController } from './sp-view/sp-assessor.controller.js';
import { SpResponseService } from './sp-view/sp-response.service.js';
import {
  DrizzleSpResponseUnitOfWork,
  SP_RESPONSE_UNIT_OF_WORK,
} from './sp-view/sp-response.unit-of-work.js';
import { DrizzleSpViewStore, SP_VIEW_STORE } from './sp-view/sp-view.store.js';
import { PresenceController } from './presence.controller.js';
import { PresenceService } from './presence.service.js';
import { PresenceSweeper } from './presence-sweeper.js';
import { presenceConfig } from '../config/presence.config.js';
import { DrizzlePresenceStore, PRESENCE_STORE } from './presence.store.js';
import { CommentsExportController } from './comments-export/comments-export.controller.js';
import { CommentsExportService } from './comments-export/comments-export.service.js';
import {
  COMMENTS_EXPORT_STORE,
  DrizzleCommentsExportStore,
} from './comments-export/comments-export.store.js';

/**
 * Step-1 assessment (spec assessment/step-1-assessment, DD-1). Imports
 * `UsersModule` (`AuthorizationService`) and `FieldConfigModule`
 * (`FIELD_CONFIG_EFFECTIVE`, `FIELD_CATALOG_SOURCE`) only. `IngestionModule`
 * exports nothing and is not imported: this module binds its own copies of the
 * loads store, snapshot store and feed client, the way ingestion does (P-24).
 * Services, stores and controllers are added by later tasks; the replay reader
 * of the comment idempotency is bound with the service it reads from.
 */
@Module({
  controllers: [
    WorklistController,
    AssessmentController,
    QuickCommentsController,
    ReleasesController,
    AiSuggestionsController,
    AiAnalysisController,
    // The Science Program view (P2-3911, sp-view/).
    SpAccessController,
    SpViewController,
    SpAssessorController,
    // The live presence of the review page (changes/review-live-presence).
    PresenceController,
    // F-061: the Admin's .xlsx of a timeline's comments.
    CommentsExportController,
    // The early move of step-1 results to step 2 (changes/move-ahead-early-step-two): readiness first.
    StepTwoMoveController,
  ],
  imports: [
    DrizzleModule,
    DynamoDbModule,
    ConfigModule.forFeature(catalogsConfig),
    ConfigModule.forFeature(spAccessConfig),
    ConfigModule.forFeature(releaseConfig),
    ConfigModule.forFeature(presenceConfig),
    ConfigModule.forFeature(stepCloseConfig),
    // The step-1 reminder (T-10): `EmailClient` and the app origin of the links.
    ConfigModule.forFeature(notificationsConfig),
    NotificationsModule,
    // The per-IP limit of the SP code exchange (P2-3911): the same global throttler AuthModule uses.
    AuthThrottlerModule,
    UsersModule,
    FieldConfigModule,
  ],
  providers: [
    { provide: LOADS_STORE, useClass: DrizzleLoadsStore },
    { provide: SNAPSHOT_STORE, useClass: DynamoSnapshotStore },
    { provide: RESULTS_FEED, useClass: ReportingResultsFeedClient },
    // The only time source of the services (NFR-4), the same factory as the admin-config modules.
    { provide: ADMIN_CONFIG_CLOCK, useValue: () => new Date() },
    // The idempotency store of the comment create (P-17); its clock is also the one a unit of work gives its transaction-bound store.
    { provide: IDEMPOTENCY_STORE, useClass: DrizzleIdempotencyStore },
    { provide: IDEMPOTENCY_CLOCK, useValue: () => new Date() },
    // The worklist (T-7): its read port, the "has a load" probe of the step states (the admin-config adapter, bound here because TimelinesModule exports nothing), and the service.
    { provide: WORKLIST_STORE, useClass: DrizzleWorklistStore },
    { provide: TIMELINE_LOADS, useClass: DrizzleTimelineLoads },
    WorklistService,
    // F-061: the comments export reads the worklist page by page plus one statement of comments per page.
    { provide: COMMENTS_EXPORT_STORE, useClass: DrizzleCommentsExportStore },
    CommentsExportService,
    // The assessment view (T-9): its read port, and the service. The write side (T-10) is the unit of work below.
    { provide: ASSESSMENT_STORE, useClass: DrizzleAssessmentStore },
    // The write side (T-10): one READ COMMITTED transaction per write, in the lock order of design 5.
    {
      provide: ASSESSMENT_UNIT_OF_WORK,
      useClass: DrizzleAssessmentUnitOfWork,
    },
    AssessmentService,
    // The quick comments shared by role (T-11, FR-12): over the same stores and unit of work.
    QuickCommentsService,
    {
      // The crash window of the comment create (P-17): a key left `executed`
      // without a stored answer is replayed with the comment re-read from its
      // id. The stored target id is a comment id here.
      provide: IDEMPOTENCY_REPLAY_READER,
      useFactory: (service: AssessmentService): IdempotencyReplayReader => ({
        read: (commentId) => service.replayComment(commentId),
      }),
      inject: [AssessmentService],
    },
    // The release outbox (T-12, FR-18, DD-5): the claim and the admin list on the pool, the service that sends and acknowledges, and the dispatcher `AssessmentService` calls after an end commits.
    { provide: RELEASE_STORE, useClass: DrizzleReleaseStore },
    // The wait between two attempts of a send, a token so the e2e apps run no timer.
    { provide: RELEASE_PAUSE, useValue: defaultReleasePause },
    ReleaseService,
    { provide: RELEASE_DISPATCHER, useExisting: ReleaseService },
    // The re-lock outbox of a step-1 reopen (changes/reopen-step-one T-6): the claim on the pool and the service, sent by the sweeper below through the release service's send gate.
    { provide: RELOCK_STORE, useClass: DrizzleRelockStore },
    RelockService,
    // The periodic sweep of the outbox (P2-3910 bug): the safety net when a post-end dispatch failed; `RELEASE_SWEEP_INTERVAL_MS=0` turns it off.
    ReleaseSweeper,
    // The step-1 close (changes/round-one-shared-assessment T-5, DD-4, DD-5): its pool reads and run-once marker, one transaction per membership, the service and the timer; `STEP_CLOSE_SWEEP_INTERVAL_MS=0` turns the timer off.
    { provide: STEP_CLOSE_STORE, useClass: DrizzleStepCloseStore },
    {
      provide: STEP_CLOSE_UNIT_OF_WORK,
      useClass: DrizzleStepCloseUnitOfWork,
    },
    StepCloseService,
    StepCloseSweeper,
    // The early move to step 2 (changes/move-ahead-early-step-two T-3): its readiness reads and the service.
    { provide: STEP_TWO_MOVE_STORE, useClass: DrizzleStepTwoMoveStore },
    // The move itself (T-4): one transaction under the timeline lock, and the service that gates, reads the keys and dispatches the release.
    {
      provide: STEP_TWO_MOVE_TRANSACTIONS,
      useClass: DrizzleStepTwoMoveTransactions,
    },
    StepTwoMoveUnitOfWork,
    StepTwoMoveService,
    // The title backfill (T-13, FR-24): a bootstrap hook that is not awaited.
    { provide: TITLE_BACKFILL_STORE, useClass: DrizzleTitleBackfillStore },
    TitleBackfill,
    // The lead center backfill (changes/sp-view-filters-export T-2, SVF-R-5): a bootstrap hook that is not awaited.
    {
      provide: LEAD_CENTER_BACKFILL_STORE,
      useClass: DrizzleLeadCenterBackfillStore,
    },
    LeadCenterBackfill,
    // The type change backfill (bugfix/round-two-type-change-updated T-3, FR-3): same shape, also not awaited.
    {
      provide: TYPE_CHANGE_BACKFILL_STORE,
      useClass: DrizzleTypeChangeBackfillStore,
    },
    TypeChangeBackfill,
    // The KP backfill (worklist-kp-type-melia T-4, KPM-R-2): same shape, also not awaited.
    { provide: KP_BACKFILL_STORE, useClass: DrizzleKpBackfillStore },
    KpBackfill,
    // The origin backfill (result-origin follow-up): fills `is_replicated` on rows loaded before 0024; not awaited.
    { provide: ORIGIN_BACKFILL_STORE, useClass: DrizzleOriginBackfillStore },
    OriginBackfill,
    // AI suggestions (ai-suggestions T-5, T-8): the worker's items in DynamoDB, the usage rows in MySQL.
    { provide: AI_SUGGESTION_STORE, useClass: DynamoAiSuggestionStore },
    { provide: AI_USAGE_STORE, useClass: DrizzleAiUsageStore },
    // F-027: the run counters of a load tell a field still coming from one that never will.
    { provide: AI_RUN_STORE, useClass: DynamoAiRunStore },
    AiSuggestionsService,
    // The Science Program view (P2-3911): link codes and SP sessions, the machine-key and session guards.
    { provide: SP_ACCESS_STORE, useClass: DrizzleSpAccessStore },
    SpAccessService,
    SpApiKeyGuard,
    SpSessionGuard,
    // The SP reads: their port and service (over the assessment stores and AssessmentService.viewInputsFor).
    { provide: SP_VIEW_STORE, useClass: DrizzleSpViewStore },
    SpViewService,
    SpCommentsExportService,
    // The SP writes (a program response, an assessor's clarification answer): one transaction each, in the module's lock order.
    {
      provide: SP_RESPONSE_UNIT_OF_WORK,
      useClass: DrizzleSpResponseUnitOfWork,
    },
    SpResponseService,
    // The live presence of the review page (changes/review-live-presence): its port, the service and the idle-row sweeper (`PRESENCE_SWEEP_INTERVAL_MS=0` turns its timer off, H-2).
    { provide: PRESENCE_STORE, useClass: DrizzlePresenceStore },
    PresenceService,
    PresenceSweeper,
  ],
})
export class AssessmentModule {}
