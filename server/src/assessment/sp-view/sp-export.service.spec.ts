import { describe, expect, it, vi } from 'vitest';
import type { FieldCatalog } from '../../admin-config/field-config/field-config-catalog.js';
import { InMemoryAssessmentWorld } from '../../../test/support/in-memory-assessment.js';
import { InMemorySpViewStore } from '../../../test/support/in-memory-sp.js';
import { spSteps } from '../../../test/support/sp-seed.js';
import { SpCommentsExportService } from './sp-export.service.js';
import type { SpSessionPrincipal } from './sp-access.store.js';
import { SpNotFoundError, SpProgramRequiredError } from './sp-view.errors.js';
import { SpViewService, type SpResultsFilters } from './sp-view.service.js';

// SVF-R-7: the export reads the list's own results and asks for comments page by page.

const NONE: SpResultsFilters = {
  statuses: [],
  resultTypeKeys: [],
  centers: [],
};
const session: SpSessionPrincipal = {
  id: 1,
  email: 'p@x.org',
  name: 'P',
  programId: 1,
  isReportingAdmin: false,
};
const admin: SpSessionPrincipal = {
  ...session,
  programId: null,
  isReportingAdmin: true,
};
const catalog = {
  sections: [{ key: 'general', label: 'General', order: 1 }],
  fields: [
    { key: 'general.title', label: 'Title', section: 'general', order: 1 },
  ],
} as unknown as FieldCatalog;

/** Programs step open (11-20 Nov) unless `at` says otherwise. */
function build(
  count: number,
  opts: { at?: Date; code?: string; steps?: ReturnType<typeof spSteps> } = {},
) {
  const world = new InMemoryAssessmentWorld();
  world.timelines.push({
    id: 1,
    name: 'Official',
    kind: 'official',
    steps: opts.steps ?? spSteps(),
  });
  for (let i = 1; i <= count; i++) {
    world.memberships.push({
      id: i,
      timelineId: 1,
      resultCode: 1000 + i,
      title: `Result ${i}`,
      programId: 1,
      resultTypeKey: i % 2 === 0 ? 'KP' : 'CI',
    });
    world.assessments.push({
      id: i,
      membershipId: i,
      stepPosition: 1,
      status: 'returned',
    });
  }
  world.comments.push({
    assessmentId: 1,
    authorId: 9,
    state: 'open',
    id: 1,
    fieldKey: 'general.title',
    body: 'Check this',
    visibleToProgramAt: new Date('2026-11-10T12:00:00Z'),
  });
  const store = new InMemorySpViewStore(world);
  const clock = () => opts.at ?? new Date('2026-11-15T10:00:00Z');
  const sp = new SpViewService(
    store,
    {} as never,
    {} as never,
    { withLoad: async () => new Set<number>([1]) } as never,
    {
      listSciencePrograms: async () => [
        { id: 1, code: opts.code ?? 'SP01', name: 'Program' },
      ],
      listResultTypes: async () => [
        { key: 'KP', name: 'Knowledge product' },
        { key: 'CI', name: 'Capacity' },
      ],
    } as never,
    clock as never,
    {} as never,
  );
  const spy = vi.spyOn(store, 'findExportComments');
  const service = new SpCommentsExportService(
    sp,
    store,
    { findCycleYear: async () => 2026 } as never,
    { forYear: async () => catalog },
    clock as never,
  );
  return { world, sp, service, spy };
}

const drain = async (rows: AsyncIterable<unknown[]>) => {
  const out: unknown[][] = [];
  for await (const r of rows) out.push(r);
  return out;
};

