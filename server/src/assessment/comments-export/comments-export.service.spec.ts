import { describe, expect, it, vi } from 'vitest';
import type { FieldCatalog } from '../../admin-config/field-config/field-config-catalog.js';
import { FieldConfigCatalogMissingError } from '../../admin-config/admin-config.errors.js';
import { TimelineNotFoundError } from '../../admin-config/admin-config.errors.js';
import { PermissionDeniedError } from '../../auth/guards/permission.guard.js';
import type { AuthorizationService } from '../../users/authorization.service.js';
import { UpstreamUnavailableError } from '../../users/catalogs/catalogs.errors.js';
import type { AuthenticatedUser } from '../../users/current-user.cache.js';
import type {
  WorklistPage,
  WorklistRow,
  WorklistService,
} from '../worklist.service.js';
import type { WorklistStore, WorklistTimeline } from '../worklist.store.js';
import type {
  CommentExportRecord,
  ExportCell,
} from './comments-export.rows.js';
import { CommentsExportService } from './comments-export.service.js';
import type { CommentsExportStore } from './comments-export.store.js';

// F-061: the service walks the worklist page by page, one comment statement per
// page, and settles every clean error before the first row.

const user = { id: 9 } as unknown as AuthenticatedUser;

const row = (membershipId: number, resultCode: number): WorklistRow => ({
  membershipId,
  resultCode,
  title: `Result ${resultCode}`,
  round: 1,
  updated: false,
  isReplicated: null,
  program: { id: 1, code: 'SP01', name: 'Program one' },
  resultType: { key: 'KP', label: 'Knowledge product' },
  comments: 0,
  answeredBySp: 0,
  leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 },
  leadUnsent: false,
  assessedBy: [],
  status: 'pending',
  canOpen: true,
  readOnlyReason: null,
});

const page = (
  rows: WorklistRow[],
  nextCursor: string | null,
): WorklistPage => ({
  rows,
  nextCursor,
  counters: {
    pending: 0,
    finished: 0,
    total: 0,
    autoValidated: 0,
    byStatus: {} as WorklistPage['counters']['byStatus'],
    roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 0, unsent: 0 },
    leadComments: {
      disagreedPending: 0,
      acceptedUnchangedPending: 0,
      decided: 0,
      total: 0,
    },
  },
  writable: false,
  noActiveRole: false,
});

const record = (
  membershipId: number,
  fieldKey: string,
  commentId: number,
): CommentExportRecord => ({
  commentId,
  membershipId,
  fieldKey,
  stepPosition: 1,
  body: `Comentario ${commentId}`,
  state: 'open',
  authorNickname: 'Ana',
  authorAsAdmin: false,
  createdAt: new Date('2026-12-01T08:00:00Z'),
  withdrawn: false,
  deleted: false,
  validated: false,
  responseKind: null,
  responseBody: null,
  responderName: null,
  respondedAt: null,
  clarificationAnswer: null,
  leadDecision: null,
  leadBody: null,
  tpbDecision: null,
  tpbBody: null,
  ppuDecision: null,
});

const timeline: WorklistTimeline = {
  id: 29,
  cycleId: 1,
  name: 'Official 2026',
  kind: 'official',
  steps: [
    {
      position: 1,
      name: 'Assessors',
      audience: 'assessors',
      opensAt: '2026-03-01T00:00',
      closesAt: '2026-03-31T23:59',
    } as WorklistTimeline['steps'][number],
  ],
  roleCodes: [],
};

const step = (
  position: number,
  audience: WorklistTimeline['steps'][number]['audience'],
): WorklistTimeline['steps'][number] =>
  ({
    position,
    name: `Step ${position}`,
    audience,
    opensAt: '2026-03-01T00:00',
    closesAt: '2026-03-31T23:59',
  }) as WorklistTimeline['steps'][number];

const catalog = {
  catalogVersion: '1',
  resultTypes: [],
  sections: [
    { key: 'general', label: 'General information', order: 1, resultTypes: [] },
  ],
  fields: [{ key: 'title', label: 'Title', section: 'general', order: 1 }],
} as unknown as FieldCatalog;

function build(
  options: {
    admin?: boolean;
    pages?: WorklistPage[];
    records?: CommentExportRecord[];
    catalogError?: Error;
    listError?: Error;
    steps?: WorklistTimeline['steps'];
  } = {},
) {
  const pages = options.pages ?? [page([row(1, 101)], null)];
  let call = 0;
  const list = vi.fn((_user: unknown, _id: number, _query: unknown) => {
    if (options.listError) return Promise.reject(options.listError);
    return Promise.resolve(pages[call++]);
  });
  const findRows = vi.fn((ids: readonly number[]) =>
    Promise.resolve(
      (options.records ?? []).filter((r) => ids.includes(r.membershipId)),
    ),
  );
  const forYear = vi.fn(() =>
    options.catalogError
      ? Promise.reject(options.catalogError)
      : Promise.resolve(catalog),
  );
  const store: CommentsExportStore = {
    findCycleYear: vi.fn(() => Promise.resolve(2026)),
    findRows,
  };
  const service = new CommentsExportService(
    { list } as unknown as WorklistService,
    {
      findTimelines: vi.fn(() =>
        Promise.resolve([
          options.steps ? { ...timeline, steps: options.steps } : timeline,
        ]),
      ),
    } as unknown as WorklistStore,
    store,
    { forYear },
    {
      can: () => options.admin ?? true,
    } as unknown as AuthorizationService,
    () => new Date('2026-12-10T23:30:00Z'),
  );
  return { service, list, findRows, forYear };
}

