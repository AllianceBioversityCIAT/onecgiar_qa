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
/** What the eye reads: the text without the screen-reader-only words ("opens in a new tab"), runs of space as one. */
const seen = (el: Element | null | undefined): string => {
  const copy = el?.cloneNode(true) as Element | undefined;
  copy?.querySelectorAll('.sr-only').forEach((n) => n.remove());
  return text(copy);
};
const render = (vm: ReturnType<typeof page>, key: string): HTMLElement => {
  const fixture = TestBed.createComponent(ReviewFieldCard);
  fixture.componentRef.setInput('field', cardOf(vm, key));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
};
/**
 * An evidence address is read whole at every width (visual review at 390 px, 14-dic-2026: a current-use row cut the
 * handle with an ellipsis): it wraps, never cut on one line, and its box may shrink inside a flex row.
 */
const expectWraps = (el: Element): void => {
  for (const cut of ['truncate', 'whitespace-nowrap', 'text-ellipsis']) expect(el.classList).not.toContain(cut);
  expect(el.classList).toContain('wrap-anywhere');
  expect(el.classList).toContain('min-w-0');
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

// ---------- Readiness and use levels ----------

const IRL = 'innovation_dev.readiness_level';
const IUL = 'innovation_use.use_level.innovation_use_level';
const irl = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: IRL, label: 'How would you assess the current readiness of this innovation?', type: 'single_select', value: 17, labels: { readiness_levels: { '17': 'Semi-Controlled Testing', '11': 'Idea' } }, reportedLevel: 6, ...over });
const iul = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: IUL, label: 'How would you assess the current use level of the innovation?', type: 'single_select', value: '2', labels: { innovation_use_levels: { '2': 'Project lead organization' } }, reportedLevel: 1, ...over });

describe('Review mapper: the evidence of a readiness / use level (Innovation Development, Innovation Use)', () => {
  it('Innovation Development: the readiness level lists the evidences flagged for readiness, not the others', () => {
    const vm = page([section('innovation_development', [irl()]), section('evidence', [evidenceField([ev({ innovation_readiness_related: true, description: 'Table 3' }), ev({ link: 'https://other.org', gender_related: true })])])]);
    expect(cardOf(vm, IRL).levelEvidence).toEqual([{ label: LINK, href: LINK, also: null, isPrivate: false, where: 'Table 3' }]);
  });

  it('Innovation Use: the use level lists the evidences flagged for use', () => {
    const vm = page([section('iu_use_level', [iul()]), section('evidence', [evidenceField([ev({ innovation_readiness_related: true }), ev({ link: USE_LINK, innovation_use_related: true })])])]);
    expect(cardOf(vm, IUL).levelEvidence?.map((i) => i.label)).toEqual([USE_LINK]);
  });

  it('evidence read, none flagged for the level: an empty list (one quiet line on the card)', () => {
    const vm = page([section('innovation_development', [irl()]), section('evidence', [evidenceField([ev()])])]);
    expect(cardOf(vm, IRL).levelEvidence).toEqual([]);
  });

  it('level 0 asks for no evidence in Reporting: nothing when there is none, the list when there is', () => {
    const idea = irl({ value: 11, reportedLevel: 0 });
    expect(cardOf(page([section('innovation_development', [idea]), section('evidence', [evidenceField([ev()])])]), IRL).levelEvidence).toBeNull();
    expect(cardOf(page([section('innovation_development', [idea]), section('evidence', [evidenceField([ev({ innovation_readiness_related: true })])])]), IRL).levelEvidence?.length).toBe(1);
  });

  it('no Evidence section, one that cannot be read, or an empty one Reporting does not require: nothing', () => {
    expect(cardOf(page([section('innovation_development', [irl()])]), IRL).levelEvidence).toBeNull();
    for (const e of [evidenceField(null), evidenceField('a link'), evidenceField([ev({ innovation_readiness_related: true })], { notApplicable: true }), evidenceField([], { required: false })]) {
      expect(cardOf(page([section('innovation_development', [irl()]), section('evidence', [e])]), IRL).levelEvidence).toBeNull();
    }
  });

  it('a level with no value has no evidence block', () => {
    const vm = page([section('innovation_development', [irl({ value: null, reportedLevel: null, core: true })]), section('evidence', [evidenceField([ev({ innovation_readiness_related: true })])])]);
    expect(cardOf(vm, IRL).levelEvidence).toBeNull();
  });

  it('the other fields of the result take none (the justification, the title)', () => {
    const vm = page([
      section('innovation_development', [irl(), field({ key: 'innovation_dev.readiness_justification', label: 'Justification', value: 'Because.' })]),
      section('evidence', [evidenceField([ev({ innovation_readiness_related: true })])]),
    ]);
    expect(cardOf(vm, 'innovation_dev.readiness_justification').levelEvidence).toBeNull();
    expect(cardOf(vm, 'evidence.items').levelEvidence).toBeNull();
  });
});

