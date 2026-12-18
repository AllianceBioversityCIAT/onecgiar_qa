// @akili-spec ingestion/step-1-loads
// @akili-spec ingestion/timeline-sync
import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import { TimelineIdParams } from '../admin-config/timelines/dto/timeline-params.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../auth/decorators/require-permission.decorator.js';
import {
  ApiErrorResponses,
  ApiMetaModel,
  ApiOkEnvelope,
} from '../common/api-response.js';
import type { ErrorCode } from '../common/error-codes.js';
import { idempotencyHandleOf } from '../common/idempotency/idempotency.context.js';
import {
  IDEMPOTENCY_REPLAYED_HEADERS,
  withIdempotencyErrors,
} from '../common/idempotency/idempotency.openapi.js';
import { Idempotent } from '../common/idempotency/idempotent.decorator.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import { requestIdOf, type RequestWithId } from '../common/request-id.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { Permission } from '../users/permissions.js';
import {
  AiEnqueueService,
  type AiRequeueResult,
  type AiRunStatus,
} from './ai-enqueue.service.js';
import { LoadParams } from './dto/load-params.js';
import { AiRequeueModel, AiRunStatusModel } from './models/ai-jobs.model.js';
import { EarlyReadinessModel } from './models/early-readiness.model.js';
import { StartLoadDto } from './dto/start-load.dto.js';
import {
  LoadDetailModel,
  LoadItemModel,
  LoadPreviewModel,
  StartedLoadModel,
} from './models/load.model.js';
import {
  LoadsService,
  type EarlyReadinessView,
  type LoadDetail,
  type LoadItem,
  type LoadPreview,
  type StartedLoad,
} from './loads.service.js';

// Codes shared by every route: the guard answers before anything else, so a
// non-admin gets the same 403 whatever the timeline (FR-13).
const ACCESS: Record<401 | 403, ErrorCode[]> = {
  401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
  403: ['AUTH_PERMISSION_DENIED'],
};

const listOf = (model: new () => unknown) => ({
  type: 'array',
  items: { $ref: getSchemaPath(model) },
});

/**
 * The success envelope of a 202. `ApiOkEnvelope` documents 200 and 201 only
 * and `common/` is not this spec's to widen, so the same schema is composed
 * here from the shared meta model.
 */
const ApiAcceptedEnvelope = (
  data: new () => unknown,
  headers: Record<string, { description: string; schema: object }>,
) =>
  applyDecorators(
    ApiExtraModels(ApiMetaModel, data),
    ApiResponse({
      status: 202,
      description:
        'Accepted: the load is recorded and the run continues in the background',
      headers,
      schema: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', enum: [true] },
          data: { $ref: getSchemaPath(data) },
          meta: { $ref: getSchemaPath(ApiMetaModel) },
        },
      },
    }),
  );

/**
 * The loads API (step-1 design 6; FR-1, FR-2, FR-10, FR-12, FR-13; timeline-sync design 6).
 * `ADMIN_ACCESS` on the whole class: the global `PermissionGuard` refuses
 * everyone else before any handler, pipe or lookup runs, so Reporting is never
 * called for another role. The start requires an `Idempotency-Key` (P2-4128),
 * is idempotent per key and answers 202 as soon as the load is committed, without waiting for the run.
 */
@ApiTags('loads')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@RequirePermission(Permission.ADMIN_ACCESS)
@Controller()
export class LoadsController {
  constructor(
    @Inject(LoadsService) private readonly loads: LoadsService,
    @Inject(AiEnqueueService) private readonly ai: AiEnqueueService,
  ) {}

  private context(
    actor: AuthenticatedUser,
    request: RequestWithId,
  ): AdminConfigContext {
    // A keyed request carries its reservation from the interceptor; without
    // the header there is none and nothing is marked.
    const idempotency = idempotencyHandleOf(request);
    return {
      actorId: actor.id,
      requestId: requestIdOf(request),
      ...(idempotency === undefined ? {} : { idempotency }),
    };
  }

