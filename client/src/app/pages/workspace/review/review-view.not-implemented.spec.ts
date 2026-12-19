// @akili-spec changes/lead-not-implemented-highlight
// QA-02 (a): what the page draws for the Lead's "Not implemented" (front contract of
// `changes/lead-not-implemented-highlight`): the choice beside Escalate and its required text for the Lead, the alert
// icon of the card, both kinds of case for the PPU, and the context comment for the TPB. The rules are the mapper's
// (review.not-implemented.spec.ts) and the store's (review-store.not-implemented.spec.ts).
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, DecisionKind, DecisionResult, QuickComment, ValidationSummary, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { ESCALATE, NI, acceptedItem, leadView, ppuNiItem, tpbContextItem } from './review.not-implemented-fixture';
import { decisionResultFixture, threadItem } from './review.round2-fixture';
import { ppuItem, ppuViewFixture, tpbItem, tpbViewFixture } from './review.round2-judge-fixture';
import { ReviewView } from './review-view';

const ME = 14;
const PPU_STEP_MISSING_TEXT =
  'This timeline has no PPU step, so a not-implemented comment cannot be sent on. Ask an administrator to add the PPU step, or clear the not-implemented decision.';

/** The server names the reader (front contract § 9.1 of round 2). */
const as = (view: AssessmentView, reviewerRole: 'LEAD_ASSESSOR' | 'TPB' | 'PPU'): AssessmentView => ({ ...view, header: { ...view.header, reviewerRole } });
const lead = (...thread: Parameters<typeof leadView>[0]) => as(leadView(thread), 'LEAD_ASSESSOR');

class FakeApi {
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(lead(acceptedItem())));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
  decide = vi.fn<(timelineId: number, code: number, commentId: number, decision: DecisionKind, body: string | null) => Observable<DecisionResult>>(() =>
    of(decisionResultFixture({ decision: NI, validations: [] })),
  );
  finish = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() => of({ status: 'pending', assessedBy: [], finishedAt: null, validations: [] }));
}

