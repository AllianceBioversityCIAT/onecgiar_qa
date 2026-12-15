import { TestBed } from '@angular/core/testing';
import { ReviewCodeInfo } from './review-code-info';

/**
 * UX sweep 15-Dec (qa-visual FAIL, 390px at 200 %): the label/value rows of the ⓘ broke word by word and ran out of the
 * bubble. jsdom has no layout, so this guards the classes the fix relies on: the list is a size container, under 15rem
 * (large text: the rem grows, the 256px list does not) each row stacks the label over the value, and values wrap.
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
    const rows = [...dl.querySelectorAll(':scope > div')];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.className).toContain('@max-[15rem]:flex-col');
    for (const dd of dl.querySelectorAll('dd')) expect(dd.className).toContain('break-words');
  });
});
