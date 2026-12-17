import { TestBed } from '@angular/core/testing';
import type { AssessmentField } from '../../../core/api/assessment.models';
import { ReviewFieldCard } from './review-field-card';
import { toFieldVm, toReviewVm } from './review.mapper';
import { comment, field, viewFixture } from './review.api-fixture';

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

// F-052 on the Innovation Package (Ángel): the step-3 levels, with the shapes qatest 10212 sends.
describe('ReviewFieldCard: Innovation Package level numbers (F-052)', () => {
  const CORE = 'ipsr_step_3.core';
  const KEY = 'ipsr_step_3.complementary_components';
  const BADGE = '[data-testid="review-level-number"]';
  const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const render = (f: AssessmentField, values: Readonly<Record<string, unknown>> = {}): HTMLElement => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', toFieldVm(f, false, undefined, null, values));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const labels = {
    readiness_levels: { '17': 'Semi-Controlled Testing', '16': 'Model/Early Prototype' },
    use_levels: { '4': 'Partners' },
    evidence_sources: { '0': 'Link' },
  };
  const subfieldLists = { current_readiness_level: 'readiness_levels', current_use_level: 'use_levels', readiness_level: 'readiness_levels', use_level: 'use_levels', evidence_source: 'evidence_sources' };
  const evidence = (link: string) => ({ evidence_source: 0, link, is_public_file: null, file_name: null, file_url: link, gender_related: false, description: 'Where it sits' });
  const complementary = (value: unknown, over: Partial<AssessmentField> = {}): AssessmentField =>
    field({ key: KEY, label: 'Complementary innovations/ enablers/ solutions', type: 'list', value, labels, subfieldLists, ...over });

  it('core readiness: "Level 6" beside the name, never the option id', () => {
    const el = render(field({ key: `${CORE}.readiness_level`, label: 'Innovation Readiness level evidence-based', type: 'single_select', value: 17, labels: { readiness_levels: labels.readiness_levels } }));
    expect(text(el.querySelector(BADGE))).toBe('Level 6');
    expect(el.textContent).toContain('Semi-Controlled Testing');
    expect(el.textContent).not.toContain('Level 17');
  });

  it('core use level: a paired name alone has no badge; the number PRMS sends beside it gives "Level 3"', () => {
    const use = field({ key: `${CORE}.use_level`, label: 'Innovation use level evidence-based', type: 'single_select', value: '4', labels: { use_levels: labels.use_levels } });
    expect(render(use).querySelector(BADGE)).toBeNull();
    const el = render(use, { [`${CORE}.use_level_number`]: 3 });
    expect(text(el.querySelector(BADGE))).toBe('Level 3');
    expect(el.textContent).toContain('Partners');
    expect(el.textContent).not.toContain('Level 4');
  });

  // dev integration: F-066 (feat/review-complementary-innovations-table) draws this field as its own numbered table,
  // which wins over the F-052 rows in the card. The F-052 entry levels are checked on the view model here, and the
  // card test below pins which of the two draws it.
  const entries = (f: AssessmentField) => toFieldVm(f, false, undefined, null, {}).levelEntries ?? [];
  const levels = (row: readonly { level: number | null }[]) => row.filter((p) => p.level !== null).map((p) => p.level);

  it('complementary innovations: each level subfield carries its number, the "number" subfield is not repeated', () => {
    const [row] = entries(complementary([{ current_readiness_level: 16, current_use_level: '4', readiness_level: 17, readiness_level_number: 6, readiness_evidences: [evidence('https://hdl.handle.net/10568/185065')], use_level: '4', use_level_number: 3, use_evidences: [] }]));
    // current readiness "Model/Early Prototype" = 5, evidence-based readiness = 6 (its number), evidence-based use = 3 (its number);
    // current use "Partners" has no number beside it and its name is paired: no number.
    expect(levels(row)).toEqual([5, 6, 3]);
    expect(row.find((p) => p.label === 'Current use level')).toMatchObject({ level: null, text: 'Partners' });
    expect(row.some((p) => /level number/i.test(p.label))).toBe(false);
  });

  it('two complementary innovations: one entry each, in order', () => {
    const rows = entries(complementary([
      { readiness_level: 17, readiness_level_number: 6, use_level: '4', use_level_number: 3 },
      { readiness_level: 16, readiness_level_number: 5, use_level: null },
    ]));
    expect(rows).toHaveLength(2);
    expect(levels(rows[0])).toEqual([6, 3]);
    expect(levels(rows[1])).toEqual([5]);
  });

  it('a list without labels: the number in the entry still counts, an id alone never becomes a level', () => {
    const [row] = entries(complementary([{ current_readiness_level: 16, readiness_level: 17, readiness_level_number: 6 }], { labels: null }));
    expect(levels(row)).toEqual([6]);
    expect(row.find((p) => p.label === 'Current readiness level')).toMatchObject({ level: null, text: '16' });
  });

  it('level 0 is a number too', () => {
    const [row] = entries(complementary([{ readiness_level: 11, readiness_level_number: 0 }], { labels: { readiness_levels: { '11': 'Idea' } } }));
    expect(levels(row)).toEqual([0]);
  });

  it('on the card the F-066 table draws the complementary innovations, not the F-052 rows', () => {
    const el = render(complementary([{ readiness_level: 17, readiness_level_number: 6, use_level: '4', use_level_number: 3 }]));
    expect(el.querySelector('[data-testid="complementary-row"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="review-level-entry"]')).toBeNull();
  });

  it('the page reads the `_number` field the view sends beside a core level, in any section or in "Other fields"', () => {
    const use = field({ key: `${CORE}.use_level`, label: 'Innovation use level evidence-based', type: 'single_select', value: '4', labels: { use_levels: labels.use_levels } });
    const levelOf = (v: ReturnType<typeof viewFixture>) =>
      toReviewVm(v).sections.flatMap((s) => s.fields).find((f) => f.id === use.key)?.levelNumber ?? null;
    const sibling = field({ key: `${CORE}.use_level_number`, label: 'Use level number', type: 'number', mode: 'view', value: 3 });
    const inSection = viewFixture({ sections: [{ key: 'ipsr_s3_core', label: 'Core innovation', fields: [use, sibling] }], other: [] });
    expect(levelOf(inSection)).toBe(3);
    const inOther = viewFixture({ sections: [{ key: 'ipsr_s3_core', label: 'Core innovation', fields: [use] }], other: [sibling] });
    expect(levelOf(inOther)).toBe(3);
    const hidden = viewFixture({ sections: [{ key: 'ipsr_s3_core', label: 'Core innovation', fields: [use] }], other: [] });
    expect(levelOf(hidden)).toBeNull();
  });

  it('empty, not applicable or another list field: the plain text as before, no rows', () => {
    expect(render(complementary([])).querySelector('[data-testid="review-level-entry"]')).toBeNull();
    expect(render(complementary(null, { notApplicable: true })).textContent).toContain('Not applicable');
    const actors = field({ key: `${CORE}.current_use.actors`, label: 'Actors', type: 'list', value: [{ readiness_level: 17, readiness_level_number: 6 }], labels });
    const el = render(actors);
    expect(el.querySelector('[data-testid="review-level-entry"]')).toBeNull();
    expect(el.querySelector(BADGE)).toBeNull();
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
    // Léa 2.4: the comments button is not in this group any more (see the next test).
    expect(head.lastElementChild!.querySelector('[data-comments-button]')).toBeNull();
  });

  it('Léa 2.4: "Add comment" / "View comments" sits right after the state chips, on the label side, not on the right with Approve', () => {
    const el = render(true);
    const head = el.querySelector('[data-testid="review-card-head"]')!;
    const labelRow = head.firstElementChild as HTMLElement;
    const buttons = el.querySelectorAll('[data-comments-button]');
    expect(buttons).toHaveLength(1);
    expect(labelRow.contains(buttons[0])).toBe(true);
    expect(buttons[0].textContent).toContain('Add comment');
    // After the chips in the same row, so it reads next to "Not reviewed" / "Commented N".
    const chips = labelRow.querySelector('qa-review-state-chips')!;
    expect(chips.compareDocumentPosition(buttons[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The right group keeps Approve and nothing else.
    const right = head.lastElementChild as HTMLElement;
    expect(right.textContent).toContain('Approve');
    expect(right.textContent).not.toContain('comment');
  });

  it('Léa 2.4: a read-only card with comments still offers "View comments" (label side), with no right group', () => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    const f = field({ key: 'general.title', label: 'Title of Result', actionable: true, core: true, value: 'Seed systems', comments: [comment()] });
    fixture.componentRef.setInput('field', toFieldVm(f, false));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const head = el.querySelector('[data-testid="review-card-head"]')!;
    const button = el.querySelector('[data-comments-button]')!;
    expect(button.textContent).toContain('View comments');
    expect((head.firstElementChild as HTMLElement).contains(button)).toBe(true);
    expect(head.children).toHaveLength(2);
    expect((head.lastElementChild as HTMLElement).classList).toContain('hidden');
  });

  it('wraps instead of squeezing (phone and 200% text): the row wraps, the label row yields the full width on a phone, no fixed heights', () => {
    const head = render(true).querySelector('[data-testid="review-card-head"]') as HTMLElement;
    expect(head.classList).toContain('flex-wrap');
    expect(head.classList).toContain('justify-between');
    const labelRow = head.firstElementChild as HTMLElement;
    expect(labelRow.classList).toContain('max-sm:basis-full');
    expect(labelRow.classList).toContain('min-w-0');
    for (const el of [head, labelRow, head.lastElementChild!]) {
      expect([...el.classList].filter((c) => /^(max-sm:)?h-(\d|\[)/.test(c))).toEqual([]);
      expect(el.classList).not.toContain('whitespace-nowrap');
    }
    expect(head.lastElementChild!.classList).toContain('max-sm:justify-start');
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

  // Large text: the block clips with overflow-hidden + rounded-lg, and with px-0 the view-only text sits on the rounded corner;
  // the radius grows with the root font, so the first letter of Before and the last of Now were cut. View only has no fill to clip.
  it('does not clip a view-only Before / Now at the rounded corner (large text)', () => {
    const el = render(
      field({ key: 'general.x', label: 'X', value: 8, labels: { initiatives: { '8': 'SP08' } }, updated: true, previous: { value: 7, labels: null, notApplicable: false } }),
    );
    const block = el.querySelector('[data-testid="before-value"]')!.parentElement!.parentElement!;
    expect(block.classList).toContain('group-data-[view=true]/field:overflow-visible');
    expect(block.classList).toContain('group-data-[view=true]/field:rounded-none');
  });
});
