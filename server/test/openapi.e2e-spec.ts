import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { withoutTitleBackfill } from './support/without-title-backfill.js';
import { JWKS_CACHE } from '../src/auth/token-verifier.service.js';
import { configureApp } from '../src/common/configure-app.js';
import { ERROR_CATALOG } from '../src/common/error-codes.js';
import { buildOpenApiDocument, setupOpenApi } from '../src/common/openapi.js';
import { localJwksCache, newKeyPair } from './support/jwt-test-keys.js';

// The OpenAPI document must describe exactly what the router serves, with the
// right security on each operation, so the docs can be trusted and Swagger UI
// can drive every route. Expected values are written out, not imported.

/** FR-10's public routes: no access token. */
const PUBLIC_ROUTES = [
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/complete-new-password',
  'POST /api/v1/auth/forgot-password',
  'POST /api/v1/auth/reset-password',
  'GET /api/v1/auth/provider-url',
  'POST /api/v1/auth/callback',
  'POST /api/v1/auth/session/refresh',
  'POST /api/v1/auth/session/logout',
  'GET /api/v1/health',
  // P2-3911: Reporting's machine call (sp-access-key) and the code exchange.
  'POST /api/v1/sp-access/codes',
  'POST /api/v1/sp-access/session',
];
/** P2-3911: the Science Program routes carry the sp-session scheme, never access-token. */
const isSpRoute = (key: string) => key.split(' ')[1].startsWith('/api/v1/sp/');
/** P2-3911: the one route that answers a file (text/csv) instead of the JSON envelope. */
const CSV_ROUTES = [
  'GET /api/v1/sp/timelines/:timelineId/results/:resultCode/comments.csv',
];
/** F-061 and SVF-R-7: the Admin's and the SP comments exports answer an .xlsx file instead of the JSON envelope. */
const XLSX_ROUTES = [
  'GET /api/v1/timelines/:timelineId/comments.xlsx',
  'GET /api/v1/sp/timelines/:timelineId/comments.xlsx',
];
const SESSION_ROUTES = [
  'POST /api/v1/auth/session/refresh',
  'POST /api/v1/auth/session/logout',
];

type Operation = {
  summary?: string;
  security?: Array<Record<string, string[]>>;
  responses: Record<string, unknown>;
};

async function buildApp(withDocs: boolean): Promise<NestExpressApplication> {
  const moduleRef = await withoutTitleBackfill(
    Test.createTestingModule({ imports: [AppModule] }),
  )
    .overrideProvider(JWKS_CACHE)
    .useValue(localJwksCache(newKeyPair('openapi-e2e-kid')))
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  if (withDocs) setupOpenApi(app);
  await app.init();
  return app;
}

/** `METHOD /path` for every controller route the Express router serves. */
function servedRoutes(app: NestExpressApplication): string[] {
  const { router } = app.getHttpAdapter().getInstance() as {
    router: {
      stack: Array<{ route?: { path: string; methods: Record<string, true> } }>;
    };
  };
  return router.stack
    .flatMap(({ route }) =>
      route === undefined
        ? []
        : Object.keys(route.methods).map(
            (method) => `${method.toUpperCase()} ${route.path}`,
          ),
    )
    .filter((key) => !key.includes('/api/v1/docs'))
    .sort();
}

/** `METHOD /path` for every operation of the document (`{id}` → `:id`). */
function documentedRoutes(doc: OpenAPIObject): string[] {
  return Object.entries(doc.paths)
    .flatMap(([path, item]) =>
      Object.keys(item)
        .filter((key) =>
          ['get', 'post', 'put', 'patch', 'delete'].includes(key),
        )
        .map(
          (method) =>
            `${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`,
        ),
    )
    .sort();
}

function operationOf(doc: OpenAPIObject, key: string): Operation {
  const [method, path] = key.split(' ');
  // `documentedRoutes` writes `{id}` as `:id` to match the router; the document keeps `{id}`.
  const item = doc.paths[path.replace(/:(\w+)/g, '{$1}')] as Record<
    string,
    Operation
  >;
  return item[method.toLowerCase()];
}

