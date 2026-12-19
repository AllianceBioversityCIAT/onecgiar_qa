// UX pass on the review page (audit 2026-12-01: UX-03, UX-07, UX-08, UX-19, UX-20, UX-23).
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment, ValidationSummary, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { viewFixture } from './review.api-fixture';
import { ReviewView } from './review-view';

/** The signed-in assessor of the fixture. */
const ME = 1053;
const REVIEW_TITLE = 'Review · PRMS Quality Assurance';
const RESULTS_TITLE = 'Results in QA · PRMS Quality Assurance';

const summary = (over: Partial<ValidationSummary> = {}): ValidationSummary => ({ status: 'pending', assessedBy: [], finishedAt: null, validations: [], ...over });

class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number) => Observable<AssessmentView>>(() => of(viewFixture()));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 31, timeZone: 'Europe/Rome' }));
  setValidations = vi.fn(() => of(summary()));
  addComment = vi.fn();
  finish = vi.fn(() => of(summary({ status: 'returned' })));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  saveQuickComment = vi.fn();
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}

class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

describe('ReviewView UX pass (audit 2026-12-01)', () => {
  let api: FakeApi;
  let harness: RouterTestingHarness;

  const open = async (url = '/results/9890?timeline=29') => {
    harness = await RouterTestingHarness.create(url);
    await settle();
    return harness.routeNativeElement as HTMLElement;
  };
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const buttons = (el: Element) => [...el.querySelectorAll('button')];
  const byName = (el: Element, name: string) => buttons(el).find((b) => (b.getAttribute('aria-label') ?? text(b)) === name);
  const anywhere = (name: string) => byName(document.body, name);
  const footer = (el: Element) => el.querySelector('qa-review-footer')!;
  const draftBox = () => document.querySelector<HTMLTextAreaElement>('#review-comment-draft')!;
  const type = (value: string) => {
    const box = draftBox();
    box.value = value;
    box.dispatchEvent(new Event('input'));
    harness.detectChanges();
  };
  const openComment = async (el: HTMLElement) => {
    byName(el, 'Add comment for Title of Result')!.click();
    await settle();
  };

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', title: RESULTS_TITLE, children: [] },
          { path: 'results/:code', title: REVIEW_TITLE, component: ReviewView },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: new FakeAiApi() },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
  });

  describe('UX-03: an empty comment says so on screen', () => {
    it('the message is visible under the box and the box keeps a red border while focused', async () => {
      const el = await open();
      await openComment(el);
      anywhere('Add comment')!.click();
      await settle();
      expect(api.addComment).not.toHaveBeenCalled();
      const error = document.querySelector('#review-comment-error')!;
      expect(text(error)).toBe('Write a comment before adding it.');
      expect(error.classList.contains('sr-only')).toBe(false);
      expect(error.classList.contains('text-(--danger)')).toBe(true);
      const box = draftBox();
      expect(box.classList.contains('focus:border-(--danger)')).toBe(true);
      expect(box.classList.contains('focus:border-(--primary)')).toBe(false);
    });

    it('without an error the box keeps its normal focus colour (control case)', async () => {
      const el = await open();
      await openComment(el);
      expect(document.querySelector('#review-comment-error')).toBeNull();
      expect(draftBox().classList.contains('focus:border-(--primary)')).toBe(true);
    });
  });

  describe('UX-19: the comment length counter', () => {
    const count = () => document.querySelector('[data-testid="review-comment-count"]');
    const notice = () => text(document.querySelector('[data-testid="review-comment-count-notice"]')!);

    it('stays hidden under 80% of the 2,000 limit', async () => {
      const el = await open();
      await openComment(el);
      type('a'.repeat(1599));
      expect(count()).toBeNull();
      expect(notice()).toBe('');
    });

    it('shows "1,600 / 2,000" from 80%, with a quiet notice in steps of 100', async () => {
      const el = await open();
      await openComment(el);
      type('a'.repeat(1600));
      expect(text(count()!)).toBe('1,600 / 2,000');
      expect(notice()).toBe('About 400 characters left.');
      type('a'.repeat(1650));
      expect(notice()).toBe('About 400 characters left.');
      type('a'.repeat(1950));
      expect(text(count()!)).toBe('1,950 / 2,000');
      expect(notice()).toBe('100 characters or fewer left.');
    });

    it('over the limit it turns red and says so', async () => {
      const el = await open();
      await openComment(el);
      type('a'.repeat(2001));
      expect(text(count()!)).toBe('2,001 / 2,000');
      expect(count()!.classList.contains('text-(--danger)')).toBe(true);
      expect(notice()).toBe('Over the limit of 2,000 characters.');
    });
  });

  describe('UX-07: the open section lives in the URL', () => {
    const section = (el: Element) => text(footer(el)).match(/Section (\d+) of/)?.[1];

    it('a link with ?section=2 opens the second section', async () => {
      const el = await open('/results/9890?timeline=29&section=2');
      expect(section(el)).toBe('2');
    });

    it.each(['abc', '0', '-1', '99', '1.5'])('?section=%s falls back to the first section', async (raw) => {
      const el = await open(`/results/9890?timeline=29&section=${raw}`);
      expect(section(el)).toBe('1');
    });

    it('Next writes the section into the URL, replacing the entry, without reading the result again', async () => {
      const el = await open();
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate');
      byName(el, 'Next →')!.click();
      await settle();
      expect(section(el)).toBe('2');
      expect(router.url).toContain('section=2');
      expect(router.url).toContain('timeline=29');
      expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ replaceUrl: true }));
      expect(api.view).toHaveBeenCalledTimes(1);
      byName(el, '← Previous section')!.click();
      await settle();
      expect(section(el)).toBe('1');
      expect(router.url).not.toContain('section=');
    });
  });

  describe('UX-08: the way back to the list', () => {
    it('a "Back to results" link next to the title goes to the list (no query: the list restores its filters)', async () => {
      const el = await open();
      const back = el.querySelector<HTMLAnchorElement>('[data-testid="review-back-to-results"]')!;
      expect(text(back)).toBe('← Back to results');
      expect(back.getAttribute('href')).toBe('/results');
      back.click();
      await settle();
      expect(TestBed.inject(Router).url).toBe('/results');
    });

    it('the footer button that goes one section back says so', async () => {
      const el = await open();
      expect(byName(footer(el), '← Previous section')).toBeDefined();
      expect(byName(footer(el), '← Back')).toBeUndefined();
    });
  });

  describe('UX-20: Escape on the Finish confirmation', () => {
    const toConfirm = async (el: HTMLElement) => {
      byName(el, 'Finish assessment')!.click();
      await settle();
      byName(el, 'Finish anyway')?.click(); // only while a field is open (round 2); round 1 has none
      await settle();
      expect(el.querySelector('[role="alertdialog"]')).not.toBeNull();
    };
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    it('Escape works like "Keep working": nothing is finished and the focus goes back to Finish assessment', async () => {
      // Round 1 reaches the confirm only with every shown Assessed field reviewed (changes/round-one-finish-all-fields, T-5a).
      const base = viewFixture();
      api.view.mockReturnValue(of({ ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.mode === 'assessed' ? { ...f, validated: true } : f)) })) }));
      const el = await open();
      await toConfirm(el);
      escape();
      await settle();
      expect(el.querySelector('[role="alertdialog"]')).toBeNull();
      expect(api.finish).not.toHaveBeenCalled();
      const finish = byName(footer(el), 'Finish assessment')!;
      expect(document.activeElement).toBe(finish);
    });

    it('Escape on the normal footer does nothing', async () => {
      const el = await open();
      escape();
      await settle();
      expect(byName(footer(el), 'Finish assessment')).toBeDefined();
      expect(api.finish).not.toHaveBeenCalled();
    });
  });

  describe('UX-23: the browser tab names the result', () => {
    it('shows the result code once loaded, keeps it across section changes, and drops it when leaving', async () => {
      const el = await open();
      expect(document.title).toBe(`9890 · ${REVIEW_TITLE}`);
      byName(el, 'Next →')!.click();
      await settle();
      expect(document.title).toBe(`9890 · ${REVIEW_TITLE}`);
      await harness.navigateByUrl('/results');
      await settle();
      expect(document.title).toBe(RESULTS_TITLE);
    });

    it('another result takes its own code', async () => {
      api.view.mockImplementation((_t, code) => of(viewFixture({ header: { ...viewFixture().header, resultCode: code } })));
      await open();
      await harness.navigateByUrl('/results/8793?timeline=29');
      await settle();
      expect(document.title).toBe(`8793 · ${REVIEW_TITLE}`);
    });
  });
});
