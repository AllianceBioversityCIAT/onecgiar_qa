import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AvailableSuggestionView } from '../../../../core/api/ai-suggestions.models';
import { levelOf, needsReason, normalizeReason, reportedLevelOf, validateWithReason } from './ai-reason';
import { AiReasonDialog } from './ai-reason-dialog';
import { field } from '../review.api-fixture';

const ai = (suggestedValue: number): AvailableSuggestionView => ({
  status: 'available',
  valueKind: 'level',
  fieldKey: 'innovation_dev.readiness_level',
  suggestionId: 's',
  signal: 'red',
  suggestedValue,
  explanation: '',
  evidenceQuote: 'q',
  quoteVerified: true,
  evidenceSource: null,
  promptVersion: 'v',
  modelId: 'm',
});

describe('needsReason (FR-10)', () => {
  it('asks when the reported IRL / IUL is 2 or more above the AI', () => {
    expect(needsReason('innovation_dev.readiness_level', 5, ai(3))).toBe(true);
    expect(needsReason('innovation_use.use_level.innovation_use_level', 9, ai(0))).toBe(true);
  });

  it('does not ask at a difference of 1, below the AI, or without an available suggestion', () => {
    expect(needsReason('innovation_dev.readiness_level', 4, ai(3))).toBe(false);
    expect(needsReason('innovation_dev.readiness_level', 1, ai(3))).toBe(false);
    expect(needsReason('innovation_dev.readiness_level', 9, null)).toBe(false);
    expect(needsReason('innovation_dev.readiness_level', null, ai(0))).toBe(false);
  });

  it('never asks on an Impact Area tag', () => {
    expect(needsReason('general.gender_tag', 2, ai(0))).toBe(false);
  });

  // QA-14: the chip shows an IRL / IUL level only with a verified, non-empty quote ("Suggestion not available"
  // otherwise). A level the assessor never saw cannot be the one the reported level is "above".
  it('does not ask when the AI level is not shown: quote not verified, empty or missing (QA-14)', () => {
    expect(needsReason('innovation_dev.readiness_level', 7, { ...ai(3), quoteVerified: false })).toBe(false);
    expect(needsReason('innovation_dev.readiness_level', 7, { ...ai(3), evidenceQuote: '   ' })).toBe(false);
    expect(needsReason('innovation_dev.readiness_level', 7, { ...ai(3), evidenceQuote: null })).toBe(false);
    expect(needsReason('innovation_use.use_level.innovation_use_level', 7, { ...ai(3), quoteVerified: false })).toBe(false);
  });

  it('does not ask when the reported level matches the AI level (QA-14, Edwin: approve with the same level)', () => {
    expect(needsReason('innovation_dev.readiness_level', 7, ai(7))).toBe(false);
    expect(needsReason('innovation_use.use_level.innovation_use_level', 5, ai(5))).toBe(false);
  });
});

describe('normalizeReason', () => {
  it('collapses line breaks and runs of spaces to one space, trimmed (the server takes one line)', () => {
    expect(normalizeReason('  two\nlines\r\n  here ')).toBe('two lines here');
  });

  it('reads blank as no reason', () => {
    expect(normalizeReason('')).toBe('');
    expect(normalizeReason(' \n ')).toBe('');
  });

  it('cuts at 200 characters', () => {
    expect(normalizeReason('x'.repeat(250))).toHaveLength(200);
  });
});

describe('validateWithReason', () => {
  const validate = (order: string[]) => async () => {
    order.push('validate');
    return 'ok';
  };

  it('records the event first, then validates', async () => {
    const order: string[] = [];
    const store = {
      validatedAbove: async (field: string, level: number, reason: string) => {
        order.push(`event ${field} ${level} ${reason}`);
        return true;
      },
    };
    const out = await validateWithReason(store, 'innovation_dev.readiness_level', 6, '  Annex  ', validate(order));
    expect(out).toEqual({ result: 'ok', noteSaved: true });
    expect(order).toEqual(['event innovation_dev.readiness_level 6 Annex', 'validate']);
  });

  it('still validates when the reason was not stored', async () => {
    const order: string[] = [];
    const out = await validateWithReason({ validatedAbove: async () => false }, 'innovation_dev.readiness_level', 6, 'Annex', validate(order));
    expect(out).toEqual({ result: 'ok', noteSaved: false });
    expect(order).toEqual(['validate']);
  });

  it('posts nothing for an empty reason and validates', async () => {
    const order: string[] = [];
    const store = { validatedAbove: vi.fn(async () => true) };
    const out = await validateWithReason(store, 'innovation_dev.readiness_level', 6, '  ', validate(order));
    expect(store.validatedAbove).not.toHaveBeenCalled();
    expect(out).toEqual({ result: 'ok', noteSaved: false });
  });
});

