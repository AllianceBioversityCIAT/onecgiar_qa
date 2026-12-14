import {
  type ArgumentsHost,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm';
import { UserNotRegisteredError } from '../auth/auth.errors.js';
import {
  EarlyCellsNotReadyError,
  EarlyNoLeadStepError,
  EarlyStepNotProgramsError,
  LoadRoundOneOpenError,
} from '../ingestion/loads.errors.js';
import { ERROR_CATALOG } from './error-codes.js';
import {
  HttpExceptionFilter,
  errorFacts,
  toErrorBody,
} from './http-exception.filter.js';

// Values an error may carry in its texts, which no log line may repeat.
const USERNAME = 'cog-username-SECRET';
const EMAIL = 'leak-marker@cgiar.org';
const SUB = 'sub-leak-marker';
const MARKERS = [USERNAME, EMAIL, SUB];

/** A failed UPDATE as drizzle-orm 0.45 raises it, over a mysql2 lock-wait error. */
function dbFailure(): DrizzleQueryError {
  const driver = Object.assign(new Error(`Lock wait timeout (${EMAIL})`), {
    code: 'ER_LOCK_WAIT_TIMEOUT',
    errno: 1205,
    sqlState: 'HY000',
    sqlMessage: `Lock wait timeout exceeded for ${USERNAME}`,
    sql: `update users set cognito_username = '${USERNAME}'`,
  });
  return new DrizzleQueryError(
    'update `users` set `cognito_username` = ?, `email` = ? where `cognito_sub` = ?',
    [USERNAME, EMAIL, SUB],
    driver,
  );
}

const LOG_LEVELS = [
  'log',
  'warn',
  'error',
  'debug',
  'verbose',
  'fatal',
] as const;

function run(exception: unknown) {
  const spies = LOG_LEVELS.map((level) =>
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
  );
  const response = {
    setHeader: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
  const request = {
    method: 'POST',
    path: '/api/v1/auth/login',
    headers: {},
    requestId: 'req-1',
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  new HttpExceptionFilter().catch(exception, host);

  const calls = spies.flatMap((spy) => spy.mock.calls);
  return {
    response,
    calls,
    /** Every argument of every log call, as one text. */
    everything: calls.flat().map(String).join('\n'),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HttpExceptionFilter: what a 5xx log line may say (FR-9, NFR-7)', () => {
  it('logs a DrizzleQueryError by its class and driver codes, never its query, params or driver text', () => {
    const failure = dbFailure();
    // The premise: the message, and so the stack, carry the params.
    for (const marker of MARKERS) expect(failure.stack).toContain(marker);

    const { response, calls, everything } = run(failure);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        status: 500,
        code: 'INTERNAL_ERROR',
        message:
          'Something went wrong on our side. Try again; if it keeps happening, contact support and share the reference code.',
      },
      meta: { requestId: 'req-1', timestamp: expect.any(String) },
    });
    // One line, one argument: no stack passed beside it.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(1);
    expect(JSON.parse(calls[0][0] as string)).toEqual({
      event: 'unhandled_error',
      requestId: 'req-1',
      method: 'POST',
      path: '/api/v1/auth/login',
      status: 500,
      responseCode: 'INTERNAL_ERROR',
      error: 'DrizzleQueryError',
      cause: 'Error',
      code: 'ER_LOCK_WAIT_TIMEOUT',
      errno: 1205,
      sqlState: 'HY000',
    });
    for (const text of [...MARKERS, 'Failed query', 'params', 'Lock wait']) {
      expect(everything).not.toContain(text);
    }
  });

  it('logs a plain Error by its class only, whatever its message says', () => {
    const { calls, everything } = run(
      new Error(`boom for ${USERNAME} <${EMAIL}> (${SUB})`),
    );
    expect(JSON.parse(calls[0][0] as string)).toMatchObject({
      status: 500,
      error: 'Error',
    });
    expect(JSON.parse(calls[0][0] as string)).not.toHaveProperty('code');
    for (const text of [...MARKERS, 'boom']) {
      expect(everything).not.toContain(text);
    }
  });

  it('logs a 5xx HttpException by its class and status, not its message', () => {
    const { response, calls, everything } = run(
      new ServiceUnavailableException(`upstream down for ${USERNAME}`),
    );
    expect(response.status).toHaveBeenCalledWith(503);
    expect(JSON.parse(calls[0][0] as string)).toMatchObject({
      status: 503,
      error: 'ServiceUnavailableException',
    });
    expect(everything).not.toContain(USERNAME);
  });

  it('logs nothing for a 4xx', () => {
    const { response, calls } = run(new NotFoundException(`no ${USERNAME}`));
    expect(response.status).toHaveBeenCalledWith(404);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['a string', `failed for ${USERNAME}`, 'string'],
    ['a plain object', { message: USERNAME, stack: USERNAME }, 'Object'],
    ['null', null, 'null'],
  ])(
    'logs %s thrown as a non-Error by its type only',
    (_kind, thrown, kind) => {
      const { calls, everything } = run(thrown);
      expect(JSON.parse(calls[0][0] as string)).toMatchObject({
        status: 500,
        error: kind,
      });
      expect(everything).not.toContain(USERNAME);
    },
  );
});

