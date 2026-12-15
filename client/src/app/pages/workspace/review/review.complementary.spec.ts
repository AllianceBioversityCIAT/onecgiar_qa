import { TestBed } from '@angular/core/testing';
import type { AssessmentField } from '../../../core/api/assessment.models';
import { field, viewFixture } from './review.api-fixture';
import { ReviewComplementaryTable } from './review-complementary-table';
import { ReviewFieldCard } from './review-field-card';
import { toReviewVm } from './review.mapper';

// F-066: the "Complementary innovations / enablers / solutions" field of an Innovation Package, as a table.
const KEY = 'ipsr_step_3.complementary_components';
const LABELS = {
  readiness_levels: { '17': 'Semi-Controlled Testing', '18': 'Prototype' },
  use_levels: { '4': 'Partners', '5': 'Project Team' },
};
const link = (url: string, description: string | null = null): Record<string, unknown> => ({ evidence_source: 0, link: url, file_url: url, is_public_file: null, file_name: null, description });
const entry = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  current_readiness_level: null,
  current_use_level: null,
  readiness_level: 17,
  readiness_level_number: 6,
  readiness_evidences: [link('https://hdl.handle.net/10568/185065', 'Test evidence for the readiness level.')],
  use_level: 4,
  use_level_number: 3,
  use_evidences: [link('https://hdl.handle.net/10568/181712', 'Test evidence for the use level.')],
  ...over,
});
const complementary = (value: unknown, over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: KEY, label: 'Complementary innovations/ enablers/ solutions', type: 'list', value, labels: LABELS, subfieldLists: { readiness_level: 'readiness_levels', use_level: 'use_levels' }, ...over });
/** The address text link of an evidence row (not its open icon). */
const TEXT_LINK = 'a:not([data-testid="open-link"])';
const vmOf = (f: AssessmentField, over = {}) =>
  toReviewVm(viewFixture({ sections: [{ key: 'ipsr_s3_complementary', label: 'Complementary', fields: [f] }], other: [], ...over })).sections[0].fields[0];

describe('Review mapper: complementary innovations (F-066)', () => {
  it('this field alone carries the entries; the flat text stays beside them', () => {
    const f = vmOf(complementary([entry(), entry({ readiness_level: 18, readiness_level_number: 7 })]));
    expect(f.complementary?.map((e) => e.n)).toEqual([1, 2]);
    expect(f.complementary![1].readiness).toMatchObject({ level: 7, name: 'Prototype' });
    expect(f.value).toContain('Readiness level');
    expect(vmOf(field({ key: 'ipsr_step_3.other_list', label: 'Other', type: 'list', value: [entry()], labels: LABELS })).complementary).toBeNull();
  });

  it('is null (flat text) when the field is not applicable, empty or not a list of entries', () => {
    expect(vmOf(complementary([entry()], { notApplicable: true })).complementary).toBeNull();
    expect(vmOf(complementary([], { required: true })).complementary).toBeNull();
    expect(vmOf(complementary('plain text')).complementary).toBeNull();
  });

  it('keeps Approve and Add comment on the card of a writable view', () => {
    const f = vmOf(complementary([entry()]));
    expect(f.actions).toMatchObject({ approve: true, secondary: true, secondaryLabel: 'Add comment' });
  });
});

