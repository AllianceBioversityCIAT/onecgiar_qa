import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { qaButtonClasses } from './button/qa-button';
import { QaSegmented, QaSegmentedLayout, QaSegmentedOption } from './segmented/qa-segmented';

/**
 * Large text (130% / 200%) on a phone: kit pieces grow and reflow instead of running off the screen.
 * jsdom has no layout, so this pins the contract; the layout itself was measured in the browser (30-nov).
 */
describe('Kit under large text', () => {
  it('a button label can wrap and the button can shrink to its longest word', () => {
    const classes = qaButtonClasses('primary', 'md', null).split(' ');
    expect(classes).not.toContain('whitespace-nowrap');
    expect(classes).toContain('whitespace-normal');
    expect(classes).toContain('shrink');
    expect(classes).toContain('max-w-full');
    expect(classes.some((c) => /^h-\d/.test(c))).toBe(false);
  });

  @Component({
    imports: [QaSegmented],
    template: `<qa-segmented [options]="options" [layout]="layout()" size="compact" aria-label="In QA" value="assessed" />`,
  })
  class Host {
    readonly layout = signal<QaSegmentedLayout>('fill');
    readonly options: QaSegmentedOption[] = [
      { value: 'hidden', label: 'Hidden' },
      { value: 'view', label: 'View only' },
      { value: 'assessed', label: 'Assessed' },
    ];
  }

  const fixedHeight = (el: Element) => [...el.classList].filter((c) => /^h-(\d|\[)/.test(c));

  it('a filled segmented control stacks its 3 options when the row is narrow, and its segments only have a minimum height', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const track = fixture.nativeElement.querySelector('[brnRadioGroup]') as HTMLElement;
    expect(track.className).toContain('grid-cols-1');
    expect(track.className).toContain('@min-[17.5rem]:flex');
    for (const label of fixture.nativeElement.querySelectorAll('label')) expect(fixedHeight(label)).toEqual([]);
  });

  it('an inline segmented control grows with its text too', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.layout.set('inline');
    fixture.detectChanges();
    await fixture.whenStable();
    const track = fixture.nativeElement.querySelector('[brnRadioGroup]') as HTMLElement;
    expect(fixedHeight(track)).toEqual([]);
    for (const label of fixture.nativeElement.querySelectorAll('label')) expect(fixedHeight(label)).toEqual([]);
  });
});