describe('errorFacts', () => {
  it('finds the driver fields down the cause chain, and keeps the first well-formed ones', () => {
    const driver = Object.assign(new Error('x'), {
      code: 'PROTOCOL_CONNECTION_LOST',
      errno: -54,
    });
    const wrapped = new InternalServerErrorException('outer', {
      cause: Object.assign(new TypeError('middle'), {
        code: 'not a code',
        cause: driver,
      }),
    });
    expect(errorFacts(wrapped)).toEqual({
      error: 'InternalServerErrorException',
      cause: 'TypeError',
      code: 'PROTOCOL_CONNECTION_LOST',
      errno: -54,
    });
  });

  it.each([
    ['a code with data in it', { code: `ER_${USERNAME}` }],
    ['a lowercase code', { code: 'er_lock' }],
    ['a non-integer errno', { errno: '1205' }],
    ['a sqlState of the wrong shape', { sqlState: `${USERNAME}` }],
  ])('drops %s', (_name, fields) => {
    const facts = errorFacts(Object.assign(new Error('x'), fields));
    expect(facts).toEqual({ error: 'Error' });
  });

  it('does not use `name`, which is free text', () => {
    const error = Object.assign(new Error('x'), { name: 'cogUsernameSECRET' });
    expect(errorFacts(error)).toEqual({ error: 'Error' });
  });

  it('answers UnknownError instead of throwing when a getter throws', () => {
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'cause', {
      get() {
        throw new Error(USERNAME);
      },
    });
    expect(errorFacts(hostile)).toEqual({ error: 'UnknownError' });
  });
});

