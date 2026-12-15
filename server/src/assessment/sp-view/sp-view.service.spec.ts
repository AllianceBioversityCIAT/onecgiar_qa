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
