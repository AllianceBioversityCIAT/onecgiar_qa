// @akili-spec changes/cycle-reporting-phase (FR-3)
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  applicableFields,
  shapeCatalog,
} from '../../admin-config/field-config/field-config-catalog.js';
import { SpViewService } from './sp-view.service.js';

const TEMPLATE =
  'https://reporting.example.org/result/{resultCode}/general-information';

/** Only the config is read by `reportingUrlOf`. */
const serviceWith = (reportingResultUrl: string | undefined) =>
  new SpViewService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    (() => new Date()) as never,
    {
      apiKey: undefined,
      reportingResultUrl,
      reportingIpsrResultUrl: undefined,
    },
  );

describe('SpViewService.reportingUrlOf', () => {
  it('adds the phase of the cycle to the address', () => {
    expect(
      serviceWith(TEMPLATE).reportingUrlOf(5001, 'knowledge_product', 36, null),
    ).toBe(
      'https://reporting.example.org/result/5001/general-information?phase=36',
    );
  });

  it('returns the address as configured when the cycle has no phase', () => {
    expect(
      serviceWith(TEMPLATE).reportingUrlOf(
        5001,
        'knowledge_product',
        null,
        null,
      ),
    ).toBe('https://reporting.example.org/result/5001/general-information');
  });
});

