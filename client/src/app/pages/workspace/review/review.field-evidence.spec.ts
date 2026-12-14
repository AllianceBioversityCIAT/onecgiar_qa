import { TestBed } from '@angular/core/testing';
import type { AssessmentField, AssessmentSection } from '../../../core/api/assessment.models';
import { field, viewFixture } from './review.api-fixture';
import { ReviewFieldCard } from './review-field-card';
import { toReviewVm } from './review.mapper';

// Meeting of 14-dic-2026 (Edwin, Mariagiulia): the evidence Reporting keeps for a field, beside that field. Field keys
// and subfields are the ones of Reporting's QA catalog (`server/…/fixtures/reporting-qa-catalog-2026.json`).
const LINK = 'https://hdl.handle.net/10568/185065';
const USE_LINK = 'https://hdl.handle.net/10568/181712';
const TAG_LEVELS = { tag_levels: { '1': 'Not targeted', '2': 'Significant', '3': 'Principal' } };

const CORE = 'ipsr_step_3.core';
const COMPLEMENTARY = 'ipsr_step_3.complementary_components';

/** One evidence of `evidence.items`. */
const ev = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: 0,
  link: LINK,
  is_public_file: true,
  file_name: null,
  file_url: null,
  gender_related: false,
  environment_related: false,
  innovation_readiness_related: false,
  innovation_use_related: false,
  description: null,
  ...over,
});

/** One evidence of a step 3 list of an Innovation Package (the core lists and each complementary entry's). */
const packageEv = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  evidence_source: 0,
  link: LINK,
  is_public_file: null,
  file_name: null,
  file_url: LINK,
  gender_related: false,
  climate_related: false,
  nutrition_related: false,
  environmental_biodiversity_related: false,
  poverty_related: false,
  innovation_use_related: false,
  description: null,
  ...over,
});

const evidenceField = (items: unknown, over: Partial<AssessmentField> = {}): AssessmentField => field({ key: 'evidence.items', label: 'Evidence', value: items, type: 'list', ...over });
const coreLevel = (kind: 'readiness' | 'use', over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: `${CORE}.${kind}_level`, label: `Innovation ${kind} level evidence-based`, type: 'single_select', value: kind === 'readiness' ? 17 : '4', labels: { readiness_levels: { '17': 'Semi-Controlled Testing' }, use_levels: { '4': 'Partners' } }, ...over });
const coreList = (kind: 'readiness' | 'use', items: unknown, over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: `${CORE}.${kind}_evidences`, label: `Innovation ${kind} level evidence`, type: 'list', value: items, ...over });
const complementary = (entries: unknown, over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: COMPLEMENTARY, label: 'Complementary innovations/ enablers/ solutions', type: 'list', value: entries, ...over });
const enabler = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  current_readiness_level: null,
  current_use_level: null,
  readiness_level: 17,
  readiness_level_number: 6,
  readiness_evidences: [packageEv()],
  use_level: '4',
  use_level_number: 3,
  use_evidences: [packageEv({ link: USE_LINK, file_url: USE_LINK })],
  ...over,
});
const tag = (area: string, value: string | number | null = '3'): AssessmentField =>
  field({ key: `general.${area}_tag`, label: 'Tag', value, labels: TAG_LEVELS, type: 'single_select' });

const section = (key: string, fields: AssessmentField[]): AssessmentSection => ({ key, label: key, fields });
const page = (sections: AssessmentSection[], other: AssessmentField[] = []) => toReviewVm(viewFixture({ sections, other }));
const cardOf = (vm: ReturnType<typeof page>, key: string) => vm.sections.flatMap((s) => s.fields).find((f) => f.id === key)!;
const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const render = (vm: ReturnType<typeof page>, key: string): HTMLElement => {
  const fixture = TestBed.createComponent(ReviewFieldCard);
  fixture.componentRef.setInput('field', cardOf(vm, key));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
};

// ---------- Impact Area tags (score 2 = Principal) ----------

