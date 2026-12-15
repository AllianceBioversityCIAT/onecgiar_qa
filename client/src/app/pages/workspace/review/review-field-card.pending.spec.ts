// F-067: a field that still needs the reviewer stands out on its card, and turning Validated shows for a moment.
import { TestBed } from '@angular/core/testing';
import { ReviewFieldCard } from './review-field-card';
import { field, viewFixture } from './review.api-fixture';
import { toReviewVm } from './review.mapper';
import { FieldVm } from './review-model';

/** The card of one field as the page builds it for a round-1 assessor. */
const vmOf = (validated: boolean, writable = true): FieldVm =>
  toReviewVm(
    viewFixture({ writable, readOnlyReason: writable ? null : 'step_closed', sections: [{ key: 'general_information', label: 'General', fields: [field({ key: 'geo.countries', label: 'Countries', validated })] }], other: [] }),
    true,
    1053,
    'assessor',
  ).sections[0].fields[0];

describe('ReviewFieldCard pending (F-067)', () => {
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const render = (vm: FieldVm) => {
    const fixture = TestBed.createComponent(ReviewFieldCard);
    fixture.componentRef.setInput('field', vm);
    fixture.detectChanges();
    return fixture;
  };

  /** The rail is drawn in this colour token (an inset shadow on the card's left edge). */
  const rail = (el: Element, token: string) => [...el.classList].some((c) => c.startsWith('shadow-[inset_3px_0_0_var(' + token + ')'));

  afterEach(() => vi.useRealTimers());

  it('pending: an amber rail on the card and an amber "Not validated" mark with an icon', () => {
    const el = render(vmOf(false)).nativeElement as HTMLElement;
    expect(el.getAttribute('data-pending')).toBe('true');
    expect(rail(el, '--st-editing-fg')).toBe(true);
    const mark = el.querySelector('[data-attention="true"]')!;
    expect(text(mark)).toBe('Not validated');
    expect(mark.classList.contains('qa-tag--warn')).toBe(true);
    expect(mark.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('validated: no rail, the green mark', () => {
    const el = render(vmOf(true)).nativeElement as HTMLElement;
    expect(el.hasAttribute('data-pending')).toBe(false);
    expect(rail(el, '--st-editing-fg')).toBe(false);
    expect(el.querySelector('[data-attention="true"]')).toBeNull();
    expect(text(el)).toContain('Validated');
  });

  it('read only: the same grey mark as before, no rail', () => {
    const el = render(vmOf(false, false)).nativeElement as HTMLElement;
    expect(el.hasAttribute('data-pending')).toBe(false);
    expect(el.querySelector('[data-attention="true"]')).toBeNull();
    const mark = el.querySelector('qa-review-state-chips > span')!;
    expect(text(mark)).toBe('Not validated');
    expect(mark.classList.contains('qa-tag--neutral')).toBe(true);
  });

  it('pending → validated: the rail turns green and the mark lands for a moment, then the card rests', () => {
    vi.useFakeTimers();
    const fixture = render(vmOf(false));
    const el = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('field', vmOf(true));
    fixture.detectChanges();
    expect(el.getAttribute('data-settled')).toBe('true');
    expect(rail(el, '--st-approved-fg')).toBe(true);
    expect(rail(el, '--st-editing-fg')).toBe(false);
    expect(el.querySelector('qa-review-state-chips > span')!.classList.contains('qa-reveal')).toBe(true);
    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(el.hasAttribute('data-settled')).toBe(false);
    expect(rail(el, '--st-approved-fg')).toBe(false);
  });

  it('a card that opens already validated does not play the transition', () => {
    const el = render(vmOf(true)).nativeElement as HTMLElement;
    expect(el.hasAttribute('data-settled')).toBe(false);
    expect(el.querySelector('.qa-reveal')).toBeNull();
  });

  it('pending → read only (the assessment ended): the mark leaves without the "validated" transition', () => {
    const fixture = render(vmOf(false));
    const el = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('field', vmOf(false, false));
    fixture.detectChanges();
    expect(el.hasAttribute('data-pending')).toBe(false);
    expect(el.hasAttribute('data-settled')).toBe(false);
  });
});
