import { TestBed } from '@angular/core/testing';
import type { AssessmentField, AssessmentSection } from '../../../core/api/assessment.models';
import { field, viewFixture } from './review.api-fixture';
import { ReviewFieldCard } from './review-field-card';
import { toReviewVm } from './review.mapper';

// F-028: the evidence a Principal Impact Area tag needs, under the tag; and the "tagged for" chips in Evidence.
const TAG_LEVELS = { tag_levels: { '1': 'Not targeted', '2': 'Significant', '3': 'Principal' } };
const LINK = 'https://smallreservoirsghana.iwmitest.org/#/';

const tag = (area: string, value: string | null): AssessmentField =>
  field({ key: `general.${area}_tag`, label: 'Tag', value, labels: TAG_LEVELS, type: 'select' });

const evidence = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: 0,
  link: LINK,
  file_url: null,
  is_public_file: true,
  description: null,
  environment_related: true,
  innovation_development_related: true,
  gender_related: false,
  knowledge_product_related_flag: null,
  ...over,
});

const evidenceField = (items: unknown): AssessmentField => field({ key: 'evidence.items', label: 'Evidence', value: items, type: 'list' });

const page = (general: AssessmentField[], evidenceFields: AssessmentField[] | null) => {
  const sections: AssessmentSection[] = [{ key: 'general_information', label: 'General information', fields: general }];
  if (evidenceFields) sections.push({ key: 'evidence', label: 'Evidence', fields: evidenceFields });
  return toReviewVm(viewFixture({ sections, other: [] }));
};
const byLabel = (vm: ReturnType<typeof page>, section: string) => vm.sections.find((s) => s.key === section)!.fields[0];

describe('Review mapper: evidence under a Principal tag (F-028)', () => {
  it('Principal with one tagged evidence lists it', () => {
    const vm = page([tag('environment', '3')], [evidenceField([evidence(), evidence({ link: 'https://x', environment_related: false })])]);
    const f = byLabel(vm, 'general_information');
    expect(f.tagEvidence?.area).toBe('Environmental health and biodiversity');
    expect(f.tagEvidence?.items.map((i) => i.label)).toEqual([LINK]);
  });

  it('Principal with two tagged evidences lists both', () => {
    const vm = page([tag('environment', '3')], [evidenceField([evidence(), evidence({ link: 'https://b', is_public_file: false })])]);
    const items = byLabel(vm, 'general_information').tagEvidence!.items;
    expect(items.map((i) => [i.label, i.isPrivate])).toEqual([[LINK, false], ['https://b', true]]);
  });

  it('Principal with none tagged says so (items empty)', () => {
    const vm = page([tag('gender', '3')], [evidenceField([evidence()])]);
    expect(byLabel(vm, 'general_information').tagEvidence).toEqual({ area: 'Gender equality, youth and social inclusion', items: [] });
  });

  it('Principal with an empty evidence section says so too', () => {
    const vm = page([tag('gender', '3')], [evidenceField([])]);
    expect(byLabel(vm, 'general_information').tagEvidence?.items).toEqual([]);
  });

  it('Significant and Not targeted show nothing', () => {
    expect(byLabel(page([tag('environment', '2')], [evidenceField([evidence()])]), 'general_information').tagEvidence).toBeNull();
    expect(byLabel(page([tag('environment', '1')], [evidenceField([evidence()])]), 'general_information').tagEvidence).toBeNull();
  });

  it('a result with no evidence section (Innovation Package) shows nothing, not a warning', () => {
    expect(byLabel(page([tag('environment', '3')], null), 'general_information').tagEvidence).toBeNull();
  });

  it('a field that is not an Impact Area tag shows nothing', () => {
    const vm = page([field({ key: 'general.title', label: 'Title', value: '3' })], [evidenceField([evidence()])]);
    expect(byLabel(vm, 'general_information').tagEvidence).toBeNull();
  });

  it('absent or null flags tag nothing and do not break', () => {
    const vm = page([tag('environment', '3')], [evidenceField([{ link: LINK }, evidence({ environment_related: null })])]);
    expect(byLabel(vm, 'general_information').tagEvidence?.items).toEqual([]);
  });
});

describe('Review mapper: chips of an evidence (F-028)', () => {
  it('each evidence carries its tagged-for names, and its text still has no flags', () => {
    const vm = page([], [evidenceField([evidence(), evidence({ link: 'https://k', environment_related: false, innovation_development_related: false, knowledge_product_related_flag: true })])]);
    const rows = byLabel(vm, 'evidence').evidenceRows!;
    expect(rows.map((r) => r.tags)).toEqual([['Environmental health and biodiversity', 'Innovation Development'], ['Knowledge Product']]);
    expect(rows[0].text).toContain(LINK);
    expect(rows[0].text).not.toContain('related');
  });

  it('an evidence with null or absent flags has no chips', () => {
    const rows = byLabel(page([], [evidenceField([{ link: LINK, is_public_file: true, gender_related: null }])]), 'evidence').evidenceRows!;
    expect(rows[0].tags).toEqual([]);
  });

  it('a field that is not an evidence has no rows', () => {
    expect(byLabel(page([field({ key: 'general.title', label: 'T', value: ['a', 'b'] })], null), 'general_information').evidenceRows).toBeNull();
  });
});

describe('ReviewFieldCard: F-028', () => {
  const render = (general: AssessmentField[], ev: AssessmentField[] | null, section: string): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', byLabel(page(general, ev), section));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the evidence of a Principal tag as a link that opens in a new tab, with Private and Where to find it', () => {
    const el = render([tag('environment', '3')], [evidenceField([evidence({ description: 'Table 3', is_public_file: false })])], 'general_information');
    const a = el.querySelector<HTMLAnchorElement>('[data-testid="tag-evidence"] a')!;
    expect(a.getAttribute('href')).toBe(LINK);
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    const text = el.querySelector('[data-testid="tag-evidence"]')!.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Evidence for this tag');
    expect(text).toContain('(Private)');
    expect(text).toContain('Where to find it: Table 3');
  });

  it('warns when a Principal tag has no evidence tagged', () => {
    const el = render([tag('gender', '3')], [evidenceField([evidence()])], 'general_information');
    expect(el.querySelector('[data-testid="tag-evidence-missing"]')!.textContent).toContain('No evidence tagged for this Impact Area in Reporting.');
    expect(el.querySelector('[data-testid="tag-evidence"]')).toBeNull();
  });

  it('shows neither for Significant or when the result has no evidence section', () => {
    for (const el of [render([tag('gender', '2')], [evidenceField([evidence()])], 'general_information'), render([tag('gender', '3')], null, 'general_information')]) {
      expect(el.querySelector('[data-testid="tag-evidence"]')).toBeNull();
      expect(el.querySelector('[data-testid="tag-evidence-missing"]')).toBeNull();
    }
  });

  it('shows a chip per tagged flag in the Evidence section, with the link still clickable', () => {
    const el = render([], [evidenceField([evidence({ knowledge_product_related_flag: true })])], 'evidence');
    const chips = Array.from(el.querySelectorAll('[data-testid="evidence-chip"]')).map((c) => c.textContent!.trim());
    expect(chips).toEqual(['Environmental health and biodiversity', 'Innovation Development', 'Knowledge Product']);
    expect(el.querySelector('a')!.getAttribute('href')).toBe(LINK);
  });

  it('an evidence without flags shows its text and no chips', () => {
    const el = render([], [evidenceField([{ link: LINK, is_public_file: true }])], 'evidence');
    expect(el.querySelectorAll('[data-testid="evidence-chip"]').length).toBe(0);
    expect(el.textContent).toContain(LINK);
  });
});