describe('Review mapper: the evidence of the core levels of an Innovation Package', () => {
  it('each evidence-based level lists its own step 3 list', () => {
    const vm = page([
      section('ipsr_s3_core', [
        coreLevel('readiness'),
        coreList('readiness', [packageEv({ description: 'Readiness proof' })]),
        coreLevel('use'),
        coreList('use', [packageEv({ link: USE_LINK, file_url: USE_LINK }), packageEv({ link: null, file_url: 'https://files.org/x.pdf', is_public_file: false })]),
      ]),
    ]);
    expect(cardOf(vm, `${CORE}.readiness_level`).levelEvidence).toEqual([{ label: LINK, href: LINK, also: null, isPrivate: false, where: 'Readiness proof' }]);
    expect(cardOf(vm, `${CORE}.use_level`).levelEvidence?.map((i) => [i.label, i.isPrivate])).toEqual([[USE_LINK, false], ['https://files.org/x.pdf', true]]);
  });

  it('a snapshot older than the lists (no such field), or a list that does not apply: nothing', () => {
    expect(cardOf(page([section('ipsr_s3_core', [coreLevel('readiness')])]), `${CORE}.readiness_level`).levelEvidence).toBeNull();
    const vm = page([section('ipsr_s3_core', [coreLevel('readiness'), coreList('readiness', null, { notApplicable: true })])]);
    expect(cardOf(vm, `${CORE}.readiness_level`).levelEvidence).toBeNull();
  });

  it('an empty list claims nothing, required or not (an older package keeps its evidence where the feed does not send it)', () => {
    for (const required of [true, false]) {
      const vm = page([section('ipsr_s3_core', [coreLevel('use'), coreList('use', [], { required })])]);
      expect(cardOf(vm, `${CORE}.use_level`).levelEvidence).toBeNull();
      const el = render(vm, `${CORE}.use_level`);
      expect(el.querySelector('qa-review-field-evidence')).toBeNull();
    }
  });

  it('the "current situation" levels of the workshop take no evidence', () => {
    const current = field({ key: `${CORE}.current_readiness_level`, label: 'Innovation readiness (Current situation (now))', type: 'single_select', value: 17 });
    const vm = page([section('ipsr_s3_workshop', [current]), section('ipsr_s3_core', [coreList('readiness', [packageEv()])])]);
    expect(cardOf(vm, `${CORE}.current_readiness_level`).levelEvidence).toBeNull();
  });
});

