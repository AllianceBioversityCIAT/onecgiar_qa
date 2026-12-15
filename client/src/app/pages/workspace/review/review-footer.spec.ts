import { TestBed } from '@angular/core/testing';
import { ReviewFooter } from './review-footer';

describe('ReviewFooter confirm text (UAT D1)', () => {
  const confirmText = (inputs: Record<string, unknown>): string => {
    const fixture = TestBed.createComponent(ReviewFooter);
    fixture.componentRef.setInput('mode', 'confirm');
    fixture.componentRef.setInput('resolvedCount', 9);
    fixture.componentRef.setInput('commentedCount', 0);
    fixture.componentRef.setInput('finishTo', 'Pending for TPB review');
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return (fixture.nativeElement.querySelector('#review-finish-text') as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
  };

  it('Lead round 2 with one escalated field: "9 fields reviewed, 1 escalated to the TPB."', () => {
    const t = confirmText({ escalated: 1 });
    expect(t).toContain('9 fields reviewed, 1 escalated to the TPB.');
    expect(t).not.toContain('with comments');
  });

  it('Lead round 2 with none escalated: only "9 fields reviewed."', () => {
    const t = confirmText({ escalated: 0 });
    expect(t).toContain('9 fields reviewed.');
    expect(t).not.toContain('escalated');
    expect(t).not.toContain('with comments');
  });

  it('every other reader keeps "N with comments"', () => {
    expect(confirmText({ commentedCount: 3 })).toContain('9 fields reviewed, 3 with comments.');
  });
});

describe('ReviewFooter progress (F-067)', () => {
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const render = (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(ReviewFooter);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture;
  };
  const progress = (el: Element) => el.querySelector('[data-testid="review-progress"]');
  const button = (el: Element, name: string) => [...el.querySelectorAll('button')].find((b) => text(b) === name);

  it('says how many are reviewed and how many to go, with a labelled bar', () => {
    const el = render({ progress: { resolved: 12, total: 16 }, openCount: 4 }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('12 of 16 reviewed · 4 to go');
    const bar = progress(el)!.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('12');
    expect(bar.getAttribute('aria-valuemax')).toBe('16');
    expect(bar.getAttribute('aria-valuetext')).toBe('12 of 16 fields reviewed');
    expect(text(el)).not.toContain('need your attention');
  });

  it('"Next to validate" asks the page for the next pending field', () => {
    const fixture = render({ progress: { resolved: 12, total: 16 } });
    const asked = vi.fn();
    fixture.componentInstance.nextPending.subscribe(asked);
    button(fixture.nativeElement, 'Next to validate')!.click();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('nothing to go: the final state, without the button', () => {
    const el = render({ progress: { resolved: 16, total: 16 } }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('All fields reviewed — ready to finish');
    expect(button(el, 'Next to validate')).toBeUndefined();
    expect(button(el, 'Finish assessment')).toBeDefined();
  });

  it('without progress (read only, the TPB, the PPU) the footer reads as before', () => {
    const el = render({ openCount: 2 }).nativeElement as HTMLElement;
    expect(progress(el)).toBeNull();
    expect(button(el, 'Next to validate')).toBeUndefined();
    expect(text(el)).toContain('2 fields need your attention');
  });
});

describe('ReviewFooter Finish with pending fields (UX sweep 15-Dec)', () => {
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const render = () => {
    const fixture = TestBed.createComponent(ReviewFooter);
    fixture.componentRef.setInput('mode', 'warn');
    fixture.componentRef.setInput('warnCount', 3);
    fixture.detectChanges();
    return fixture;
  };
  const button = (el: Element, name: string) => [...el.querySelectorAll('button')].find((b) => text(b) === name)!;

  it('"Review them" is the primary action and "Finish anyway" the secondary one', () => {
    const el = render().nativeElement as HTMLElement;
    expect(button(el, 'Review them').className).toContain('bg-(--primary)');
    expect(button(el, 'Finish anyway').className).not.toContain('bg-(--primary)');
  });

  it('each one still does what it did', () => {
    const fixture = render();
    const review = vi.fn();
    const anyway = vi.fn();
    fixture.componentInstance.reviewThem.subscribe(review);
    fixture.componentInstance.finishAnyway.subscribe(anyway);
    button(fixture.nativeElement, 'Review them').click();
    expect(review).toHaveBeenCalledTimes(1);
    expect(anyway).not.toHaveBeenCalled();
    button(fixture.nativeElement, 'Finish anyway').click();
    expect(anyway).toHaveBeenCalledTimes(1);
  });
});
