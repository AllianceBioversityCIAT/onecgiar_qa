import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QaSelect } from './qa-select';

@Component({
  imports: [QaSelect],
  template: `<qa-select label="Timeline" [options]="options" [wrapDescriptions]="wrap()" />`,
})
class Host {
  readonly wrap = input(false);
  readonly options = [{ value: '1', label: 'Main 2026', description: 'Open early · step opens 20 Dec 2026, 09:00 CET (Rome)' }];
}

/** Option descriptions: one line with "…" by default; `wrapDescriptions` (the Results timeline picker) shows them whole. */
describe('qa-select option descriptions', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
  });
  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((n) => (n.innerHTML = '')));

  const descriptionOf = async (wrap: boolean) => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('wrap', wrap);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('qa-select button').click();
    await fixture.whenStable();
    fixture.detectChanges();
    return [...document.querySelectorAll<HTMLElement>('[role="option"] span')].find((s) => s.textContent?.trim().startsWith('Open early'))!;
  };

  it('default: the description stays on one line (truncate)', async () => {
    expect((await descriptionOf(false)).classList.contains('truncate')).toBe(true);
  });

  it('wrapDescriptions: the description wraps, never cut', async () => {
    const d = await descriptionOf(true);
    expect(d.classList.contains('truncate')).toBe(false);
    expect(d.classList.contains('text-pretty')).toBe(true);
  });
});