describe('ReviewFieldCard: evidence of a level beside the field', () => {
  const dev = (items: unknown[], level: Partial<AssessmentField> = {}) => page([section('innovation_development', [irl(level)]), section('evidence', [evidenceField(items)])]);

  it('lists the evidence of the readiness level under it, in the same block as a tag: a link that opens in a new tab', () => {
    const el = render(dev([ev({ innovation_readiness_related: true, description: 'Table 3', is_public_file: false })]), IRL);
    const block = el.querySelector('[data-testid="level-evidence"]')!;
    const a = block.querySelector<HTMLAnchorElement>('a')!;
    expect(a.getAttribute('href')).toBe(LINK);
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(text(block)).toContain('Evidence for this level');
    expect(text(block)).toContain('(Private)');
    expect(text(block)).toContain('Where to find it: Table 3');
    expect(el.querySelector('[data-testid="level-evidence-missing"]')).toBeNull();
  });

  it('a long address wraps in full (never cut with an ellipsis) and keeps the whole address in its title', () => {
    const long = `https://cgspace.cgiar.org/server/api/core/bitstreams/${'a1b2c3d4-'.repeat(12)}content`;
    const a = render(dev([ev({ link: long, innovation_readiness_related: true })]), IRL).querySelector<HTMLAnchorElement>('[data-testid="level-evidence"] a')!;
    expect(a.getAttribute('title')).toBe(long);
    expectWraps(a);
    expect(a.textContent).toContain(long);
  });

  it('an address that is not http(s) is text, never an anchor', () => {
    const el = render(dev([ev({ link: 'javascript:alert(1)', innovation_readiness_related: true }), ev({ link: 'www.cgiar.org/report', innovation_readiness_related: true })]), IRL);
    const block = el.querySelector('[data-testid="level-evidence"]')!;
    expect(block.querySelectorAll('a').length).toBe(0);
    expect(text(block)).toContain('javascript:alert(1)');
    expect(text(block)).toContain('www.cgiar.org/report');
  });

  it('evidence read and none for the level: one quiet line, not the amber notice of a tag', () => {
    const el = render(dev([ev()]), IRL);
    const line = el.querySelector('[data-testid="level-evidence-missing"]')!;
    expect(text(line)).toBe('No evidence flagged for this level in Reporting.');
    expect(line.className).not.toContain('st-editing');
    expect(el.querySelector('[data-testid="level-evidence"]')).toBeNull();
  });

  it('nothing at all when there is nothing to say: no Evidence section, level 0 without evidence, another field', () => {
    const none = [render(page([section('innovation_development', [irl()])]), IRL), render(dev([ev()], { value: 11, reportedLevel: 0 }), IRL), render(dev([ev({ innovation_readiness_related: true })]), 'evidence.items')];
    for (const el of none) {
      expect(el.querySelector('[data-testid="level-evidence"]')).toBeNull();
      expect(el.querySelector('[data-testid="level-evidence-missing"]')).toBeNull();
      expect(el.querySelector('qa-review-field-evidence')).toBeNull();
    }
  });

  it('the core use level of a package lists its step 3 evidence', () => {
    const vm = page([section('ipsr_s3_core', [coreLevel('use'), coreList('use', [packageEv({ link: USE_LINK, file_url: USE_LINK, description: 'Page 4' })])])]);
    const block = render(vm, `${CORE}.use_level`).querySelector('[data-testid="level-evidence"]')!;
    expect(block.querySelector('a')!.getAttribute('href')).toBe(USE_LINK);
    expect(text(block)).toContain('Where to find it: Page 4');
  });
});

// ---------- Current use rows of an Innovation Package ----------

