// F-061: the Admin's export of every QA comment of a timeline, as .xlsx.
import {
  Controller,
  Get,
  Inject,
  Logger,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator.js';
import { ApiErrorResponses } from '../../common/api-response.js';
import { ACCESS_TOKEN_SCHEME } from '../../common/openapi.js';
import type { AuthenticatedUser } from '../../users/current-user.cache.js';
import { Permission } from '../../users/permissions.js';
import { WorklistTimelineParams } from '../dto/worklist-params.js';
import { EXPORT_HEADER } from './comments-export.rows.js';
import { CommentsExportService } from './comments-export.service.js';
import { CommentsExportQueryDto } from './dto/comments-export.query.js';
import { XLSX_MIME, writeXlsx } from './xlsx-writer.js';

/**
 * `ADMIN_ACCESS` on the whole class: the global `PermissionGuard` answers 403
 * to everyone else before the handler runs (the service checks again).
 */
@ApiTags('assessment')
@ApiBearerAuth(ACCESS_TOKEN_SCHEME)
@RequirePermission(Permission.ADMIN_ACCESS)
@Controller()
export class CommentsExportController {
  private readonly logger = new Logger('CommentsExport');

  constructor(
    @Inject(CommentsExportService)
    private readonly exports: CommentsExportService,
  ) {}

  @ApiOperation({
    summary: "Download a timeline's QA comments as .xlsx",
    description:
      'Admin only. One sheet "Comments", header frozen and filtered: one row per comment of every result Results lists with the same `status`, `programId` and `resultTypeKey` filters (a result with no matching comment is one row with the comment columns empty), with the program response, the clarification answer and the Lead, TPB and PPU decisions. Nicknames only, never an email. Errors keep the JSON envelope; a failure after the file started cuts the connection, so a broken file never opens as if it were whole.',
  })
  @ApiProduces(XLSX_MIME)
  @ApiOkResponse({
    description: 'The .xlsx file, as an attachment',
    content: { [XLSX_MIME]: { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'],
    403: ['AUTH_PERMISSION_DENIED'],
    404: ['TIMELINES_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:timelineId/comments.xlsx')
  async download(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: WorklistTimelineParams,
    @Query() query: CommentsExportQueryDto,
    // The raw response: a file skips the JSON envelope. Anything thrown before
    // the first byte still goes through the exception filter's envelope.
    @Res() response: Response,
  ): Promise<void> {
    const prepared = await this.exports.prepare(user, params.timelineId, {
      statuses: query.status,
      programIds: query.programId,
      resultTypeKeys: query.resultTypeKey,
      step: query.step,
      includeDeleted: query.includeDeleted,
    });
    response.status(200).set({
      'Content-Type': XLSX_MIME,
      'Content-Disposition': `attachment; filename="${prepared.fileName}"`,
      'Cache-Control': 'no-store',
    });
    try {
      await writeXlsx(response, 'Comments', EXPORT_HEADER, prepared.rows);
    } catch (error) {
      // The headers are gone: no envelope is possible. Cut the connection so the
      // client sees a failed download, never a short file that looks complete.
      this.logger.warn(
        JSON.stringify({
          event: 'comments_export_failed',
          timelineId: params.timelineId,
          error: error instanceof Error ? error.name : 'unknown',
        }),
      );
      response.destroy();
    }
  }
}