describe('levelOf', () => {
  it('reads a number or a numeric string, nothing else', () => {
    expect(levelOf(6)).toBe(6);
    expect(levelOf('4')).toBe(4);
    expect(levelOf(4.5)).toBeNull();
    expect(levelOf('Level 4')).toBeNull();
    expect(levelOf(null)).toBeNull();
  });
});

describe('reportedLevelOf', () => {
  const labels = { readiness_levels: { '18': 'Prototype' } };

  it('reads the server level number, not the option id (PROD case 31823: value 18, level 7)', () => {
    expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 18, labels, reportedLevel: 7 }))).toBe(7);
  });

  it('reads the server level number on a real level 2+ above', () => {
    expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 11, labels: { readiness_levels: { '11': 'Pilot' } }, reportedLevel: 4 }))).toBe(4);
  });

  it('reads no level from the raw value or its label when the member is absent (IUL value 6)', () => {
    expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 6, labels: { innovation_use_levels: { '6': 'Level 5' } } }))).toBeNull();
  });

  it('reads no level when value 6 has no labels and no member', () => {
    expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 6, labels: null }))).toBeNull();
  });

  it('reads no level from a member that is not an integer 0-9', () => {
    for (const reportedLevel of [null, 10, -1, 7.5, '7'] as unknown[]) {
      expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 18, labels, reportedLevel: reportedLevel as number | null }))).toBeNull();
    }
  });

  it('reads the bounds 0 and 9', () => {
    expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 1, labels: null, reportedLevel: 0 }))).toBe(0);
    expect(reportedLevelOf(field({ key: 'k', label: 'L', value: 1, labels: null, reportedLevel: 9 }))).toBe(9);
  });
});

@Component({
  imports: [AiReasonDialog],
  template: `<qa-ai-reason-dialog
    [(open)]="open"
    [aiLevel]="3"
    [reportedLevel]="6"
    [busy]="busy()"
    (confirmed)="saved.push($event)"
    (cancelled)="cancels = cancels + 1"
  />`,
})
class Host {
  readonly open = signal(true);
  readonly busy = signal(false);
  saved: string[] = [];
  cancels = 0;
}

// Assessor feedback 14-Dec-2026 (Edwin, decision Mariagiulia): the reason is optional, the popup never blocks.
describe('AiReasonDialog', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const doc = document;
    const box = () => doc.querySelector<HTMLTextAreaElement>('#ai-reason')!;
    const button = (text: string) =>
      [...doc.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    const write = (value: string) => {
      box().value = value;
      box().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, box, button, write };
  };

  it('labels the reason optional, caps it at 200 characters with a counter', async () => {
    const { fixture, box } = setup();
    await fixture.whenStable();
    expect(box().tagName).toBe('TEXTAREA');
    expect(box().maxLength).toBe(200);
    expect(document.querySelector('label[for="ai-reason"]')?.textContent).toContain('(optional)');
    expect(document.querySelector('#ai-reason-count')?.textContent?.trim()).toBe('0/200');
  });

  it('an empty box is not an error: Save and validate stays enabled and emits an empty reason', async () => {
    const { fixture, button } = setup();
    await fixture.whenStable();
    expect(button('Save and validate').disabled).toBe(false);
    button('Save and validate').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual(['']);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('emits the reason trimmed; the page closes it', async () => {
    const { fixture, button, write } = setup();
    await fixture.whenStable();
    write(' Second pilot in the annex ');
    button('Save and validate').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual(['Second pilot in the annex']);
    // Open until the page says the server stored it.
    expect(fixture.componentInstance.open()).toBe(true);
  });

  it('collapses line breaks to spaces instead of refusing them', async () => {
    const { fixture, button, write } = setup();
    await fixture.whenStable();
    write('Second pilot\nin the\r\n annex');
    button('Save and validate').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual(['Second pilot in the annex']);
  });

  it('"Validate without a reason" emits an empty reason even with text typed', async () => {
    const { fixture, button, write } = setup();
    await fixture.whenStable();
    write('Half a thought');
    button('Validate without a reason').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual(['']);
    expect(fixture.componentInstance.cancels).toBe(0);
  });

  it('while busy nothing can be pressed and a click emits nothing', async () => {
    const { fixture, button, write } = setup();
    await fixture.whenStable();
    write('Second pilot');
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(button('Save and validate').disabled).toBe(true);
    expect(button('Validate without a reason').disabled).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    button('Save and validate').click();
    button('Validate without a reason').click();
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('Esc or a click outside clears the reason: the next opening starts empty', async () => {
    const { fixture, box, write } = setup();
    await fixture.whenStable();
    write('Half typed');
    // What Esc and the overlay do: the dialog sets open to false.
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(box().value).toBe('');
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('Cancel saves nothing', async () => {
    const { fixture, button, write } = setup();
    await fixture.whenStable();
    write('Something');
    button('Cancel').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual([]);
    expect(fixture.componentInstance.cancels).toBe(1);
    expect(fixture.componentInstance.open()).toBe(false);
  });
});
