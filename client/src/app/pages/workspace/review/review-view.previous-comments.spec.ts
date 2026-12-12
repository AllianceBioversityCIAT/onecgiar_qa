// F-051 (QA test findings log, Léa): a direct way to the comments of the result. By round (Yeck with Ángel,
// 11-Dec-2026): every comment of the result, grouped by round, and the number is the Results column «Comments».
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { comment, field, viewFixture } from './review.api-fixture';
import { ROUND_TWO_AUTHOR, ROW_10182, TESTER, roundOne10182, roundTwo10182 } from './review.comment-finder-fixture';
import { roundTwoViewFixture, threadItem } from './review.round2-fixture';
import { commentFinderGroups } from './review.mapper';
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
        // my own comment and a round-2 one of another author: both count, like the Results column
        if (f.key === 'geo.regions') return { ...f, comments: [comment({ id: 30, fieldKey: 'geo.regions' }), comment({ id: 31, fieldKey: 'geo.regions', author: PREVIOUS, round: 2 })] };
        return f;
      }),
    })),
  };
};
const flat = (view: AssessmentView, me: number | null = ME) => commentFinderGroups(view, null, me).flatMap((g) => g.items);

describe('commentFinderGroups on one page (F-051)', () => {
  it('one item per standing comment, in page order (oldest first inside a field), mine and round-2 ones included', () => {
    expect(flat(withPrevious()).map((s) => [s.key, s.commentId])).toEqual([
      ['general.description', 10],
      ['general.description', 11],
      ['general.description', 13],
      ['geo.countries', 20],
      ['geo.regions', 30],
      ['geo.regions', 31],
    ]);
  });

  it('field, section, author ("You" for mine), date and excerpt', () => {
    const steps = flat(withPrevious());
    expect(steps[0]).toMatchObject({ fieldLabel: 'Description of Result', who: 'lea', mine: false, excerpt: 'Add the evidence link.', via: 'drawer', round: 1 });
    expect(steps[0].section).toBeTruthy();
    expect(steps[0].date).toBeTruthy();
    expect(steps[1].excerpt).toBe('Second');
    expect(steps[2]).toMatchObject({ commentId: 13, who: 'You', mine: true });
  });

  it('round 1 alone gives one group; a round-2 comment on the same page gives its own group', () => {
    expect(commentFinderGroups(viewFixture(), null, ME).map((g) => [g.round, g.items.map((i) => i.commentId)])).toEqual([[1, [1]]]);
    expect(commentFinderGroups(withPrevious(), null, ME).map((g) => [g.round, g.items.map((i) => i.commentId)])).toEqual([
      [1, [10, 11, 13, 20, 30]],
      [2, [31]],
    ]);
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
    expect(commentFinderGroups(view, null, ME).map((g) => [g.round, g.items.map((s) => [s.commentId, s.via])])).toEqual([
      [1, [[4, 'drawer'], [5, 'thread'], [6, 'thread'], [9, 'thread']]],
      [2, [[8, 'thread']]],
    ]);
  });

  it('uses the drawer rule for "withdrawn" (state), so N equals the comments the drawer shows', () => {
    const base = viewFixture();
    const view: AssessmentView = { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ id: 60, author: PREVIOUS, state: 'withdrawn', withdrawnAt: null }), comment({ id: 61, author: PREVIOUS, state: 'open', withdrawnAt: '2026-11-12T11:00:00.000Z' })] } : f)) })) };
    expect(flat(view).map((s) => s.commentId)).toEqual([61]);
  });

  it('cuts a long comment to about 80 characters with an ellipsis', () => {
    const base = viewFixture();
    const long = 'x'.repeat(200);
    const view: AssessmentView = { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ id: 50, author: PREVIOUS, body: long })] } : f)) })) };
    const [step] = flat(view);
    expect(step.excerpt.length).toBeLessThanOrEqual(81);
    expect(step.excerpt.endsWith('…')).toBe(true);
  });
});

class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(withPrevious()));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 31, timeZone: 'Europe/Rome' }));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}
class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