describe('Review mapper: current use rows of an Innovation Package carry their evidence link', () => {
  const actors = (rows: unknown, over: Partial<AssessmentField> = {}): AssessmentField =>
    field({ key: `${CORE}.current_use.actors`, label: 'Actors', type: 'list', value: rows, labels: { actor_types: { '3': 'Farmers / (agro)pastoralists / herders / fishers' } }, subfieldLists: { actor_type: 'actor_types' }, ...over });
  const actor = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ actor_type: 3, other_actor_type: null, sex_and_age_disaggregation: true, women: null, women_youth: null, men: null, men_youth: null, how_many: 82, evidence_link: LINK, ...over });

  it('actors: each row is its text without the link, and the link beside it', () => {
    const vm = page([section('ipsr_s3_core', [actors([actor(), actor({ how_many: 5, evidence_link: USE_LINK })])])]);
    const rows = cardOf(vm, `${CORE}.current_use.actors`).linkRows!;
    expect(rows.map((r) => r.evidence)).toEqual([
      { label: LINK, href: LINK },
      { label: USE_LINK, href: USE_LINK },
    ]);
    expect(rows[0].text).toContain('Actor type: Farmers / (agro)pastoralists / herders / fishers');
    expect(rows[0].text).toContain('How many: 82');
    expect(rows[0].text).not.toContain('Evidence link');
    expect(rows[0].text).not.toContain(LINK);
  });

  it('organizations and measures: the same, with their own subfields', () => {
    const organizations = field({ key: `${CORE}.current_use.organizations`, label: 'Organizations', type: 'list', value: [{ institution_type: 46, other_institution: null, how_many: 12, graduate_students: null, evidence_link: LINK }] });
    const measures = field({ key: `${CORE}.current_use.measures`, label: 'Other quantitative measures', type: 'list', value: [{ unit_of_measure: 'hectares', quantity: 1500, evidence_link: USE_LINK }] });
    const vm = page([section('ipsr_s3_core', [organizations, measures])]);
    expect(cardOf(vm, `${CORE}.current_use.organizations`).linkRows).toEqual([{ text: 'Institution type: 46 · How many: 12', evidence: { label: LINK, href: LINK } }]);
    expect(cardOf(vm, `${CORE}.current_use.measures`).linkRows).toEqual([{ text: 'Unit of measure: hectares · Quantity: 1500', evidence: { label: USE_LINK, href: USE_LINK } }]);
  });

  it('a row with no link has none (nothing is drawn for it); one that is not http(s) keeps it as text', () => {
    const vm = page([section('ipsr_s3_core', [actors([actor({ evidence_link: null }), actor({ evidence_link: '  ' }), actor({ evidence_link: 'javascript:alert(1)' })])])]);
    expect(cardOf(vm, `${CORE}.current_use.actors`).linkRows!.map((r) => r.evidence)).toEqual([null, null, { label: 'javascript:alert(1)', href: null }]);
  });

  it('the flat text of the field is unchanged (exports and the Before / Now compare read it)', () => {
    const vm = page([section('ipsr_s3_core', [actors([actor()])])]);
    expect(cardOf(vm, `${CORE}.current_use.actors`).value).toContain(`Evidence link: ${LINK}`);
  });

  it('a list without `evidence_link` (Innovation Use current use), an empty one or one that does not apply keeps the flat text', () => {
    const plain = field({ key: 'innovation_use.current_use.actors', label: 'Actors', type: 'list', value: [{ actor_type: 3, how_many: 82 }] });
    expect(cardOf(page([section('iu_current_use', [plain])]), 'innovation_use.current_use.actors').linkRows).toBeNull();
    expect(cardOf(page([section('ipsr_s3_core', [actors([], { required: true })])]), `${CORE}.current_use.actors`).linkRows).toBeNull();
    expect(cardOf(page([section('ipsr_s3_core', [actors([actor()], { notApplicable: true })])]), `${CORE}.current_use.actors`).linkRows).toBeNull();
  });
});

