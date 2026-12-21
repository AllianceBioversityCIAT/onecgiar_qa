import { TestBed } from '@angular/core/testing';
import { LeadDecisionCard, type LeadDecisionFilter } from './lead-decision-card';

describe('LeadDecisionCard (LWC-R-5)', () => {
  function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(LeadDecisionCard);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    const emitted: LeadDecisionFilter[] = [];
    fixture.componentInstance.filter.subscribe((v) => emitted.push(v));
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, emitted };
  }
  const counters = { disagreedPending: 5, acceptedUnchangedPending: 4, decided: 14, total: 23 };

  it('reads 9, "14 of 23 decided", a bar at 61 and the two links', () => {
    const { el } = render(counters);
    expect(el.querySelector('[data-testid="lead-pending"]')!.textContent!.trim()).toBe('9');
    expect(el.textContent).toContain('comments still need your decision');
    expect(el.querySelector('[data-testid="lead-decided"]')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('14 of 23 decided');
    const bar = el.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('61');
    expect((el.querySelector('[data-testid="lead-bar"]') as HTMLElement).style.width).toBe('61%');
    expect(el.querySelector('[data-testid="lead-link-disagreed"]')!.textContent!.trim()).toBe('5 the program disagreed');
    expect(el.querySelector('[data-testid="lead-link-accepted-unchanged"]')!.textContent!.trim()).toBe('4 accepted, value unchanged');
    expect(el.textContent).toContain('Goes down to 0 as you choose Agree with the program, Escalate to TPB or Not implemented.');
  });

  it('a click on each link emits its filter value', () => {
    const { el, emitted } = render(counters);
    (el.querySelector('[data-testid="lead-link-disagreed"]') as HTMLButtonElement).click();
    (el.querySelector('[data-testid="lead-link-accepted-unchanged"]') as HTMLButtonElement).click();
    expect(emitted).toEqual(['disagreed', 'accepted_unchanged']);
  });

  it('0 pending: reads 0, a full bar, and the links are plain text, not buttons', () => {
    const { el } = render({ disagreedPending: 0, acceptedUnchangedPending: 0, decided: 23, total: 23 });
    expect(el.querySelector('[data-testid="lead-pending"]')!.textContent!.trim()).toBe('0');
    expect(el.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('100');
    expect(el.querySelectorAll('button').length).toBe(0);
    expect(el.querySelector('[data-testid="lead-text-disagreed"]')!.textContent!.trim()).toBe('0 the program disagreed');
  });

  it('a link with no comments is plain text while the other stays an action', () => {
    const { el } = render({ disagreedPending: 0, acceptedUnchangedPending: 2, decided: 1, total: 3 });
    expect(el.querySelector('[data-testid="lead-link-disagreed"]')).toBeNull();
    expect(el.querySelector('[data-testid="lead-link-accepted-unchanged"]')).not.toBeNull();
  });

  it('loading shows the skeleton and no numbers', () => {
    const { el } = render({ ...counters, loading: true });
    expect(el.querySelector('[data-testid="lead-decision-card-skeleton"]')).not.toBeNull();
    expect(el.querySelector('[role="progressbar"]')).toBeNull();
    expect(el.querySelector('[data-testid="lead-pending"]')).toBeNull();
  });

  it('total 0 does not divide by zero', () => {
    const { el } = render({ disagreedPending: 0, acceptedUnchangedPending: 0, decided: 0, total: 0 });
    expect(el.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('0');
  });
});
