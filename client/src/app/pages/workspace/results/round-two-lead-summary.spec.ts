import { TestBed } from '@angular/core/testing';
import { RoundTwoLeadSummaryCard, roundTwoLeadSummary } from './round-two-lead-summary';

describe('roundTwoLeadSummary (QA-03)', () => {
  it('maps the three server buckets, in fixed order, with share and percent', () => {
    const s = roundTwoLeadSummary({ validated: 1, escalated: 1, notYetAssessed: 14 })!;
    expect(s.counted).toBe(16);
    expect(s.slices.map((x) => [x.key, x.label, x.count, x.percent])).toEqual([
      ['validated', 'Validated in round 2', 1, '6%'],
      ['escalated', 'Escalated', 1, '6%'],
      ['notYetAssessed', 'Not yet assessed', 14, '88%'],
    ]);
    expect(s.slices[2].share).toBeCloseTo(14 / 16);
  });

  it('nothing to show on an older server (no roundTwoLead)', () => {
    expect(roundTwoLeadSummary(undefined)).toBeNull();
  });

  it('nothing to show when no round-2 result is counted ({0,0,0}: round 2 not loaded)', () => {
    expect(roundTwoLeadSummary({ validated: 0, escalated: 0, notYetAssessed: 0 })).toBeNull();
  });

  it('a share that rounds to zero reads <1%', () => {
    const s = roundTwoLeadSummary({ validated: 1, escalated: 0, notYetAssessed: 300 })!;
    expect(s.slices[0].percent).toBe('<1%');
    expect(s.slices[1].percent).toBe('0%');
  });
});

describe('RoundTwoLeadSummaryCard (QA-03)', () => {
  function render(counts: { validated: number; escalated: number; notYetAssessed: number }, filtered = false): HTMLElement {
    const fixture = TestBed.createComponent(RoundTwoLeadSummaryCard);
    fixture.componentRef.setInput('summary', roundTwoLeadSummary(counts));
    fixture.componentRef.setInput('filtered', filtered);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('draws one ring part per bucket with results, and keeps every legend line', () => {
    const el = render({ validated: 0, escalated: 1, notYetAssessed: 15 });
    const parts = [...el.querySelectorAll('circle[data-slice]')].map((c) => c.getAttribute('data-slice'));
    expect(parts).toEqual(['escalated', 'notYetAssessed']);
    const legend = [...el.querySelectorAll('[data-testid="round-two-lead-legend"] li')].map((li) => [...li.querySelectorAll('span')].map((x) => x.textContent!.trim()).filter(Boolean).join(' '));
    expect(legend).toEqual(['Validated in round 2 0 0%', 'Escalated 1 6%', 'Not yet assessed 15 94%']);
    expect(el.textContent).toContain('16');
  });

  it('the parts drawn split the ring by their counts', () => {
    const el = render({ validated: 1, escalated: 1, notYetAssessed: 2 });
    const dashes = [...el.querySelectorAll('circle[data-slice]')].map((c) => Number(c.getAttribute('stroke-dasharray')!.split(' ')[0]));
    // r 50, gap 2: a quarter of the ring is 2π·50/4 − 2.
    const quarter = (2 * Math.PI * 50) / 4 - 2;
    expect(dashes[0]).toBeCloseTo(quarter);
    expect(dashes[1]).toBeCloseTo(quarter);
    expect(dashes[2]).toBeCloseTo(2 * quarter + 2);
  });

  it('says the filters do not change the numbers only while a filter is on', () => {
    expect(render({ validated: 1, escalated: 0, notYetAssessed: 1 }).textContent).not.toContain('Filters do not change these numbers.');
    expect(render({ validated: 1, escalated: 0, notYetAssessed: 1 }, true).textContent).toContain('Filters do not change these numbers.');
  });
});
