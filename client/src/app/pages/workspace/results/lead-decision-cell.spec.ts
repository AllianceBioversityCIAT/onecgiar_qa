import { TestBed } from '@angular/core/testing';
import { LeadDecisionCell } from './lead-decision-cell';

describe('LeadDecisionCell (LWC-R-6)', () => {
  function render(inputs: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(LeadDecisionCell);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  const text = (el: Element, id: string) => el.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim();

  it('2 disagreed + 1 accepted unchanged: both chips with their words, no done text', () => {
    const el = render({ disagreed: 2, acceptedUnchanged: 1, acceptedChanged: 0, round: 2 });
    expect(text(el, 'lead-chip-disagreed')).toBe('2 disagreed');
    expect(text(el, 'lead-chip-accepted-unchanged')).toBe('1 accepted, unchanged');
    expect(el.querySelector('[data-testid="lead-chip-done"]')).toBeNull();
    expect(el.querySelector('[data-testid="lead-text-check"]')).toBeNull();
  });

  it('0 pending and nothing accepted-changed: "Nothing left"', () => {
    const el = render({ disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0, round: 2 });
    expect(text(el, 'lead-chip-done')).toBe('Nothing left');
    expect(el.querySelector('[data-testid="lead-chip-disagreed"]')).toBeNull();
  });

  it('0 pending and 3 accepted changed: "Nothing to decide · check the changes"', () => {
    const el = render({ disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 3, round: 2 });
    expect(text(el, 'lead-text-check')).toBe('Nothing to decide · check the changes');
    expect(el.querySelector('[data-testid="lead-chip-done"]')).toBeNull();
  });

  it('a round-1 row is empty', () => {
    const el = render({ disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0, round: 1 });
    expect(el.textContent!.trim()).toBe('');
  });

  it('pending chips hide the done states even with accepted changed', () => {
    const el = render({ disagreed: 1, acceptedUnchanged: 0, acceptedChanged: 2, round: 2 });
    expect(text(el, 'lead-chip-disagreed')).toBe('1 disagreed');
    expect(el.querySelector('[data-testid="lead-text-check"]')).toBeNull();
  });
});