describe('OpenAPI document (e2e)', () => {
  let app: NestExpressApplication;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    app = await buildApp(false);
    doc = buildOpenApiDocument(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('documents exactly the routes the router serves', () => {
    const served = servedRoutes(app);
    expect(served.length).toBeGreaterThanOrEqual(8);
    expect(documentedRoutes(doc)).toEqual(served);
  });

  it('marks every non-public route with the access-token scheme, and no public one', () => {
    for (const key of documentedRoutes(doc)) {
      const schemes = (operationOf(doc, key).security ?? []).flatMap(
        Object.keys,
      );
      if (PUBLIC_ROUTES.includes(key)) {
        expect(schemes, key).not.toContain('access-token');
      } else if (isSpRoute(key)) {
        expect(schemes, key).toEqual(['sp-session']);
      } else {
        expect(schemes, key).toContain('access-token');
      }
    }
  });

  it('marks the session routes with the session cookie', () => {
    for (const key of SESSION_ROUTES) {
      const schemes = (operationOf(doc, key).security ?? []).flatMap(
        Object.keys,
      );
      expect(schemes, key).toContain('session-cookie');
    }
  });

  it('gives every operation a summary, a success response and documented errors', () => {
    for (const key of documentedRoutes(doc)) {
      const operation = operationOf(doc, key);
      const codes = Object.keys(operation.responses);
      expect(operation.summary, `${key}: summary`).toBeTruthy();
      expect(
        codes.some((code) => code.startsWith('2')),
        `${key}: 2xx`,
      ).toBe(true);
      if (!key.endsWith('/health')) {
        expect(
          codes.some((code) => code.startsWith('4')),
          `${key}: 4xx`,
        ).toBe(true);
      }
      if (!PUBLIC_ROUTES.includes(key)) {
        expect(codes, `${key}: 401`).toContain('401');
      }
    }
  });

  // @akili-spec changes/lead-round-two-counts (RTL-R-4)
  it('describes counters.roundTwoLead: three required numbers and the RTL-R-2 note', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    const counters = schemas.WorklistCountersModel;
    expect(counters.required).toContain('roundTwoLead');
    const block = schemas.WorklistRoundTwoLeadModel;
    expect(counters.properties.roundTwoLead.description).toMatch(
      /released_qaed/,
    );
    expect(block.required.sort()).toEqual([
      'escalated',
      'notYetAssessed',
      'validated',
    ]);
    for (const key of ['validated', 'escalated', 'notYetAssessed']) {
      expect(block.properties[key], key).toMatchObject({ type: 'number' });
      expect(block.properties[key].description, key).toBeTruthy();
    }
  });

  // @akili-spec changes/lead-round-two-worklist-counts (LWC-R-9)
  it('describes the Lead comment counts: row block leadPending and counters.leadComments, every number required and described', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    const row = schemas.WorklistRowModel;
    expect(row.required).toContain('leadPending');
    expect(row.properties.leadPending.description).toMatch(/round-1 row/);
    const pending = schemas.WorklistLeadPendingModel;
    expect(pending.required.sort()).toEqual([
      'acceptedChanged',
      'acceptedUnchanged',
      'disagreed',
    ]);
    for (const key of ['disagreed', 'acceptedUnchanged', 'acceptedChanged']) {
      expect(pending.properties[key], key).toMatchObject({ type: 'number' });
      expect(pending.properties[key].description, key).toBeTruthy();
    }
    const counters = schemas.WorklistCountersModel;
    expect(counters.required).toContain('leadComments');
    expect(counters.properties.leadComments.description).toMatch(/filters/);
    const block = schemas.WorklistLeadCommentsModel;
    expect(block.required.sort()).toEqual([
      'acceptedUnchangedPending',
      'decided',
      'disagreedPending',
      'total',
    ]);
    for (const key of [
      'disagreedPending',
      'acceptedUnchangedPending',
      'decided',
      'total',
    ]) {
      expect(block.properties[key], key).toMatchObject({ type: 'number' });
      expect(block.properties[key].description, key).toBeTruthy();
    }
    expect(block.properties.total.description).toMatch(
      /disagreedPending \+ acceptedUnchangedPending \+ decided/,
    );
  });

  // @akili-spec changes/worklist-timeline-steps (FR-3)
  it('describes the timeline steps: a required steps array of six-field items', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    const timeline = schemas.WorklistTimelineModel;
    expect(timeline.required).toContain('steps');
    expect(timeline.properties.steps.type).toBe('array');
    expect(timeline.properties.steps.items.$ref).toMatch(
      /WorklistTimelineStepModel$/,
    );
    const step = schemas.WorklistTimelineStepModel;
    expect(Object.keys(step.properties).sort()).toEqual([
      'audience',
      'closesAt',
      'name',
      'opensAt',
      'position',
      'status',
    ]);
    expect(step.required.sort()).toEqual(Object.keys(step.properties).sort());
    expect(step.properties.status.enum).toEqual([
      'closed',
      'in_progress',
      'upcoming',
    ]);
    expect(step.properties.audience.enum).toEqual([
      'assessors',
      'programs',
      'lead_assessors',
      'tpb',
      'ppu',
    ]);
  });

  it('declares both security schemes', () => {
    expect(doc.components?.securitySchemes).toMatchObject({
      'access-token': { type: 'http', scheme: 'bearer' },
      'session-cookie': { type: 'apiKey', in: 'cookie', name: 'qa_rt' },
    });
  });

  it('declares the SP schemes (P2-3911): the SP session bearer and the x-api-key of the code route', () => {
    expect(doc.components?.securitySchemes).toMatchObject({
      'sp-session': { type: 'http', scheme: 'bearer' },
      'sp-access-key': { type: 'apiKey', in: 'header', name: 'x-api-key' },
    });
    const schemesOf = (key: string) =>
      (operationOf(doc, key).security ?? []).flatMap(Object.keys);
    expect(schemesOf('POST /api/v1/sp-access/codes')).toEqual([
      'sp-access-key',
    ]);
    expect(schemesOf('POST /api/v1/sp-access/session')).toEqual([]);
    expect(documentedRoutes(doc).filter(isSpRoute).length).toBeGreaterThan(0);
  });

  it('describes the result origin on the worklist row and query (changes/result-origin-new-updated, ROU-R-5)', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    const flag = schemas.WorklistRowModel.properties.isReplicated;
    expect(flag).toMatchObject({ type: 'boolean', nullable: true });
    expect(flag.description).toContain('Not the `updated` flag');
    expect(schemas.WorklistRowModel.required).toContain('isReplicated');
    const list = (doc.paths['/api/v1/timelines/{timelineId}/worklist'] as any)
      .get;
    const origin = list.parameters.find(
      (p: { in: string; name: string }) =>
        p.in === 'query' && p.name === 'origin',
    );
    expect(origin).toBeDefined();
    expect(origin.required).toBeFalsy();
    expect(origin.schema.type).toBe('array');
    expect(origin.schema.items.enum).toEqual(['new', 'updated']);
  });

