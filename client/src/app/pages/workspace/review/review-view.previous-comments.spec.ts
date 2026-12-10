// F-051 (QA test findings log, Léa): a direct way to the previous assessor's comments.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { comment, field, viewFixture } from './review.api-fixture';
import { roundTwoViewFixture, threadItem } from './review.round2-fixture';
import { previousAssessorComments, previousAssessorSteps } from './review.mapper';
import { ReviewView } from './review-view';

const ME = 1053;
const PREVIOUS = { id: 77, nickname: 'lea' };

/** The fixture with the previous assessor's comments on two fields (descriptions and countries), plus my own. */
const withPrevious = (): AssessmentView => {
  const base = viewFixture();
  return {
    ...base,
    sections: base.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) => {
        if (f.key === 'general.description') return { ...f, comments: [comment({ id: 10, author: PREVIOUS }), comment({ id: 11, author: PREVIOUS, body: 'Second' }), comment({ id: 12, author: PREVIOUS, state: 'withdrawn', withdrawnAt: '2026-11-12T11:00:00.000Z' }), comment({ id: 13 })] };
        if (f.key === 'geo.countries') return { ...f, comments: [comment({ id: 20, fieldKey: 'geo.countries', author: PREVIOUS })] };
        // my own comment, a round-2 one of another author and nothing else: none of them counts
        if (f.key === 'geo.regions') return { ...f, comments: [comment({ id: 30, fieldKey: 'geo.regions' }), comment({ id: 31, fieldKey: 'geo.regions', author: PREVIOUS, round: 2 })] };
        return f;
      }),
    })),
  };
};

describe('previousAssessorComments (F-051)', () => {
  it('lists, in page order, the fields with live round-1 comments of someone else, with their count', () => {
    expect(previousAssessorComments(withPrevious(), ME)).toEqual([
      { key: 'general.description', label: 'Description of Result', count: 2 },
      { key: 'geo.countries', label: 'Countries', count: 1 },
    ]);
  });

  it('is empty when every comment is the reader own (round 1 of an assessor with no earlier reviewer)', () => {
    expect(previousAssessorComments(viewFixture(), ME)).toEqual([]);
  });

  it('a Lead in round 2: the round-1 thread inside the card is listed (via "thread"), once when the same id is also in comments, and the drawer-only ones keep via "drawer"', () => {
    const base = viewFixture();
    const t = (id: number, over: Record<string, unknown> = {}) => ({ ...threadItem({ commentId: id, author: PREVIOUS, decidable: false, choices: [] }), round: 1, ...over }) as never;
    const view: AssessmentView = {
      ...base,
      round: 2,
      sections: [
        {
          key: 'general_information',
          label: 'General information',
          fields: [
            field({
              key: 'general.title',
              label: 'Title of Result',
              core: true,
              thread: [t(5), t(6), t(7, { state: 'withdrawn' }), t(8, { round: 2 }), t(9, { author: { id: ME, nickname: 'me' } })],
              comments: [comment({ id: 5, author: PREVIOUS }), comment({ id: 4, author: PREVIOUS, createdAt: '2026-11-12T09:00:00.000Z' })],
            }),
          ],
        },
      ],
    };
    expect(previousAssessorSteps(view, ME).map((s) => [s.commentId, s.via])).toEqual([[4, 'drawer'], [5, 'thread'], [6, 'thread']]);
    expect(previousAssessorComments(view, ME)).toEqual([{ key: 'general.title', label: 'Title of Result', count: 3 }]);
  });

  it('uses the drawer rule for "withdrawn" (state), so N equals the comments the drawer shows', () => {
    const base = viewFixture();
    const view: AssessmentView = { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ id: 60, author: PREVIOUS, state: 'withdrawn', withdrawnAt: null }), comment({ id: 61, author: PREVIOUS, state: 'open', withdrawnAt: '2026-11-12T11:00:00.000Z' })] } : f)) })) };
    expect(previousAssessorSteps(view, ME).map((s) => s.commentId)).toEqual([61]);
  });
});

describe('previousAssessorSteps (F-051 finder)', () => {
  it('one step per comment, in page order: a field with 2 comments gives 2 steps, with field, section, author, date and excerpt', () => {
    const steps = previousAssessorSteps(withPrevious(), ME);
    expect(steps.map((s) => [s.key, s.commentId])).toEqual([
      ['general.description', 10],
      ['general.description', 11],
      ['geo.countries', 20],
    ]);
    expect(steps[0]).toMatchObject({ fieldLabel: 'Description of Result', who: 'lea', excerpt: 'Add the evidence link.' });
    expect(steps[0].section).toBeTruthy();
    expect(steps[0].date).toBeTruthy();
    expect(steps[1].excerpt).toBe('Second');
  });

  it('skips my own, withdrawn and round-2 comments, and counts a comment present in thread and comments once', () => {
    const steps = previousAssessorSteps(withPrevious(), ME);
    expect(steps.map((s) => s.commentId)).not.toContain(12);
    expect(steps.map((s) => s.commentId)).not.toContain(13);
    expect(steps.map((s) => s.commentId)).not.toContain(31);
    expect(previousAssessorSteps(viewFixture(), ME)).toEqual([]);
  });

  it('cuts a long comment to about 80 characters with an ellipsis', () => {
    const base = viewFixture();
    const long = 'x'.repeat(200);
    const view: AssessmentView = { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ id: 50, author: PREVIOUS, body: long })] } : f)) })) };
    const [step] = previousAssessorSteps(view, ME);
    expect(step.excerpt.length).toBeLessThanOrEqual(81);
    expect(step.excerpt.endsWith('…')).toBe(true);
  });
});