describe('SpCommentsExportService.prepare', () => {
  it('lists the same results as the list for the same filters', async () => {
    const { sp, service } = build(6);
    const filters = { ...NONE, resultTypeKeys: ['KP'] };
    const listed = await sp.results(session, 1, undefined, filters);
    const prepared = await service.prepare(session, 1, undefined, filters);
    const rows = await drain(prepared.rows);
    expect(rows.map((r) => r[0])).toEqual(listed.rows.map((r) => r.resultCode));
    expect(rows).toHaveLength(3);
  });

  it('runs no statement before the programs step starts', async () => {
    const { service, spy } = build(3, { at: new Date('2026-11-05T10:00:00Z') });
    const rows = await drain(
      (await service.prepare(session, 1, undefined, NONE)).rows,
    );
    expect(spy).not.toHaveBeenCalled();
    expect(rows).toHaveLength(3);
    expect(rows[0]!.slice(4)).toEqual(Array(16).fill(''));
  });

  it('reads the comments of a result moved ahead early while the programs step is upcoming', async () => {
    const { world, service, spy } = build(3, {
      at: new Date('2026-11-05T10:00:00Z'),
    });
    world.memberships[0]!.movedToStepTwoAt = new Date('2026-11-04T10:00:00Z');
    world.comments.push({
      assessmentId: 2,
      authorId: 9,
      state: 'open',
      id: 2,
      fieldKey: 'general.title',
      body: 'Not moved yet',
      visibleToProgramAt: new Date('2026-11-04T12:00:00Z'),
    });
    const rows = await drain(
      (await service.prepare(session, 1, undefined, NONE)).rows,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![1]).toEqual([1001]);
    const byCode = (code: number) => rows.filter((r) => r[0] === code);
    expect(byCode(1001).map((r) => r[8])).toEqual(['Check this']);
    expect(byCode(1002).map((r) => r[8])).toEqual(['']);
  });

  it('runs no statement when the timeline has no assessors step', async () => {
    const { service, spy } = build(3, {
      steps: spSteps().filter((s) => s.audience !== 'assessors'),
    });
    const rows = await drain(
      (await service.prepare(session, 1, undefined, NONE)).rows,
    );
    expect(spy).not.toHaveBeenCalled();
    expect(rows).toHaveLength(3);
  });

  it('reads comments in pages of 200 results', async () => {
    const { service, spy } = build(450);
    const rows = await drain(
      (await service.prepare(session, 1, undefined, NONE)).rows,
    );
    expect(spy.mock.calls.map(([, codes]) => codes.length)).toEqual([
      200, 200, 50,
    ]);
    expect(rows).toHaveLength(450);
    expect(rows[0]!.slice(4, 9)).toEqual([
      1,
      'Assessor',
      'General',
      'Title',
      'Check this',
    ]);
  });

  it('passes the scope 404 and the admin 400 through', async () => {
    const { service } = build(1);
    await expect(service.prepare(session, 1, 2, NONE)).rejects.toBeInstanceOf(
      SpNotFoundError,
    );
    await expect(
      service.prepare(session, 9, undefined, NONE),
    ).rejects.toBeInstanceOf(SpNotFoundError);
    await expect(
      service.prepare(admin, 1, undefined, NONE),
    ).rejects.toBeInstanceOf(SpProgramRequiredError);
  });

  it('writes a file name that needs no escaping', async () => {
    const { service } = build(1, { code: 'SP/01' });
    const { fileName } = await service.prepare(session, 1, undefined, NONE);
    expect(fileName).toBe('sp-qa-comments-SP-01-timeline-1-2026-11-15.xlsx');
  });
});

describe('SpCommentsExportService: the answer column (JD-7)', () => {
  it('is empty when the answer belongs to an older response than the latest', async () => {
    const { world, service } = build(1);
    const at = new Date('2026-11-12T09:00:00Z');
    const response = (
      id: number,
      kind: 'request_clarification' | 'disagree',
    ) => ({
      id,
      commentId: 1,
      kind,
      body: 'Because',
      responderName: 'Ana',
      responderEmail: 'a@x.org',
      programId: 1,
      createdAt: at,
    });
    world.spResponses.push(
      response(1, 'request_clarification'),
      response(2, 'disagree'),
    );
    world.clarificationAnswers.push({
      id: 1,
      commentId: 1,
      responseId: 1,
      authorId: 9,
      body: 'Stale answer',
      createdAt: at,
    });
    const rows = await drain(
      (await service.prepare(session, 1, undefined, NONE)).rows,
    );
    expect(rows[0]![11]).toBe('Disagreed');
    expect(rows[0]![15]).toBe('');
  });
});

describe('SpCommentsExportService: every round (Santi, 2026-12-16)', () => {
  it('adds the round-2 comments of a listed result with their role and the Lead decision, never the author', async () => {
    const { world, service } = build(1);
    world.memberships.push({
      id: 50,
      timelineId: 1,
      resultCode: 1001,
      title: 'Result 1',
      programId: 1,
      resultTypeKey: 'CI',
      round: 2,
    });
    world.assessments.push({
      id: 50,
      membershipId: 50,
      stepPosition: 3,
      status: 'pending',
    });
    world.comments.push({
      assessmentId: 50,
      authorId: 77,
      state: 'open',
      id: 2,
      fieldKey: 'general.title',
      body: 'Lead: add the DOI',
      stepPosition: 3,
      createdAt: new Date('2026-11-14T09:00:00Z'),
    });
    world.commentDecisions.push({
      commentId: 1,
      roleCode: 'LEAD_ASSESSOR',
      decision: 'escalate',
      body: 'Escalating',
    });
    const rows = await drain(
      (await service.prepare(session, 1, undefined, NONE)).rows,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.slice(4, 6)).toEqual([1, 'Assessor']);
    expect(rows[0]!.slice(16, 18)).toEqual(['Escalated to TPB', 'Escalating']);
    expect(rows[1]!.slice(4, 9)).toEqual([
      2,
      'Lead assessor',
      'General',
      'Title',
      'Lead: add the DOI',
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/77|author/);
  });
});