<<<<<<< HEAD
=======
  it('describes the Lead pending filter and sort on the worklist query (changes/lead-round-two-worklist-counts, LWC-R-9)', () => {
    const list = (doc.paths['/api/v1/timelines/{timelineId}/worklist'] as any)
      .get;
    const param = (name: string) =>
      list.parameters.find(
        (p: { in: string; name: string }) =>
          p.in === 'query' && p.name === name,
      );
    const filter = param('leadPending');
    expect(filter).toBeDefined();
    expect(filter.required).toBeFalsy();
    expect(filter.schema.type).toBe('array');
    expect(filter.schema.items.enum).toEqual([
      'disagreed',
      'accepted_unchanged',
      'none',
    ]);
    expect(param('sort').schema.enum).toContain('leadPending');
  });

  it('describes the KP facts on the worklist row and the KP types in the options (changes/worklist-kp-type-melia, KPM-R-7)', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    const row = schemas.WorklistRowModel;
    expect(row.required).toContain('kp');
    const kp = row.properties.kp;
    expect(kp.$ref ?? kp.allOf?.[0]?.$ref).toMatch(/WorklistKpModel$/);
    expect(kp.nullable).toBe(true);
    const kpModel = schemas.WorklistKpModel;
    expect(Object.keys(kpModel.properties).sort()).toEqual([
      'group',
      'isMelia',
      'type',
      'typeKey',
    ]);
    expect(kpModel.properties.isMelia).toMatchObject({
      type: 'boolean',
      nullable: true,
    });
    const options = schemas.WorklistOptionsModel;
    expect(options.required).toContain('kpTypes');
    expect(options.properties.kpTypes.type).toBe('array');
    expect(options.properties.kpTypes.items.$ref).toMatch(
      /WorklistKpTypeOptionModel$/,
    );
    expect(
      Object.keys(schemas.WorklistKpTypeOptionModel.properties).sort(),
    ).toEqual(['key', 'label']);
  });

