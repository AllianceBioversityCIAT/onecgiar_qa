import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { QaDatePicker } from './qa-date-picker';

@Component({
  imports: [QaDatePicker],
  template: `<qa-date-picker [value]="value()" [openAt]="openAt()" [mode]="mode()" />`,
})
class Host {
  readonly value = signal('');
  readonly openAt = signal('');
  readonly mode = signal<'single' | 'range'>('single');
}

async function settle(fixture: ComponentFixture<Host>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function heading(fixture: ComponentFixture<Host>): Promise<string> {
  document.querySelector<HTMLButtonElement>('qa-date-picker button[aria-label]')!.click();
  await settle(fixture);
  return document.querySelector('[brnCalendarHeader]')?.textContent?.trim() ?? '';
}

describe('QaDatePicker opening month', () => {
  afterEach(() => document.querySelectorAll('[brnCalendarHeader]').forEach((e) => e.closest('[role="dialog"]')?.remove()));

  it('opens on the reference month when the field is empty (F-024)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.openAt.set('14 Feb 2027');
    await settle(fixture);
    expect(await heading(fixture)).toBe('February 2027');
  });

  it('opens on the value month when the field has a date, ignoring the reference', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.value.set('03 Apr 2027');
    fixture.componentInstance.openAt.set('14 Feb 2027');
    await settle(fixture);
    expect(await heading(fixture)).toBe('April 2027');
  });

  it('opens on the reference month in range mode too', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.mode.set('range');
    fixture.componentInstance.openAt.set('14 Feb 2027');
    await settle(fixture);
    expect(await heading(fixture)).toBe('February 2027');
  });
});
