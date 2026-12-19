import { applyDecorators, type Type } from '@nestjs/common';
import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  ERROR_CATALOG,
  ERROR_CODES,
  type ErrorCode,
  FIELD_ERRORS,
  type FieldErrorCode,
} from './error-codes.js';

/*
 * The response standard of every endpoint.
 *
 *   success: { success: true,  data,  meta }
 *   error:   { success: false, error, meta }
 *
 * `meta.requestId` is also sent as the `x-request-id` header; quote it to
 * support. A 204 has no body. Success bodies are wrapped by
 * `ResponseEnvelopeInterceptor`, errors built by `HttpExceptionFilter`.
 */

export interface ApiPageMeta {
  /** Opaque; pass it back as `cursor` for the next page. `null` on the last page. */
  nextCursor: string | null;
}

export interface ApiMeta {
  requestId: string;
  /** ISO 8601, when the response was produced. */
  timestamp: string;
  /** Only on a paginated list. */
  page?: ApiPageMeta;
}

/**
 * What a list handler returns: the items become `data`, the cursor becomes
 * `meta.page.nextCursor` (TRD section 6, cursor pagination).
 */
export class Paged<T> {
  constructor(
    readonly items: readonly T[],
    readonly nextCursor: string | null,
  ) {}
}

export interface ApiFieldError {
  /** The request field, dotted for nested ones (`address.city`). */
  field: string;
  code: FieldErrorCode;
  message: string;
}

export interface ApiErrorBody {
  status: number;
  code: ErrorCode;
  message: string;
  /**
   * For `VALIDATION_FAILED`: the fields at fault. For
   * `ASSESSMENT_CORE_UNCOMMENTED`, `ASSESSMENT_CORE_UNDECIDED` and `ASSESSMENT_CORE_COMMENT_UNDECIDED`: the keys of the core fields to comment on or decide.
   * For `ASSESSMENT_FIELDS_UNREVIEWED`: the keys of the Assessed fields still grey with no live comment, core or not (a round-1 sign-off names the ones the review page draws).
   * For `ASSESSMENT_FIELD_ESCALATED`: the keys of the escalated fields the request named, sorted.
   */
  fields?: ApiFieldError[] | string[];
  /** Only for `LOAD_ROUND_ONE_OPEN`: how many round-1 results the step-1 close has not reached yet. */
  count?: number;
  /** Only for `EARLY_CELLS_NOT_READY`: each chosen cell that cannot move, as the request named it. */
  cells?: Array<{ programId: number; resultTypeKey: string }>;
  /** Only for 429: seconds to wait before retrying. */
  retryAfter?: number;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiFailure {
  success: false;
  error: ApiErrorBody;
  meta: ApiMeta;
}

export const metaFor = (requestId: string): ApiMeta => ({
  requestId,
  timestamp: new Date().toISOString(),
});

// --- OpenAPI models ----------------------------------------------------------

export class ApiMetaModel implements ApiMeta {
  @ApiProperty({
    type: String,
    description:
      'Request id; also in the `x-request-id` header. Quote it to support',
    example: '3f2c1d1e-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
  })
  requestId!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-10-15T14:16:19.000Z',
  })
  timestamp!: string;
}

export class ApiPageMetaModel implements ApiPageMeta {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Opaque; pass it back as `cursor` for the next page. null on the last page',
    example: 'eyJuIjoiQWRhIiwiaSI6MX0',
  })
  nextCursor!: string | null;
}

export class ApiFieldErrorModel implements ApiFieldError {
  @ApiProperty({ type: String, example: 'email' })
  field!: string;

  @ApiProperty({
    type: String,
    enum: Object.keys(FIELD_ERRORS),
    example: 'INVALID_EMAIL',
  })
  code!: FieldErrorCode;

  @ApiProperty({ type: String, example: 'Enter a valid email address.' })
  message!: string;
}

@ApiExtraModels(ApiFieldErrorModel)
export class ApiErrorBodyModel implements ApiErrorBody {
  @ApiProperty({ type: Number, example: 403 })
  status!: number;

  @ApiProperty({
    type: String,
    enum: ERROR_CODES,
    description: 'Stable code: branch on it',
    example: 'AUTH_USER_NOT_REGISTERED',
  })
  code!: ErrorCode;

  @ApiProperty({
    type: String,
    description: 'Safe to show to the user as is',
    example: ERROR_CATALOG.AUTH_USER_NOT_REGISTERED.message,
  })
  message!: string;

