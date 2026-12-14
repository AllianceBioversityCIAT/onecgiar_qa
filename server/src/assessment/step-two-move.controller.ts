// @akili-spec changes/move-ahead-early-step-two
import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TimelineIdParams } from '../admin-config/timelines/dto/timeline-params.js';
import { RequirePermission } from '../auth/decorators/require-permission.decorator.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../common/api-response.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import { Permission } from '../users/permissions.js';
import { StepTwoReadinessModel } from './models/step-two-readiness.model.js';
import {
  StepTwoMoveService,
  type StepTwoReadinessView,
} from './step-two-move.service.js';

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
}