describe('toErrorBody: only catalog text reaches the client', () => {
  it('answers a domain error with its code and the catalog message', () => {
    expect(toErrorBody(new UserNotRegisteredError())).toEqual({
      status: 403,
      code: 'AUTH_USER_NOT_REGISTERED',
      message:
        'Your account is not registered in QA. Ask an administrator for access.',
    });
  });

  it('ignores the message a domain body carries: the catalog wins', () => {
    const forged = new ForbiddenException({
      code: 'AUTH_USER_INACTIVE',
      message: `internal detail ${SUB}`,
    });
    expect(toErrorBody(forged)).toEqual({
      status: 403,
      code: 'AUTH_USER_INACTIVE',
      message: 'Your account is deactivated. Contact an administrator.',
    });
  });

  it.each([
    [
      new NotFoundException('Cannot GET /api/v1/secret-admin'),
      404,
      'NOT_FOUND',
    ],
    [new BadRequestException(`duplicate entry ${EMAIL}`), 400, 'BAD_REQUEST'],
    [
      new ConflictException({ code: 'NOT_A_CODE', message: 'x' }),
      409,
      'CONFLICT',
    ],
    [new ForbiddenException(), 403, 'FORBIDDEN'],
  ])(
    'maps %s to the generic code of its status, without its text',
    (exception, status, code) => {
      const body = toErrorBody(exception);
      expect(body).toEqual({
        status,
        code,
        message: expect.any(String),
      });
      expect(JSON.stringify(body)).not.toMatch(
        /Cannot GET|duplicate|NOT_A_CODE/,
      );
      expect(JSON.stringify(body)).not.toContain(EMAIL);
    },
  );

  it('keeps fields only for VALIDATION_FAILED', () => {
    const fields = [
      { field: 'email', code: 'REQUIRED', message: 'This field is required.' },
    ];
    expect(
      toErrorBody(
        new BadRequestException({ code: 'VALIDATION_FAILED', fields }),
      ),
    ).toMatchObject({ code: 'VALIDATION_FAILED', fields });
    expect(
      toErrorBody(new BadRequestException({ code: 'BAD_REQUEST', fields })),
    ).not.toHaveProperty('fields');
  });

  it('forwards the field keys of ASSESSMENT_CORE_UNCOMMENTED in the response body (design 6, FR-15)', () => {
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_CORE_UNCOMMENTED',
          fields: ['general.title', 'toc.outcomes'],
        }),
      ),
    ).toEqual({
      status: 409,
      code: 'ASSESSMENT_CORE_UNCOMMENTED',
      message:
        'Some core fields are not validated and have no comment. Validate them or comment on them before finishing.',
      fields: ['general.title', 'toc.outcomes'],
    });
  });

  it('forwards the field keys of ASSESSMENT_CORE_UNDECIDED in the response body (round-2 design 6)', () => {
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_CORE_UNDECIDED',
          fields: ['general.title', 'toc.outcomes'],
        }),
      ),
    ).toEqual({
      status: 409,
      code: 'ASSESSMENT_CORE_UNDECIDED',
      message:
        'Some core fields are neither validated nor escalated. Validate them or escalate them before finishing.',
      fields: ['general.title', 'toc.outcomes'],
    });
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_CORE_UNDECIDED',
          fields: [{ field: 'x', message: EMAIL }, 7],
        }),
      ),
    ).not.toHaveProperty('fields');
  });

  it('forwards the field keys of ASSESSMENT_CORE_COMMENT_UNDECIDED, strings only (HITL O-1)', () => {
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_CORE_COMMENT_UNDECIDED',
          fields: ['general.title'],
        }),
      ),
    ).toMatchObject({
      status: 409,
      code: 'ASSESSMENT_CORE_COMMENT_UNDECIDED',
      fields: ['general.title'],
    });
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_CORE_COMMENT_UNDECIDED',
          fields: [{ field: 'x', message: EMAIL }, 7],
        }),
      ),
    ).not.toHaveProperty('fields');
  });

  it('forwards the field keys of ASSESSMENT_FIELD_ESCALATED, strings only', () => {
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_FIELD_ESCALATED',
          fields: ['general.title', 'toc.outcomes'],
        }),
      ),
    ).toMatchObject({
      status: 409,
      code: 'ASSESSMENT_FIELD_ESCALATED',
      fields: ['general.title', 'toc.outcomes'],
    });
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_FIELD_ESCALATED',
          fields: [{ field: 'x', message: EMAIL }, 7],
        }),
      ),
    ).not.toHaveProperty('fields');
  });

  it('forwards the field keys of ASSESSMENT_FIELDS_UNREVIEWED, strings only (round-one-shared-assessment FR-10)', () => {
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_FIELDS_UNREVIEWED',
          fields: ['general.title', 'toc.outcomes'],
        }),
      ),
    ).toMatchObject({
      status: 409,
      code: 'ASSESSMENT_FIELDS_UNREVIEWED',
      fields: ['general.title', 'toc.outcomes'],
    });
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_FIELDS_UNREVIEWED',
          fields: [{ field: 'x', message: EMAIL }, 7],
        }),
      ),
    ).not.toHaveProperty('fields');
  });

  it('forwards only strings for ASSESSMENT_CORE_UNCOMMENTED, and never fields for another 409', () => {
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_CORE_UNCOMMENTED',
          fields: [{ field: 'x', message: EMAIL }, 7],
        }),
      ),
    ).not.toHaveProperty('fields');
    expect(
      toErrorBody(
        new ConflictException({
          code: 'ASSESSMENT_FINISHED',
          fields: ['general.title'],
        }),
      ),
    ).not.toHaveProperty('fields');
  });

  it.each([
    ['entity.parse.failed', 400, 'MALFORMED_JSON'],
    ['entity.too.large', 413, 'PAYLOAD_TOO_LARGE'],
  ])('maps a body-parser %s error to %i %s', (type, status, code) => {
    const parserError = Object.assign(
      new SyntaxError(`Unexpected token in ${EMAIL}`),
      {
        type,
        status,
      },
    );
    expect(toErrorBody(parserError)).toMatchObject({ status, code });
  });

  it('adds retryAfter to a 429 from the throttler header', () => {
    const headers: Record<string, string> = { 'retry-after-default': '42' };
    const response = {
      getHeaderNames: () => Object.keys(headers),
      getHeader: (name: string) => headers[name],
    };
    expect(
      toErrorBody(
        new HttpException('ThrottlerException: Too Many Requests', 429),
        response as never,
      ),
    ).toEqual({
      status: 429,
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many attempts. Wait a moment and try again.',
      retryAfter: 42,
    });
  });
});