describe('ReviewFieldCard: current use rows of an Innovation Package', () => {
  const KEY = `${CORE}.current_use.organizations`;
  const organizations = (rows: unknown[]): ReturnType<typeof page> => page([section('ipsr_s3_core', [field({ key: KEY, label: 'Organizations', type: 'list', value: rows })])]);
  const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ institution_type: 46, other_institution: null, how_many: 82, graduate_students: null, evidence_link: LINK, ...over });

  it('draws one row per entry with its evidence link inline, opening in a new tab', () => {
    const el = render(organizations([row(), row({ how_many: 5, evidence_link: USE_LINK })]), KEY);
    const rows = Array.from(el.querySelectorAll('[data-testid="link-row"]'));
    expect(rows.length).toBe(2);
    expect(text(rows[0])).toContain('How many: 82');
    const a = rows[0].querySelector<HTMLAnchorElement>('[data-testid="row-evidence"] a')!;
    expect(a.getAttribute('href')).toBe(LINK);
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(a.getAttribute('title')).toBe(LINK);
    expect(rows[1].querySelector('[data-testid="row-evidence"] a')!.getAttribute('href')).toBe(USE_LINK);
    expect(el.querySelectorAll(`a[href="${LINK}"]`).length).toBe(1);
  });

  it('a row with no link draws no evidence line; one that is not http(s) shows it as text', () => {
    const el = render(organizations([row({ evidence_link: null }), row({ evidence_link: 'javascript:alert(1)' })]), KEY);
    const rows = Array.from(el.querySelectorAll('[data-testid="link-row"]'));
    expect(rows[0].querySelector('[data-testid="row-evidence"]')).toBeNull();
    expect(text(rows[0])).not.toContain('Evidence');
    expect(rows[1].querySelector('a')).toBeNull();
    expect(text(rows[1].querySelector('[data-testid="row-evidence"]'))).toContain('javascript:alert(1)');
  });

  // Adversarial review, 14-dic-2026: Reporting only warns on a bad link, it saves it anyway. Before this branch the row
  // was plain text read by `textLinks` (one anchor per URL); a whole value as one href broke on these.
  it('two addresses in one evidence link draw two working anchors, never one href with a space', () => {
    const el = render(organizations([row({ evidence_link: `${LINK} ${USE_LINK}` })]), KEY);
    const anchors = Array.from(el.querySelectorAll<HTMLAnchorElement>('[data-testid="row-evidence"] a'));
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([LINK, USE_LINK]);
    expect(anchors.every((a) => a.getAttribute('target') === '_blank' && a.getAttribute('rel')?.includes('noopener'))).toBe(true);
  });

  it('an address inside text keeps the text and makes only the address an anchor', () => {
    const el = render(organizations([row({ evidence_link: `Report: ${LINK}, page 4` })]), KEY);
    const line = el.querySelector('[data-testid="row-evidence"]')!;
    const anchors = Array.from(line.querySelectorAll<HTMLAnchorElement>('a'));
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([LINK]);
    expect(text(line)).toContain('Report:');
    expect(text(line)).toContain('page 4');
  });

  // Visual review of QA-15 (ev3 shots, 14-dic-2026): "…/185065 , page 4", a space the value does not hold.
  it('reads the text around an address exactly as Reporting holds it: no space added before the comma', () => {
    const el = render(organizations([row({ evidence_link: `Report: ${LINK}, page 4` })]), KEY);
    expect(seen(el.querySelector('[data-testid="row-evidence"] qa-review-evidence-link'))).toBe(`Report: ${LINK}, page 4`);
  });

  // Visual review of QA-15 (ev3 shots, 390 px): beside "Evidence link:" the address was squeezed until its last
  // character sat alone on a line. The line wraps as a whole first: the link drops under its label at full width.
  it('the evidence line of a row wraps under its label before the link breaks', () => {
    const line = render(organizations([row()]), KEY).querySelector('[data-testid="row-evidence"]')!;
    expect(line.classList).toContain('flex-wrap');
  });
});

// ---------- Every evidence address reads whole ----------

describe('ReviewFieldCard: an evidence address is never cut, in any block', () => {
  // The handle of the visual review (390 px, 14-dic-2026), long enough to overflow a phone row.
  const LONG = `https://hdl.handle.net/10568/${'183207'.repeat(12)}`;
  const FILE = `https://cgspace.cgiar.org/server/api/core/bitstreams/${'a1b2c3d4-'.repeat(8)}content`;

  it('a current-use row: the link wraps in full beside a label that never shrinks', () => {
    const KEY = `${CORE}.current_use.actors`;
    const actors = field({ key: KEY, label: 'Actors', type: 'list', value: [{ actor_type: 3, how_many: 82, evidence_link: LONG }] });
    const line = render(page([section('ipsr_s3_core', [actors])]), KEY).querySelector('[data-testid="row-evidence"]')!;
    const a = line.querySelector<HTMLAnchorElement>('a')!;
    expectWraps(a);
    expect(a.textContent).toContain(LONG);
    expect(line.querySelector('qa-review-evidence-link')!.classList).toContain('min-w-0');
    const label = line.firstElementChild!;
    expect(text(label)).toBe('Evidence link:');
    expect(label.classList).toContain('flex-none');
  });

  it('the tag block, the level block and the complementary table: every address (link, file, text) wraps', () => {
    const tagCard = render(page([section('general_information', [tag('gender')]), section('evidence', [evidenceField([ev({ link: LONG, file_url: FILE, gender_related: true }), ev({ link: `www.${LONG.slice(8)}`, gender_related: true })])])]), 'general.gender_tag');
    const levelCard = render(page([section('innovation_development', [irl()]), section('evidence', [evidenceField([ev({ link: LONG, innovation_readiness_related: true })])])]), IRL);
    const tableCard = render(page([section('ipsr_s3_complementary', [complementary([enabler({ readiness_evidences: [packageEv({ link: LONG, file_url: LONG })] })])])]), COMPLEMENTARY);
    const addresses = [
      ...Array.from(tagCard.querySelectorAll('[data-testid="tag-evidence"] qa-review-evidence-link > *')),
      ...Array.from(levelCard.querySelectorAll('[data-testid="level-evidence"] qa-review-evidence-link > *')),
      ...Array.from(tableCard.querySelectorAll(`a[href="${LONG}"]:not([data-testid="open-link"])`)),
    ];
    expect(addresses.map((el) => el.tagName)).toEqual(['A', 'A', 'SPAN', 'A', 'A']);
    for (const el of addresses) expectWraps(el);
  });
});