describe('ReviewView, QA-02 (a): "Not implemented" → PPU', () => {
  let api: FakeApi;
  let harness: RouterTestingHarness;

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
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
  const card = (el: Element, key = 'general.description') => el.querySelector<HTMLElement>(`[id="review-field-${key}"]`)!;
  const thread = (el: Element, key = 'general.description') => card(el, key).querySelector<HTMLDetailsElement>('[data-testid="lead-thread"]')!;
  const items = (el: Element, key = 'general.description') => [...thread(el, key).querySelectorAll<HTMLElement>('li[data-comment-id]')];
  // The ⓘ help next to the Lead / TPB choices (R2-6 / R2-7) explains them; it is not an action button.
  const buttons = (root: Element) => [...root.querySelectorAll<HTMLButtonElement>('button:not([data-testid="lead-choice-help"])')];
  const button = (root: Element, name: string) => buttons(root).find((b) => text(b) === name);
  const expand = async (el: Element, key = 'general.description') => {
    const block = thread(el, key);
    if (!block.open) {
      block.open = true;
      block.dispatchEvent(new Event('toggle'));
      await settle();
    }
  };
  const type = async (box: HTMLTextAreaElement, value: string) => {
    box.value = value;
    box.dispatchEvent(new Event('input'));
    await settle();
  };

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', children: [] },
          { path: 'results/:code', component: ReviewView },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: { list: vi.fn<() => Observable<readonly AiSuggestionView[]>>(() => of([])), sendEvent: vi.fn(() => of(undefined)) } },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
  });

  describe('the Lead (round 2)', () => {
    it('an accepted comment whose choices list it: "Not implemented" right after "Escalate to TPB", both secondary', async () => {
      const el = await open();
      await expand(el);
      const group = items(el)[0].querySelector('[role="group"]')!;
      expect(buttons(group).map(text)).toEqual(['Escalate to TPB', 'Not implemented']);
    });

    it('not in `choices` (no PPU step, or a disagreed comment): no such button', async () => {
      api.view.mockReturnValue(of(lead(acceptedItem({ choices: ['escalate'] }), threadItem({ commentId: 42 }))));
      const el = await open();
      await expand(el);
      expect(buttons(thread(el)).map(text)).not.toContain('Not implemented');
      expect(buttons(items(el)[0]).map(text)).toEqual(['Escalate to TPB']);
    });

    it('the text is required: the editor says so, an empty or blank one is refused next to the box and nothing is sent', async () => {
      const el = await open();
      await expand(el);
      button(items(el)[0], 'Not implemented')!.click();
      await settle();
      const box = items(el)[0].querySelector<HTMLTextAreaElement>('textarea')!;
      expect(text(items(el)[0].querySelector(`label[for="${box.id}"]`))).toBe('Why is it not implemented? (required)');
      expect(box.getAttribute('aria-required')).toBe('true');
      await type(box, '   ');
      button(items(el)[0], 'Save decision')!.click();
      await settle();
      expect(api.decide).not.toHaveBeenCalled();
      expect(text(items(el)[0].querySelector('[role="alert"]'))).toBe('Write a comment before saving the decision.');
      expect(box.getAttribute('aria-invalid')).toBe('true');
    });

    it('saved once: a second click while it is on its way sends nothing, and the button is busy', async () => {
      const slow = new Subject<DecisionResult>();
      api.decide.mockReturnValueOnce(slow);
      const el = await open();
      await expand(el);
      button(items(el)[0], 'Not implemented')!.click();
      await settle();
      await type(items(el)[0].querySelector<HTMLTextAreaElement>('textarea')!, '  Accepted, but the value is the same.  ');
      const save = button(items(el)[0], 'Save decision')!;
      save.click();
      await settle();
      expect(save.disabled).toBe(true);
      save.click();
      items(el)[0].querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      await settle();
      expect(api.decide).toHaveBeenCalledTimes(1);
      expect(api.decide).toHaveBeenCalledWith(29, 9890, 41, 'not_implemented', 'Accepted, but the value is the same.');
      api.view.mockReturnValue(of(lead(acceptedItem({ decision: NI }))));
      slow.next(decisionResultFixture({ decision: NI, validations: [] }));
      slow.complete();
      // The answer is painted, then the view is read again, then the editor closes: a few turns.
      await settle();
      await settle();
      const decided = items(el)[0].querySelector('[data-testid="lead-decision"]')!;
      expect(text(decided)).toContain('Not implemented (to PPU)');
      expect(text(decided)).toContain('Accepted, but the value is the same.');
      // Change and Clear, as after an escalate.
      expect(buttons(decided).map(text)).toEqual(['Change', 'Clear']);
    });

    it('decided: the card head carries the alert icon with its own words, no Approve, and the footer counts it apart', async () => {
      api.view.mockReturnValue(of(lead(acceptedItem({ decision: NI }))));
      const el = await open();
      const alert = card(el).querySelector<HTMLElement>('[data-testid="not-implemented-alert"]')!;
      expect(alert).not.toBeNull();
      expect(alert.getAttribute('aria-label')).toBe('Not implemented');
      expect(alert.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(alert.closest('[data-testid="review-card-head"]')).not.toBeNull();
      // One icon: not the accepted-but-unchanged one beside it.
      expect(card(el).querySelector('[data-testid="accepted-unchanged"]')).toBeNull();
      expect(buttons(card(el)).map(text)).not.toContain('Approve');
      expect(card(el, 'general.title').querySelector('[data-testid="not-implemented-alert"]')).toBeNull();
      expect(text(el)).toContain('· 1 not implemented');
      expect(text(el)).not.toContain('1 escalated');
    });

    it('Finish with only not-implemented fields: the confirm says they go to the PPU and the result becomes Pending PPU', async () => {
      api.view.mockReturnValue(of(lead(acceptedItem({ decision: NI }))));
      const el = await open();
      button(el, 'Finish assessment')!.click();
      await settle();
      const dialog = el.querySelector('[role="alertdialog"]')!;
      expect(text(dialog)).toContain('1 not implemented (to the PPU). The result becomes Pending PPU. This cannot be undone.');
      expect(text(dialog)).not.toContain('TPB');
    });

    it('Finish refused with ASSESSMENT_PPU_STEP_MISSING: the server\'s message shows in the confirm step', async () => {
      api.view.mockReturnValue(of(lead(acceptedItem({ decision: NI }))));
      api.finish.mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'ASSESSMENT_PPU_STEP_MISSING', message: PPU_STEP_MISSING_TEXT })));
      const el = await open();
      button(el, 'Finish assessment')!.click();
      await settle();
      expect(el.querySelector('[role="alertdialog"]')).not.toBeNull();
      // The confirm step's own button (the footer shows one "Finish assessment" at a time).
      button(el, 'Finish assessment')!.click();
      await settle();
      await settle();
      expect(api.finish).toHaveBeenCalledTimes(1);
      // Said in the confirm step, as an alert; the review stays open.
      expect([...el.querySelectorAll('[role="alert"]')].map(text)).toContain(PPU_STEP_MISSING_TEXT);
      expect(button(el, 'Keep working')).toBeDefined();
    });

    it('switched to an escalate: the icon goes and the words are the escalate\'s', async () => {
      api.view.mockReturnValue(of(lead(acceptedItem({ decision: ESCALATE }))));
      const el = await open();
      expect(card(el).querySelector('[data-testid="not-implemented-alert"]')).toBeNull();
      expect(text(el)).toContain('· 1 escalated');
    });
  });

  describe('the PPU', () => {
    it('a mixed result shows both kinds of case, each with its tag; both closed with "Mark as done"', async () => {
      api.view.mockReturnValue(of(as(ppuViewFixture([ppuItem(), ppuNiItem()]), 'PPU')));
      const el = await open();
      await expand(el);
      const [tpbCase, niCase] = items(el);
      expect(text(tpbCase.querySelector('[data-testid="case-tag"]'))).toBe('TPB sided with the assessor');
      expect(text(niCase.querySelector('[data-testid="case-tag"]'))).toBe('Not implemented Sent by the Lead. The TPB did not review it.');
      // Never colour alone: the not-implemented tag carries an icon beside its words.
      expect(niCase.querySelector('[data-testid="case-tag"] svg[aria-hidden="true"]')).not.toBeNull();
      expect(text(niCase)).toContain('Not implemented (to PPU), by the Lead');
      expect(text(niCase)).not.toContain('TPB sided');
      expect(button(tpbCase, 'Mark as done')).toBeDefined();
      expect(button(niCase, 'Mark as done')).toBeDefined();
      expect(text(thread(el).querySelector('summary'))).toContain('2 open');
    });

    it('a result that came straight from the Lead: one case, counted as open', async () => {
      api.view.mockReturnValue(of(as(ppuViewFixture([ppuNiItem()]), 'PPU')));
      const el = await open();
      expect(text(thread(el).querySelector('summary'))).toContain('Cases');
      expect(text(thread(el).querySelector('summary'))).toContain('1 open');
      expect(card(el).querySelector('[data-testid="not-implemented-alert"]')).not.toBeNull();
    });
  });

  describe('the TPB (a mixed result)', () => {
    it('the not-implemented comment is context: a tag, the Lead\'s reason and no button; the escalated one keeps its two choices', async () => {
      api.view.mockReturnValue(of(as(tpbViewFixture([tpbItem(), tpbContextItem()]), 'TPB')));
      const el = await open();
      await expand(el);
      const [escalated, context] = items(el);
      expect(buttons(escalated).map(text)).toEqual(['Agree with the program', 'Agree with the assessor']);
      expect(escalated.querySelector('[data-testid="case-tag"]')).toBeNull();
      expect(text(context.querySelector('[data-testid="case-tag"]'))).toBe('Not implemented For the PPU. Nothing to decide here.');
      expect(text(context)).toContain('Not implemented (to PPU), by the Lead');
      expect(buttons(context)).toEqual([]);
      expect(text(thread(el).querySelector('summary'))).toContain('1 to decide');
    });
  });
});
