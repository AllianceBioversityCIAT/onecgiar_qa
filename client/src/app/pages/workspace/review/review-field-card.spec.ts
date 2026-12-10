import { TestBed } from '@angular/core/testing';
import type { AssessmentField } from '../../../core/api/assessment.models';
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

describe('ReviewFieldCard: level number (F-052)', () => {
  const IRL = 'innovation_dev.readiness_level';
  const render = (overrides: Partial<AssessmentField>): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', toFieldVm(field({ actionable: true, ...overrides, key: overrides.key ?? IRL, label: 'Readiness level' }), false));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const labels = { readiness_levels: { '16': 'Model/Early Prototype' } };

  it('shows the PRMS level number beside the level name, never the option id', () => {
    const el = render({ value: 16, labels, reportedLevel: 5 });
    const badge = el.querySelector('[data-testid="review-level-number"]');
    expect(badge?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Level 5');
    expect(el.textContent).toContain('Model/Early Prototype');
    expect(el.textContent).not.toContain('Level 16');
  });

  it('shows level 0 too (a number, not "no number")', () => {
    const el = render({ value: 16, labels, reportedLevel: 0 });
    expect(el.querySelector('[data-testid="review-level-number"]')?.textContent).toContain('0');
  });

  it('shows no badge when the server sent no number and the name is unknown, or on another field', () => {
    const unknown = { readiness_levels: { '16': 'Some future level' } };
    expect(render({ value: 16, labels: unknown, reportedLevel: null }).querySelector('[data-testid="review-level-number"]')).toBeNull();
    expect(render({ key: 'general.climate', value: 16, labels }).querySelector('[data-testid="review-level-number"]')).toBeNull();
  });

  // F-052 fallback: a snapshot loaded before the number was captured has reportedLevel null; the name still tells the level.
  it('falls back to the level the NAME stands for when the server sent no number (never the option id)', () => {
    const semi = { readiness_levels: { '17': 'Semi-Controlled Testing' } };
    const el = render({ value: 17, labels: semi, reportedLevel: null });
    expect(el.querySelector('[data-testid="review-level-number"]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Level 6');
    expect(el.textContent).toContain('Semi-Controlled Testing');
    expect(el.textContent).not.toContain('Level 17');
  });

  it('reads the name without caring for case or extra spaces', () => {
    const messy = { readiness_levels: { '17': '  semi-controlled   TESTING ' } };
    expect(render({ value: 17, labels: messy }).querySelector('[data-testid="review-level-number"]')?.textContent).toContain('6');
  });

  it('lets the server number win over the name', () => {
    const semi = { readiness_levels: { '17': 'Semi-Controlled Testing' } };
    expect(render({ value: 17, labels: semi, reportedLevel: 3 }).querySelector('[data-testid="review-level-number"]')?.textContent).toContain('3');
  });

  it('IUL: a name with one level gets its number; a name shared by two levels gets none', () => {
    const IUL = 'innovation_use.use_level.innovation_use_level';
    const one = { innovation_use_levels: { '2': 'Project lead organization' } };
    expect(render({ key: IUL, value: '2', labels: one }).querySelector('[data-testid="review-level-number"]')?.textContent).toContain('1');
    const two = { innovation_use_levels: { '5': 'Connected next-user' } };
    expect(render({ key: IUL, value: '5', labels: two }).querySelector('[data-testid="review-level-number"]')).toBeNull();
  });
});

describe('ReviewFieldCard: actions on the label line (F-011)', () => {
  const render = (writable: boolean): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', toFieldVm(field({ key: 'general.title', label: 'Title of Result', actionable: true, core: true, value: 'Seed systems' }), writable));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('puts the buttons in the same row as the label, on its right, before the value', () => {
    const el = render(true);
    const head = el.querySelector('[data-testid="review-card-head"]')!;
    const actions = head.querySelector('qa-review-card-actions');
    expect(actions).not.toBeNull();
    expect(head.textContent).toContain('Title of Result');
    expect(head.textContent).toContain('Approve');
    // the value is below the row, not inside it
    expect(head.textContent).not.toContain('Seed systems');
    expect(el.textContent).toContain('Seed systems');
    expect(el.querySelectorAll('qa-review-card-actions')).toHaveLength(1);
  });

  it('wraps instead of squeezing (phone and 200% text): the row wraps, the label row yields the full width on a phone, no fixed heights', () => {
    const head = render(true).querySelector('[data-testid="review-card-head"]') as HTMLElement;
    expect(head.classList).toContain('flex-wrap');
    expect(head.classList).toContain('justify-between');
    const labelRow = head.firstElementChild as HTMLElement;
    expect(labelRow.classList).toContain('max-sm:basis-full');
    expect(labelRow.classList).toContain('min-w-0');
    for (const el of [head, labelRow, head.querySelector('qa-review-card-actions')!]) {
      expect([...el.classList].filter((c) => /^(max-sm:)?h-(\d|\[)/.test(c))).toEqual([]);
      expect(el.classList).not.toContain('whitespace-nowrap');
    }
    expect(head.querySelector('qa-review-card-actions')!.classList).toContain('max-sm:justify-start');
  });

  it('a read-only card has no actions in the row', () => {
    expect(render(false).querySelector('qa-review-card-actions')).toBeNull();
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