  // `preview` is declared before `:loadId` so the literal wins the route.
  @ApiOperation({
    summary: 'Preview a timeline sync',
    description:
      "What a sync of the timeline would do now: its `round` and `stepPosition`, how many results it would bring in (new and re-submitted, by program and result type), the KP groups, the results this timeline returned that are not yet re-submitted, and what it would skip and why. Reads the timeline, QA's memberships and Reporting; writes nothing, in QA or in Reporting. `window` is `closed` when the start would be refused: the cycle is closed, or the last step of the timeline has closed. In round 2, `roundOneOpen` is the number of round-1 results the step-1 close has not reached (the start is refused while it is above 0) and `toLoad.carried` counts the not-finished results the load would carry to the Lead; both are left out when 0.",
  })
  @ApiOkEnvelope(LoadPreviewModel)
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
    409: ['LOADS_CATALOG_MISSING'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:id/loads/preview')
  preview(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id }: TimelineIdParams,
  ): Promise<LoadPreview> {
    return this.loads.preview(this.context(actor, request), id);
  }

  // Declared before `:loadId`, like `preview`, so the literal wins the route (P-2).
  @ApiOperation({
    summary: 'Read the readiness matrix of an early move',
    description:
      "For one timeline, the candidates of each cell (a science program by a result type, by the lead program and type of the round-1 result): `resubmitted` (returned and submitted again in Reporting), `carried` (marked not finished by the step-1 close), `waiting` (the load would not take it yet) and `moved` (already taken early), with `ready` when a cell has candidates and none waits (while the Lead assessors step is in force: when at least one is resubmitted or carried; the waiting ones are left out). `available` says whether an early move may start now; if not, `reason` is one of `STEP_NOT_PROGRAMS` (the step in force is neither the in-progress programs step nor the in-progress Lead assessors step), `ROUND_ONE_OPEN` (with `roundOneOpen`: the step-1 close has not reached every round-1 result), `NO_LEAD_STEP`, `WINDOW_CLOSED` or `CYCLE_CLOSED`. A closed gate is not an error: the matrix is still returned for reading. `target` is the Lead assessors step the moved results enter (round 2). Reads QA's memberships and one listing of Reporting; writes nothing.",
  })
  @ApiOkEnvelope(EarlyReadinessModel)
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
    409: ['LOADS_CATALOG_MISSING'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:id/loads/early-readiness')
  earlyReadiness(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id }: TimelineIdParams,
  ): Promise<EarlyReadinessView> {
    return this.loads.earlyReadiness(this.context(actor, request), id);
  }