describe('ReviewFieldCard: complementary innovations table (F-066)', () => {
  const render = (f: AssessmentField): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', vmOf(f));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const clean = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('draws a numbered row per innovation with n / 9, the level name and the evidence on each side', () => {
    const el = render(complementary([entry(), entry({ readiness_level: 18, readiness_level_number: 7, use_level: 5, use_level_number: 2 })]));
    const rows = el.querySelectorAll('[data-testid="complementary-row"]');
    expect(rows.length).toBe(2);
    expect(clean(rows[0])).toContain('01');
    expect(clean(rows[0].querySelector('[data-testid="readiness"]'))).toContain('6 / 9');
    expect(clean(rows[0].querySelector('[data-testid="readiness"]'))).toContain('Semi-Controlled Testing');
    expect(clean(rows[0].querySelector('[data-testid="use"]'))).toContain('3 / 9');
    expect(clean(rows[1].querySelector('[data-testid="use"]'))).toContain('Project Team');
    expect(clean(rows[0])).toContain('Where to find it');
    expect(clean(rows[0])).toContain('Test evidence for the use level.');
    expect(clean(el.querySelector('[data-testid="complementary-count"]'))).toBe('2 entries');
    // The flat text run is gone for this field.
    expect(clean(el)).not.toContain('Readiness level number');
  });

  it('draws a 9-dot meter filled to the level, hidden from assistive tech, and level 0 as 0 / 9 with no dot filled', () => {
    const el = render(complementary([entry({ readiness_level_number: 0 })]));
    const meter = el.querySelector('[data-testid="readiness"] [data-testid="meter"]')!;
    expect(meter.getAttribute('aria-hidden')).toBe('true');
    expect(meter.children.length).toBe(9);
    expect(meter.querySelectorAll('[data-on="true"]').length).toBe(0);
    expect(clean(el.querySelector('[data-testid="readiness"]'))).toContain('0 / 9');
    expect(el.querySelector('[data-testid="readiness"] .qa-tag')!.classList.contains('qa-tag--ok')).toBe(false);
    const six = render(complementary([entry()])).querySelector('[data-testid="readiness"] [data-testid="meter"]')!;
    expect(six.querySelectorAll('[data-on="true"]').length).toBe(6);
  });

  it('opens each evidence link in a new tab and offers a copy button that names what it copies', () => {
    const el = render(complementary([entry()]));
    const a = el.querySelector<HTMLAnchorElement>('[data-testid="readiness"] a')!;
    expect(a.getAttribute('href')).toBe('https://hdl.handle.net/10568/185065');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    const copy = el.querySelector<HTMLButtonElement>('[data-testid="readiness"] button')!;
    expect(copy.getAttribute('aria-label')).toBe('Copy link hdl.handle.net/10568/185065');
  });

  // QA-15 (14-dic-2026), class `link-href-from-unvalidated-text` (6cbe611d fixed it in the evidence blocks, not here):
  // the evidence of a complementary innovation / enabler with two addresses was one anchor whose href held both.
  it('two addresses in one evidence draw two working anchors, never one href with a space', () => {
    const two = 'https://hdl.handle.net/10568/185065 https://hdl.handle.net/10568/181712';
    const el = render(complementary([entry({ readiness_evidences: [link(two)] })]));
    const anchors = Array.from(el.querySelectorAll<HTMLAnchorElement>(`[data-testid="readiness"] ${TEXT_LINK}`));
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['https://hdl.handle.net/10568/185065', 'https://hdl.handle.net/10568/181712']);
    expect(anchors.every((a) => a.getAttribute('target') === '_blank' && a.getAttribute('rel')?.includes('noopener'))).toBe(true);
    expect(anchors.every((a) => a.closest('.wrap-anywhere') !== null)).toBe(true);
  });

  // QA-15 visual review (14-dic-2026): two stacked addresses shared ONE copy button (it copied both, with the space)
  // and had no open-in-new-tab icon. Each address gets its own open icon and its own copy, named after it.
  it('two addresses in one evidence: each one its own open icon and its own copy button, named after it', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => (written.push(t), Promise.resolve()) } });
    const two = 'https://hdl.handle.net/10568/185065 https://hdl.handle.net/10568/181712';
    const fixture = TestBed.createComponent(ReviewComplementaryTable);
    fixture.componentRef.setInput('entries', vmOf(complementary([entry({ readiness_evidences: [link(two)] })])).complementary);
    fixture.detectChanges();
    const side = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="readiness"]')!;
    const pair = Array.from(side.querySelectorAll('[data-testid="evidence-address"]'));
    const anchors = pair.map((r) => r.querySelector<HTMLAnchorElement>(TEXT_LINK)!);
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['https://hdl.handle.net/10568/185065', 'https://hdl.handle.net/10568/181712']);
    expect(anchors.every((a) => clean(a.querySelector('.sr-only')) === '(opens in a new tab)')).toBe(true);
    // The open icon of each address goes to that same address, in a new tab, and is no second tab stop.
    const opens = pair.map((r) => r.querySelector<HTMLAnchorElement>('[data-testid="open-link"]')!);
    expect(opens.map((a) => a.getAttribute('href'))).toEqual(anchors.map((a) => a.getAttribute('href')));
    expect(opens.every((a) => a.target === '_blank' && a.rel.includes('noopener') && a.tabIndex === -1 && a.getAttribute('aria-hidden') === 'true')).toBe(true);
    const copies = pair.map((r) => r.querySelector<HTMLButtonElement>('button')!);
    expect(copies.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Copy link https://hdl.handle.net/10568/185065',
      'Copy link https://hdl.handle.net/10568/181712',
    ]);
    // Each copy button sits right after its own address.
    expect(anchors.every((a, i) => a.compareDocumentPosition(copies[i]) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(copies[1].compareDocumentPosition(anchors[0]) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    copies[1].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(written).toEqual(['https://hdl.handle.net/10568/181712']);
    // Only the copied one turns into a check.
    expect(copies.map((b) => b.querySelector('path')?.getAttribute('d') === 'M20 6 9 17l-5-5')).toEqual([false, true]);
    expect(side.querySelector('[role="status"]')!.textContent).toContain('Copied the link https://hdl.handle.net/10568/181712');
  });

  // qa-visual FAIL (390 px, font x2): the open icon and the copy button wrapped onto a line of their own with the tail of
  // the address ("65 ⧉ ⎘"). Each address is one row: its text wraps in its own column, its two actions together at the end.
  it('each address is one row: text in a shrinking column, open + copy together in a column that never shrinks', () => {
    const two = 'https://hdl.handle.net/10568/185065 https://hdl.handle.net/10568/181712';
    const el = render(complementary([entry({ readiness_evidences: [link(two)] })]));
    const rows = Array.from(el.querySelectorAll('[data-testid="readiness"] [data-testid="evidence-address"]'));
    expect(rows.length).toBe(2);
    for (const row of rows) {
      expect(row.classList.contains('flex')).toBe(true);
      const [text, actions] = Array.from(row.children);
      expect(text.classList.contains('min-w-0') && text.classList.contains('wrap-anywhere')).toBe(true);
      expect(text.querySelectorAll('a').length).toBe(1);
      expect(actions.classList.contains('flex-none')).toBe(true);
      expect(actions.querySelectorAll('[data-testid="open-link"]').length).toBe(1);
      expect(actions.querySelectorAll('button').length).toBe(1);
    }
  });

  it('an address inside text keeps the text and makes only the address an anchor', () => {
    const el = render(complementary([entry({ use_evidences: [link('Report: https://hdl.handle.net/10568/181712, page 4')] })]));
    const use = el.querySelector('[data-testid="use"]')!;
    expect(Array.from(use.querySelectorAll(TEXT_LINK)).map((a) => a.getAttribute('href'))).toEqual(['https://hdl.handle.net/10568/181712']);
    expect(clean(use)).toContain('Report:');
    expect(clean(use)).toContain('page 4');
    // Read as Reporting holds it (ev3 shots: "…/181712 , page 4" had a space the value does not hold), and the text
    // around the address stays on its row, before its actions (no orphan copy button with ", page 4" at 390 px).
    const row = Array.from(use.querySelectorAll('[data-testid="evidence-address"]')).at(-1)!;
    const value = row.children[0].cloneNode(true) as Element;
    value.querySelectorAll('.sr-only').forEach((n) => n.remove());
    expect(clean(value)).toBe('Report: https://hdl.handle.net/10568/181712, page 4');
  });

  it('copies the full address and announces it', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => (written.push(t), Promise.resolve()) } });
    const fixture = TestBed.createComponent(ReviewComplementaryTable);
    fixture.componentRef.setInput('entries', vmOf(complementary([entry()])).complementary);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="readiness"] button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(written).toEqual(['https://hdl.handle.net/10568/185065']);
    expect(el.querySelector('[role="status"]')!.textContent).toContain('Copied');
  });

  it('OQ-1: shows the current level as a secondary line only when it differs', () => {
    const differs = render(complementary([entry({ current_readiness_level: 18 })]));
    expect(clean(differs.querySelector('[data-testid="readiness"]'))).toContain('Current situation: Prototype');
    const same = render(complementary([entry({ current_readiness_level: 17 })]));
    expect(clean(same.querySelector('[data-testid="readiness"]'))).not.toContain('Current situation');
  });

  it('says a side has no level or no evidence in words, never a blank', () => {
    const el = render(complementary([entry({ use_level: null, use_level_number: null, use_evidences: [] })]));
    const use = clean(el.querySelector('[data-testid="use"]'));
    expect(use).toContain('No level reported');
    expect(use).toContain('No evidence');
  });

  it('keeps Approve and Add comment under the table', () => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', vmOf(complementary([entry()])));
    fixture.detectChanges();
    const names = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).map((b) => clean(b));
    expect(names.some((n) => /Approve|Add comment/.test(n))).toBe(true);
  });

  it('falls back to the flat text when the value has no entries', () => {
    const el = render(complementary('Some text'));
    expect(el.querySelector('[data-testid="complementary-row"]')).toBeNull();
    expect(clean(el)).toContain('Some text');
  });
});

