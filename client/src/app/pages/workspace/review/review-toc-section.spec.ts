import { TestBed } from '@angular/core/testing';
import type { AssessmentField } from '../../../core/api/assessment.models';
import { field } from './review.api-fixture';
import { toTocVm } from './review.mapper';
import { ReviewTocSection } from './review-toc-section';

// F-064 on the Theory of Change: a contribution card keeps its chain and numbers where they are and adds, right under
// each changed subfield only, a small struck-through "Before: <old>" line (the field card's Before tokens). A new entry
// carries a "New contribution" tag; the entries gone sit in one "Removed in Reporting Tool:" block at the end.
const LABELS = { toc_levels: { '2': 'Outcome' }, toc_results: { '801': 'Seed policy adopted', '802': 'Seed sold' } };
const entry = (toc_result: number, over: Record<string, unknown> = {}) => ({
  level: 2,
  toc_result,
  hlo_statement: toc_result === 801 ? 'Policy adopted by the ministry' : 'More seed sold',
  target: 10,
  contribution_to_target: 4,
  ...over,
});
const entries = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: 'toc.entries', label: 'ToC contributions', type: 'list', value: [entry(801)], labels: LABELS, updated: true, ...over });
const was = (value: unknown) => ({ value, labels: null, notApplicable: false });

const render = (...fields: AssessmentField[]): HTMLElement => {
  const fixture = TestBed.createComponent(ReviewTocSection);
  const vm = toTocVm(fields, false);
  fixture.componentRef.setInput('groups', vm.groups);
  fixture.componentRef.setInput('removed', vm.removed);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
};
const befores = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('[data-testid="before-value"]')].map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim());

describe('ReviewTocSection: Before per ToC subfield (F-064)', () => {
  it('only Target and Contribution changed: a Before line under each number, no panel, chain untouched', () => {
    const el = render(entries({ previous: was([entry(801, { target: 35, contribution_to_target: 17 })]) }));
    expect(befores(el)).toEqual(['Before: 17', 'Before: 35']);
    // Struck-through old value in the field card's Before tokens.
    const old = el.querySelector('[data-testid="before-value"] .line-through')!;
    expect(old.classList).toContain('text-(--text-4)');
    expect(old.textContent?.trim()).toBe('17');
    // No grey Before / Now panel any more: no Now label, no surface-5 block.
    expect(el.querySelector('[data-testid="now-value"]')).toBeNull();
    expect(el.querySelector('.bg-\\(--surface-5\\)')).toBeNull();
    // The Before sits inside the number's own cell, under the current number.
    const target = [...el.querySelectorAll('[data-testid="toc-number"]')].find((n) => n.textContent?.includes('Indicator target'))!;
    expect(target.textContent).toContain('10');
    expect(target.querySelector('[data-testid="before-value"]')?.textContent).toContain('35');
  });

  it('the statement changed: one Before under the statement link', () => {
    const el = render(entries({ previous: was([entry(801, { hlo_statement: 'Policy drafted' })]) }));
    expect(befores(el)).toEqual(['Before: Policy drafted']);
    const link = el.querySelector('[data-testid="before-value"]')!.closest('[data-testid="toc-link"]')!;
    expect(link.textContent).toContain('Outcome Statement');
    expect(link.textContent).toContain('Policy adopted by the ministry');
  });

  it('an entry added: "New contribution" tag on it only', () => {
    const el = render(entries({ value: [entry(801), entry(802)], previous: was([entry(801)]) }));
    const cards = el.querySelectorAll('[id^="review-field-toc.entries"]');
    expect(cards[0].querySelector('[data-testid="toc-new"]')).toBeNull();
    expect(cards[1].querySelector('[data-testid="toc-new"]')?.textContent?.trim()).toBe('New contribution');
    expect(befores(el)).toEqual([]);
  });

  it('an entry removed: one "Removed in Reporting Tool:" block, statement struck through', () => {
    const el = render(entries({ previous: was([entry(801), entry(802)]) }));
    const block = el.querySelector('[data-testid="toc-removed"]')!;
    expect(block.textContent).toContain('Removed in Reporting Tool:');
    const item = block.querySelector('li')!;
    expect(item.textContent?.trim()).toBe('More seed sold');
    expect(item.classList).toContain('line-through');
  });

  it('nothing extra with no previous, with the previous equal, or reordered', () => {
    for (const el of [
      render(entries()),
      render(entries({ previous: was([entry(801)]) })),
      render(entries({ value: [entry(802), entry(801)], previous: was([entry(801), entry(802)]) })),
    ]) {
      expect(befores(el)).toEqual([]);
      expect(el.querySelector('[data-testid="toc-new"]')).toBeNull();
      expect(el.querySelector('[data-testid="toc-removed"]')).toBeNull();
      expect(el.textContent).toContain('Seed policy adopted');
    }
  });

  it('an answer card keeps Before No / Now Yes', () => {
    const el = render(
      field({ key: 'toc.planned_result', label: 'Mapped to a ToC KPI?', type: 'boolean', mode: 'view', value: true, updated: true, previous: was(false) }),
    );
    expect(el.querySelector('[data-testid="before-value"]')?.textContent?.trim()).toBe('No');
    expect(el.querySelector('[data-testid="now-value"]')?.textContent).toContain('Yes');
  });
});

