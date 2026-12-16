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

  it('Lead round 2 with one escalated field: "9 fields approved, 1 escalated to the TPB."', () => {
    const t = confirmText({ escalated: 1 });
    expect(t).toContain('9 fields approved, 1 escalated to the TPB.');
    expect(t).not.toContain('with comments');
  });

  it('Lead round 2 with none escalated: only "9 fields approved."', () => {
    const t = confirmText({ escalated: 0 });
    expect(t).toContain('9 fields approved.');
    expect(t).not.toContain('escalated');
    expect(t).not.toContain('with comments');
  });

  it('every other reader keeps "N with comments"', () => {
    expect(confirmText({ commentedCount: 3 })).toContain('9 fields approved, 3 with comments.');
  });

  describe('QA-02 (a): fields marked not implemented go to the PPU, and the confirm says so', () => {
    it('only not implemented: "9 fields approved, 1 not implemented (to the PPU)." and the result becomes Pending PPU', () => {
      const t = confirmText({ escalated: 0, notImplemented: 1, finishTo: 'Pending PPU' });
      expect(t).toContain('9 fields approved, 1 not implemented (to the PPU). The result becomes Pending PPU.');
      expect(t).not.toContain('escalated');
    });

    it('both kinds: each count with where it goes', () => {
      const t = confirmText({ escalated: 2, notImplemented: 1 });
      expect(t).toContain('9 fields approved, 2 escalated to the TPB, 1 not implemented (to the PPU). The result becomes Pending for TPB review.');
    });

    it('none of either, or not the Lead\'s round 2 (null): nothing about it', () => {
      expect(confirmText({ escalated: 0, notImplemented: 0 })).toContain('9 fields approved. The result');
      expect(confirmText({ commentedCount: 3, notImplemented: null })).not.toContain('not implemented');
    });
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
    const el = render({ progress: { approved: 12, resolved: 12, total: 16, extra: 0, extraLabel: 'with comments' }, openCount: 4 }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('12 of 16 approved · 4 to go');
    const bar = progress(el)!.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('12');
    expect(bar.getAttribute('aria-valuemax')).toBe('16');
    expect(bar.getAttribute('aria-valuetext')).toBe('12 of 16 fields approved');
    expect(text(el)).not.toContain('need your attention');
  });

  it('counts only the approved ones, and names the others apart: 1 approved + 1 commented is never "2 approved"', () => {
    const el = render({ progress: { approved: 1, resolved: 2, total: 19, extra: 1, extraLabel: 'with comments' } }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('1 of 19 approved · 1 with comments · 17 to go');
    expect(progress(el)!.querySelector('[role="progressbar"]')!.getAttribute('aria-valuetext')).toBe('1 of 19 fields approved');
  });

  it('Lead round 2: the others are the escalated ones', () => {
    const el = render({ progress: { approved: 3, resolved: 5, total: 19, extra: 2, extraLabel: 'escalated' } }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('3 of 19 approved · 2 escalated · 14 to go');
  });

  it('everything handled but not all approved: says so, with no "All fields approved"', () => {
    const el = render({ progress: { approved: 4, resolved: 5, total: 5, extra: 1, extraLabel: 'with comments' } }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('4 of 5 approved · 1 with comments — ready to finish');
  });

  it('"Next to approve" asks the page for the next pending field', () => {
    const fixture = render({ progress: { approved: 12, resolved: 12, total: 16, extra: 0, extraLabel: 'with comments' } });
    const asked = vi.fn();
    fixture.componentInstance.nextPending.subscribe(asked);
    button(fixture.nativeElement, 'Next to approve')!.click();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('nothing to go: the final state, without the button', () => {
    const el = render({ progress: { approved: 16, resolved: 16, total: 16, extra: 0, extraLabel: 'with comments' } }).nativeElement as HTMLElement;
    expect(text(progress(el))).toBe('All fields approved — ready to finish');
    expect(button(el, 'Next to approve')).toBeUndefined();
    expect(button(el, 'Finish assessment')).toBeDefined();
  });

  it('without progress (read only, the TPB, the PPU) the footer reads as before', () => {
    const el = render({ openCount: 2 }).nativeElement as HTMLElement;
    expect(progress(el)).toBeNull();
    expect(button(el, 'Next to approve')).toBeUndefined();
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

/**
 * Phone with large text (390px at 130 % / 200 %): the footer was cut on the right ("Finish assessment" and the bar ran
 * off the screen) and took ~40 % of the height. jsdom has no layout, so this guards the classes the fix relies on: every
 * group of the footer may wrap, nothing in it keeps a fixed minimum width, and under 20rem (large text on a phone, the
 * rem of a container query grows with the text) the bar goes compact.
 */
describe('ReviewFooter on a phone with large text', () => {
  const render = (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(ReviewFooter);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const modes: Record<string, Record<string, unknown>> = {
    normal: { progress: { resolved: 0, total: 20 }, openCount: 20 },
    warn: { mode: 'warn', warnCount: 2, warnText: 'fields still need your review.' },
    confirm: { mode: 'confirm', resolvedCount: 9, finishTo: 'Assessed' },
  };

  for (const [name, inputs] of Object.entries(modes)) {
    it(`${name}: every group holding buttons can wrap, and no element keeps a fixed minimum width`, () => {
      const el = render(inputs);
      const groups = [...el.querySelectorAll('div, span')].filter((g) => [...g.children].some((c) => c.tagName === 'BUTTON'));
      expect(groups.length).toBeGreaterThan(0);
      for (const g of groups) expect(g.className, g.outerHTML.slice(0, 120)).toMatch(/(^|\s)flex-wrap(\s|$)/);
      const fixedMin = [...el.querySelectorAll('*')].filter((e) => /(^|\s)min-w-\[\d/.test(e.getAttribute('class') ?? ''));
      expect(fixedMin.map((e) => e.outerHTML.slice(0, 120))).toEqual([]);
    });
  }

  it('compact under 20rem: the section buttons keep their names but show only the arrow, the bar is left to the text', () => {
    const el = render(modes['normal']);
    const prev = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Previous section'))!;
    expect(prev.querySelector('.\\@max-\\[20rem\\]\\:sr-only')?.textContent?.trim()).toBe('Previous section');
    expect(el.querySelector('qa-progress')!.getAttribute('class')).toContain('@max-[20rem]:hidden');
  });
});
