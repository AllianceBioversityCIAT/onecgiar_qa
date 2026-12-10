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

  const render = (f: ReturnType<typeof field>): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', toFieldVm(f, false));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  // F-028 under F-064: an updated Evidence keeps one row per evidence with its "Tagged for" chips under Now.
  it('keeps the evidence rows and their chips under Now on an updated evidence field with `previous`', () => {
    const ev = (link: string, over: Record<string, unknown> = {}) => ({ source: 0, link, file_url: null, is_public_file: true, environment_related: false, ...over });
    const el = render(
      field({
        key: 'evidence.items',
        label: 'Evidence',
        type: 'list',
        value: [ev('https://new.example', { environment_related: true })],
        updated: true,
        previous: { value: [ev('https://old.example')], labels: null, notApplicable: false },
      }),
    );
    expect(el.querySelector('[data-testid="before-value"]')?.textContent).toContain('https://old.example');
    expect(Array.from(el.querySelectorAll('[data-testid="evidence-chip"]')).map((c) => c.textContent!.trim())).toEqual(['Environmental health and biodiversity']);
    expect(el.querySelector('[data-testid="now-value"]')?.textContent).toContain('https://new.example');
  });

  // formatValue joins the entries of an object list with '\n': Before and Now keep one entry per line, like the plain block.
  it('keeps one entry per line in Before and Now on an updated multi-entry field', () => {
    const el = render(
      field({
        key: 'innovation_use.investment.programs',
        label: 'Investment programs',
        type: 'list',
        value: [{ program: 51, kind_cash: 5 }, { program: 52, kind_cash: 6 }],
        labels: { initiatives: { '51': 'SP02', '52': 'SP03' } },
        updated: true,
        previous: { value: [{ program: 50, kind_cash: 1 }, { program: 51, kind_cash: 2 }], labels: { initiatives: { '50': 'SP01' } }, notApplicable: false },
      }),
    );
    for (const id of ['before-value', 'now-value']) {
      const span = el.querySelector(`[data-testid="${id}"]`)!;
      expect(span.textContent).toContain('\n');
      expect(span.classList).toContain('whitespace-pre-line');
    }
  });
});