  @ApiOperation({
    summary: 'Start a timeline sync',
    description:
      'Allowed while the cycle is not closed and the last step of the timeline has not closed (its closing minute is still open); before step 1 opens it is accepted as round 1. Records the load as `running`, with the round and step position in force, and answers 202 with its id; the run continues in the background and is read with the two GET routes. One load runs per cycle. Reporting must answer a first check, otherwise 503 and nothing is written. `Idempotency-Key` is required: without it the answer is 400 `VALIDATION_FAILED` on `Idempotency-Key` and nothing is written. A repeat with the same key returns the same load id and starts no second load. A round-2 start is refused with 409 `LOAD_ROUND_ONE_OPEN` (and `error.count`) while the step-1 close has not reached every round-1 result of the timeline; nothing is written, and the load is accepted once the close has run. A round-1 result marked not finished enters round 2 for the Lead, and its round-1 membership ends as `not_finished`. With `earlyCells` (1 to 200 distinct cells: `programId` and `resultTypeKey`) the start is an early move: a round-2 load on the Lead assessors step limited to those cells, started only while the in-progress programs step is in force, or while the in-progress Lead assessors step is in force (a catch-up: it takes only the resubmitted and carried results already in this timeline, never a new one, and leaves the waiting ones out). Refusals, all with nothing written: 409 `EARLY_STEP_NOT_PROGRAMS`, 409 `EARLY_NO_LEAD_STEP`, 409 `LOAD_ROUND_ONE_OPEN`, and 409 `EARLY_CELLS_NOT_READY` with `error.cells` naming each cell that has a waiting result, no candidate or is outside the timeline scope. A malformed `earlyCells` is 400 `VALIDATION_FAILED` naming the field. The body is part of the idempotency fingerprint: after a refusal send a new key.',
  })
  @ApiAcceptedEnvelope(StartedLoadModel, IDEMPOTENCY_REPLAYED_HEADERS)
  @ApiErrorResponses(
    withIdempotencyErrors({
      ...ACCESS,
      400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
      404: ['TIMELINES_NOT_FOUND'],
      409: [
        'CYCLES_CLOSED',
        'LOADS_WINDOW_CLOSED',
        'LOADS_ALREADY_RUNNING',
        'LOAD_ROUND_ONE_OPEN',
        'EARLY_STEP_NOT_PROGRAMS',
        'EARLY_CELLS_NOT_READY',
        'EARLY_NO_LEAD_STEP',
        'LOADS_CATALOG_MISSING',
      ],
      503: ['SERVICE_UNAVAILABLE'],
    }),
  )
  // P2-4128: the header is required here (back lead, 2026-11-26).
  @Idempotent({ required: true })
  @HttpCode(202)
  @Post('timelines/:id/loads')
  start(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id }: TimelineIdParams,
    // The body is `{}` or `{ earlyCells }`; the class refuses any other key.
    @Body() body: StartLoadDto,
  ): Promise<StartedLoad> {
    return this.loads.start(this.context(actor, request), id, body.earlyCells);
  }

  @ApiOperation({
    summary: 'List the syncs of a timeline',
    description:
      'Newest first, each with its `round` and `stepPosition`. A `running` load whose heartbeat expired reads `failed` with `ABANDONED`. Poll every 2 seconds while one is `running`.',
  })
  @ApiOkEnvelope(listOf(LoadItemModel), { extraModels: [LoadItemModel] })
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
  })
  @Get('timelines/:id/loads')
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id }: TimelineIdParams,
  ): Promise<LoadItem[]> {
    return this.loads.list(this.context(actor, request), id);
  }

  @ApiOperation({
    summary: 'Read one load',
    description:
      'The load as listed, plus its summary: loaded (new and re-submitted) by program and result type, the KP groups, the results returned and not re-submitted, and the skips by reason with the other timelines named.',
  })
  @ApiOkEnvelope(LoadDetailModel)
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND', 'LOADS_NOT_FOUND'],
  })
  @Get('timelines/:id/loads/:loadId')
  detail(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id, loadId }: LoadParams,
  ): Promise<LoadDetail> {
    return this.loads.get(this.context(actor, request), id, loadId);
  }

  @ApiOperation({
    summary: 'Send the AI jobs of a load again',
    description:
      "Spec assessment/ai-suggestions FR-3. Recomputes the AI jobs of the load's memberships that are still active and pending (the production AI-input fields the timeline's configuration marks) and sends them to the AI queue again, then sets the run's expected count. Safe to repeat: the worker skips a suggestion it already stored and only replaces a failed one. Refused with 409 `AI_JOBS_DISABLED` when the API has no AI queue configured.",
  })
  @ApiOkEnvelope(AiRequeueModel)
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['LOADS_NOT_FOUND'],
    409: ['AI_JOBS_DISABLED'],
  })
  @HttpCode(200)
  @Post('timelines/:id/loads/:loadId/ai-jobs')
  requeueAiJobs(@Param() { id, loadId }: LoadParams): Promise<AiRequeueResult> {
    return this.ai.requeue(id, loadId);
  }

  @ApiOperation({
    summary: 'Read the AI run of a load',
    description:
      "Spec assessment/ai-suggestions FR-3. The counters of the load's AI run: `expected` (written by the sync or a re-enqueue) and `produced`, `unavailable`, `failed` (written by the AI worker). `complete` is true once every expected job is stored and none failed. A run nobody wrote reads zeros, not complete. Refused with 409 `AI_JOBS_DISABLED` when the API has no AI queue configured.",
  })
  @ApiOkEnvelope(AiRunStatusModel)
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['LOADS_NOT_FOUND'],
    409: ['AI_JOBS_DISABLED'],
  })
  @Get('timelines/:id/loads/:loadId/ai-jobs')
  aiJobsStatus(@Param() { id, loadId }: LoadParams): Promise<AiRunStatus> {
    return this.ai.status(id, loadId);
  }
}
