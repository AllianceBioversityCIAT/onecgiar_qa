// @akili-spec changes/round-one-second-assessment
import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, switchMap, throwError, timer } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentSummary, AssessmentView } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { ReviewView } from './review-view';
import { viewFixture } from './review.api-fixture';

const A = { id: 5, nickname: 'ana' };
const withHeader = (extra: object, over: Partial<AssessmentView> = {}): AssessmentView => {
  const v = viewFixture(over);
  return { ...v, header: { ...v.header, ...extra } };
};

describe('ReviewView second assessment (FR-1, FR-4, FR-9)', () => {
  let view: AssessmentView;
  const setFurther = vi.fn<(t: number, c: number, v: boolean) => Observable<AssessmentSummary>>();
  const validateFirst = vi.fn<(t: number, c: number) => Observable<AssessmentSummary>>();
  let harness: RouterTestingHarness;
  const toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) };

  const open = async () => {
    harness = await RouterTestingHarness.create('/results/9890?timeline=29');
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
    return harness.routeNativeElement as HTMLElement;
  };
  const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() => {
    setFurther.mockReset().mockReturnValue(of({ status: 'pending', assessedBy: null, finishedAt: null, furtherAssessment: true }));
    validateFirst.mockReset().mockReturnValue(of({ status: 'quality_assessed', assessedBy: { id: 6, nickname: 'ben' }, finishedAt: '2026-12-07T10:00:00.000Z' }));
    view = viewFixture();
    toasts.error.mockReset();
    const api = {
      view: () => of(view),
      timelines: () => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' as const }),
      quickComments: () => of([]),
      programResponses: () => of([]),
      setFurtherAssessment: setFurther,
      validateFirst,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', children: [] },
          { path: 'results/:code', component: ReviewView },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: { list: () => of([]), sendEvent: () => of(undefined) } },
        { provide: AuthSession, useValue: { user: signal({ id: 6, assignments: [{ role: 'ASSESSOR' }] }) } },
        { provide: Toasts, useValue: toasts },
      ],
    });
  });

  it('shows the toggle only with canSetFlag, named once by its label (which still toggles it)', async () => {
    view = withHeader({ canSetFlag: true });
    const el = await open();
    const sw = el.querySelector('[role="switch"]');
    expect(sw).not.toBeNull();
    // One name source: the <label> itself, so a screen reader says "Further assessment" once.
    const label = el.querySelector('label#review-further-label');
    expect(label).not.toBeNull();
    expect(sw!.getAttribute('aria-labelledby')).toBe('review-further-label');
    expect(el.querySelectorAll('#review-further-label').length).toBe(1);
    expect(text(label!)).toBe('Further assessment');
    expect(sw!.getAttribute('aria-describedby')).toBeNull();
    label!.querySelector('span')!.click();
    await harness.fixture.whenStable();
    expect(setFurther).toHaveBeenCalledWith(29, 9890, true);
  });

  it('desktop: the switch row is as tall as the 32 px buttons beside it, so both sit on one centre line', async () => {
    view = withHeader({ canSetFlag: true });
    const label = (await open()).querySelector('label#review-further-label');
    expect(label).not.toBeNull();
    expect(label!.classList).toContain('min-h-8');
    expect(label!.classList).toContain('items-center');
  });

  it('hides the toggle without canSetFlag', async () => {
    view = withHeader({ canSetFlag: false });
    expect((await open()).querySelector('[role="switch"]')).toBeNull();
  });

  it('turning the toggle on sends PUT true', async () => {
    view = withHeader({ canSetFlag: true });
    const el = await open();
    el.querySelector<HTMLElement>('[role="switch"]')!.click();
    await harness.fixture.whenStable();
    expect(setFurther).toHaveBeenCalledWith(29, 9890, true);
  });

  it('first-end reviewer A: only the read-only banner says it (no second banner naming A), no Validate first, no Finish', async () => {
    view = withHeader(
      { furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'quality_assessed', canValidateFirst: false, canSetFlag: false },
      { writable: false, readOnlyReason: 'awaiting_second_reviewer' },
    );
    const el = await open();
    // A must still be told why the page is read only (FR-9: a read-only banner for the first-end reviewer).
    const readOnly = el.querySelector('[data-testid="review-read-only"]');
    expect(readOnly).not.toBeNull();
    expect(text(readOnly!)).toContain('A different assessor must do the second one');
    expect(el.querySelector('[data-testid="review-second-assessment"]')).toBeNull();
    expect(el.querySelector('[data-testid="review-validate-first"]')).toBeNull();
    const footer = el.querySelector('qa-review-footer');
    expect(footer).not.toBeNull();
    expect(text(footer!)).not.toContain('Finish assessment');
  });

  it('any other reader of a result waiting for its second assessment sees the banner, without the helper line', async () => {
    view = withHeader({ furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'quality_assessed', canValidateFirst: false, canSetFlag: false });
    const banner = (await open()).querySelector('[data-testid="review-second-assessment"]');
    expect(banner).not.toBeNull();
    expect(banner!.getAttribute('role')).toBe('status');
    expect(text(banner!)).toBe('First assessment by ana (validated). This result is waiting for a second assessment.');
  });

  it('second reviewer B: plain copy, Validate first assessment is offered, and calls the API', async () => {
    view = withHeader({ furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'returned', canValidateFirst: true, canSetFlag: false });
    const el = await open();
    const banner = el.querySelector('[data-testid="review-second-assessment"]');
    expect(banner).not.toBeNull();
    const strong = banner!.querySelector('strong');
    expect(strong).not.toBeNull();
    expect(text(strong!)).toBe('First assessment by ana (with comments).');
    expect(text(banner!)).toContain('First assessment by ana (with comments). This result is waiting for a second assessment.');
    expect(text(banner!)).toContain('Validate it as it stands, or change fields, add comments and use Finish assessment.');
    expect(text(banner!)).not.toContain('or change fields / comment and Finish');
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="review-validate-first"]');
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain('Validate first assessment');
    btn!.click();
    await harness.fixture.whenStable();
    expect(validateFirst).toHaveBeenCalledWith(29, 9890);
  });

  it('the banner has a visible border (the amber ink at 30 %, as the danger banners do), never the fill colour again', async () => {
    view = withHeader({ furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'returned', canValidateFirst: true, canSetFlag: false });
    const banner = (await open()).querySelector('[data-testid="review-second-assessment"]');
    expect(banner).not.toBeNull();
    expect(banner!.classList).toContain('border-(--st-editing-fg)/30');
    expect(banner!.classList).not.toContain('border-(--st-editing-bg)');
  });

  it('the banner reflows at 200 % text: text and error wrap, the button may wrap its label and fills a phone row', async () => {
    view = withHeader({ furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'returned', canValidateFirst: true, canSetFlag: false });
    validateFirst.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    const el = await open();
    el.querySelector<HTMLButtonElement>('[data-testid="review-validate-first"]')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const banner = el.querySelector('[data-testid="review-second-assessment"]');
    expect(banner).not.toBeNull();
    // Validate first is never queued (like Finish): the reason is said once, here.
    const alert = banner!.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(text(alert!)).toContain('could not reach');
    for (const piece of [alert!, ...banner!.querySelectorAll('span.text-pretty')]) {
      expect(piece.classList).toContain('wrap-anywhere');
      expect(piece.classList).not.toContain('whitespace-nowrap');
      expect(piece.classList).not.toContain('truncate');
    }
    const btn = banner!.querySelector('[data-testid="review-validate-first"]');
    expect(btn).not.toBeNull();
    expect(btn!.classList).toContain('max-sm:w-full');
    expect(btn!.classList).toContain('max-w-full');
    expect(btn!.classList).toContain('whitespace-normal');
  });

  describe('a failed switch', () => {
    it('a network failure is said once, by the Unsent list: no inline error, no toast, the switch goes back', async () => {
      view = withHeader({ canSetFlag: true });
      // A lost request fails a moment later, as in the browser (the switch is painted "on" first).
      setFurther.mockReturnValue(timer(1).pipe(switchMap(() => throwError(() => new HttpErrorResponse({ status: 0 })))));
      const el = await open();
      el.querySelector<HTMLElement>('[role="switch"]')!.click();
      harness.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 5));
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(setFurther).toHaveBeenCalledWith(29, 9890, true);
      expect(el.querySelector('#review-further-error')).toBeNull();
      expect(text(el)).not.toContain('could not reach');
      expect(toasts.error).not.toHaveBeenCalled();
      expect(el.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
    });

    it('any other failure is said under the switch, tied to it, and wraps inside the page (own full line on phones)', async () => {
      view = withHeader({ canSetFlag: true });
      setFurther.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      const el = await open();
      el.querySelector<HTMLElement>('[role="switch"]')!.click();
      await harness.fixture.whenStable();
      harness.detectChanges();
      const alert = el.querySelector('#review-further-error');
      expect(alert).not.toBeNull();
      expect(alert!.getAttribute('role')).toBe('alert');
      const sw = el.querySelector('[role="switch"]');
      expect(sw).not.toBeNull();
      expect(sw!.getAttribute('aria-describedby')).toBe('review-further-error');
      // Takes the width of the switch block instead of widening it (desktop: nothing in the title row moves)…
      expect(alert!.classList).toContain('w-0');
      expect(alert!.classList).toContain('min-w-full');
      expect(alert!.classList).toContain('wrap-anywhere');
      expect(alert!.classList).not.toContain('whitespace-nowrap');
      // …and on phones that block is a full row of its own.
      const block = alert!.parentElement!;
      expect(block.contains(sw)).toBe(true);
      expect(block.classList).toContain('max-sm:basis-full');
      expect(block.classList).toContain('min-w-0');
    });
  });
});