async function all(rows: AsyncIterable<ExportCell[]>): Promise<ExportCell[][]> {
  const out: ExportCell[][] = [];
  for await (const r of rows) out.push(r);
  return out;
}

describe('CommentsExportService (F-061)', () => {
  it('Admin only: anyone else is 403 before any read', async () => {
    const { service, list } = build({ admin: false });
    await expect(service.prepare(user, 29)).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    expect(list).not.toHaveBeenCalled();
  });

  it('walks every page until nextCursor is null: one comment statement per page', async () => {
    const { service, list, findRows } = build({
      pages: [
        page([row(1, 101), row(2, 102)], 'c1'),
        page([row(3, 103)], 'c2'),
        page([row(4, 104)], null),
      ],
      records: [
        record(1, 'title', 10),
        record(1, 'title', 11),
        record(4, 'title', 12),
      ],
    });
    const prepared = await service.prepare(user, 29, {});
    const rows = await all(prepared.rows);
    expect(list).toHaveBeenCalledTimes(3);
    expect(findRows).toHaveBeenCalledTimes(3);
    expect(findRows.mock.calls.map((c) => c[0])).toEqual([[1, 2], [3], [4]]);
    expect(list.mock.calls[1][2]).toMatchObject({
      cursor: 'c1',
      sort: 'code',
      dir: 'asc',
      limit: 100,
    });
    expect(list.mock.calls[2][2]).toMatchObject({ cursor: 'c2' });
    // 101: two comments; 102, 103: none (one row each); 104: one.
    expect(rows.map((r) => [r[0], r[13]])).toEqual([
      [101, 'Comentario 10'],
      [101, 'Comentario 11'],
      [102, ''],
      [103, ''],
      [104, 'Comentario 12'],
    ]);
    expect(rows[0][9]).toBe('General information');
    expect(rows[0][10]).toBe('Title');
    expect(rows[0][2]).toBe('Official 2026');
  });

  it('passes the filters to the worklist and to the comment statement as they came', async () => {
    const { service, list, findRows } = build();
    const prepared = await service.prepare(user, 29, {
      statuses: ['returned_to_program'],
      programIds: [3],
      resultTypeKeys: ['KP'],
      step: 2,
      includeDeleted: true,
    });
    await all(prepared.rows);
    expect(list.mock.calls[0][2]).toEqual({
      statuses: ['returned_to_program'],
      programIds: [3],
      resultTypeKeys: ['KP'],
      sort: 'code',
      dir: 'asc',
      limit: 100,
    });
    expect(findRows.mock.calls[0][1]).toEqual({
      step: 2,
      includeDeleted: true,
    });
  });

  it('the requested step is Programs by its audience: the store reads the assessors step as the program saw it', async () => {
    const { service, findRows } = build({
      steps: [
        step(1, 'assessors'),
        step(2, 'programs'),
        step(3, 'lead_assessors'),
      ],
    });
    await all((await service.prepare(user, 29, { step: 2 })).rows);
    expect(findRows.mock.calls[0][1]).toEqual({
      step: 1,
      programsView: true,
      includeDeleted: false,
    });
  });

  it('a timeline with a gap (no Programs step): step 2 is the Lead step, read as is', async () => {
    const { service, findRows } = build({
      steps: [step(1, 'assessors'), step(2, 'lead_assessors')],
    });
    await all((await service.prepare(user, 29, { step: 2 })).rows);
    expect(findRows.mock.calls[0][1]).toEqual({
      step: 2,
      includeDeleted: false,
    });
  });

  it('names the file with the Rome day (23:30 UTC on 10-Dec is already 11-Dec in Rome)', async () => {
    const { service } = build();
    const prepared = await service.prepare(user, 29);
    expect(prepared.fileName).toBe('qa-comments-timeline-29-2026-12-11.xlsx');
  });

  it('a catalog that cannot be read is 503 before any row', async () => {
    const { service, findRows } = build({
      catalogError: new UpstreamUnavailableError(),
    });
    await expect(service.prepare(user, 29)).rejects.toBeInstanceOf(
      UpstreamUnavailableError,
    );
    expect(findRows).not.toHaveBeenCalled();
  });

  it('a year with no catalog keeps the field keys instead of failing', async () => {
    const { service } = build({
      catalogError: new FieldConfigCatalogMissingError(2026),
      records: [record(1, 'title', 10)],
    });
    const rows = await all((await service.prepare(user, 29)).rows);
    expect(rows[0][10]).toBe('title');
  });

  it('the worklist 404 comes out of prepare, before the file', async () => {
    const { service, findRows } = build({
      listError: new TimelineNotFoundError(29),
    });
    await expect(service.prepare(user, 29)).rejects.toBeInstanceOf(
      TimelineNotFoundError,
    );
    expect(findRows).not.toHaveBeenCalled();
  });
});