// F-068 / F-011: a contribution card carries Approve / Add comment on its title row, like a field card, not under the
// chain (on a phone the Approve sat under the fixed footer and needed a scroll).
describe('ReviewTocSection: actions on the title row (F-068)', () => {
  const renderWritable = (): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewTocSection);
    const vm = toTocVm([entries({ actionable: true, core: true })], true);
    fixture.componentRef.setInput('groups', vm.groups);
    fixture.componentRef.setInput('removed', vm.removed);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('the buttons share the row with the card name, on its right, before the chain', () => {
    const el = renderWritable();
    const card = el.querySelector<HTMLElement>('[id="review-field-toc.entries"]')!;
    const head = card.querySelector<HTMLElement>('[data-testid="toc-card-head"]')!;
    expect(head).not.toBeNull();
    expect(head.querySelector('qa-review-card-actions')).not.toBeNull();
    expect(head.textContent).toContain('Approve');
    // The chain is below the row, not inside it, and the actions are not repeated under it.
    expect(head.querySelector('[data-testid="toc-link"]')).toBeNull();
    expect(card.querySelectorAll('[data-comments-button]')).toHaveLength(1);
    const chain = card.querySelector('[data-testid="toc-link"]')!;
    expect(head.compareDocumentPosition(chain) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Léa 2.4: the comments button sits on the name side, after the state chips; Approve stays on the right', () => {
    const head = renderWritable().querySelector<HTMLElement>('[data-testid="toc-card-head"]')!;
    const nameRow = head.firstElementChild as HTMLElement;
    const button = head.querySelector('[data-comments-button]')!;
    expect(nameRow.contains(button)).toBe(true);
    const right = head.lastElementChild as HTMLElement;
    expect(right.textContent).toContain('Approve');
    expect(right.querySelector('[data-comments-button]')).toBeNull();
  });

  it('wraps like the field card: on a phone the actions drop under the name, no fixed heights', () => {
    const head = renderWritable().querySelector<HTMLElement>('[data-testid="toc-card-head"]')!;
    expect(head.classList).toContain('flex-wrap');
    expect(head.classList).toContain('justify-between');
    const nameRow = head.firstElementChild as HTMLElement;
    expect(nameRow.classList).toContain('max-sm:basis-full');
    expect(head.lastElementChild!.classList).toContain('max-sm:justify-start');
  });

  it('read only: no actions anywhere on the card', () => {
    const el = render(entries());
    expect(el.querySelector('qa-review-card-actions')).toBeNull();
  });
});