// ---------- User numbers of an Innovation Use result ----------

// Santi (back lead), 14-dic-2026: outside packages the user-number rows have no `evidence_link` of their own; they read
// the result's evidence flagged `innovation_use_related` (the same entries as its use level).
const IU_ACTORS = 'innovation_use.current_use.actors';
const IU_ORGANIZATIONS = 'innovation_use.current_use.organizations';
const IU_MEASURES = 'innovation_use.current_use.measures';
const IU_NUMBERS = [IU_ACTORS, IU_ORGANIZATIONS, IU_MEASURES];
const iuActors = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: IU_ACTORS, label: 'Actors', type: 'list', value: [{ actor_type: 3, other_actor_type: null, sex_and_age_disaggregation: true, women: null, women_youth: null, men: null, men_youth: null, how_many: 82 }], labels: { actor_types: { '3': 'Farmers / (agro)pastoralists / herders / fishers' } }, subfieldLists: { actor_type: 'actor_types' }, ...over });
const iuOrganizations = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: IU_ORGANIZATIONS, label: 'Organizations', type: 'list', value: [{ institution_type: 46, other_institution: null, how_many: 12, graduate_students: null }], ...over });
const iuMeasures = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: IU_MEASURES, label: 'Other quantitative measures of innovation use (e.g. # of hectares)', type: 'list', value: [{ unit_of_measure: 'hectares', quantity: 1500 }], ...over });
const iuNumbers = (over: Partial<AssessmentField> = {}): AssessmentSection => section('iu_current_use', [iuActors(over), iuOrganizations(over), iuMeasures(over)]);