describe('SpViewService.result: the AI level fields (ai-reason-level-number FR-1)', () => {
  // The SP JSON is the shared view plus the SP comments: it must carry the
  // level number of IRL (value 18, number 7) and leave non-level fields alone.
  const catalog = shapeCatalog(
    JSON.parse(
      readFileSync(
        new URL(
          '../../admin-config/field-config/fixtures/reporting-qa-catalog-2026.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  async function resultJson(
    type = 'innovation_development',
    values: Record<string, unknown> = {
      'innovation_dev.readiness_level': 18,
      'innovation_dev.readiness_level_number': 7,
      'general.title': 'T',
    },
    labels?: unknown,
  ) {
    const service = serviceWith(TEMPLATE);
    const stub = service as unknown as Record<string, unknown>;
    stub['assessment'] = {
      viewInputsFor: async () => ({
        config: applicableFields(catalog, type).map((f) => ({
          resultTypeKey: type,
          fieldKey: f.key,
          visibility: 'assessed',
          isCore: false,
          isAiInput: false,
        })),
        catalog,
        snapshot: {
          values,
          labels,
        },
      }),
    };
    stub['assessments'] = { findValidations: async () => [] };
    stub['catalog'] = { listResultTypes: async () => [] };
    service.resolveProgram = (async () => ({ program: { id: 1 } })) as never;
    service.timelineFor = (async () => ({
      timeline: { id: 1, name: 'T' },
      step: null,
      stepState: 'in_progress',
      assessmentStepPosition: null,
    })) as never;
    service.ownerOf = (async () => null) as never;
    service.membershipFor = (async () => ({
      resultCode: 5001,
      resultTypeKey: type,
      title: 'T',
      assessment: null,
      status: 'pending',
      endReason: null,
      reportingState: null,
      reportingPhaseId: null,
    })) as never;
    service.commentsOf = (async () => []) as never;
    const out = await service.result({} as never, 1, 5001, 1);
    return out.sections.flatMap((s) => s.fields);
  }

  it('carries reportedLevel 7 on IRL (value 18) and none on a non-level field', async () => {
    const fields = await resultJson();
    const irl = fields.find((f) => f.key === 'innovation_dev.readiness_level')!;
    expect(irl.value).toBe(18);
    expect(irl.reportedLevel).toBe(7);
    const title = fields.find((f) => f.key === 'general.title')!;
    expect(Object.hasOwn(title, 'reportedLevel')).toBe(false);
  });

  // @akili-spec changes/review-evidence-per-entry
  it('carries entryElements on the complementary field of an innovation package', async () => {
    const fields = await resultJson(
      'innovation_package',
      {
        'ipsr_step_1.is_expert_workshop_organized': true,
        'ipsr_step_3.complementary_components': [{ a: 1 }, { a: 2 }],
        'ipsr_step_2_1.complementary_innovations': [
          { result: 101 },
          { result: 102 },
        ],
      },
      { ipsr_bundle_candidates: { '101': 'P-101 - Seed kit' } },
    );
    const comp = fields.find(
      (f) => f.key === 'ipsr_step_3.complementary_components',
    )!;
    expect(comp.entryElements).toEqual([
      { resultId: 101, label: 'P-101 - Seed kit' },
      { resultId: 102, label: null },
    ]);
    expect(comp.value).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

// @akili-spec bugfix/open-in-reporting-ipsr (FR-1: the SP view gives the same link)
describe('SpViewService.result: header.reportingUrl of an innovation package', () => {
  const catalog = shapeCatalog(
    JSON.parse(
      readFileSync(
        new URL(
          '../../admin-config/field-config/fixtures/reporting-qa-catalog-2026.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  const TYPE = 'innovation_package';

  async function headerUrl() {
    const service = new SpViewService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      (() => new Date()) as never,
      {
        apiKey: undefined,
        reportingResultUrl:
          'https://reporting.cgiar.org/result/result-detail/{resultCode}/general-information',
        reportingIpsrResultUrl:
          'https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information',
      },
    );
    const stub = service as unknown as Record<string, unknown>;
    stub['assessment'] = {
      viewInputsFor: async () => ({
        config: [],
        catalog,
        snapshot: { values: { 'general.title': 'T' }, labels: undefined },
      }),
    };
    stub['assessments'] = { findValidations: async () => [] };
    stub['catalog'] = { listResultTypes: async () => [] };
    service.resolveProgram = (async () => ({ program: { id: 1 } })) as never;
    service.timelineFor = (async () => ({
      timeline: { id: 1, name: 'T' },
      step: null,
      stepState: 'in_progress',
      assessmentStepPosition: null,
    })) as never;
    service.ownerOf = (async () => null) as never;
    service.membershipFor = (async () => ({
      resultCode: 28866,
      resultTypeKey: TYPE,
      title: 'T',
      assessment: null,
      status: 'pending',
      endReason: null,
      reportingState: null,
      reportingPhaseId: 8,
      reportingIpsrPhaseId: 9,
    })) as never;
    service.commentsOf = (async () => []) as never;
    return (await service.result({} as never, 1, 28866, 1)).header.reportingUrl;
  }

  it('is the IPSR link with the IPSR phase, not the result-detail link', async () => {
    expect(await headerUrl()).toBe(
      'https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9',
    );
  });
});

// @akili-spec changes/sp-view-filters-export (SVF-R-1, SVF-R-2, SVF-R-3, SVF-R-6)
describe('SpViewService.results: the lead center filter and options', () => {
  // The store resolves the latest membership's center in SQL; each row below is
  // the resolved output. Round-2 rows carry a center different from round 1.
  const record = (
    resultCode: number,
    center: [string, string] | null,
    status: 'pending' | 'removed' = 'pending',
  ) => ({
    membershipId: resultCode,
    resultCode,
    title: `R${resultCode}`,
    resultTypeKey: 'KP',
    membershipStatus: 'pending',
    endReason: status === 'removed' ? 'returned' : null,
    reportingState: status === 'removed' ? 'removed' : null,
    assessmentStatus: null,
    hasClarificationThread: false,
    updated: false,
    leadCenterId: center?.[0] ?? null,
    leadCenterLabel: center?.[1] ?? null,
    comments: 0,
    answered: 0,
  });
  const A = record(1, ['CENTER-02', 'Beta Center']);
  const B = record(2, ['CENTER-05', 'Alpha Center']);
  const C = record(3, ['CENTER-02', 'Beta Center'], 'removed');
  const D = record(4, null);

  async function run(
    records: unknown[],
    centers: string[] = [],
    statuses: string[] = [],
  ) {
    const service = serviceWith(TEMPLATE);
    const stub = service as unknown as Record<string, unknown>;
    stub['store'] = { listResults: async () => records };
    stub['catalog'] = { listResultTypes: async () => [] };
    service.resolveProgram = (async () => ({ program: { id: 1 } })) as never;
    service.timelineFor = (async () => ({
      timeline: { id: 1, name: 'T' },
      step: null,
      stepState: 'in_progress',
      assessmentStepPosition: null,
    })) as never;
    return service.results({} as never, 1, 1, {
      statuses: statuses as never,
      resultTypeKeys: [],
      centers,
    });
  }
  const codes = (out: { rows: Array<{ resultCode: number }> }) =>
    out.rows.map((r) => r.resultCode);

  it('keeps only the results of the center, and leaves the options as the unfiltered list', async () => {
    const all = await run([A, B, C, D]);
    const one = await run([A, B, C, D], ['CENTER-05']);
    expect(codes(one)).toEqual([2]);
    expect(one.options).toEqual(all.options);
  });

  it('ANDs the center with the status', async () => {
    const out = await run([A, B, C, D], ['CENTER-02'], ['pending']);
    expect(codes(out)).toEqual([1]);
  });

  it('answers no rows for an unknown center, and matches exact and case-sensitive', async () => {
    for (const value of ['CENTER-99', 'CENTER-0', 'center-02']) {
      expect(codes(await run([A, B, C, D], [value]))).toEqual([]);
    }
  });

  it('lists the options distinct, sorted by label, with the code as the fallback label', async () => {
    const unlabeled = record(5, ['CENTER-09', null as never]);
    const out = await run([A, B, C, D, unlabeled]);
    expect(out.options.centers).toEqual([
      { key: 'CENTER-05', label: 'Alpha Center' },
      { key: 'CENTER-02', label: 'Beta Center' },
      { key: 'CENTER-09', label: 'CENTER-09' },
    ]);
  });

  it('leaves the centers key out when no listed result has a center', async () => {
    const out = await run([D, record(6, null)]);
    expect(Object.hasOwn(out.options, 'centers')).toBe(false);
  });

  // Round 1 holds CENTER-01; the resolved value is what the store's CASE picks.
  it('serves the center the store resolved: round 2 read, round 2 unread, round 2 read with none', async () => {
    const readTwo = record(7, ['CENTER-05', 'Alpha Center']);
    const unreadTwo = record(8, ['CENTER-01', 'Gamma Center']);
    const readNone = record(9, null);
    const out = await run([readTwo, unreadTwo, readNone]);
    expect(out.options.centers).toEqual([
      { key: 'CENTER-05', label: 'Alpha Center' },
      { key: 'CENTER-01', label: 'Gamma Center' },
    ]);
    expect(
      codes(await run([readTwo, unreadTwo, readNone], ['CENTER-05'])),
    ).toEqual([7]);
    expect(
      codes(await run([readTwo, unreadTwo, readNone], ['CENTER-01'])),
    ).toEqual([8]);
  });
});
