import { TestBed } from '@angular/core/testing';
import { ReviewFieldCard } from './review-field-card';
import { toFieldVm } from './review.mapper';
import { field } from './review.api-fixture';

describe('ReviewFieldCard: "Now in Reporting" (FR-7)', () => {
  const render = (changedInReporting: { detectedAt: string; value?: unknown }): string => {
    const f = field({
      key: 'general.climate',
      label: 'Climate tag',
      value: 1,
      labels: { climate_tags: { '1': 'Not Targeted', '2': 'Significant' } },
      actionable: true,
      changedInReporting,
    });
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', toFieldVm(f, false));
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
  };

  it('shows the line with the formatted current value', () => {
    const t = render({ detectedAt: '2026-12-03T09:00:00.000Z', value: 2 });
    expect(t).toContain('Now in Reporting: Significant');
    expect(t).toContain('Not Targeted');
  });

  it('shows nothing without a value', () => {
    expect(render({ detectedAt: '2026-12-03T09:00:00.000Z' })).not.toContain('Now in Reporting');
  });
});

// F-064: the Before / Now block existed before the data did; this guards it, it does not prove the fix.
describe('ReviewFieldCard: Before / Now (F-064)', () => {
  it('shows Before struck through and Now with the current value on an updated field with `previous`', () => {
    const f = field({
      key: 'general.primary_program',
      label: 'Primary program',
      value: 8,
      labels: { initiatives: { '7': 'SP07 Climate', '8': 'SP08 Gender' } },
      updated: true,
      previous: { value: 7, labels: null, notApplicable: false },
    });
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', toFieldVm(f, false));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const t = el.textContent!.replace(/\s+/g, '');
    expect(t).toContain('BeforeSP07Climate');
    expect(t).toContain('NowSP08Gender');
    expect(el.querySelector('.line-through')?.textContent?.trim()).toBe('SP07 Climate');
  });
});
