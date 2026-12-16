// @akili-spec changes/move-ahead-early-step-two
import {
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
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { TimelineIdParams } from '../admin-config/timelines/dto/timeline-params.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../auth/decorators/require-permission.decorator.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../common/api-response.js';
import {
  IDEMPOTENCY_REPLAYED_HEADERS,
  withIdempotencyErrors,
} from '../common/idempotency/idempotency.openapi.js';
import { Idempotent } from '../common/idempotency/idempotent.decorator.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import { requestIdOf, type RequestWithId } from '../common/request-id.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { Permission } from '../users/permissions.js';
import { StepTwoMoveDto } from './dto/step-two-move.body.js';
import {
  StepTwoMoveItemModel,
  StepTwoMoveResultModel,
} from './models/step-two-move.model.js';
import { StepTwoReadinessModel } from './models/step-two-readiness.model.js';
import {
  StepTwoMoveService,
  type StepTwoMoveItem,
  type StepTwoReadinessView,
} from './step-two-move.service.js';
import type { StepTwoMoveResult } from './step-two-move.unit-of-work.js';

/**
 * The early move of step-1 results to step 2 (design 6). `ADMIN_ACCESS` on the
 * whole class: the global `PermissionGuard` answers 403 to everyone else before
 * any handler, pipe or lookup runs, so nothing is read for another role.
 */
@ApiTags('step-two-moves')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@RequirePermission(Permission.ADMIN_ACCESS)
@Controller()
export class StepTwoMoveController {
  constructor(
    @Inject(StepTwoMoveService) private readonly moves: StepTwoMoveService,
  ) {}

  @ApiOperation({
    summary: 'Read the step-1 readiness matrix of a move to step 2',
    description:
      'For one timeline, the step-1 candidates of each cell (a science program by a result type): `assessed` (every assessor who wrote on the result gave Finish and nothing changed after it, and the step-1 close would end it), `notAssessed`, `wouldNotFinish` (Assessed, but unreviewed fields and no live comment) and `moved` (already moved to step 2), with `ready` when a cell has Assessed candidates and none of the other two. `available` says whether a move may start now; if not, `reason` is one of `STEP_NOT_ASSESSORS` (step 1 is not in progress), `NO_PROGRAMS_STEP`, `WINDOW_CLOSED` or `CYCLE_CLOSED`. A closed gate is not an error: the matrix is still returned for reading. `target` is the programs step the moved results enter. Reads QA only (no Reporting call); writes nothing.',
  })
  @ApiOkEnvelope(StepTwoReadinessModel)
  @ApiErrorResponses({
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED'],
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
  })
  @Get('timelines/:id/step-two-moves/readiness')
  readiness(@Param() { id }: TimelineIdParams): Promise<StepTwoReadinessView> {
    return this.moves.readiness(id);
  }

  @ApiOperation({
    summary: 'Move chosen ready cells to step 2',
    description:
      'Ends round 1 now, for the chosen cells only, exactly as the step-1 close ends each result: every candidate of the cells ends *returned* (it has a live comment) or *quality assessed* (nothing to fix), its comments become visible to the program, Reporting is told, and the result is marked as moved to step 2. It is one transaction: if any chosen cell is not ready (not every assessor who wrote on a result gave Finish, a result changed after its Finish, the close would not finish it, no candidate, or outside the timeline scope) the answer is 409 `EARLY_CELLS_NOT_READY` with `error.cells` and nothing is written for any cell. Readiness is judged again under the lock right before writing. Also 409 `EARLY_STEP_NOT_ASSESSORS` (step 1 is not in progress), `EARLY_NO_PROGRAMS_STEP`, `LOADS_WINDOW_CLOSED` and `CYCLES_CLOSED`. A malformed list is 400 `VALIDATION_FAILED` naming the field. `Idempotency-Key` is required; a repeat with the same key and body returns the first answer and moves nothing again. The body is part of the idempotency fingerprint: after a refusal send a new key.',
  })
  @ApiOkEnvelope(StepTwoMoveResultModel, {
    headers: IDEMPOTENCY_REPLAYED_HEADERS,
  })
  @ApiErrorResponses(
    withIdempotencyErrors({
      401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
      403: ['AUTH_PERMISSION_DENIED'],
      400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
      404: ['TIMELINES_NOT_FOUND'],
      409: [
        'CYCLES_CLOSED',
        'LOADS_WINDOW_CLOSED',
        'EARLY_STEP_NOT_ASSESSORS',
        'EARLY_NO_PROGRAMS_STEP',
        'EARLY_CELLS_NOT_READY',
        'ASSESSMENT_FINISHED',
      ],
    }),
  )
  @Idempotent({ required: true })
  @HttpCode(200)
  @Post('timelines/:id/step-two-moves')
  move(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id }: TimelineIdParams,
    @Body() body: StepTwoMoveDto,
  ): Promise<StepTwoMoveResult> {
    return this.moves.move(
      { actorId: actor.id, requestId: requestIdOf(request) },
      id,
      body.earlyCells,
    );
  }

  @ApiOperation({
    summary: 'List the moves to step 2 of a timeline',
    description:
      'Newest first: who moved, when, the cells and the counts by outcome (`returned`, `qualityAssessed`). Separate from the loads and from the moves to step 3.',
  })
  @ApiOkEnvelope(
    { type: 'array', items: { $ref: getSchemaPath(StepTwoMoveItemModel) } },
    { extraModels: [StepTwoMoveItemModel] },
  )
  @ApiErrorResponses({
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED'],
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
  })
  @Get('timelines/:id/step-two-moves')
  history(@Param() { id }: TimelineIdParams): Promise<StepTwoMoveItem[]> {
    return this.moves.history(id);
  }
}