// @akili-spec changes/round-one-shared-assessment (FR-11, design 6, T-8)
describe('LOAD_ROUND_ONE_OPEN (round-one-shared-assessment FR-11)', () => {
  it('is a 409 with its catalog text and the count the filter forwards', () => {
    const error = new LoadRoundOneOpenError(2);

    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toEqual({
      code: 'LOAD_ROUND_ONE_OPEN',
      message: ERROR_CATALOG.LOAD_ROUND_ONE_OPEN.message,
      count: 2,
    });
    expect(ERROR_CATALOG.LOAD_ROUND_ONE_OPEN.status).toBe(409);
    expect(toErrorBody(error)).toEqual({
      status: 409,
      code: 'LOAD_ROUND_ONE_OPEN',
      message: ERROR_CATALOG.LOAD_ROUND_ONE_OPEN.message,
      count: 2,
    });
  });

  it('forwards a count for this code only, and only as a number', () => {
    expect(
      toErrorBody(
        new ConflictException({ code: 'LOAD_ROUND_ONE_OPEN', count: '2' }),
      ),
    ).not.toHaveProperty('count');
    expect(
      toErrorBody(
        new ConflictException({ code: 'LOADS_ALREADY_RUNNING', count: 2 }),
      ),
    ).not.toHaveProperty('count');
  });
});

// @akili-spec changes/move-ahead-early (MAE-R-2, T-3)
describe('EARLY_* codes (move-ahead-early MAE-R-2)', () => {
  const cells = [
    { programId: 3, resultTypeKey: 'policy_change' },
    { programId: 2, resultTypeKey: 'innovation_development' },
  ];

  it('EARLY_CELLS_NOT_READY is a 409 with its catalog text and the cells the filter forwards as error.cells', () => {
    const error = new EarlyCellsNotReadyError(cells);

    expect(error.getStatus()).toBe(409);
    expect(ERROR_CATALOG.EARLY_CELLS_NOT_READY.status).toBe(409);
    expect(error.getResponse()).toEqual({
      code: 'EARLY_CELLS_NOT_READY',
      message: ERROR_CATALOG.EARLY_CELLS_NOT_READY.message,
      cells,
    });
    expect(toErrorBody(error)).toEqual({
      status: 409,
      code: 'EARLY_CELLS_NOT_READY',
      message: ERROR_CATALOG.EARLY_CELLS_NOT_READY.message,
      cells,
    });
  });

  it('forwards cells for this code only, and only as a list', () => {
    expect(
      toErrorBody(
        new ConflictException({ code: 'EARLY_CELLS_NOT_READY', cells: 'x' }),
      ),
    ).not.toHaveProperty('cells');
    expect(
      toErrorBody(
        new ConflictException({ code: 'LOADS_ALREADY_RUNNING', cells }),
      ),
    ).not.toHaveProperty('cells');
    expect(
      toErrorBody(new ConflictException({ code: 'LOAD_ROUND_ONE_OPEN', cells })),
    ).not.toHaveProperty('cells');
  });

  it('the other two codes are plain 409s with their catalog text and no extra key', () => {
    expect(toErrorBody(new EarlyStepNotProgramsError())).toEqual({
      status: 409,
      code: 'EARLY_STEP_NOT_PROGRAMS',
      message: ERROR_CATALOG.EARLY_STEP_NOT_PROGRAMS.message,
    });
    expect(toErrorBody(new EarlyNoLeadStepError())).toEqual({
      status: 409,
      code: 'EARLY_NO_LEAD_STEP',
      message: ERROR_CATALOG.EARLY_NO_LEAD_STEP.message,
    });
  });
});
