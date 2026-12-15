import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QaSelect } from './qa-select';

@Component({
  imports: [QaSelect],
  template: `<qa-select label="Timeline" appearance="scope" value="1" [options]="options" />`,
})
class Host {
  readonly options = [{ value: '1', label: 'Main Batch - 2026 annual reporting of every science program', tag: 'Open' }];
}

/** The page-title picker: a long name wraps inside its own box; the tag and the chevron never drop to a line of their own. */
describe('qa-select appearance="scope"', () => {
  it('the trigger row never wraps; the name wraps inside its box, the tag and chevron keep their size', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const trigger: HTMLElement = fixture.nativeElement.querySelector('[data-scope-trigger]');
    expect(trigger.classList.contains('flex-wrap')).toBe(false);
    const value: HTMLElement = trigger.querySelector('[data-scope-value]')!;
    expect([...value.classList]).toEqual(expect.arrayContaining(['min-w-0', 'break-words']));
    const chevron = trigger.querySelector('svg')!;
    expect(chevron.classList.contains('flex-none')).toBe(true);
    expect(trigger.lastElementChild).toBe(chevron);
  });
});