  @ApiPropertyOptional({
    description:
      'For VALIDATION_FAILED: the per-field problems. For ASSESSMENT_CORE_UNCOMMENTED, ASSESSMENT_CORE_UNDECIDED and ASSESSMENT_CORE_COMMENT_UNDECIDED: the keys of the core fields to validate, comment on or decide. For ASSESSMENT_FIELDS_UNREVIEWED: the keys of the Assessed fields still grey with no live comment, core or not (a round-1 sign-off names the ones the review page draws). For ASSESSMENT_FIELD_ESCALATED: the keys of the escalated fields the request named, sorted',
    oneOf: [
      { type: 'array', items: { $ref: getSchemaPath(ApiFieldErrorModel) } },
      { type: 'array', items: { type: 'string' } },
    ],
  })
  fields?: ApiFieldError[] | string[];

  @ApiPropertyOptional({
    type: Number,
    description:
      'Only for LOAD_ROUND_ONE_OPEN: how many round-1 results the step-1 close has not reached yet',
    example: 2,
  })
  count?: number;

  @ApiPropertyOptional({
    description:
      'Only for EARLY_CELLS_NOT_READY: each chosen cell that cannot move (waiting result, no candidate, or outside the timeline scope)',
    example: [{ programId: 1234, resultTypeKey: 'innovation_development' }],
    type: 'array',
    items: {
      type: 'object',
      properties: {
        programId: { type: 'number' },
        resultTypeKey: { type: 'string' },
      },
    },
  })
  cells?: Array<{ programId: number; resultTypeKey: string }>;

  @ApiPropertyOptional({
    type: Number,
    description: 'Seconds to wait, only for 429',
    example: 60,
  })
  retryAfter?: number;
}

export class ApiErrorResponseModel implements ApiFailure {
  @ApiProperty({ type: Boolean, enum: [false] })
  success!: false;

  @ApiProperty({ type: ApiErrorBodyModel })
  error!: ApiErrorBody;

  @ApiProperty({ type: ApiMetaModel })
  meta!: ApiMeta;
}

export class ApiPagedMetaModel extends ApiMetaModel {
  @ApiProperty({ type: ApiPageMetaModel })
  page!: ApiPageMeta;
}

type DataSchema = Type<unknown> | Record<string, unknown>;

const dataSchemaOf = (data: DataSchema) =>
  typeof data === 'function' ? { $ref: getSchemaPath(data) } : data;

/**
 * Documents a 2xx answer wrapped in `{ success: true, data, meta }`. `data` is
 * a model class or an inline schema (e.g. a `oneOf`). `status` is 200 unless
 * the route answers 201; `paged` adds `meta.page` for a cursor-paginated list;
 * `headers` documents response headers of the answer.
 */
export const ApiOkEnvelope = (
  data: DataSchema,
  options: {
    description?: string;
    extraModels?: Type<unknown>[];
    status?: 200 | 201 | 202;
    paged?: boolean;
    /** Response headers of the answer (e.g. `Idempotency-Replayed`). */
    headers?: Record<string, { description: string; schema: object }>;
  } = {},
) =>
  applyDecorators(
    ApiExtraModels(
      ApiMetaModel,
      ApiPagedMetaModel,
      ...(typeof data === 'function' ? [data] : []),
      ...(options.extraModels ?? []),
    ),
    ApiResponse({
      status: options.status ?? 200,
      description: options.description,
      headers: options.headers,
      schema: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', enum: [true] },
          data: dataSchemaOf(data),
          meta: {
            $ref: getSchemaPath(
              options.paged ? ApiPagedMetaModel : ApiMetaModel,
            ),
          },
        },
      },
    }),
  );

/**
 * Documents the error answers of a route, by status, with the codes the route
 * can return: `@ApiErrorResponses({ 401: ['AUTH_INVALID_CREDENTIALS'] })`. The
 * description lists each code with its message, so the front knows exactly
 * what to expect.
 */
export const ApiErrorResponses = (byStatus: Record<number, ErrorCode[]>) =>
  applyDecorators(
    ...Object.entries(byStatus).map(([status, codes]) =>
      ApiResponse({
        status: Number(status),
        description: codes
          .map((code) => `\`${code}\` — ${ERROR_CATALOG[code].message}`)
          .join('<br>'),
        type: ApiErrorResponseModel,
      }),
    ),
  );
