import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormField, form } from '@angular/forms/signals';
import { QaTimeMask } from '../time-mask/qa-time-mask';
import { QaTimePicker } from './qa-time-picker';

/** The field as the Cycle drawer builds it: a Signal Forms input with the mask, wrapped by the picker. */
@Component({
  imports: [QaTimePicker, QaTimeMask, FormField],
  template: `
    <qa-time-picker [value]="f.time().value()" (valueChange)="f.time().value.set($event)" label="Opening time" [disabled]="disabled()">
      <input qaTimeMask type="text" [formField]="f.time" aria-label="Opening time" />
    </qa-time-picker>
  `,
})
class Host {
  readonly model = signal({ time: '10:30' });
  readonly f = form(this.model);
  readonly disabled = signal(false);
}

async function settle(fixture: ComponentFixture<Host>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 30));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function setup(time = '10:30'): Promise<ComponentFixture<Host>> {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.model.set({ time });
  await settle(fixture);
  return fixture;
}

const trigger = () => document.querySelector<HTMLButtonElement>('qa-time-picker button[aria-label="Opening time, choose"]')!;
const field = () => document.querySelector<HTMLInputElement>('input[aria-label="Opening time"]')!;
const list = (part: 'hour' | 'minute') => document.querySelector<HTMLElement>(`[data-testid="qa-time-picker-${part}s"]`);
const options = (part: 'hour' | 'minute') => [...(list(part)?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
const texts = (part: 'hour' | 'minute') => options(part).map((o) => o.textContent?.trim());
const selected = (part: 'hour' | 'minute') => options(part).filter((o) => o.getAttribute('aria-selected') === 'true').map((o) => o.textContent?.trim());
const option = (part: 'hour' | 'minute', text: string) => options(part).find((o) => o.textContent?.trim() === text)!;
const pad = (n: number) => String(n).padStart(2, '0');

async function open(fixture: ComponentFixture<Host>): Promise<void> {
  trigger().click();
  await settle(fixture);
}

describe('QaTimePicker', () => {
  it('opens on the 24 hours and the minutes every 5, with the current time marked', async () => {
    const fixture = await setup('10:30');
    await open(fixture);

    expect(list('hour')?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(texts('hour')).toEqual(Array.from({ length: 24 }, (_, h) => pad(h)));
    expect(texts('minute')).toEqual(Array.from({ length: 12 }, (_, k) => pad(k * 5)));
    expect(selected('hour')).toEqual(['10']);
    expect(selected('minute')).toEqual(['30']);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });

  it('lists a minute that is not a multiple of 5 in its place, marked (the 23:59 default close)', async () => {
    const fixture = await setup('23:59');
    await open(fixture);

    expect(texts('minute')).toEqual([...Array.from({ length: 12 }, (_, k) => pad(k * 5)), '59']);
    expect(selected('hour')).toEqual(['23']);
    expect(selected('minute')).toEqual(['59']);
  });

  it('picking an hour then a minute writes HH:mm to the form field, closes on the minute and returns focus to the field', async () => {
    const fixture = await setup('10:30');
    await open(fixture);

    option('hour', '09').click();
    await settle(fixture);
    expect(fixture.componentInstance.f.time().value()).toBe('09:30');
    expect(field().value).toBe('09:30');
    expect(list('minute'), 'stays open after the hour').not.toBeNull();

    option('minute', '45').click();
    await settle(fixture);
    expect(fixture.componentInstance.f.time().value()).toBe('09:45');
    expect(list('hour')).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it('Escape closes without changing the time', async () => {
    const fixture = await setup('10:30');
    await open(fixture);

    list('hour')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(fixture);

    expect(list('hour')).toBeNull();
    expect(fixture.componentInstance.f.time().value()).toBe('10:30');
  });

  it('works from the keyboard: arrows move, Enter picks, the hour hands over to the minutes', async () => {
    const fixture = await setup('10:30');
    await open(fixture);
    const key = (part: 'hour' | 'minute', k: string) => list(part)!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

    key('hour', 'ArrowDown');
    await settle(fixture);
    expect(document.getElementById(list('hour')!.getAttribute('aria-activedescendant')!)?.textContent?.trim()).toBe('11');
    key('hour', 'Enter');
    await settle(fixture);
    expect(fixture.componentInstance.f.time().value()).toBe('11:30');
    expect(document.activeElement).toBe(list('minute'));

    key('minute', 'End');
    key('minute', ' ');
    await settle(fixture);
    expect(fixture.componentInstance.f.time().value()).toBe('11:55');
    expect(list('minute')).toBeNull();
  });

  it('typing by hand still goes through the mask, and the picker opens on what was typed', async () => {
    const fixture = await setup('');
    field().value = '0917';
    field().dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(fixture.componentInstance.f.time().value()).toBe('09:17');

    await open(fixture);
    expect(selected('hour')).toEqual(['09']);
    expect(selected('minute')).toEqual(['17']);
  });

  it('a disabled picker does not open', async () => {
    const fixture = await setup('10:30');
    fixture.componentInstance.disabled.set(true);
    await settle(fixture);

    expect(trigger().disabled).toBe(true);
    trigger().click();
    await settle(fixture);
    expect(list('hour')).toBeNull();
  });
});