// QA-15: the row header names the complementary innovation / enabler / solution behind each entry.
describe('Review: complementary entries named by the back (QA-15)', () => {
  const NAMES = [
    { resultId: 101, label: 'P-101 - Seed kit' },
    { resultId: 102, label: null },
  ];
  const render = (f: AssessmentField): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', vmOf(f));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const clean = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('the mapper hands the names to the entries', () => {
    const f = vmOf(complementary([entry(), entry()], { entryElements: NAMES }));
    expect(f.complementary?.map((e) => e.element)).toEqual(['P-101 - Seed kit', '102']);
  });

  it('draws the name in each row, with the number kept', () => {
    const rows = render(complementary([entry(), entry()], { entryElements: NAMES })).querySelectorAll('[data-testid="complementary-row"]');
    expect(clean(rows[0].querySelector('[data-testid="complementary-name"]'))).toBe('P-101 - Seed kit');
    expect(clean(rows[1].querySelector('[data-testid="complementary-name"]'))).toBe('102');
    expect(clean(rows[0])).toContain('01');
  });

  it('without the key the rows keep the plain numbering and draw no name', () => {
    const el = render(complementary([entry(), entry()]));
    expect(el.querySelector('[data-testid="complementary-name"]')).toBeNull();
    expect(clean(el.querySelectorAll('[data-testid="complementary-row"]')[1])).toContain('02');
  });

  // WCAG 1.3.1: the header has 3 columnheaders, so a named row must still be 1 rowheader + 2 cells.
  it('a named row keeps the table shape: one rowheader that carries the name, and two cells', () => {
    const row = render(complementary([entry()], { entryElements: NAMES.slice(0, 1) })).querySelector('[data-testid="complementary-row"]')!;
    expect(row.querySelectorAll('[role="rowheader"]').length).toBe(1);
    expect(row.querySelectorAll('[role="cell"]').length).toBe(2);
    expect(clean(row.querySelector('[role="rowheader"]'))).toContain('P-101 - Seed kit');
    expect(row.querySelector('[data-testid="complementary-name"]')!.getAttribute('aria-hidden')).toBe('true');
  });
});
