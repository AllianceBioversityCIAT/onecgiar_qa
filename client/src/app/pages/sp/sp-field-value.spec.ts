import { TestBed } from '@angular/core/testing';
import { SpFieldValue } from './sp-field-value';
import { valueLines } from './sp-format';

// QA-15: the complementary field names each entry with the element the back paired to it (`entryElements`).
const ENTRIES = [{ readiness_level: 'Prototype' }, null, { readiness_level: 'Pilot' }];
const NAMES = [
  { resultId: 101, label: 'P-101 - Seed kit' },
  { resultId: 102, label: null },
  { resultId: 103, label: 'P-103 - Credit' },
];

describe('SP complementary entries named by the back (QA-15)', () => {
  it('pairs the names before the empty entry drops, so no name moves to another entry', () => {
    const lines = valueLines(ENTRIES, null, NAMES);
    expect(lines.map((l) => l.label)).toEqual(['P-101 - Seed kit', 'P-103 - Credit']);
  });

  it('uses the result id when the label is null', () => {
    expect(valueLines([{ readiness_level: 'x' }], null, [{ resultId: 7, label: null }])[0].label).toBe('7');
  });

  it('keeps the unlabeled lines without the key, or when the lists do not pair', () => {
    expect(valueLines(ENTRIES, null).map((l) => l.label)).toEqual([null, null]);
    expect(valueLines(ENTRIES, null, NAMES.slice(1)).map((l) => l.label)).toEqual([null, null]);
  });

  it('draws the name before each entry', () => {
    const fixture = TestBed.createComponent(SpFieldValue);
    fixture.componentRef.setInput('value', ENTRIES);
    fixture.componentRef.setInput('entryElements', NAMES);
    fixture.detectChanges();
    const items = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('li')).map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(items[0]).toBe('P-101 - Seed kit: Readiness level: Prototype');
    expect(items[1]).toBe('P-103 - Credit: Readiness level: Pilot');
  });
});