describe('Review mapper: evidence of a Principal tag (score 2) on an Innovation Package', () => {
  const core = (readiness: unknown[], use: unknown[]) => section('ipsr_s3_core', [coreLevel('readiness'), coreList('readiness', readiness), coreLevel('use'), coreList('use', use)]);
  const general = (...tags: AssessmentField[]) => section('general_information', tags);

  it('lists the step 3 evidence flagged for the area: core readiness, core use and every enabler, either level', () => {
    const vm = page([
      general(tag('gender')),
      core([packageEv({ gender_related: true })], [packageEv({ link: USE_LINK, file_url: USE_LINK })]),
      section('ipsr_s3_complementary', [complementary([enabler({ use_evidences: [packageEv({ link: 'https://enabler.org/use', file_url: 'https://enabler.org/use', gender_related: true })] })])]),
    ]);
    expect(cardOf(vm, 'general.gender_tag').tagEvidence).toEqual({
      area: 'Gender equality, youth and social inclusion',
      items: [
        { label: LINK, href: LINK, also: null, isPrivate: false, where: null },
        { label: 'https://enabler.org/use', href: 'https://enabler.org/use', also: null, isPrivate: false, where: null },
      ],
    });
  });

  it('Environment reads the package flag `environmental_biodiversity_related`', () => {
    const vm = page([general(tag('environment')), core([packageEv({ environmental_biodiversity_related: true })], []), section('ipsr_s3_complementary', [complementary([enabler()])])]);
    expect(cardOf(vm, 'general.environment_tag').tagEvidence?.items.map((i) => i.label)).toEqual([LINK]);
  });

  it('Principal with none flagged anywhere in step 3 says so, as Reporting warns the program', () => {
    const vm = page([general(tag('climate')), core([packageEv()], [packageEv()]), section('ipsr_s3_complementary', [complementary([enabler()])])]);
    expect(cardOf(vm, 'general.climate_tag').tagEvidence).toEqual({ area: 'Climate adaptation and mitigation', items: [] });
  });

  it('Significant and Not targeted show nothing', () => {
    const vm = page([general(tag('gender', '2'), tag('climate', 1)), core([packageEv({ gender_related: true, climate_related: true })], []), section('ipsr_s3_complementary', [complementary([enabler()])])]);
    expect(cardOf(vm, 'general.gender_tag').tagEvidence).toBeNull();
    expect(cardOf(vm, 'general.climate_tag').tagEvidence).toBeNull();
  });

  it('part of step 3 is not in the view (hidden list, older snapshot): what is flagged shows, a missing one is never claimed', () => {
    const partial = [core([packageEv({ gender_related: true })], [])];
    const vm = page([general(tag('gender'), tag('climate')), ...partial]);
    expect(cardOf(vm, 'general.gender_tag').tagEvidence?.items.length).toBe(1);
    expect(cardOf(vm, 'general.climate_tag').tagEvidence).toBeNull();
  });

  it('a package with no step 3 evidence field at all still shows nothing, not a warning', () => {
    expect(cardOf(page([general(tag('gender'))]), 'general.gender_tag').tagEvidence).toBeNull();
  });

  it('a result with an Evidence section keeps reading it (its own flags, its own notice)', () => {
    const vm = page([general(tag('environment'), tag('gender')), section('evidence', [evidenceField([ev({ environment_related: true })])])]);
    expect(cardOf(vm, 'general.environment_tag').tagEvidence?.items.map((i) => i.label)).toEqual([LINK]);
    expect(cardOf(vm, 'general.gender_tag').tagEvidence?.items).toEqual([]);
  });
});

describe('ReviewFieldCard: evidence of a Principal tag, one block for every result type', () => {
  it('a Principal tag of a package lists its step 3 evidence in the tag block; the tag block of any result is the same component', () => {
    const vm = page([section('general_information', [tag('gender')]), section('ipsr_s3_core', [coreList('readiness', [packageEv({ gender_related: true })]), coreList('use', [])]), section('ipsr_s3_complementary', [complementary([enabler()])])]);
    const el = render(vm, 'general.gender_tag');
    expect(el.querySelector('qa-review-field-evidence [data-testid="tag-evidence"] a')!.getAttribute('href')).toBe(LINK);
    expect(text(el.querySelector('[data-testid="tag-evidence"]'))).toContain('Evidence for this tag');
  });

  it('the amber notice of a Principal tag with no evidence stays as it was', () => {
    const vm = page([section('general_information', [tag('gender')]), section('evidence', [evidenceField([ev()])])]);
    const note = render(vm, 'general.gender_tag').querySelector('[data-testid="tag-evidence-missing"]')!;
    expect(text(note)).toBe('No evidence tagged for this Impact Area in Reporting.');
    expect(note.className).toContain('st-editing');
  });
});
