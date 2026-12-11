// @akili-spec assessment/step-1-assessment
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { ReadAccess } from '../auth/decorators/read-access.decorator.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../common/api-response.js';
import { ACCESS_TOKEN_SCHEME } from '../common/openapi.js';
import { requestIdOf, type RequestWithId } from '../common/request-id.js';
import type { AuthenticatedUser } from '../users/current-user.cache.js';
import {
  CreateQuickCommentBody,
  QuickCommentParams,
  QuickCommentsQuery,
  UpdateQuickCommentBody,
} from './dto/quick-comment.dto.js';
import {
  QuickCommentDeletedModel,
  QuickCommentModel,
} from './models/quick-comment.model.js';
import {
  QuickCommentsService,
  type QuickCommentView,
} from './quick-comments.service.js';

/**
 * The quick-comment routes (design 6, FR-12): a thin HTTP layer over
 * `QuickCommentsService`, which owns the role check. Reachable by every
 * authenticated user (`@ReadAccess()`); the service refuses a caller with no
 * live grant of the role asked for.
 */
@ApiTags('assessment')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@ReadAccess()
@Controller()
export class QuickCommentsController {
  constructor(
    @Inject(QuickCommentsService)
    private readonly quickComments: QuickCommentsService,
  ) {}

  @ApiOperation({
    summary: 'List the quick comments of a role',
    description:
      'The reusable comment texts saved for the role, newest first, then the fixed texts of the old platform. Every user with a live grant of that role sees the same list, and so does a QA Admin (who acts as that role with `X-Acting-Role`); a user of another role gets a 403. `editable` is true only on the texts the caller saved (F-006): those can be edited and deleted.',
  })
  @ApiOkEnvelope(
    { type: 'array', items: { $ref: getSchemaPath(QuickCommentModel) } },
    { extraModels: [QuickCommentModel] },
  )
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('quick-comments')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QuickCommentsQuery,
  ): Promise<QuickCommentView[]> {
    return this.quickComments.list(user, query.role);
  }

  @ApiOperation({
    summary: 'Save a quick comment for a role',
    description:
      'Saves a text of 1 to 2,000 characters (trimmed) for the role (a user with a live grant of it, or a QA Admin acting as it); every user of that role then sees it. The same text saved again (case-sensitive) keeps one entry: 201 when this call created it, 200 with the existing entry otherwise, and only the first writes an audit row.',
  })
  @ApiOkEnvelope(QuickCommentModel, {
    status: 201,
    description: 'Saved now',
  })
  @ApiOkEnvelope(QuickCommentModel, {
    description: 'Already saved: the existing entry, nothing written',
  })
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED'],
    413: ['PAYLOAD_TOO_LARGE'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Post('quick-comments')
  async save(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Res({ passthrough: true }) response: Response,
    @Body() body: CreateQuickCommentBody,
  ): Promise<QuickCommentView> {
    const { comment, created } = await this.quickComments.save(
      user,
      body.role,
      body.body,
      requestIdOf(request),
    );
    // A POST answers 201; a repeat is the same entry, not a new one.
    response.status(created ? 201 : 200);
    return comment;
  }

  @ApiOperation({
    summary: 'Edit a quick comment you saved',
    description:
      "Replaces the text (1 to 2,000 characters, trimmed) of a quick comment the caller saved; the entry keeps its id and its place in the role's list, and every user of the role sees the new text. Only the person who saved it can edit it: a text of another user is a 403 `ASSESSMENT_QUICK_COMMENT_NOT_OWNER` (QA Admins included). A fixed text of the old platform (negative id) is a 409 `ASSESSMENT_QUICK_COMMENT_FIXED`; a text equal to another entry of the role is a 409 `ASSESSMENT_QUICK_COMMENT_DUPLICATE`; an entry that is gone is a 404 `ASSESSMENT_QUICK_COMMENT_NOT_FOUND`. The same text as now answers 200 with the entry and writes nothing. Comments already written keep the text they copied.",
  })
  @ApiOkEnvelope(QuickCommentModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED', 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER'],
    404: ['ASSESSMENT_QUICK_COMMENT_NOT_FOUND'],
    409: [
      'ASSESSMENT_QUICK_COMMENT_FIXED',
      'ASSESSMENT_QUICK_COMMENT_DUPLICATE',
    ],
    413: ['PAYLOAD_TOO_LARGE'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Patch('quick-comments/:id')
  edit(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() params: QuickCommentParams,
    @Body() body: UpdateQuickCommentBody,
  ): Promise<QuickCommentView> {
    return this.quickComments.edit(
      user,
      params.id,
      body.body,
      requestIdOf(request),
    );
  }

  @ApiOperation({
    summary: 'Delete a quick comment you saved',
    description:
      'Removes a quick comment the caller saved, for every user of the role. Comments already written keep the text they copied. Only the person who saved it can delete it: a text of another user is a 403 `ASSESSMENT_QUICK_COMMENT_NOT_OWNER`; a fixed text of the old platform (negative id) is a 409 `ASSESSMENT_QUICK_COMMENT_FIXED`. An entry that is already gone is a 404 `ASSESSMENT_QUICK_COMMENT_NOT_FOUND` (a repeated call deletes nothing).',
  })
  @ApiOkEnvelope(QuickCommentDeletedModel, {
    extraModels: [QuickCommentDeletedModel],
  })
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED', 'ASSESSMENT_QUICK_COMMENT_NOT_OWNER'],
    404: ['ASSESSMENT_QUICK_COMMENT_NOT_FOUND'],
    409: ['ASSESSMENT_QUICK_COMMENT_FIXED'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Delete('quick-comments/:id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: RequestWithId,
    @Param() params: QuickCommentParams,
  ): Promise<{ id: number }> {
    return this.quickComments.remove(user, params.id, requestIdOf(request));
  }
}
