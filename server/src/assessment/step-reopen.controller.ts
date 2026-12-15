// @akili-spec changes/reopen-step-one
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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AdminConfigContext } from '../admin-config/admin-config.context.js';
import { TimelineIdParams } from '../admin-config/timelines/dto/timeline-params.js';
import type { TimelineResponse } from '../admin-config/timelines/timeline-response.js';
import { TimelinesService } from '../admin-config/timelines/timelines.service.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../auth/decorators/require-permission.decorator.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../common/api-response.js';
import type { ErrorCode } from '../common/error-codes.js';
import { idempotencyHandleOf } from '../common/idempotency/idempotency.context.js';
import {
  IDEMPOTENCY_REPLAYED_HEADERS,
  withIdempotencyErrors,
} from '../common/idempotency/idempotency.openapi.js';
import { Idempotent } from '../common/idempotency/idempotent.decorator.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import { requestIdOf, type RequestWithId } from '../common/request-id.js';
import type { ReopenCounts } from '../database/drizzle/schema/timeline-reopens.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import { Permission } from '../users/permissions.js';
import {
  ReopenNotClosedError,
  ReopenProgramsRespondedError,
  ReopenRoundTwoStartedError,
  ReopenStepTwoStartedError,
} from './assessment.errors.js';
import { ReopenStepOneDto } from './dto/reopen-step-one.dto.js';
import {
  ReopenRefusedError,
  StepReopenService,
  type ReopenPreview,
  type ReopenSummary,
} from './step-reopen.service.js';

const ACCESS: Record<401 | 403, ErrorCode[]> = {
  401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
  403: ['AUTH_PERMISSION_DENIED'],
};

const COUNTS_SCHEMA = {
  type: 'object',
  required: [
    'back',
    'notFinished',
    'cancelled',
    'relockQueued',
    'keptQaed',
    'activeElsewhere',
  ],
  properties: {
    back: { type: 'integer', example: 12 },
    notFinished: { type: 'integer', example: 4 },
    cancelled: { type: 'integer', example: 1 },
    relockQueued: { type: 'integer', example: 3 },
    keptQaed: { type: 'integer', example: 20 },
    activeElsewhere: { type: 'integer', example: 0 },
  },
};

/** The answer of the reopen: what was written, and the timeline as the edit reads it. */
export interface ReopenResponse {
  reopenId: number;
  counts: ReopenCounts;
  timeline: TimelineResponse;
}

/**
 * The step-1 reopen API (changes/reopen-step-one design 6; FR-1, FR-2, FR-8,
 * NFR-4, NFR-5). `ADMIN_ACCESS` on the whole class (P-18): the global
 * `PermissionGuard` refuses everyone else before any handler, pipe or lookup
 * runs. The reopen is idempotent per `Idempotency-Key` (P-19) and answers 200:
 * it changes a timeline, it creates no resource the client addresses.
 */
@ApiTags('timelines')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@RequirePermission(Permission.ADMIN_ACCESS)
@Controller()
export class StepReopenController {
  constructor(
    @Inject(StepReopenService) private readonly reopens: StepReopenService,
    @Inject(TimelinesService) private readonly timelines: TimelinesService,
  ) {}

  @ApiOperation({
    summary: 'Preview the reopen of step 1',
    description:
      'What a reopen would do now, with no lock and no write: whether step 1 can be reopened (`reason` names the refusal when it cannot), the counts of results that would go back, and the timeline `version` to send with the reopen.',
  })
  @ApiOkEnvelope({
    type: 'object',
    required: ['eligible', 'counts', 'timelineVersion'],
    properties: {
      eligible: { type: 'boolean' },
      reason: {
        type: 'string',
        enum: [
          'REOPEN_NOT_CLOSED',
          'REOPEN_STEP_TWO_STARTED',
          'REOPEN_PROGRAMS_RESPONDED',
          'REOPEN_ROUND_TWO_STARTED',
        ],
      },
      counts: COUNTS_SCHEMA,
      timelineVersion: { type: 'integer', example: 4 },
    },
  })
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:id/steps/1/reopen-preview')
  preview(@Param() { id }: TimelineIdParams): Promise<ReopenPreview> {
    return this.reopens.preview(id);
  }