>>>>>>> 6eaf6458 (✨ feat(results) [SPEC:changes/lead-round-two-worklist-counts]: filter and sort the worklist by the Lead's pending decisions)
  it('describes the request bodies with their validation bounds', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    expect(schemas.LoginDto).toMatchObject({
      required: expect.arrayContaining(['email', 'password']),
      properties: {
        email: { type: 'string', format: 'email', maxLength: 255 },
        password: { type: 'string', format: 'password', minLength: 1 },
      },
    });
    expect(schemas.CallbackDto.required).toEqual(
      expect.arrayContaining(['code', 'redirectUri']),
    );
    expect(schemas.CompleteNewPasswordDto.required).toEqual(
      expect.arrayContaining(['email', 'newPassword', 'session']),
    );
  });

  it('describes the responses: session, challenge, profile and the error envelope', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    expect(schemas.SessionResponse.required).toEqual(
      expect.arrayContaining(['accessToken', 'expiresIn', 'user']),
    );
    expect(schemas.ChallengeResponse.required).toEqual(
      expect.arrayContaining(['challenge', 'session']),
    );
    expect(schemas.UserProfile.required).toEqual(
      expect.arrayContaining(['id', 'email', 'authSource', 'assignments']),
    );
    expect(schemas.ApiErrorResponseModel.required).toEqual(
      expect.arrayContaining(['success', 'error', 'meta']),
    );
    expect(schemas.ApiErrorBodyModel.required).toEqual(
      expect.arrayContaining(['status', 'code', 'message']),
    );
    expect(schemas.ApiMetaModel.required).toEqual(
      expect.arrayContaining(['requestId', 'timestamp']),
    );
    const login = operationOf(doc, 'POST /api/v1/auth/login');
    expect(JSON.stringify(login.responses['200'])).toContain(
      '#/components/schemas/ChallengeResponse',
    );
    expect(JSON.stringify(login.responses['401'])).toContain(
      '#/components/schemas/ApiErrorResponseModel',
    );
  });

  it('wraps every 2xx with a body in { success, data, meta }', () => {
    for (const key of documentedRoutes(doc)) {
      const operation = operationOf(doc, key);
      for (const [code, response] of Object.entries(operation.responses)) {
        if (!code.startsWith('2') || code === '204') continue;
        // P2-3911: the CSV export is a file, not an envelope (its errors are).
        if (CSV_ROUTES.includes(key)) {
          expect(
            (response as { content?: Record<string, unknown> }).content,
            key,
          ).toEqual({ 'text/csv': { schema: { type: 'string' } } });
          continue;
        }
        if (XLSX_ROUTES.includes(key)) {
          expect(
            (response as { content?: Record<string, unknown> }).content,
            key,
          ).toEqual({
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
              { schema: { type: 'string', format: 'binary' } },
          });
          continue;
        }
        const schema = (
          response as { content?: Record<string, { schema?: any }> }
        ).content?.['application/json']?.schema;
        expect(schema?.required, `${key} ${code}`).toEqual(
          expect.arrayContaining(['success', 'data', 'meta']),
        );
      }
    }
  });

  it('lists, for each error status, codes of the catalog whose status matches', () => {
    for (const key of documentedRoutes(doc)) {
      for (const [status, response] of Object.entries(
        operationOf(doc, key).responses,
      )) {
        if (!/^[45]/.test(status)) continue;
        const codes = [
          ...String(
            (response as { description?: string }).description,
          ).matchAll(/`([A-Z_]+)`/g),
        ].map((match) => match[1]);
        expect(codes.length, `${key} ${status}: codes listed`).toBeGreaterThan(
          0,
        );
        for (const code of codes) {
          expect(
            ERROR_CATALOG[code as keyof typeof ERROR_CATALOG]?.status,
            `${key} ${status}: ${code}`,
          ).toBe(Number(status));
        }
      }
    }
  });

  it('documents USERS_LAST_ADMIN on deactivate but never on activate (reactivation adds an admin)', () => {
    const responses = (key: string) =>
      JSON.stringify(operationOf(doc, key).responses);
    expect(responses('POST /api/v1/users/:id/deactivate')).toContain(
      'USERS_LAST_ADMIN',
    );
    expect(responses('POST /api/v1/users/:id/activate')).not.toContain(
      'USERS_LAST_ADMIN',
    );
  });

  it('field-configuration FR-1, FR-8, NFR-2: documents its five admin routes, the codes each can answer, and the bounds of its two bodies', () => {
    const codesOf = (key: string, status: string): string[] => {
      const response = operationOf(doc, key).responses[status] as
        { description?: string } | undefined;
      return [...String(response?.description).matchAll(/`([A-Z_]+)`/g)]
        .map((match) => match[1])
        .sort();
    };
    const view = [
      'GET /api/v1/cycles/:id/field-config',
      'GET /api/v1/cycles/:id/field-config/publish-preview',
    ];
    const writes = [
      'PATCH /api/v1/cycles/:id/field-config/draft',
      'DELETE /api/v1/cycles/:id/field-config/draft',
      'POST /api/v1/cycles/:id/field-config/publish',
    ];
    const documented = documentedRoutes(doc);
    for (const key of [...view, ...writes]) {
      expect(documented, key).toContain(key);
      // admin only: the guard answers 401 and 403 on every one
      expect(codesOf(key, '403'), `${key} 403`).toContain(
        'AUTH_PERMISSION_DENIED',
      );
      expect(Object.keys(operationOf(doc, key).responses), key).toContain(
        '401',
      );
      expect(codesOf(key, '404'), `${key} 404`).toEqual(['CYCLES_NOT_FOUND']);
      expect(codesOf(key, '503'), `${key} 503`).toContain(
        'SERVICE_UNAVAILABLE',
      );
      expect(codesOf(key, '409'), `${key} 409`).toContain(
        'FIELD_CONFIG_CATALOG_MISSING',
      );
    }
    // The draft edit alone takes up to 2,000 items, so its body limit is 640 KB
    // (R-5); the parser answers 413 above it.
    expect(
      codesOf('PATCH /api/v1/cycles/:id/field-config/draft', '413'),
    ).toEqual(['PAYLOAD_TOO_LARGE']);
    // Reads work in any cycle status (FR-13); the three writes refuse a closed one.
    for (const key of view) {
      expect(codesOf(key, '409'), key).not.toContain('CYCLES_CLOSED');
    }
    for (const key of writes) {
      expect(codesOf(key, '409'), key).toContain('CYCLES_CLOSED');
    }
    expect(
      codesOf('POST /api/v1/cycles/:id/field-config/publish', '409'),
    ).toEqual(
      expect.arrayContaining([
        'FIELD_CONFIG_NOTHING_TO_PUBLISH',
        'FIELD_CONFIG_REVISION_STALE',
      ]),
    );
    // The publish is the one idempotent route; the replay is declared on its 201.
    expect(
      JSON.stringify(
        operationOf(doc, 'POST /api/v1/cycles/:id/field-config/publish')
          .responses['201'],
      ),
    ).toContain('Idempotency-Replayed');

    const schemas = doc.components?.schemas as Record<string, any>;
    expect(schemas.PublishFieldConfigDto).toMatchObject({
      required: ['revision'],
      properties: { revision: { type: 'number', minimum: 0 } },
    });
    expect(schemas.UpdateFieldConfigDraftDto).toMatchObject({
      required: ['items'],
      properties: { items: { type: 'array', minItems: 1, maxItems: 2000 } },
    });
  });

  it('assessment FR-25 (T-14): documents each of its 12 routes with its success statuses and the error codes it can answer', () => {
    const codesOf = (key: string, status: string): string[] => {
      const response = operationOf(doc, key).responses[status] as
        { description?: string } | undefined;
      return [...String(response?.description).matchAll(/`([A-Z_]+)`/g)]
        .map((match) => match[1])
        .sort();
    };
    const auth = ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'];
    const assessment =
      '/api/v1/timelines/:timelineId/results/:resultCode/assessment';
    const routes: Array<{
      key: string;
      ok: string[];
      errors: Record<string, string[]>;
    }> = [
      {
        key: 'GET /api/v1/worklist/timelines',
        ok: ['200'],
        errors: { '401': auth },
      },
      {
        key: 'GET /api/v1/timelines/:timelineId/worklist',
        ok: ['200'],
        errors: {
          '400': ['VALIDATION_FAILED'],
          '401': auth,
          '404': ['TIMELINES_NOT_FOUND'],
        },
      },
      {
        key: 'GET /api/v1/timelines/:timelineId/worklist/options',
        ok: ['200'],
        errors: { '401': auth, '404': ['TIMELINES_NOT_FOUND'] },
      },
      {
        key: `GET ${assessment}`,
        ok: ['200'],
        errors: {
          '400': ['VALIDATION_FAILED'],
          '401': auth,
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': ['ASSESSMENT_NO_FIELD_CONFIG'],
          '503': ['SERVICE_UNAVAILABLE'],
        },
      },
      {
        key: `PUT ${assessment}/validations`,
        ok: ['200'],
        errors: {
          '400': ['MALFORMED_JSON', 'VALIDATION_FAILED'],
          '403': ['ASSESSMENT_READ_ONLY'],
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': [
            'ASSESSMENT_CORE_COMMENT_UNDECIDED',
            'ASSESSMENT_FIELD_NOT_CORE',
            'ASSESSMENT_FINISHED',
            'ASSESSMENT_NO_FIELD_CONFIG',
            'ASSESSMENT_STEP_CLOSED',
          ],
          '413': ['PAYLOAD_TOO_LARGE'],
        },
      },
      {
        key: `POST ${assessment}/comments`,
        ok: ['201'],
        errors: {
          '403': ['ASSESSMENT_READ_ONLY'],
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': expect.arrayContaining([
            'ASSESSMENT_FINISHED',
            'ASSESSMENT_STEP_CLOSED',
          ]) as unknown as string[],
          '413': ['PAYLOAD_TOO_LARGE'],
        },
      },
      {
        key: `POST ${assessment}/finish`,
        ok: ['200'],
        errors: {
          '403': ['ASSESSMENT_READ_ONLY'],
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': [
            'ASSESSMENT_CORE_UNDECIDED',
            'ASSESSMENT_FIELDS_UNREVIEWED',
            'ASSESSMENT_FINISHED',
            'ASSESSMENT_NO_FIELD_CONFIG',
            'ASSESSMENT_PPU_STEP_MISSING',
            'ASSESSMENT_STEP_CLOSED',
          ],
        },
      },
      {
        // changes/round-one-shared-assessment T-7 (FR-10, judgment W-4): Admin only, 403 from the guard and the service.
        key: `POST ${assessment}/release-as-is`,
        ok: ['200'],
        errors: {
          '403': ['AUTH_PERMISSION_DENIED'],
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': ['ASSESSMENT_NOT_UNFINISHED', 'ASSESSMENT_NO_FIELD_CONFIG'],
        },
      },
      {
        key: 'POST /api/v1/assessment-comments/:commentId/withdraw',
        ok: ['200'],
        errors: {
          '400': ['VALIDATION_FAILED'],
          '403': ['ASSESSMENT_NOT_COMMENT_AUTHOR'],
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': [
            'ASSESSMENT_COMMENT_NOT_OPEN',
            'ASSESSMENT_FINISHED',
            'ASSESSMENT_STEP_CLOSED',
          ],
        },
      },
      {
        key: 'GET /api/v1/quick-comments',
        ok: ['200'],
        errors: {
          '400': ['VALIDATION_FAILED'],
          '401': auth,
          '403': ['AUTH_PERMISSION_DENIED'],
        },
      },
      {
        key: 'POST /api/v1/quick-comments',
        ok: ['200', '201'],
        errors: {
          '400': ['MALFORMED_JSON', 'VALIDATION_FAILED'],
          '403': ['AUTH_PERMISSION_DENIED'],
          '413': ['PAYLOAD_TOO_LARGE'],
        },
      },
      {
        key: 'GET /api/v1/assessment-releases',
        ok: ['200'],
        errors: {
          '400': ['VALIDATION_FAILED'],
          '403': ['AUTH_PERMISSION_DENIED'],
          '503': ['SERVICE_UNAVAILABLE'],
        },
      },
      {
        key: 'POST /api/v1/assessment-releases/retry',
        ok: ['200'],
        errors: { '401': auth, '403': ['AUTH_PERMISSION_DENIED'] },
      },
    ];
    const documented = documentedRoutes(doc);
    for (const { key, ok, errors } of routes) {
      expect(documented, key).toContain(key);
      const operation = operationOf(doc, key);
      expect(operation.summary, `${key}: summary`).toBeTruthy();
      const statuses = Object.keys(operation.responses);
      for (const status of ok) {
        expect(statuses, `${key}: ${status}`).toContain(status);
        const schema = (
          operation.responses[status] as {
            content?: Record<string, { schema?: any }>;
          }
        ).content?.['application/json']?.schema;
        expect(schema?.required, `${key} ${status}`).toEqual(
          expect.arrayContaining(['success', 'data', 'meta']),
        );
      }
      expect(statuses, `${key}: 401`).toContain('401');
      for (const [status, codes] of Object.entries(errors)) {
        expect(codesOf(key, status), `${key} ${status}`).toEqual(codes);
        for (const code of codesOf(key, status)) {
          expect(
            ERROR_CATALOG[code as keyof typeof ERROR_CATALOG]?.status,
            `${key} ${status}: ${code}`,
          ).toBe(Number(status));
        }
      }
    }
    // The comment create is keyed (P-17): the replay is declared on its 201.
    expect(
      JSON.stringify(
        operationOf(doc, `POST ${assessment}/comments`).responses['201'],
      ),
    ).toContain('Idempotency-Replayed');
  });

  it('ai-suggestions FR-4, FR-8, FR-11: documents its three routes with their success statuses and error codes', () => {
    const codesOf = (key: string, status: string): string[] => {
      const response = operationOf(doc, key).responses[status] as
        { description?: string } | undefined;
      return [...String(response?.description).matchAll(/`([A-Z_]+)`/g)]
        .map((match) => match[1])
        .sort();
    };
    const auth = ['AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_ADMITTED'];
    const ai =
      '/api/v1/timelines/:timelineId/results/:resultCode/ai-suggestions';
    const routes: Array<{
      key: string;
      ok: string;
      errors: Record<string, string[]>;
    }> = [
      {
        key: `GET ${ai}`,
        ok: '200',
        errors: {
          '400': ['VALIDATION_FAILED'],
          '401': auth,
          '403': ['AI_SUGGESTIONS_FORBIDDEN'],
          '404': ['ASSESSMENT_NOT_FOUND'],
          '409': ['ASSESSMENT_NO_FIELD_CONFIG'],
          '503': ['SERVICE_UNAVAILABLE'],
        },
      },
      {
        key: `POST ${ai}/:suggestionId/events`,
        ok: '204',
        errors: {
          '400': ['AI_EVENT_INVALID', 'MALFORMED_JSON', 'VALIDATION_FAILED'],
          '401': auth,
          '403': ['AI_SUGGESTIONS_FORBIDDEN', 'ASSESSMENT_READ_ONLY'],
          '404': ['AI_SUGGESTION_NOT_FOUND', 'ASSESSMENT_NOT_FOUND'],
          '409': ['ASSESSMENT_NO_FIELD_CONFIG'],
          '503': ['SERVICE_UNAVAILABLE'],
        },
      },
      {
        key: 'GET /api/v1/ai-suggestions/analysis/missing-reasons',
        ok: '200',
        errors: {
          '401': auth,
          '403': ['AUTH_PERMISSION_DENIED'],
          '503': ['SERVICE_UNAVAILABLE'],
        },
      },
    ];
    const documented = documentedRoutes(doc);
    for (const { key, ok, errors } of routes) {
      expect(documented, key).toContain(key);
      const operation = operationOf(doc, key);
      expect(operation.summary, `${key}: summary`).toBeTruthy();
      expect(Object.keys(operation.responses), `${key}: ${ok}`).toContain(ok);
      for (const [status, codes] of Object.entries(errors)) {
        expect(codesOf(key, status), `${key} ${status}`).toEqual(codes);
        for (const code of codes) {
          expect(
            ERROR_CATALOG[code as keyof typeof ERROR_CATALOG]?.status,
            `${key} ${status}: ${code}`,
          ).toBe(Number(status));
        }
      }
    }
  });

  it('timeline-step-times FR-1, FR-9, FR-10: documents the step moments, the deprecated day keys and the time zone, and how to send a boundary', () => {
    const schemas = doc.components?.schemas as Record<string, any>;
    const step = schemas.TimelineStepModel;
    expect(step.required).toEqual(
      expect.arrayContaining(['opensAt', 'closesAt', 'opensOn', 'closesOn']),
    );
    for (const key of ['opensAt', 'closesAt']) {
      expect(step.properties[key], key).toMatchObject({ type: 'string' });
      expect(step.properties[key].deprecated, key).not.toBe(true);
      expect(step.properties[key].example, key).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
      );
    }
    for (const key of ['opensOn', 'closesOn']) {
      expect(step.properties[key], key).toMatchObject({
        type: 'string',
        format: 'date',
        deprecated: true,
      });
    }
    for (const name of ['TimelineModel', 'TimelineDetailModel']) {
      const model = schemas[name];
      expect(model.required, name).toContain('timeZone');
      expect(model.properties.timeZone, name).toMatchObject({
        type: 'string',
        example: 'Europe/Rome',
      });
    }
    // One key per boundary on write; a null key counts as sent (T-4 pointer).
    for (const dto of ['TimelineStepDto', 'TimelineStepUpdateDto']) {
      const model = schemas[dto];
      expect(model, dto).toBeDefined();
      // A boundary may be sent in either form, so no moment key is required.
      for (const key of ['opensAt', 'closesAt', 'opensOn', 'closesOn']) {
        expect(model.required ?? [], `${dto}.required`).not.toContain(key);
      }
      for (const key of ['opensAt', 'closesAt']) {
        expect(model.properties[key], `${dto}.${key}`).toMatchObject({
          type: 'string',
          nullable: true,
        });
        expect(model.properties[key].description, `${dto}.${key}`).toContain(
          'a null key counts as sent',
        );
      }
    }
  });

  it('carries no secret or token value', () => {
    const text = JSON.stringify(doc);
    for (const name of [
      'COGNITO_CLIENT_SECRET',
      'CLARISA_API_KEY',
      'COGNITO_ADMIN_SECRET_ACCESS_KEY',
      'COGNITO_ADMIN_ACCESS_KEY_ID',
    ]) {
      const value = process.env[name];
      expect(value, `${name} must be set in vitest.config.e2e.ts`).toBeTruthy();
      expect(text).not.toContain(value!);
    }
    expect(text).not.toMatch(/eyJ[\w-]+\.[\w-]+\./);
  });
});

describe('Swagger UI (e2e)', () => {
  it('serves the UI and the JSON document without a token when enabled', async () => {
    const app = await buildApp(true);
    try {
      const ui = await request(app.getHttpServer()).get('/api/v1/docs');
      expect(ui.status).toBe(200);
      expect(ui.headers['content-type']).toContain('text/html');

      const json = await request(app.getHttpServer())
        .get('/api/v1/docs/openapi.json')
        .expect(200);
      expect(json.body.openapi).toMatch(/^3\./);
      expect(Object.keys(json.body.paths)).toContain('/api/v1/auth/login');
    } finally {
      await app.close();
    }
  });

  it('serves nothing when not set up (OPENAPI_ENABLED=false)', async () => {
    const app = await buildApp(false);
    try {
      await request(app.getHttpServer()).get('/api/v1/docs').expect(404);
      await request(app.getHttpServer())
        .get('/api/v1/docs/openapi.json')
        .expect(404);
    } finally {
      await app.close();
    }
  });
});
