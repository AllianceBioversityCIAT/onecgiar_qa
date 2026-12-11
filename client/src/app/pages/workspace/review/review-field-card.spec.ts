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

  it('shows no badge when the server sent no number (older snapshot) or on another field', () => {
    expect(render({ value: 16, labels, reportedLevel: null }).querySelector('[data-testid="review-level-number"]')).toBeNull();
    expect(render({ key: 'general.climate', value: 16, labels }).querySelector('[data-testid="review-level-number"]')).toBeNull();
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
