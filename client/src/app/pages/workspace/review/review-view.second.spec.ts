// @akili-spec changes/round-one-second-assessment
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of } from 'rxjs';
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
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
  });

  it('shows the toggle only with canSetFlag, with an accessible name', async () => {
    view = withHeader({ canSetFlag: true });
    const el = await open();
    const sw = el.querySelector('[role="switch"]')!;
    expect(sw).not.toBeNull();
    expect(text(el.querySelector(`#${sw.getAttribute('aria-labelledby')}`)!)).toBe('Further assessment');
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

  it('first-end reviewer A: banner with A and the outcome, no Validate first, no Finish', async () => {
    view = withHeader(
      { furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'quality_assessed', canValidateFirst: false, canSetFlag: false },
      { writable: false, readOnlyReason: 'awaiting_second_reviewer' },
    );
    const el = await open();
    const banner = el.querySelector('[data-testid="review-second-assessment"]')!;
    expect(banner.getAttribute('role')).toBe('status');
    expect(text(banner)).toContain('First assessment by ana (validated)');
    expect(text(banner)).toContain('waiting for a second assessment');
    // A must still be told why the page is read only (FR-9: a read-only banner for the first-end reviewer).
    expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toContain('A different assessor must do the second one');
    expect(el.querySelector('[data-testid="review-validate-first"]')).toBeNull();
    expect(text(el.querySelector('qa-review-footer')!)).not.toContain('Finish assessment');
  });

  it('second reviewer B: Validate first assessment is offered, and calls the API', async () => {
    view = withHeader({ furtherAssessment: true, firstAssessedBy: A, firstEndOutcome: 'returned', canValidateFirst: true, canSetFlag: false });
    const el = await open();
    expect(text(el.querySelector('[data-testid="review-second-assessment"]')!)).toContain('(with comments)');
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="review-validate-first"]')!;
    expect(btn.textContent).toContain('Validate first assessment');
    expect(text(el)).toContain('or change fields / comment and Finish');
    btn.click();
    await harness.fixture.whenStable();
    expect(validateFirst).toHaveBeenCalledWith(29, 9890);
  });
});
