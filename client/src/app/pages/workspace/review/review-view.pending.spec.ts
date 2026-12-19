// F-067 (PPU): "it is not very easy to spot when a field is missing validation". The Review page marks what is still
// pending, keeps the progress in sight and says what each validation did.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment, ValidationSummary, ValidationsBody, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { viewFixture } from './review.api-fixture';
import { ReviewView } from './review-view';

const ME = 1053;

const summary = (over: Partial<ValidationSummary> = {}): ValidationSummary => ({ status: 'pending', assessedBy: [], finishedAt: null, validations: [], ...over });
/** The server's answer to a green write: the fixture's own green field plus the ones named. */
const greens = (...keys: string[]) => summary({ validations: ['general.title', ...keys].map((fieldKey) => ({ fieldKey, validated: true })) });
/** The fixture with every Assessed field green except the ones named. */
const allGreenBut = (...keys: string[]): AssessmentView => {
  const base = viewFixture();
  return { ...base, sections: base.sections.map((s) => ({ ...s, fields: s.fields.map((f) => (keys.includes(f.key) ? f : { ...f, validated: true, comments: [] })) })) };
};

class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(viewFixture()));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 31, timeZone: 'Europe/Rome' }));
  setValidations = vi.fn<(timelineId: number, code: number, body: ValidationsBody) => Observable<ValidationSummary>>(() => of(summary()));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}

class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

