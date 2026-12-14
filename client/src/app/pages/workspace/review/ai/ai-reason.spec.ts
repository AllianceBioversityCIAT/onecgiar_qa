import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AvailableSuggestionView } from '../../../../core/api/ai-suggestions.models';
import { levelOf, needsReason, reasonError, reportedLevelOf, validateWithReason } from './ai-reason';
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

describe('reasonError', () => {
  it.each([
    ['', 'Write why the reported level holds.'],
    ['   ', 'Write why the reported level holds.'],
    ['two\nlines', 'Keep the reason on one line.'],
    ['x'.repeat(201), 'Keep the reason under 201 characters.'],
  ])('refuses %j', (text, message) => expect(reasonError(text)).toBe(message));

  it('accepts one line of up to 200 characters', () => {
    expect(reasonError('x'.repeat(200))).toBeNull();
  });
});

describe('validateWithReason', () => {
  it('records the event first, then validates', async () => {
    const order: string[] = [];
    const store = {
      validatedAbove: async (field: string, level: number, reason: string) => {
        order.push(`event ${field} ${level} ${reason}`);
        return true;
      },
    };
    const result = await validateWithReason(
      store,
      'innovation_dev.readiness_level',
      6,
      '  Annex  ',
      async () => {
        order.push('validate');
        return 'ok';
      },
    );
    expect(result).toBe('ok');
    expect(order).toEqual(['event innovation_dev.readiness_level 6 Annex', 'validate']);
  });

  it('validates nothing when the reason was not stored', async () => {
    let validated = false;
    const result = await validateWithReason(
      { validatedAbove: async () => false },
      'innovation_dev.readiness_level',
      6,
      'Annex',
      async () => {
        validated = true;
        return 'ok';
      },
    );
    expect(result).toBeNull();
    expect(validated).toBe(false);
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
    [failure]="failure()"
    (confirmed)="saved.push($event)"
    (cancelled)="cancels = cancels + 1"
  />`,
})
class Host {
  readonly open = signal(true);
  readonly busy = signal(false);
  readonly failure = signal('');
  saved: string[] = [];
  cancels = 0;
}

describe('AiReasonDialog', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const doc = document;
    const input = () => doc.querySelector<HTMLInputElement>('#ai-reason')!;
    const button = (text: string) =>
      [...doc.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    return { fixture, input, button };
  };

  it('keeps Save disabled until there is a reason, then emits it trimmed; the page closes it', async () => {
    const { fixture, input, button } = setup();
    await fixture.whenStable();
    expect(button('Save and validate').disabled).toBe(true);
    input().value = ' Second pilot in the annex ';
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Save and validate').disabled).toBe(false);
    button('Save and validate').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual(['Second pilot in the annex']);
    // Open until the page says the server stored it.
    expect(fixture.componentInstance.open()).toBe(true);
  });

  it('while busy nothing can be pressed; a failure keeps the reason and says why', async () => {
    const { fixture, input, button } = setup();
    await fixture.whenStable();
    input().value = 'Second pilot';
    input().dispatchEvent(new Event('input'));
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(button('Save and validate').disabled).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    button('Save and validate').click();
    expect(fixture.componentInstance.saved).toEqual([]);
    fixture.componentInstance.busy.set(false);
    fixture.componentInstance.failure.set('The reason could not be saved.');
    fixture.detectChanges();
    expect(input().value).toBe('Second pilot');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('could not be saved');
  });

  it('Esc or a click outside clears the reason: the next opening starts empty', async () => {
    const { fixture, input } = setup();
    await fixture.whenStable();
    input().value = 'Half typed';
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    // What Esc and the overlay do: the dialog sets open to false.
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(input().value).toBe('');
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('Esc or a click outside clears the reason: the next opening starts empty', async () => {
    const { fixture, input } = setup();
    await fixture.whenStable();
    input().value = 'Half typed';
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    // What Esc and the overlay do: the dialog sets open to false.
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(input().value).toBe('');
    expect(fixture.componentInstance.saved).toEqual([]);
  });

  it('Cancel saves nothing', async () => {
    const { fixture, input, button } = setup();
    await fixture.whenStable();
    input().value = 'Something';
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Cancel').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.saved).toEqual([]);
    expect(fixture.componentInstance.cancels).toBe(1);
    expect(fixture.componentInstance.open()).toBe(false);
  });
});
