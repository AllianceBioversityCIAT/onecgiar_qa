import { TestBed } from '@angular/core/testing';
import type { AssessmentField } from '../../../core/api/assessment.models';
import { field } from './review.api-fixture';
import { toTocVm } from './review.mapper';
import { ReviewTocSection } from './review-toc-section';

// F-064 on the Theory of Change: the field's first card shows the field card's Before / Now block (Before struck
// through, Now with the card's own chain), only when the value really changed.
const LABELS = { toc_levels: { '2': 'Outcome' }, toc_results: { '801': 'Seed policy adopted', '802': 'Seed sold' } };
const entry = (toc_result: number) => ({ level: 2, toc_result, target: 10, contribution_to_target: 4 });
const entries = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: 'toc.entries', label: 'ToC contributions', type: 'list', value: [entry(801), entry(802)], labels: LABELS, updated: true, ...over });

const render = (...fields: AssessmentField[]): HTMLElement => {
  const fixture = TestBed.createComponent(ReviewTocSection);
  fixture.componentRef.setInput('groups', toTocVm(fields, false).groups);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
};

describe('ReviewTocSection: Before / Now (F-064)', () => {
  it('shows Before struck through and Now with the chain on the first card of an updated field with `previous`', () => {
    const el = render(entries({ previous: { value: [entry(802)], labels: null, notApplicable: false } }));
    const before = el.querySelectorAll('[data-testid="before-value"]');
    expect(before).toHaveLength(1);
    expect(before[0].classList).toContain('line-through');
    expect(before[0].classList).toContain('whitespace-pre-line');
    expect(before[0].textContent).toContain('Output/Outcome: Seed sold');
    const now = el.querySelector('[data-testid="now-value"]')!;
    expect(now.textContent).toContain('Seed policy adopted');
    // The block sits on the first card only; the second card keeps its plain chain.
    const cards = el.querySelectorAll('[id^="review-field-toc.entries"]');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('Before');
    expect(cards[1].querySelector('[data-testid="before-value"]')).toBeNull();
    expect(cards[1].textContent).toContain('Seed sold');
  });

  it('shows no Before / Now with no previous snapshot, nor when the previous value reads the same', () => {
    for (const el of [render(entries()), render(entries({ previous: { value: [entry(801), entry(802)], labels: null, notApplicable: false } }))]) {
      expect(el.querySelector('[data-testid="before-value"]')).toBeNull();
      expect(el.querySelector('[data-testid="now-value"]')).toBeNull();
      expect(el.textContent).toContain('Seed policy adopted');
    }
  });

  it('an answer card reads Before No / Now Yes', () => {
    const el = render(
      field({ key: 'toc.planned_result', label: 'Mapped to a ToC KPI?', type: 'boolean', mode: 'view', value: true, updated: true, previous: { value: false, labels: null, notApplicable: false } }),
    );
    expect(el.querySelector('[data-testid="before-value"]')?.textContent?.trim()).toBe('No');
    expect(el.querySelector('[data-testid="now-value"]')?.textContent).toContain('Yes');
  });
});