describe('Review mapper: the evidence of the user numbers of an Innovation Use result', () => {
  it('actors, organizations and measures list the evidences flagged for innovation use, not the others', () => {
    const vm = page([iuNumbers(), section('evidence', [evidenceField([ev({ innovation_readiness_related: true }), ev({ link: USE_LINK, innovation_use_related: true, description: 'Table 2' }), ev({ link: 'https://other.org', gender_related: true })])])]);
    for (const key of IU_NUMBERS) {
      expect(cardOf(vm, key).useNumbersEvidence).toEqual([{ label: USE_LINK, href: USE_LINK, also: null, isPrivate: false, where: 'Table 2' }]);
      // Their rows have no link of their own: the flat text stays, no row-by-row links.
      expect(cardOf(vm, key).linkRows).toBeNull();
      expect(cardOf(vm, key).levelEvidence).toBeNull();
    }
  });

  it('evidence read, none flagged for use: an empty list (one quiet line on the card)', () => {
    const vm = page([iuNumbers(), section('evidence', [evidenceField([ev({ innovation_readiness_related: true })])])]);
    for (const key of IU_NUMBERS) expect(cardOf(vm, key).useNumbersEvidence).toEqual([]);
  });

  it('no Evidence section, one that cannot be read, or an empty one Reporting does not require: nothing', () => {
    for (const key of IU_NUMBERS) expect(cardOf(page([iuNumbers()]), key).useNumbersEvidence).toBeNull();
    for (const e of [evidenceField(null), evidenceField('a link'), evidenceField([ev({ innovation_use_related: true })], { notApplicable: true }), evidenceField([], { required: false })]) {
      for (const key of IU_NUMBERS) expect(cardOf(page([iuNumbers(), section('evidence', [e])]), key).useNumbersEvidence).toBeNull();
    }
  });

  it('a number field with no rows, only blank rows, or that does not apply has no evidence block', () => {
    const evidence = section('evidence', [evidenceField([ev({ innovation_use_related: true })])]);
    for (const over of [{ value: [] }, { value: null }, { value: [{ unit_of_measure: null, quantity: null }] }, { notApplicable: true }] as Partial<AssessmentField>[]) {
      for (const key of IU_NUMBERS) expect(cardOf(page([iuNumbers(over), evidence]), key).useNumbersEvidence).toBeNull();
    }
  });

  it('the use level keeps its own block; the 2030 projection and "Other fields" take none', () => {
    const projection = field({ key: 'innovation_use.projection_2030.actors', label: 'Actors', type: 'list', value: [{ actor_type: 3, how_many: 500 }] });
    const vm = page([section('iu_use_level', [iul()]), section('iu_projection_2030', [projection]), section('evidence', [evidenceField([ev({ link: USE_LINK, innovation_use_related: true })])])], [iuActors()]);
    expect(cardOf(vm, IUL).useNumbersEvidence).toBeNull();
    expect(cardOf(vm, IUL).levelEvidence?.map((i) => i.label)).toEqual([USE_LINK]);
    expect(cardOf(vm, 'innovation_use.projection_2030.actors').useNumbersEvidence).toBeNull();
    expect(cardOf(vm, IU_ACTORS).useNumbersEvidence).toBeNull();
  });
});

describe('ReviewFieldCard: evidence of the user numbers of an Innovation Use result', () => {
  const use = (items: unknown[]) => page([iuNumbers(), section('evidence', [evidenceField(items)])]);

  it('lists the evidence flagged for use under each number field, in the shared block: a link that opens in a new tab', () => {
    for (const key of IU_NUMBERS) {
      const el = render(use([ev({ link: USE_LINK, innovation_use_related: true, description: 'Table 2', is_public_file: false })]), key);
      const block = el.querySelector('qa-review-field-evidence [data-testid="numbers-evidence"]')!;
      expect(text(block)).toContain('Evidence for these numbers');
      const a = block.querySelector<HTMLAnchorElement>('a')!;
      expect(a.getAttribute('href')).toBe(USE_LINK);
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toContain('noopener');
      expectWraps(a);
      expect(text(block)).toContain('(Private)');
      expect(text(block)).toContain('Where to find it: Table 2');
      expect(el.querySelector('[data-testid="numbers-evidence-missing"]')).toBeNull();
      expect(el.querySelector('[data-testid="level-evidence"]')).toBeNull();
    }
  });

  it('evidence read and none flagged for use: one quiet line, not the amber notice of a tag', () => {
    const el = render(use([ev({ innovation_readiness_related: true })]), IU_ORGANIZATIONS);
    const line = el.querySelector('[data-testid="numbers-evidence-missing"]')!;
    expect(text(line)).toBe('No evidence flagged for innovation use in Reporting.');
    expect(line.className).not.toContain('st-editing');
    expect(el.querySelector('[data-testid="numbers-evidence"]')).toBeNull();
  });

  it('an address that is not http(s) is text, never an anchor', () => {
    const block = render(use([ev({ link: 'javascript:alert(1)', innovation_use_related: true })]), IU_MEASURES).querySelector('[data-testid="numbers-evidence"]')!;
    expect(block.querySelectorAll('a').length).toBe(0);
    expect(text(block)).toContain('javascript:alert(1)');
  });

  it('nothing at all when the Evidence section cannot be read', () => {
    const el = render(page([iuNumbers()]), IU_ACTORS);
    expect(el.querySelector('qa-review-field-evidence')).toBeNull();
  });
});