describe('ReviewView: jump to the comments of the result (F-051)', () => {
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
  /** Without `whenStable`, for steps where the page itself is waiting on a read held back on purpose. */
  const tick = async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
  };
  const open = async (url = '/results/9890?timeline=29', stable = true) => {
    harness = await RouterTestingHarness.create(url);
    await (stable ? settle() : tick());
    return harness.routeNativeElement as HTMLElement;
  };
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const control = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('[data-testid="review-previous-comments"]');
  const count = (el: HTMLElement) => text(el.querySelector('[data-testid="review-previous-count"]'));
  const providers = (user: object = { id: ME }) => [
    provideRouter([{ path: 'results/:code', component: ReviewView }]),
    { provide: AssessmentApi, useValue: api },
    { provide: AiSuggestionsApi, useValue: new FakeAiApi() },
    { provide: AuthSession, useValue: { user: signal(user) } },
    { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
  ];

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({ providers: providers() });
  });

  it('shows the control with the number of comments, and no control when there are none', async () => {
    const el = await open();
    expect(text(control(el))).toContain('All comments');
    expect(count(el)).toBe('6');
    expect(control(el)!.getAttribute('aria-haspopup')).toBe('menu');
    TestBed.resetTestingModule();
    api = new FakeApi();
    api.view.mockReturnValue(of(viewFixture({ sections: viewFixture().sections.map((s) => ({ ...s, fields: s.fields.map((f) => ({ ...f, comments: [] })) })) })));
    TestBed.configureTestingModule({ providers: providers() });
    expect(control(await open())).toBeNull();
  });

  const menuItems = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]'));
  const commentItems = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] [data-testid="review-previous-item"]'));
  const groups = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menu"] [data-testid="review-previous-group"]'));

  it('the control opens a menu with one item per comment (a field with 2 comments = 2 items): field, section, author and excerpt', async () => {
    const el = await open();
    expect(text(control(el))).not.toContain('field 1 of');
    control(el)!.click();
    await settle();
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('All comments');
    const items = commentItems();
    expect(items.length).toBe(6);
    expect(text(items[0])).toContain('Description of Result');
    expect(text(items[0])).toContain('lea');
    expect(text(items[0])).toContain('Add the evidence link.');
    expect(text(items[1])).toContain('Second');
    expect(text(items[2])).toContain('You');
    expect(text(items[3])).toContain('Countries');
  });

  it('choosing an item closes the menu, rings the field, lights its comments button and opens the drawer on that comment', async () => {
    const el = await open();
    control(el)!.click();
    await settle();
    commentItems()[1].click(); // the 2nd comment of Description of Result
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
    commentItems()[3].click();
    await settle();
    await settle();
    expect(el.querySelector('#review-field-geo\\.countries')?.getAttribute('data-flash')).toBe('true');
    expect(el.querySelector('#review-field-general\\.description')).toBeNull();
    expect(document.querySelector('[data-testid="review-comment-hit"]')?.id).toBe('review-comment-20');
  });

  describe('a Lead in round 2 (the round-1 thread lives inside the card, not in the drawer)', () => {
    const leadView = (): AssessmentView => {
      const base = roundTwoViewFixture();
      return { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [], thread: [{ ...threadItem({ commentId: 41, author: PREVIOUS, decidable: false, choices: [] }), round: 1 }] } : f)) })) } as AssessmentView;
    };

    it('the menu brings the thread comments, and choosing one opens the Lead block, marks the comment and leaves the drawer closed', async () => {
      api.view.mockReturnValue(of(leadView()));
      const el = await open();
      const block = () => el.querySelector<HTMLDetailsElement>('#review-field-general\\.description [data-testid="lead-thread"]')!;
      expect(block().open).toBe(false);
      expect(count(el)).toBe('1');
      control(el)!.click();
      await settle();
      const items = commentItems();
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

  // Ángel (11-Dec-2026, qatest 10182 / TL 50, round 2, Admin acting as Lead): the Results list said «Comments 8», the
  // button said 2. Round 1 holds 7 comments of the QA Tester; the round-2 page carries 2 of them (escalated, in the
  // card) and 1 round-2 comment.
  describe('by round: result 10182 (7 in round 1, 2 escalated in round 2, 1 written in round 2)', () => {
    const READER = 2001;
    const URL_10182 = '/results/10182?timeline=50';
    const ADMIN = { id: READER, assignments: [{ role: 'ADMIN' }] };
    const asUser = (user: object) => TestBed.overrideProvider(AuthSession, { useValue: { user: signal(user) } });
    const rounds = (one: () => Observable<AssessmentView> = () => of(roundOne10182())) =>
      api.view.mockImplementation((_t, _c, round) => (round === 1 ? one() : of(roundTwo10182())));
    const roundOneCalls = () => api.view.mock.calls.filter(([, , round]) => round === 1).length;
    const itemOf = (id: number) => commentItems().find((b) => b.dataset['commentId'] === String(id))!;
    /** "Round 1" in the Round switch, as radios (Round 2 | Round 1) or as round tabs (fix/review-round-switch-selected). */
    const pickRoundOneInSwitch = (el: HTMLElement) => {
      const sw = el.querySelector('[data-testid="review-round-switch"]')!;
      const tab = [...sw.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => text(t.querySelector('[data-round-name]') ?? t) === 'Round 1');
      // Radios are drawn Round 2, Round 1: the second one.
      (tab ?? sw.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]).click();
    };
    const openMenu = async (el: HTMLElement, stable = true) => {
      control(el)!.click();
      await (stable ? settle() : tick());
    };

    it('the number is the Results column «Comments» of the row (8), and the menu groups them under Round 1 and Round 2', async () => {
      asUser(ADMIN);
      rounds();
      const el = await open(URL_10182);
      await settle();
      expect(count(el)).toBe(String(ROW_10182.comments));
      expect(api.view).toHaveBeenCalledWith(50, 10182, 1);
      await openMenu(el);
      expect(groups().map((g) => text(g.querySelector('[data-testid="review-previous-group-label"]')))).toEqual(['Round 1 · 7', 'Round 2 · 1']);
      expect(commentItems().length).toBe(ROW_10182.comments);
      expect(commentItems().map((b) => b.dataset['commentId'])).toEqual(['33', '34', '39', '36', '35', '37', '38', '68']);
      // On this page (in the card) vs only on round 1's page.
      expect(text(itemOf(33))).not.toContain('Opens Round 1');
      expect(text(itemOf(34))).toContain('Opens Round 1');
      expect(text(itemOf(68))).toContain('Assessor MC');
      expect(text(itemOf(68))).not.toContain('Opens Round');
    });

    it('the reader own round-2 comment is listed as "You"', async () => {
      asUser({ ...ADMIN, id: ROUND_TWO_AUTHOR.id });
      rounds();
      const el = await open(URL_10182);
      await settle();
      expect(count(el)).toBe('8');
      await openMenu(el);
      expect(text(itemOf(68))).toContain('You');
    });

    it('while round 1 is on its way the number is pending and its group is a skeleton, never a short list', async () => {
      asUser(ADMIN);
      const later = new Subject<AssessmentView>();
      rounds(() => later);
      const el = await open(URL_10182, false);
      expect(count(el)).toBe('');
      expect(el.querySelector('[data-testid="review-previous-count-pending"]')).not.toBeNull();
      await openMenu(el, false);
      expect(document.querySelector('[role="menu"] [data-testid="review-previous-loading"]')).not.toBeNull();
      expect(commentItems().map((b) => b.dataset['commentId'])).toEqual(['68']);
      later.next(roundOne10182());
      later.complete();
      await settle();
      expect(count(el)).toBe('8');
    });

    it('round 1 cannot be read: the comments of this page, a short notice, and Try again asks once more', async () => {
      asUser(ADMIN);
      let fail = true;
      rounds(() => (fail ? throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again in a moment.' })) : of(roundOne10182())));
      const el = await open(URL_10182);
      await settle();
      expect(count(el)).toBe('3');
      expect(control(el)!.textContent).toContain('Round 1 comments could not be loaded');
      await openMenu(el);
      expect(text(document.querySelector('[role="menu"] [data-testid="review-previous-notice"]'))).toContain('Round 1 comments could not be loaded');
      expect(commentItems().map((b) => b.dataset['commentId'])).toEqual(['33', '39', '68']);
      fail = false;
      document.querySelector<HTMLButtonElement>('[role="menu"] [data-testid="review-previous-retry"]')!.click();
      await settle();
      await settle();
      expect(count(el)).toBe('8');
    });

    it('round 1 cannot be read and this page has no comment: the control stays (0), says why and can try again', async () => {
      asUser(ADMIN);
      const bare = (): AssessmentView => {
        const v = roundTwo10182();
        return { ...v, sections: v.sections.map((s) => ({ ...s, fields: s.fields.map((f) => ({ ...f, thread: [], comments: [] })) })) };
      };
      let fail = true;
      api.view.mockImplementation((_t, _c, round) =>
        round === 1 ? (fail ? throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again in a moment.' })) : of(roundOne10182())) : of(bare()),
      );
      const el = await open(URL_10182);
      await settle();
      expect(control(el)).not.toBeNull();
      expect(count(el)).toBe('0');
      await openMenu(el);
      expect(text(document.querySelector('[role="menu"] [data-testid="review-previous-notice"]'))).toContain('Round 1 comments could not be loaded');
      fail = false;
      document.querySelector<HTMLButtonElement>('[role="menu"] [data-testid="review-previous-retry"]')!.click();
      await settle();
      await settle();
      expect(count(el)).toBe('7');
    });

    it('a reader whose scope has no round 1 (the server answers the latest round instead): this page only, said once, no retry', async () => {
      rounds(() => of(roundTwo10182()));
      const el = await open(URL_10182);
      await settle();
      expect(count(el)).toBe('3');
      await openMenu(el);
      expect(text(document.querySelector('[role="menu"] [data-testid="review-previous-notice"]'))).toContain('Round 1 is not available to you');
      expect(document.querySelector('[role="menu"] [data-testid="review-previous-retry"]')).toBeNull();
    });

    it('a comment only in round 1: the Admin goes to round 1 as the Round switch does, and lands on that comment', async () => {
      asUser(ADMIN);
      rounds();
      const el = await open(URL_10182);
      await settle();
      await openMenu(el);
      itemOf(34).click();
      await settle();
      await settle();
      await settle();
      expect(api.view).toHaveBeenLastCalledWith(50, 10182, 1);
      expect(el.querySelector('[data-testid="review-round-one-note"]')).not.toBeNull();
      expect(el.querySelector('#review-field-general\\.description')?.getAttribute('data-flash')).toBe('true');
      expect(document.querySelector('[data-testid="review-comment-hit"]')?.id).toBe('review-comment-34');
      // Round 1 on screen, round 2 known: still 8, and 68 now opens round 2.
      expect(count(el)).toBe('8');
      await openMenu(el);
      expect(text(itemOf(68))).toContain('Opens Round 2');
    });

    it('a reviewer without the Round switch goes by the link (?round=1) and lands on the comment', async () => {
      asUser({ id: READER });
      rounds();
      const el = await open(URL_10182);
      await settle();
      await openMenu(el);
      itemOf(36).click();
      await settle();
      await settle();
      await settle();
      expect(TestBed.inject(Router).url).toContain('round=1');
      expect(el.querySelector('#review-field-geo\\.scope')?.getAttribute('data-flash')).toBe('true');
      expect(document.querySelector('[data-testid="review-comment-hit"]')?.id).toBe('review-comment-36');
    });

    it('a second pick while the switch is on its way does nothing: one switch, one jump (to the first pick)', async () => {
      asUser(ADMIN);
      const switching = new Subject<AssessmentView>();
      let reads = 0;
      rounds(() => (++reads === 1 ? of(roundOne10182()) : switching));
      const el = await open(URL_10182);
      await settle();
      await openMenu(el);
      itemOf(34).click();
      await settle();
      await openMenu(el);
      itemOf(36).click();
      await settle();
      expect(roundOneCalls()).toBe(2);
      switching.next(roundOne10182());
      switching.complete();
      await settle();
      await settle();
      await settle();
      expect(document.querySelector('[data-testid="review-comment-hit"]')?.id).toBe('review-comment-34');
      expect(el.querySelector('#review-field-geo\\.scope')?.getAttribute('data-flash') ?? null).toBeNull();
    });

    it('the Admin switches round with the selector while round 1 is still loading for the menu: no stale answer, no extra read', async () => {
      asUser(ADMIN);
      const late = new Subject<AssessmentView>();
      let reads = 0;
      rounds(() => (++reads === 1 ? late : of(roundOne10182())));
      const el = await open(URL_10182, false);
      const roundTwoReads = api.view.mock.calls.length - roundOneCalls();
      expect(el.querySelector('[data-testid="review-previous-count-pending"]')).not.toBeNull();
      pickRoundOneInSwitch(el);
      // The menu's read of round 1 is cancelled once the page shows round 1; its late answer must not count.
      await settle();
      expect(el.querySelector('[data-testid="review-round-one-note"]')).not.toBeNull();
      expect(count(el)).toBe('8');
      late.next(roundTwo10182({ sections: [] }));
      late.complete();
      await settle();
      expect(count(el)).toBe('8');
      expect(api.view.mock.calls.length - roundOneCalls()).toBe(roundTwoReads);
    });

    it('round 1 alone (no later round): no round headings and no extra read, as before', async () => {
      asUser({ id: TESTER.id });
      api.view.mockReturnValue(of(roundOne10182()));
      const el = await open('/results/10182?timeline=50&round=1');
      await settle();
      expect(count(el)).toBe('7');
      expect(api.view).toHaveBeenCalledTimes(1);
      await openMenu(el);
      expect(groups().length).toBe(0);
      expect(document.querySelector('[role="menu"] [data-testid="review-previous-group-label"]')).toBeNull();
      expect(commentItems().length).toBe(7);
    });
  });
});
