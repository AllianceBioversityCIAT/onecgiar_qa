// P2-3911: the Science Program view, under /sp. Every route is an SP session
// route (`@SpSession()`): the Cognito guards skip it and SpSessionGuard
// requires a live SP session. Scope and the 404 live in the services.
import {
  Body,
  Controller,
  Get,
  Inject,
  Logger,
  Param,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { XLSX_MIME, writeXlsx } from '../comments-export/xlsx-writer.js';
import { SpCommentsExportService } from './sp-export.service.js';
import { SP_EXPORT_HEADER } from './sp-export.rows.js';
import { buildCommentsCsv, csvFileName } from './sp-csv.js';
import { ApiErrorResponses, ApiOkEnvelope } from '../../common/api-response.js';
import {
  SpProgramQuery,
  SpResultParams,
  SpResultsQuery,
  SpTimelineParams,
} from './dto/sp-view.query.js';
import { SpMeModel } from './models/sp-access.model.js';
import { CommentParams } from '../dto/assessment-params.js';
import { SpRespondBody } from './dto/sp-response.body.js';
import { requestIdOf, type RequestWithId } from '../../common/request-id.js';
import {
  SpResponseService,
  type SpRespondAnswer,
} from './sp-response.service.js';
import {
  SpRespondAnswerModel,
  SpResultModel,
  SpResultsModel,
  SpTimelinesModel,
} from './models/sp-view.model.js';
import { SpAccessService, type SpMe } from './sp-access.service.js';
import type { SpSessionPrincipal } from './sp-access.store.js';
import { CurrentSpSession, SpSession } from './sp-session.decorator.js';
import {
  SpViewService,
  type SpResultResponse,
  type SpResultsResponse,
  type SpTimelinesResponse,
} from './sp-view.service.js';

@ApiTags('sp-view')
@SpSession()
@Controller('sp')
export class SpViewController {
  private readonly logger = new Logger('SpViewController');

  constructor(
    @Inject(SpCommentsExportService)
    private readonly exports: SpCommentsExportService,
    @Inject(SpAccessService) private readonly access: SpAccessService,
    @Inject(SpViewService) private readonly view: SpViewService,
    @Inject(SpResponseService) private readonly responses: SpResponseService,
  ) {}

  @ApiOperation({
    summary: 'Read the SP session: user name, admin flag and programs',
  })
  @ApiOkEnvelope(SpMeModel)
  @ApiErrorResponses({
    401: ['SP_SESSION_INVALID'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('me')
  me(@CurrentSpSession() session: SpSessionPrincipal): Promise<SpMe> {
    return this.access.me(session);
  }

  @ApiOperation({
    summary: "List the active cycle's timelines of a program",
    description:
      "The official timeline and the additional ones whose scope covers the program, each with its programs step and that step's state now (upcoming, in_progress, closed). An admin session must pass `programId`.",
  })
  @ApiOkEnvelope(SpTimelinesModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['SP_SESSION_INVALID'],
    404: ['SP_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines')
  timelines(
    @CurrentSpSession() session: SpSessionPrincipal,
    @Query() query: SpProgramQuery,
  ): Promise<SpTimelinesResponse> {
    return this.view.timelines(session, query.programId);
  }

  @ApiOperation({
    summary: "List the program's results of a timeline",
    description:
      "Round-1 results of the program in the timeline, with the QA comments visible to the program (none before the programs step starts) and how many it answered. Filters by status and result type are applied by the server; there is no paging. A timeline that is not the program's is a 404.",
  })
  @ApiOkEnvelope(SpResultsModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['SP_SESSION_INVALID'],
    404: ['SP_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:timelineId/results')
  results(
    @CurrentSpSession() session: SpSessionPrincipal,
    @Param() params: SpTimelineParams,
    @Query() query: SpResultsQuery,
  ): Promise<SpResultsResponse> {
    return this.view.results(session, params.timelineId, query.programId, {
      statuses: query.status ?? [],
      resultTypeKeys: query.resultTypeKey ?? [],
      centers: query.center ?? [],
    });
  }

  @ApiOperation({
    summary: 'Read one result with its QA comments, for the program',
    description:
      'The result as reported, by section, with the QA comments visible to the program on each field and their responses and clarifications. Never names the assessor. `writable` is true while the programs step is in progress. A result of another program, of another timeline, or that does not exist is the same 404.',
  })
  @ApiOkEnvelope(SpResultModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['SP_SESSION_INVALID'],
    404: ['SP_NOT_FOUND'],
    409: ['ASSESSMENT_NO_FIELD_CONFIG'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:timelineId/results/:resultCode')
  result(
    @CurrentSpSession() session: SpSessionPrincipal,
    @Param() params: SpResultParams,
    @Query() query: SpProgramQuery,
  ): Promise<SpResultResponse> {
    return this.view.result(
      session,
      params.timelineId,
      params.resultCode,
      query.programId,
    );
  }

  @ApiOperation({
    summary: 'Respond to a QA comment (or change the response)',
    description:
      '`accept` (no text), `accept_with_comment` or `disagree` (with a text of 1 to 2,000 characters; `request_clarification` is refused with 400, though a stored one still shows and can still be answered). Only while the programs step is in progress; the latest response counts and the earlier ones stay in the history. A response never validates a field and never changes the QA status of the result. A comment that is not visible to the program, of another program, or missing is the same 404.',
  })
  @ApiOkEnvelope(SpRespondAnswerModel)
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED', 'MALFORMED_JSON'],
    401: ['SP_SESSION_INVALID'],
    404: ['SP_NOT_FOUND'],
    409: ['SP_STEP_CLOSED', 'SP_COMMENT_NOT_RESPONDABLE'],
    413: ['PAYLOAD_TOO_LARGE'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Put('comments/:commentId/response')
  respond(
    @CurrentSpSession() session: SpSessionPrincipal,
    @Param() params: CommentParams,
    @Body() body: SpRespondBody,
    @Req() request: RequestWithId,
  ): Promise<SpRespondAnswer> {
    return this.responses.respond(
      session,
      params.commentId,
      { kind: body.kind, body: body.body },
      requestIdOf(request),
    );
  }

  @ApiOperation({
    summary: "Download a result's QA comments as CSV",
    description:
      'One row per QA comment visible to the program, with its latest response: Section, Field, Comment, Comment date, Response, Response comment, Responded at. UTF-8 with a byte order mark. No assessor and no email in it. The same scope and 404 as the result view; errors keep the JSON envelope.',
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({
    description: '`text/csv; charset=utf-8`, as an attachment',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['SP_SESSION_INVALID'],
    404: ['SP_NOT_FOUND'],
    409: ['ASSESSMENT_NO_FIELD_CONFIG'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:timelineId/results/:resultCode/comments.csv')
  async commentsCsv(
    @CurrentSpSession() session: SpSessionPrincipal,
    @Param() params: SpResultParams,
    @Query() query: SpProgramQuery,
    // The raw response: a file is not wrapped in the JSON envelope (the
    // interceptor leaves an undefined result alone). Anything thrown before
    // the send still goes through the exception filter's envelope.
    @Res() response: Response,
  ): Promise<void> {
    const view = await this.view.result(
      session,
      params.timelineId,
      params.resultCode,
      query.programId,
    );
    response
      .status(200)
      .set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${csvFileName(view.header.resultCode)}"`,
        'Cache-Control': 'no-store',
      })
      .send(buildCommentsCsv(view));
  }

  @ApiOperation({
    summary: "Download all the program's QA comments of a timeline as .xlsx",
    description:
      'One sheet "Comments": one row per QA comment of the listed results over every round (round 1 and round 2; an assessors comment only once visible to the program; a result with none is one row with the comment columns empty), with its round, the ROLE that wrote it (Assessor, Lead assessor, TPB, PPU or QA Admin), its latest response and clarification answer, and the Lead assessor and TPB decisions with their text. Takes the same filters as the results list (`status`, `resultTypeKey`, `center`); an admin session must pass `programId`. Privacy: never a person\'s name, nickname or email of a reviewer. Same scope and 404 as the list; errors keep the JSON envelope, and a failure after the file started cuts the connection so a broken file never opens as whole.',
  })
  @ApiProduces(XLSX_MIME)
  @ApiOkResponse({
    description: 'The .xlsx file, as an attachment',
    content: { [XLSX_MIME]: { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiErrorResponses({
    400: ['VALIDATION_FAILED'],
    401: ['SP_SESSION_INVALID'],
    404: ['SP_NOT_FOUND'],
    503: ['SERVICE_UNAVAILABLE'],
  })
  @Get('timelines/:timelineId/comments.xlsx')
  async commentsXlsx(
    @CurrentSpSession() session: SpSessionPrincipal,
    @Param() params: SpTimelineParams,
    @Query() query: SpResultsQuery,
    @Res() response: Response,
  ): Promise<void> {
    // Everything that can fail as JSON fails here, before the first byte.
    const prepared = await this.exports.prepare(
      session,
      params.timelineId,
      query.programId,
      {
        statuses: query.status ?? [],
        resultTypeKeys: query.resultTypeKey ?? [],
        centers: query.center ?? [],
      },
    );
    response.status(200).set({
      'Content-Type': XLSX_MIME,
      'Content-Disposition': `attachment; filename="${prepared.fileName}"`,
      'Cache-Control': 'no-store',
    });
    try {
      await writeXlsx(response, 'Comments', SP_EXPORT_HEADER, prepared.rows);
    } catch (error) {
      // Headers are gone: cut the connection, never leave a short file that looks whole.
      this.logger.warn(
        JSON.stringify({
          event: 'sp_comments_export_failed',
          timelineId: params.timelineId,
          programId: query.programId ?? null,
          error: error instanceof Error ? error.name : 'unknown',
        }),
      );
      response.destroy();
    }
  }
}
