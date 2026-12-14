// @akili-spec changes/review-live-presence
import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { ReadAccess } from '../auth/decorators/read-access.decorator.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../common/api-response.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import type { RoleCode } from '../users/permissions.js';
import { ActingRole, ApiActingRole, asCaller } from './acting-role.js';
import { AssessmentParams } from './dto/assessment-params.js';
import { PresenceBody, PresenceQuery } from './dto/presence.dto.js';
import { PresenceModel } from './models/presence.model.js';
import { PresenceService, type PresenceAnswer } from './presence.service.js';

/**
 * The live presence of the review page (design 6, DD-3): under the assessment
 * path, so the scope, the 404 that tells nothing and the acting-Admin header
 * are the view's. A thin HTTP layer: the service owns every rule.
 */
@ApiTags('assessment')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@ReadAccess()
@Controller()
export class PresenceController {
  constructor(
    @Inject(PresenceService) private readonly presence: PresenceService,
  ) {}

  @ApiActingRole()
  @ApiOperation({
    summary: 'Say the caller is reviewing this result, and who else is',
    description:
      'The page sends it every 20 seconds while it is open and visible. A caller who may write on the result and has not finished is recorded as present (its row lives 45 seconds); a caller who may not (a read-only Admin, a closed step, a finished review) is not, and any row it had is removed. Either way the answer lists the other reviewers present now (oldest arrival first, never the caller) and, in round 1 with `since`, the other reviewers who changed the result at or after it. Reviewers are shown by nickname only. A result outside the caller scope is the same 404 as `GET …/assessment`. Nothing else is written.',
  })
  @ApiOkEnvelope(PresenceModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    404: ['ASSESSMENT_NOT_FOUND'],
    413: ['PAYLOAD_TOO_LARGE'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Put('timelines/:timelineId/results/:resultCode/assessment/presence')
  beat(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Param() params: AssessmentParams,
    @Query() query: PresenceQuery,
    @Body() body: PresenceBody,
  ): Promise<PresenceAnswer> {
    return this.presence.beat(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      query.round ?? null,
      body.since === undefined ? undefined : new Date(body.since),
    );
  }

  @ApiActingRole()
  @ApiOperation({
    summary: 'Say the caller left this result',
    description:
      'The page sends it when it leaves or switches the result, so the others stop seeing the caller at once instead of after 45 seconds. Answers 204 also when the caller had no row. A result outside the caller scope is the same 404 as `GET …/assessment`.',
  })
  @ApiNoContentResponse({ description: 'Removed, or there was no row' })
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    404: ['ASSESSMENT_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @HttpCode(204)
  @Delete('timelines/:timelineId/results/:resultCode/assessment/presence')
  async leave(
    @CurrentUser() user: AuthenticatedUser,
    @ActingRole() actingRole: RoleCode | undefined,
    @Param() params: AssessmentParams,
    @Query() query: PresenceQuery,
  ): Promise<void> {
    await this.presence.leave(
      asCaller(user, actingRole),
      params.timelineId,
      params.resultCode,
      query.round ?? null,
    );
  }
}