class FakeApi {
  view = vi.fn<(timelineId: number, code: number) => Observable<AssessmentView>>(() => of(withPrevious()));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 31, timeZone: 'Europe/Rome' }));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}
class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

describe('ReviewView: jump to the previous assessor comments (F-051)', () => {
  let api: FakeApi;
  let harness: RouterTestingHarness;

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const open = async () => {
    harness = await RouterTestingHarness.create('/results/9890?timeline=29');
    await settle();
    return harness.routeNativeElement as HTMLElement;
  };
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const control = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('[data-testid="review-previous-comments"]');

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'results/:code', component: ReviewView }]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: new FakeAiApi() },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
  });

  it('shows the control with the number of comments, and no control when there are none', async () => {
    const el = await open();
    expect(text(control(el))).toContain('Previous assessor');
    expect(text(control(el))).toContain('3');
    expect(control(el)!.getAttribute('aria-haspopup')).toBe('menu');
    TestBed.resetTestingModule();
    api = new FakeApi();
    api.view.mockReturnValue(of(viewFixture()));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'results/:code', component: ReviewView }]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: new FakeAiApi() },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
    expect(control(await open())).toBeNull();
  });

  const menuItems = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]'));

  it('the control opens a menu with one item per comment (a field with 2 comments = 2 items): field, section, author and excerpt', async () => {
    const el = await open();
    expect(text(control(el))).not.toContain('field 1 of');
    control(el)!.click();
    await settle();
    const items = menuItems();
    expect(items.length).toBe(3);
    expect(text(items[0])).toContain('Description of Result');
    expect(text(items[0])).toContain('lea');
    expect(text(items[0])).toContain('Add the evidence link.');
    expect(text(items[1])).toContain('Second');
    expect(text(items[2])).toContain('Countries');
  });

  it('choosing an item closes the menu, rings the field, lights its comments button and opens the drawer on that comment', async () => {
    const el = await open();
    control(el)!.click();
    await settle();
    menuItems()[1].click(); // the 2nd comment of Description of Result
    await settle();
    await settle();
    expect(menuItems().length).toBe(0);
    const card = el.querySelector('#review-field-general\\.description')!;
    expect(card.getAttribute('data-flash')).toBe('true');
    expect(card.querySelector('[data-comments-button]')?.getAttribute('data-lit')).toBe('true');
    const hit = document.querySelector('[data-testid="review-comment-hit"]');
    expect(hit?.id).toBe('review-comment-11');
    expect(text(hit)).toContain('Second');
  });

  it('choosing a comment of another section goes to that section and its field', async () => {
    const el = await open();
    control(el)!.click();
    await settle();
    menuItems()[2].click();
    await settle();
    await settle();
    expect(el.querySelector('#review-field-geo\\.countries')?.getAttribute('data-flash')).toBe('true');
    expect(el.querySelector('#review-field-general\\.description')).toBeNull();
    expect(document.querySelector('[data-testid="review-comment-hit"]')?.id).toBe('review-comment-20');
  });

  describe('a Lead in round 2 (the round-1 thread lives inside the card, not in the drawer)', () => {
    const leadView = (): AssessmentView => {
      const base = roundTwoViewFixture();
      return { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.key === 'general.description' ? { ...f, thread: [{ ...threadItem({ commentId: 41, author: PREVIOUS, decidable: false, choices: [] }), round: 1 }] } : f)) })) } as AssessmentView;
    };

    it('the menu brings the thread comments, and choosing one opens the Lead block, marks the comment and leaves the drawer closed', async () => {
      api.view.mockReturnValue(of(leadView()));
      const el = await open();
      const block = () => el.querySelector<HTMLDetailsElement>('#review-field-general\\.description [data-testid="lead-thread"]')!;
      expect(block().open).toBe(false);
      expect(text(control(el))).toContain('1');
      control(el)!.click();
      await settle();
      const items = menuItems();
      expect(items.length).toBe(1);
      expect(text(items[0])).toContain('The description does not match the evidence.');
      items[0].click();
      await settle();
      await settle();
      expect(block().open).toBe(true);
      expect(block().querySelector('[data-comment-id="41"]')?.getAttribute('data-hit')).toBe('true');
      expect(el.querySelector('#review-field-general\\.description')?.getAttribute('data-flash')).toBe('true');
      expect(document.querySelector('[data-testid="review-comment-hit"]')).toBeNull();
      expect(document.querySelector('qa-drawer [role="dialog"], [role="dialog"]')).toBeNull();
    });
  });
});