  @ApiOperation({
    summary: 'Reopen step 1 of a timeline',
    description:
      'Moves step 1 to a new close (and optionally step 2 to a new opening) and sends the results closed by the step back to the assessors, in one transaction. The numbers are those of save time. `version` is required; when it moved, 409 `TIMELINES_VERSION_STALE`. Refused with 409 when step 1 is not closed, step 2 has closed or a later step has started, a science program has already responded on the timeline, or round 2 has started. A step 2 in progress is allowed when no program has responded; then `step2OpensAt` must move it after the new close. Every date problem is listed in one 400. Safe to retry with the same `Idempotency-Key`: a repeat answers the same body and reopens nothing twice.',
  })
  @ApiOkEnvelope(
    {
      type: 'object',
      required: ['reopenId', 'counts', 'timeline'],
      properties: {
        reopenId: { type: 'integer', example: 7 },
        counts: COUNTS_SCHEMA,
        timeline: {
          type: 'object',
          description: 'The timeline as read after the reopen',
        },
      },
    },
    { headers: IDEMPOTENCY_REPLAYED_HEADERS },
  )
  @ApiErrorResponses(
    withIdempotencyErrors({
      ...ACCESS,
      400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
      404: ['TIMELINES_NOT_FOUND'],
      409: [
        'REOPEN_NOT_CLOSED',
        'REOPEN_STEP_TWO_STARTED',
        'REOPEN_PROGRAMS_RESPONDED',
        'REOPEN_ROUND_TWO_STARTED',
        'TIMELINES_VERSION_STALE',
        'CYCLES_CLOSED',
      ],
      503: ['SERVICE_UNAVAILABLE'],
    }),
  )
  @Idempotent()
  @HttpCode(200)
  @Post('timelines/:id/steps/1/reopen')
  async reopen(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() { id }: TimelineIdParams,
    @Body() dto: ReopenStepOneDto,
  ): Promise<ReopenResponse> {
    const idempotency = idempotencyHandleOf(request);
    const ctx: AdminConfigContext = {
      actorId: actor.id,
      requestId: requestIdOf(request),
      ...(idempotency === undefined ? {} : { idempotency }),
    };
    try {
      const { reopenId, counts } = await this.reopens.reopen(ctx, id, dto);
      return { reopenId, counts, timeline: await this.timelines.get(id) };
    } catch (error) {
      if (error instanceof ReopenRefusedError) throw refusalOf(error);
      throw error;
    }
  }

  @ApiOperation({
    summary: 'Summary of the latest reopen of a timeline',
    description:
      'The counts of the latest reopen, the re-locks still waiting for Reporting and the results Reporting did not lock again (result code and reason only). `data` is `null` when the timeline was never reopened, or once step 1 closed again after the reopen.',
  })
  @ApiOkEnvelope({
    type: 'object',
    nullable: true,
    required: [
      'reopenId',
      'createdAt',
      'counts',
      'settledCounts',
      'pendingRelocks',
      'notRelocked',
    ],
    properties: {
      reopenId: { type: 'integer', example: 7 },
      createdAt: { type: 'string', format: 'date-time' },
      counts: COUNTS_SCHEMA,
      settledCounts: {
        type: 'object',
        nullable: true,
        properties: {
          relocked: { type: 'integer' },
          notRelocked: { type: 'integer' },
          relockSuperseded: { type: 'integer' },
        },
      },
      pendingRelocks: { type: 'integer' },
      notRelocked: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            resultCode: { type: 'integer' },
            reason: { type: 'string', nullable: true },
          },
        },
      },
    },
  })
  @ApiErrorResponses({
    ...ACCESS,
    400: ['VALIDATION_FAILED'],
    404: ['TIMELINES_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:id/reopens/latest')
  latest(@Param() { id }: TimelineIdParams): Promise<ReopenSummary | null> {
    return this.reopens.latest(id);
  }
}

/** The business refusal of the service as the 409 of the catalog (FR-1). */
function refusalOf(error: ReopenRefusedError): Error {
  switch (error.code) {
    case 'REOPEN_NOT_CLOSED':
      return new ReopenNotClosedError();
    case 'REOPEN_STEP_TWO_STARTED':
      return new ReopenStepTwoStartedError();
    case 'REOPEN_PROGRAMS_RESPONDED':
      return new ReopenProgramsRespondedError();
    case 'REOPEN_ROUND_TWO_STARTED':
      return new ReopenRoundTwoStartedError();
  }
}
