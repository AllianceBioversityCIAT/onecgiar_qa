import { TestBed } from '@angular/core/testing';
import { ReviewCodeInfo } from './review-code-info';

/**
 * UX sweep 15-Dec (qa-visual FAIL, 390px at 200 %): the label/value rows of the ⓘ broke word by word and ran out of the
 * bubble; on desktop the 250px bubble split the date and the names (qa-visual FAIL, 1440). jsdom has no layout, so this
 * guards the classes the fix relies on: the list asks for 22rem (capped by the viewport), labels never wrap, under 20rem
 * (large text grows the rem, not the list) each row stacks the label over the value, and values wrap only as a last resort.
 */
describe('ReviewCodeInfo with large text', () => {
  it('stacks label over value when the list is narrow for the text, and lets long values wrap', async () => {
    const fixture = TestBed.createComponent(ReviewCodeInfo);
    fixture.componentRef.setInput('details', [
      { label: 'Science program', value: 'SP02 Sustainable Farming' },
      { label: 'Timeline', value: 'AI flow validation 2026-12-10' },
    ]);
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector('button')!.dispatchEvent(new Event('focus'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    fixture.detectChanges();
    const dl = document.body.querySelector('[role="tooltip"] dl')!;
    expect(dl.className).toMatch(/(^|\s)@container(\s|$)/);
    expect(dl.className).toContain('w-[22rem]');
    expect(document.body.querySelector('[role="tooltip"]')!.className).toContain('max-w-[min(22rem,calc(100vw-2rem))]');
    for (const dt of dl.querySelectorAll('dt')) expect(dt.className).toContain('whitespace-nowrap');
    const rows = [...dl.querySelectorAll(':scope > div')];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.className).toContain('@max-[20rem]:flex-col');
    for (const dd of dl.querySelectorAll('dd')) expect(dd.className).toContain('break-words');
  });
});