describe('ReviewView: pending fields in sight (F-067)', () => {
  let api: FakeApi;
  let harness: RouterTestingHarness;
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; bottomOffset: ReturnType<typeof signal<{ readonly desktop: string; readonly phone: string } | null>> };

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const open = async (url = '/results/9890?timeline=29') => {
    harness = await RouterTestingHarness.create(url);
    await settle();
    return harness.routeNativeElement as HTMLElement;
  };
  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const buttons = (el: Element) => [...el.querySelectorAll('button')];
  const byName = (el: Element, name: string) => buttons(el).find((b) => (b.getAttribute('aria-label') ?? text(b)) === name);
  /** F-068: "Approve all" (was "Check all") carries the pending count in its name. */
  const approveAll = (el: Element) => buttons(el).find((b) => /^Approve all( \(\d+\))?$/.test(text(b)));
  const footer = (el: Element) => el.querySelector('qa-review-footer')!;
  const progress = (el: Element) => el.querySelector('[data-testid="review-progress"]');
  const announcer = (el: Element) => el.querySelector('[data-testid="review-announcer"]');
  const sectionTitle = (el: Element) => text(el.querySelector('#review-section-title'));
  const card = (el: Element, key: string) => el.querySelector<HTMLElement>(`[id="review-field-${key}"]`);
  /** The cards that carry the amber mark (a field card or a ToC card), by id. */
  const pendingIds = (el: Element) => [...el.querySelectorAll('[data-attention="true"]')].map((m) => m.closest('[id^="review-field-"]')?.id);
  const next = async (el: Element) => {
    byName(el, 'Next to approve')!.click();
    await settle();
  };
  /** The section buttons of the navigator, with the pending number each one shows. */
  const navCounts = (el: Element) =>
    [...el.querySelectorAll('nav[aria-labelledby="review-sections-label"] button')].map((b) => Number(/, (\d+) pending$/.exec(text(b))?.[1] ?? 0));

  beforeEach(() => {
    api = new FakeApi();
    toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal<{ readonly desktop: string; readonly phone: string } | null>(null) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', children: [] },
          { path: 'results/:code', component: ReviewView },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: new FakeAiApi() },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: toasts },
      ],
    });
  });

  describe('one count in the aside, the footer and the Finish confirmation (Santi, 15-Dec)', () => {
    /** Every Assessed field green; the description keeps its comment: a green field that carries a comment. */
    const greenWithComment = (): AssessmentView => {
      const base = viewFixture();
      return { ...base, sections: base.sections.map((x) => ({ ...x, fields: x.fields.map((f) => (f.key === 'general.description' ? { ...f, validated: true } : { ...f, validated: true, comments: [] })) })) };
    };

    it('a green field with a comment is one approved field: the aside and the confirmation say the same numbers', async () => {
      api.view.mockReturnValue(of(greenWithComment()));
      const el = await open();
      expect(text(el.querySelector('qa-review-aside'))).toContain('5 of 5 fields approved');
      expect(text(el.querySelector('qa-review-aside'))).not.toContain('with comments');
      byName(footer(el), 'Finish assessment')!.click();
      await settle();
      const confirm = text(footer(el).querySelector('#review-finish-text'));
      expect(confirm).toContain('5 fields approved');
      expect(confirm).not.toContain('1 with comments');
    });
  });

  describe('the progress, always in sight', () => {
    it('the footer says "1 of 5 approved · 1 with comments · 3 to go" (the commented one is not an approved one), with a bar, and the sections add up to the same 3', async () => {
      const el = await open();
      expect(text(progress(el))).toContain('1 of 5 approved · 1 with comments · 3 to go');
      const bar = progress(el)!.querySelector('[role="progressbar"]')!;
      expect(bar.getAttribute('aria-valuenow')).toBe('2');
      expect(bar.getAttribute('aria-valuemax')).toBe('5');
      expect(bar.getAttribute('aria-label')).toBe('Fields approved');
      expect(navCounts(el)).toEqual([0, 1, 2, 0]);
      expect(navCounts(el).reduce((a, b) => a + b, 0)).toBe(3);
      // The old line is replaced, not repeated.
      expect(text(footer(el))).not.toContain('need your attention');
    });

    it('nothing left: a clear final state, and no "Next to approve"', async () => {
      api.view.mockReturnValue(of(allGreenBut()));
      const el = await open();
      expect(text(progress(el))).toContain('All fields approved');
      expect(text(progress(el))).toContain('ready to finish');
      expect(text(progress(el))).not.toContain('to go');
      expect(progress(el)!.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('5');
      expect(byName(el, 'Next to approve')).toBeUndefined();
      expect(byName(el, 'Finish assessment')).toBeDefined();
    });
  });

  describe('each pending field stands out', () => {
    it('a pending card carries the mark; a validated or a commented one does not', async () => {
      const el = await open();
      // General information: Title is validated, Description is commented (F-009: handled).
      expect(pendingIds(el)).toEqual([]);
      byName(el, 'Geographic location, 2 pending')!.click();
      await settle();
      expect(pendingIds(el)).toEqual(['review-field-geo.countries', 'review-field-geo.regions']);
      const mark = card(el, 'geo.countries')!.querySelector('[data-attention="true"]')!;
      // Never colour alone (FR-9): the amber mark keeps its name and carries an icon.
      expect(text(mark)).toBe('Not approved');
      expect(mark.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      // The view-only field of the section is nobody's work.
      expect(card(el, 'geo.scope')!.hasAttribute('data-pending')).toBe(false);
    });

    it('a pending ToC field is marked on its first card', async () => {
      const el = await open();
      byName(el, 'Theory of Change, 1 pending')!.click();
      await settle();
      expect(pendingIds(el)).toEqual(['review-field-toc.entries']);
      expect(text(card(el, 'toc.entries')!.querySelector('[data-attention="true"]'))).toBe('Not approved');
    });
  });

  describe('"Next to approve"', () => {
    it('walks the pending fields in page order: opens the section, focuses and lights the card, then goes around', async () => {
      const el = await open();
      expect(sectionTitle(el)).toBe('General information');

      await next(el);
      expect(sectionTitle(el)).toBe('Theory of Change');
      expect(document.activeElement?.id).toBe('review-field-toc.entries');
      expect(card(el, 'toc.entries')!.getAttribute('data-flash')).toBe('true');

      await next(el);
      expect(sectionTitle(el)).toBe('Geographic location');
      expect(document.activeElement?.id).toBe('review-field-geo.countries');
      expect(card(el, 'geo.countries')!.getAttribute('data-flash')).toBe('true');

      await next(el);
      expect(document.activeElement?.id).toBe('review-field-geo.regions');
      // One card lit at a time.
      expect(card(el, 'geo.countries')!.hasAttribute('data-flash')).toBe(false);
      expect(card(el, 'geo.regions')!.getAttribute('data-flash')).toBe('true');

      await next(el);
      expect(sectionTitle(el)).toBe('Theory of Change');
      expect(document.activeElement?.id).toBe('review-field-toc.entries');
    });

    it('after validating the field it took the reviewer to, it goes on from there', async () => {
      const el = await open();
      await next(el);
      api.setValidations.mockReturnValueOnce(of(greens('toc.entries')));
      byName(el, 'Approve Contribution 1')!.click();
      await settle();
      // F-068: the Approve itself already went on to the next one; "Next to approve" continues from there.
      expect(document.activeElement?.id).toBe('review-field-geo.countries');
      await next(el);
      expect(sectionTitle(el)).toBe('Geographic location');
      expect(document.activeElement?.id).toBe('review-field-geo.regions');
    });
  });

  describe('every action answers', () => {
    const openGeo = async () => {
      const el = await open();
      byName(el, 'Geographic location, 2 pending')!.click();
      await settle();
      return el;
    };

    it('while it saves, Approve spins and is off; then the card turns Approved, the count goes down and it is announced', async () => {
      const el = await openGeo();
      expect(announcer(el)!.getAttribute('aria-live')).toBe('polite');
      expect(text(announcer(el))).toBe('');
      const slow = new Subject<ValidationSummary>();
      api.setValidations.mockReturnValueOnce(slow);
      const approve = byName(el, 'Approve Countries')!;
      approve.click();
      await settle();
      expect(approve.getAttribute('aria-busy')).toBe('true');
      expect(approve.hasAttribute('disabled')).toBe(true);
      // Not yet: nothing changed on the page while the write is on its way.
      expect(text(progress(el))).toContain('3 to go');
      expect(text(announcer(el))).toBe('');

      slow.next(greens('geo.countries'));
      slow.complete();
      await settle();
      expect(card(el, 'geo.countries')!.hasAttribute('data-pending')).toBe(false);
      expect(text(card(el, 'geo.countries'))).toContain('Approved');
      expect(text(card(el, 'geo.countries'))).not.toContain('Not approved');
      expect(text(progress(el))).toContain('2 of 5 approved · 1 with comments');
      expect(text(progress(el))).toContain('2 to go');
      expect(text(announcer(el))).toBe('Countries approved · 2 to go');
    });

    it('the last pending field: the announcement and the footer say everything is reviewed', async () => {
      api.view.mockReturnValue(of(allGreenBut('geo.regions')));
      const el = await open();
      expect(text(progress(el))).toContain('1 to go');
      await next(el);
      api.setValidations.mockReturnValueOnce(
        of(summary({ validations: ['general.title', 'general.description', 'toc.entries', 'geo.countries', 'geo.regions'].map((fieldKey) => ({ fieldKey, validated: true })) })),
      );
      byName(el, 'Approve Regions')!.click();
      await settle();
      expect(text(announcer(el))).toBe('Regions approved · all fields approved');
      expect(text(progress(el))).toContain('All fields approved');
      expect(byName(el, 'Next to approve')).toBeUndefined();
    });

    it('Undo is announced too, and the count goes back up', async () => {
      const el = await open();
      api.setValidations.mockReturnValueOnce(of(summary()));
      byName(el, 'Undo approval of Title of Result')!.click();
      await settle();
      expect(text(announcer(el))).toBe('Title of Result no longer approved · 4 to go');
      expect(text(progress(el))).toContain('0 of 5 approved · 1 with comments');
    });

    it('Check all and Uncheck all are announced with the count they leave', async () => {
      const el = await open();
      const all = ['general.title', 'general.description', 'toc.entries', 'geo.countries', 'geo.regions'];
      api.setValidations.mockReturnValueOnce(of(summary({ validations: all.map((fieldKey) => ({ fieldKey, validated: true })) })));
      approveAll(el)!.click();
      await settle();
      expect(text(announcer(el))).toBe('All fields approved');
      expect(text(progress(el))).toContain('All fields approved');
      // Description keeps its comment, so it stays reviewed (F-009).
      api.setValidations.mockReturnValueOnce(of(summary()));
      byName(el, 'Uncheck all')!.click();
      await settle();
      expect(text(announcer(el))).toBe('All approvals removed · 4 to go');
    });

    it('the navigator does not read its own count out as well: the page announces each validation', async () => {
      const el = await open();
      expect(el.querySelector('qa-review-aside [aria-live]')).toBeNull();
    });

    it('a write that fails says so on the card, and neither the count nor the announcement move', async () => {
      const el = await openGeo();
      api.setValidations.mockReturnValueOnce(throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'The service is busy. Try again.' })));
      byName(el, 'Approve Countries')!.click();
      await settle();
      const alert = card(el, 'geo.countries')!.querySelector('[role="alert"]');
      expect(text(alert)).toBe('Not saved. The service is busy. Try again.');
      expect(card(el, 'geo.countries')!.getAttribute('data-pending')).toBe('true');
      expect(text(progress(el))).toContain('1 of 5 approved · 1 with comments · 3 to go');
      expect(text(announcer(el))).toBe('');
      // The next try starts clean: the message leaves once it is saved.
      api.setValidations.mockReturnValueOnce(of(greens('geo.countries')));
      byName(el, 'Approve Countries')!.click();
      await settle();
      expect(card(el, 'geo.countries')!.querySelector('[role="alert"]')).toBeNull();
      expect(text(announcer(el))).toBe('Countries approved · 2 to go');
    });
  });

  describe('F-068: "Approve all", the one-click validation, is easy to spot', () => {
    it('says "Approve all" with the number of fields it turns green, in the tonal tone, and still validates every field in one request', async () => {
      const el = await open();
      expect(byName(el, 'Check all')).toBeUndefined();
      // 5 Assessed, 1 green: Approve all turns 4 green, the commented one included (the footer's "3 to go" leaves it out).
      const all = byName(el, 'Approve all (4)')!;
      expect(all).toBeDefined();
      // Same tone as the per-field Approve: the soft green fill, not the grey secondary.
      expect(all.className).toContain('bg-(--tint-2)');
      const keys = ['general.title', 'general.description', 'toc.entries', 'geo.countries', 'geo.regions'];
      api.setValidations.mockReturnValueOnce(of(summary({ validations: keys.map((fieldKey) => ({ fieldKey, validated: true })) })));
      all.click();
      await settle();
      expect(api.setValidations).toHaveBeenCalledTimes(1);
      expect(api.setValidations.mock.calls[0][2]).toEqual({ all: true, validated: true });
      // Everything green: the button turns back into the quiet "Uncheck all".
      const undo = byName(el, 'Uncheck all')!;
      expect(undo.className).not.toContain('bg-(--tint-2)');
    });

    it('the count goes down as fields turn green: one field approved, one less', async () => {
      const el = await open();
      byName(el, 'Geographic location, 2 pending')!.click();
      await settle();
      api.setValidations.mockReturnValueOnce(of(greens('geo.countries')));
      byName(el, 'Approve Countries')!.click();
      await settle();
      expect(byName(el, 'Approve all (3)')).toBeDefined();
    });
  });

  describe('F-068: a saved Approve goes on to the next pending field', () => {
    const openGeo = async () => {
      const el = await open();
      byName(el, 'Geographic location, 2 pending')!.click();
      await settle();
      return el;
    };

    it('Approve on a field: the next pending one in the section takes the focus and lights up (one click per field)', async () => {
      const el = await openGeo();
      api.setValidations.mockReturnValueOnce(of(greens('geo.countries')));
      byName(el, 'Approve Countries')!.click();
      await settle();
      expect(sectionTitle(el)).toBe('Geographic location');
      expect(document.activeElement?.id).toBe('review-field-geo.regions');
      expect(card(el, 'geo.regions')!.getAttribute('data-flash')).toBe('true');
      // The announcement still says what the click did.
      expect(text(announcer(el))).toBe('Countries approved · 2 to go');
    });

    it('the next pending field in another section: that section opens', async () => {
      const el = await open();
      byName(el, 'Theory of Change, 1 pending')!.click();
      await settle();
      api.setValidations.mockReturnValueOnce(of(greens('toc.entries')));
      byName(el, 'Approve Contribution 1')!.click();
      await settle();
      expect(sectionTitle(el)).toBe('Geographic location');
      expect(document.activeElement?.id).toBe('review-field-geo.countries');
    });

    it('a write that fails stays on its field', async () => {
      const el = await openGeo();
      api.setValidations.mockReturnValueOnce(throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'The service is busy. Try again.' })));
      byName(el, 'Approve Countries')!.click();
      await settle();
      expect(document.activeElement?.id).not.toBe('review-field-geo.regions');
      expect(card(el, 'geo.regions')!.hasAttribute('data-flash')).toBe(false);
      expect(sectionTitle(el)).toBe('Geographic location');
    });

    it('the last pending field: nothing to jump to, the footer offers Finish', async () => {
      api.view.mockReturnValue(of(allGreenBut('geo.regions')));
      const el = await open();
      byName(el, 'Geographic location, 1 pending')!.click();
      await settle();
      api.setValidations.mockReturnValueOnce(
        of(summary({ validations: ['general.title', 'general.description', 'toc.entries', 'geo.countries', 'geo.regions'].map((fieldKey) => ({ fieldKey, validated: true })) })),
      );
      byName(el, 'Approve Regions')!.click();
      await settle();
      expect(sectionTitle(el)).toBe('Geographic location');
      expect(el.querySelector('[data-flash="true"]')).toBeNull();
      expect(byName(el, 'Finish assessment')).toBeDefined();
    });

    describe('the reviewer moved on while the Approve was on its way: no jump', () => {
      /** A green write that answers when the test says so. */
      const slowWrite = () => {
        const write = new Subject<ValidationSummary>();
        api.setValidations.mockReturnValueOnce(write);
        return (answer: ValidationSummary) => {
          write.next(answer);
          write.complete();
        };
      };

      it('the comments drawer opened meanwhile keeps the focus and the text; no card lights behind it', async () => {
        const el = await openGeo();
        const land = slowWrite();
        byName(el, 'Approve Countries')!.click();
        await settle();
        byName(el, 'Add comment for Countries')!.click();
        await settle();
        const box = document.querySelector<HTMLTextAreaElement>('#review-comment-draft')!;
        box.value = 'Half a comment';
        box.dispatchEvent(new Event('input'));
        box.focus();
        land(greens('geo.countries'));
        await settle();
        // The write went through (the live region says so) …
        expect(text(announcer(el))).toBe('Countries approved · 2 to go');
        // … but the reviewer is writing: the drawer stays, the focus and the text with it.
        expect(document.activeElement?.id).toBe('review-comment-draft');
        expect(document.querySelector<HTMLTextAreaElement>('#review-comment-draft')!.value).toBe('Half a comment');
        expect(card(el, 'geo.regions')!.hasAttribute('data-flash')).toBe(false);
      });

      it('another section opened meanwhile: the page stays on it', async () => {
        const el = await open();
        byName(el, 'Theory of Change, 1 pending')!.click();
        await settle();
        const land = slowWrite();
        byName(el, 'Approve Contribution 1')!.click();
        await settle();
        const nav = [...el.querySelectorAll<HTMLButtonElement>('nav[aria-labelledby="review-sections-label"] button')];
        nav.find((b) => text(b).startsWith('General information'))!.click();
        await settle();
        land(greens('toc.entries'));
        await settle();
        expect(text(announcer(el))).toContain('approved · 2 to go');
        expect(sectionTitle(el)).toBe('General information');
        expect(el.querySelector('[data-flash="true"]')).toBeNull();
      });

      it('Finish asked meanwhile: its warning keeps the stage, no card lights', async () => {
        const el = await openGeo();
        const land = slowWrite();
        byName(el, 'Approve Countries')!.click();
        await settle();
        byName(footer(el), 'Finish assessment')!.click();
        await settle();
        expect(byName(footer(el), 'Review them')).toBeDefined(); // round 1: the warn step has no "Finish anyway"
        land(greens('geo.countries'));
        await settle();
        expect(text(announcer(el))).toBe('Countries approved · 2 to go');
        expect(byName(footer(el), 'Review them')).toBeDefined();
        expect(document.activeElement?.id).not.toBe('review-field-geo.regions');
        expect(card(el, 'geo.regions')!.hasAttribute('data-flash')).toBe(false);
      });

      it('the focus still inside an overlay that is leaving (a dialog keeps it for its exit animation): it does go on', async () => {
        // After "Save and validate" the AI reason dialog closes (its signal is already false) but keeps the focus in its
        // box for ~150 ms; a fast answer lands in that window. The page's overlays answer by their signals, not the focus.
        const el = await openGeo();
        const land = slowWrite();
        byName(el, 'Approve Countries')!.click();
        await settle();
        const container = document.createElement('div');
        container.className = 'cdk-overlay-container';
        container.innerHTML = '<div class="cdk-overlay-pane" data-state="closed"><div role="dialog"><input id="leaving-box" /></div></div>';
        document.body.appendChild(container);
        try {
          document.querySelector<HTMLInputElement>('#leaving-box')!.focus();
          land(greens('geo.countries'));
          await settle();
          expect(card(el, 'geo.regions')!.getAttribute('data-flash')).toBe('true');
        } finally {
          container.remove();
        }
      });

      it('still in the section with nothing open: it does go on (the guard is not a blanket stop)', async () => {
        const el = await openGeo();
        const land = slowWrite();
        byName(el, 'Approve Countries')!.click();
        await settle();
        land(greens('geo.countries'));
        await settle();
        expect(document.activeElement?.id).toBe('review-field-geo.regions');
        expect(card(el, 'geo.regions')!.getAttribute('data-flash')).toBe('true');
      });
    });

    it('Undo does not move', async () => {
      const el = await open();
      api.setValidations.mockReturnValueOnce(of(summary()));
      byName(el, 'Undo approval of Title of Result')!.click();
      await settle();
      expect(sectionTitle(el)).toBe('General information');
      expect(el.querySelector('[data-flash="true"]')).toBeNull();
    });
  });

  describe('read only: nothing is painted', () => {
    it('no mark on any card, no progress, no "Next to approve"', async () => {
      api.view.mockReturnValue(of(viewFixture({ writable: false, readOnlyReason: 'step_closed' })));
      const el = await open();
      for (const name of ['Theory of Change, 1 pending', 'Geographic location, 2 pending']) {
        byName(el, name)!.click();
        await settle();
        expect(pendingIds(el)).toEqual([]);
        expect(el.querySelector('[data-attention="true"]')).toBeNull();
      }
      // The grey mark is still there, as before.
      expect(text(card(el, 'geo.countries'))).toContain('Not approved');
      expect(progress(el)).toBeNull();
      expect(byName(el, 'Next to approve')).toBeUndefined();
      expect(el.querySelector('[data-testid="review-section-pending"]')).toBeNull();
      // The navigator still reads its count out, as before.
      expect(el.querySelector('qa-review-aside [aria-live="polite"]')).not.toBeNull();
      // The footer keeps its height, so the toasts stay where they were.
      expect(toasts.bottomOffset()).toEqual({ desktop: '96px', phone: '148px' });
    });
  });
});
