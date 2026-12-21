// @akili-spec assessment/step-1-assessment
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import {
  AssessmentComment,
  AssessmentField,
  AssessmentView,
  CommentThread,
  DecisionResult,
  LeadDecisionKind,
  QuickComment,
  ValidationSummary,
  ValidationsBody,
  WorklistTimelines,
} from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { WorkspaceLayout } from '../../../shell/workspace-layout';
import { clarificationThread, comment, field, viewFixture } from './review.api-fixture';
import { ReviewStore } from './review-store';
import { ReviewView } from './review-view';
import { decisionResultFixture, endedRoundTwo, roundTwoViewFixture, threadItem, withField, withThread } from './review.round2-fixture';
import { QA_GUIDANCE } from './qa-guidance';

/** The signed-in assessor: the author of the fixture's comments. */
const ME = 1053;

const summary = (over: Partial<ValidationSummary> = {}): ValidationSummary => ({ status: 'pending', assessedBy: [], finishedAt: null, validations: [], ...over });
const refusal = (status: number, code: string, message: string, fields?: readonly string[]) =>
  throwError(() => new ApiError({ status, code, message, ...(fields ? { fields } : {}) }));
/** What a read answers once the assessment ended. */
const finishedView = (): AssessmentView =>
  viewFixture({
    writable: false,
    readOnlyReason: 'finished',
    assessment: { status: 'returned', assessedBy: [{ id: 77, nickname: 'jdoe' }], finishedAt: '2026-11-17T10:00:00.000Z' },
  });

/** A fake transport: each test says what a call answers (the writes too, refusals included). */
class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(viewFixture()));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() =>
    of({ timelines: [], defaultTimelineId: 31, timeZone: 'Europe/Rome' }),
  );
  setValidations = vi.fn<(timelineId: number, code: number, body: ValidationsBody) => Observable<ValidationSummary>>(() => of(summary()));
  addComment = vi.fn<(timelineId: number, code: number, fieldKey: string, body: string) => Observable<AssessmentComment>>(
    (_t, _c, fieldKey, body) => of(comment({ id: 50, fieldKey, body, author: { id: ME, nickname: 'mchen' } })),
  );
  withdrawComment = vi.fn<(id: number) => Observable<AssessmentComment>>((id) =>
    of(comment({ id, state: 'withdrawn', withdrawnAt: '2026-11-17T10:00:00.000Z' })),
  );
  finish = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() => of(summary({ status: 'returned' })));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() =>
    of([{ id: 3, body: 'Please add the evidence link.', createdAt: '2026-11-10T10:00:00.000Z', editable: false }]),
  );
  saveQuickComment = vi.fn<(role: string, body: string) => Observable<QuickComment>>((_role, body) =>
    of({ id: 9, body, createdAt: '2026-11-17T10:00:00.000Z', editable: true }),
  );
  editQuickComment = vi.fn<(id: number, body: string) => Observable<QuickComment>>((id, body) =>
    of({ id, body, createdAt: '2026-11-10T10:00:00.000Z', editable: true }),
  );
  deleteQuickComment = vi.fn<(id: number) => Observable<{ id: number }>>((id) => of({ id }));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
  answerClarification = vi.fn<(commentId: number, body: string) => Observable<CommentThread>>((commentId) =>
    of(clarificationThread({ commentId, state: 'open' })),
  );
  decide = vi.fn<(timelineId: number, code: number, commentId: number, decision: LeadDecisionKind, body: string) => Observable<DecisionResult>>(() =>
    of(decisionResultFixture()),
  );
  clearDecision = vi.fn<(timelineId: number, code: number, commentId: number) => Observable<DecisionResult>>(() =>
    of(decisionResultFixture({ decision: null, validations: [] })),
  );
  deleteComment = vi.fn<(commentId: number) => Observable<AssessmentComment>>((id) =>
    of(comment({ id, deletedAt: '2026-11-25T11:30:00.000Z', deletedBy: 14 })),
  );
}

/** The AI side of the page (P2-3918): no suggestion unless a test gives one, and its events never reach the network. */
class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

/** The fixture with no comment: in step 1 only an uncommented result can end by itself (OQ-2, 2026-11-18). */
const uncommented = (v: AssessmentView): AssessmentView => ({
  ...v,
  sections: v.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => ({ ...f, comments: [] })) })),
});

describe('ReviewView on the assessment API', () => {
  let api: FakeApi;
  let ai: FakeAiApi;
  let harness: RouterTestingHarness;
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; bottomOffset: ReturnType<typeof signal<{ readonly desktop: string; readonly phone: string } | null>> };

  const open = async (url = '/results/9890?timeline=29') => {
    harness = await RouterTestingHarness.create(url);
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    return harness.routeNativeElement as HTMLElement;
  };
  const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  // The ⓘ help next to the Lead / TPB choices (R2-6 / R2-7) explains them; it is not an action button.
  const buttons = (el: Element) => [...el.querySelectorAll<HTMLButtonElement>('button:not([data-testid="lead-choice-help"])')];
  const byName = (el: Element, name: string) => buttons(el).find((b) => (b.getAttribute('aria-label') ?? text(b)) === name);
  /** F-068: "Approve all" (was "Check all") carries the pending count in its name. */
  const approveAll = (el: Element) => buttons(el).find((b) => /^Approve all( \(\d+\))?$/.test(text(b)));
  /** UX sweep 15-Dec: the reason of a quiet Approve all is a tooltip (focus opens it), not a title. */
  const tooltipOf = async (button: HTMLElement) => {
    button.dispatchEvent(new Event('focus'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    harness.detectChanges();
    return document.body.querySelector('[role="tooltip"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  };
  const cards = (el: Element) => [...el.querySelectorAll('qa-review-field-card')];
  const card = (el: Element, label: string) => cards(el).find((c) => text(c).startsWith(label))!;

  beforeEach(() => {
    api = new FakeApi();
    ai = new FakeAiApi();
    toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal<{ readonly desktop: string; readonly phone: string } | null>(null) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', children: [] },
          { path: 'results/:code', component: ReviewView },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: AiSuggestionsApi, useValue: ai },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
        { provide: Toasts, useValue: toasts },
      ],
    });
  });

  /** Lets a write settle and repaints. */
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  /** Where step 1 of timeline 29 stands, as the caller's step list says it (the confirm text and the sign-off read it). */
  const stepOne = (state: 'in_progress' | 'closed', closesAt = '2026-12-20T23:59') => {
    const step = { position: 1, name: 'Assessment', opensAt: '2026-12-01T00:00', closesAt, state };
    api.timelines.mockReturnValue(
      of({
        timelines: [{ id: 29, name: 'Official timeline 2026', kind: 'official' as const, roles: ['ASSESSOR'], step, roleSteps: [{ ...step, role: 'ASSESSOR' }] }],
        defaultTimelineId: 29,
        timeZone: 'Europe/Rome' as const,
      }),
    );
  };
  /** A button anywhere on the page (the drawer and the dialog render outside the route element). */
  const anywhere = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? text(b)) === name);
  const draftBox = () => document.querySelector<HTMLTextAreaElement>('#review-comment-draft')!;
  const type = (value: string) => {
    const box = draftBox();
    box.value = value;
    box.dispatchEvent(new Event('input'));
    harness.detectChanges();
  };

  describe('states (FR-23)', () => {
    it('loading: a skeleton announced to screen readers, not a "Loading…" line', async () => {
      api.view.mockReturnValue(new Subject<AssessmentView>());
      const el = await open();
      const loading = el.querySelector('qa-loading')!;
      expect(loading.getAttribute('role')).toBe('status');
      expect(text(loading)).toContain('Loading the assessment');
      expect(el.querySelector('qa-review-field-card')).toBeNull();
    });

    it('error: the catalog message and a retry that reads again', async () => {
      api.view.mockReturnValueOnce(
        throwError(() => new ApiError({ status: 409, code: 'ASSESSMENT_NO_FIELD_CONFIG', message: 'No field configuration covers this result type yet.' })),
      );
      const el = await open();
      const alert = el.querySelector('[role="alert"]')!;
      expect(text(alert)).toContain('No field configuration covers this result type yet.');

      byName(el, 'Try again')!.click();
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(api.view).toHaveBeenCalledTimes(2);
      expect(el.querySelector('h1')?.textContent).toContain('Seed systems for maize');
    });

    it('a result that does not exist or is out of scope (404): the server reason and no "Try again" (night 2-dic)', async () => {
      api.view.mockReturnValueOnce(
        throwError(() => new ApiError({ status: 404, code: 'ASSESSMENT_NOT_FOUND', message: 'This result is not available to you in this timeline.' })),
      );
      const el = await open();
      const alert = el.querySelector('[role="alert"]')!;
      expect(text(alert)).toContain('This result is not available to you in this timeline.');
      expect(byName(el, 'Try again')).toBeFalsy();
      expect(el.querySelector('a[href="/results"]')?.textContent).toContain('Back to results');
    });

    it('a 403 without a server message falls back to the scope message, still without "Try again" (night 2-dic)', async () => {
      api.view.mockReturnValueOnce(throwError(() => new ApiError({ status: 403, code: 'FORBIDDEN', message: '' })));
      const el = await open();
      expect(text(el.querySelector('[role="alert"]')!)).toContain('This result does not exist or is not in your scope.');
      expect(byName(el, 'Try again')).toBeFalsy();
    });

    it('P2-4136 AC3: the header shows the Science Program, the timeline and the step, not only inside the ⓘ', async () => {
      const el = await open();
      const meta = el.querySelector('[data-testid="review-header-meta"]')!;
      expect(text(meta)).toContain('9890');
      expect(text(meta)).toContain('SP05');
      expect(text(meta)).toContain('Policy change');
      expect(text(meta)).toContain('Pending');
      const program = meta.querySelector('[data-testid="review-header-program"]')!;
      expect(program.getAttribute('title')).toBe('SP05 Better Diets and Nutrition');
      const context = el.querySelector('[data-testid="review-header-context"]')!;
      expect(text(context)).toBe('Official timeline 2026 · Step 1 · Assessment');
      expect(context.getAttribute('title')).toBe('Official timeline 2026 · Step 1 · Assessment');
    });

    it('Léa 2.7: a Lead reading round 2 as Lead (reviewerRole LEAD_ASSESSOR) sees the "Lead" chip', async () => {
      TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: 77, assignments: [{ role: 'LEAD_ASSESSOR', resultTypeKey: '*' }] }) } });
      api.view.mockReturnValue(of({ ...viewFixture(), header: { ...viewFixture().header, reviewerRole: 'LEAD_ASSESSOR' as const } }));
      const lead = await open();
      expect(lead.querySelector('[data-testid="review-header-meta"] [data-lead]')?.textContent?.trim()).toBe('Lead');
    });

    it('Léa 2.7: a Lead grant alone (reading as Assessor, the server cannot say it leads THIS timeline) shows no chip', async () => {
      TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: 78, assignments: [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }] }) } });
      api.view.mockReturnValue(of({ ...viewFixture(), header: { ...viewFixture().header, reviewerRole: 'ASSESSOR' as const } }));
      const el = await open();
      expect(el.querySelector('[data-lead]')).toBeNull();
    });

    it('Léa 2.7: no "Lead" chip for a plain assessor', async () => {
      TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: 79, assignments: [{ role: 'ASSESSOR', resultTypeKey: 'policy_change' }] }) } });
      const el = await open();
      expect(el.querySelector('[data-lead]')).toBeNull();
    });

    it('Léa 2.7: an Admin acting as Lead (reviewerRole LEAD_ASSESSOR) sees the chip', async () => {
      api.view.mockReturnValue(of({ ...viewFixture(), header: { ...viewFixture().header, reviewerRole: 'LEAD_ASSESSOR' as const } }));
      const el = await open();
      expect(el.querySelector('[data-testid="review-header-meta"] [data-lead]')?.textContent?.trim()).toBe('Lead');
    });

    it('reads the timeline of the URL; without one it opens the default timeline', async () => {
      await open();
      expect(api.view).toHaveBeenLastCalledWith(29, 9890);
      expect(api.timelines).not.toHaveBeenCalled();

      await harness.navigateByUrl('/results/9890');
      await harness.fixture.whenStable();
      expect(api.timelines).toHaveBeenCalledTimes(1);
      expect(api.view).toHaveBeenLastCalledWith(31, 9890);
    });

    it('F-036: reads the round of the URL (each worklist row opens its own round) and keeps it on every read again', async () => {
      await open('/results/9890?timeline=29&round=1');
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, 1);


      await harness.navigateByUrl('/results/9890?timeline=29&round=2');
      await harness.fixture.whenStable();
      expect(api.view).toHaveBeenLastCalledWith(29, 9890, 2);

      // Anything but 1 or 2 is no round: the latest, as an old link (no `round`) opens it.
      await harness.navigateByUrl('/results/9890?timeline=29&round=7');
      await harness.fixture.whenStable();
      expect(api.view).toHaveBeenLastCalledWith(29, 9890);
    });

    it('a code that is not a positive integer is "not found" without a request', async () => {
      const el = await open('/results/QA-1?timeline=29');
      expect(api.view).not.toHaveBeenCalled();
      expect(text(el.querySelector('[role="alert"]')!)).toContain('does not exist or is not in your scope');
    });

    it('read only: a banner says why, and no field offers Approve or Undo (FR-2)', async () => {
      api.view.mockReturnValue(of(viewFixture({ writable: false, readOnlyReason: 'step_closed' })));
      const el = await open();
      expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toBe('Step 1 · Assessment is closed. The assessment is read only.');
      expect(buttons(el).some((b) => /^(Approve|Undo)/.test(b.getAttribute('aria-label') ?? ''))).toBe(false);
      expect(byName(el, 'Finish assessment')).toBeUndefined();
      // Comments stay readable.
      expect(buttons(card(el, 'Description of Result')).map(text)).toEqual(['View comments1 for Description of Result']);
    });

    it('writable: no banner', async () => {
      const el = await open();
      expect(el.querySelector('[data-testid="review-read-only"]')).toBeNull();
    });

    describe('Open in Reporting link (FR-1)', () => {
      const URL = 'https://reporting.example/result/9890';
      const withUrl = (over: Partial<AssessmentView> = {}) => {
        const v = viewFixture(over);
        return { ...v, header: { ...v.header, reportingUrl: URL } };
      };
      const link = (el: Element) => el.querySelector<HTMLAnchorElement>('[data-testid="review-open-in-reporting"]');

      it('assessor view with a URL: a new-tab link next to Check all', async () => {
        api.view.mockReturnValue(of(withUrl()));
        const el = await open();
        const a = link(el)!;
        expect(a).not.toBeNull();
        expect(a.getAttribute('href')).toBe(URL);
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toBe('noopener noreferrer');
        expect(text(a)).toBe('Open in Reporting (opens in a new tab)');
        expect(a.querySelector('.sr-only')!.textContent).toBe(' (opens in a new tab)');
        expect(approveAll(el)).toBeDefined();
      });

      it('reportingUrl null: no link, Check all unchanged', async () => {
        const v = viewFixture();
        api.view.mockReturnValue(of({ ...v, header: { ...v.header, reportingUrl: null } }));
        const el = await open();
        expect(link(el)).toBeNull();
        expect(approveAll(el)).toBeDefined();
      });

      it('field absent: no link and no error', async () => {
        const el = await open();
        expect(link(el)).toBeNull();
      });

      it('read only view with a URL: the link is still there', async () => {
        api.view.mockReturnValue(of(withUrl({ writable: false, readOnlyReason: 'step_closed' })));
        const el = await open();
        expect(link(el)?.getAttribute('href')).toBe(URL);
        expect(approveAll(el)).toBeUndefined();
      });
    });

    it('links to the written QA guide in a new tab, and to no other outside address (F-014)', async () => {
      const el = await open();
      const outside = [...el.querySelectorAll('a')].filter((a) => a.getAttribute('href')?.startsWith('http'));
      expect(outside.length).toBeGreaterThan(0);
      for (const a of outside) {
        expect(a.getAttribute('href')).toBe(QA_GUIDANCE.url);
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toContain('noopener');
        expect(text(a)).toContain('QA Platform guide');
      }
    });
  });

  describe('fields (FR-9, NFR-8)', () => {
    it('the green/grey mark has an icon and the accessible name "Approved" / "Not approved"', async () => {
      const el = await open();
      // The icon beside the name is decorative: the meaning is in the text, not in color alone.
      const decorative = (c: Element) => [...c.querySelectorAll('qa-review-state-chips > span')][0].querySelector('[aria-hidden="true"]');
      const title = card(el, 'Title of Result');
      expect(text(title.querySelector('qa-review-state-chips')!.parentElement!)).toContain('Approved');
      expect(text(title)).not.toContain('Not approved');
      expect(decorative(title)).not.toBeNull();
      // F-029: a commented field carries the Comment mark only; an uncommented grey field reads "Not approved".
      expect(text(card(el, 'Description of Result'))).not.toMatch(/Approved/);
      byName(el, 'Geographic location, 2 pending')!.click();
      harness.detectChanges();
      const countries = card(el, 'Countries');
      expect(text(countries)).toContain('Not approved');
      expect(decorative(countries)).not.toBeNull();
    });

    it('a View only field shows its value and no mark, no Core tag and no button', async () => {
      const el = await open();
      const view = card(el, 'Result code');
      expect(text(view)).toContain('View only');
      expect(text(view)).toContain('9890');
      expect(text(view)).not.toMatch(/Approved|Not approved|Core/);
      expect(view.querySelectorAll('button')).toHaveLength(0);
    });

    it('the field tooltip is Reporting\'s help text, only on the fields that have one', async () => {
      const view = viewFixture();
      const general = view.sections[0];
      api.view.mockReturnValue(
        of({
          ...view,
          sections: [
            { ...general, fields: general.fields.map((f) => (f.key === 'general.title' ? { ...f, description: 'A short, clear title.' } : f)) },
            ...view.sections.slice(1),
          ],
        }),
      );
      const el = await open();
      expect(card(el, 'Title of Result').querySelector('button[aria-label="Field guidance"]')).not.toBeNull();
      expect(card(el, 'Description of Result').querySelector('button[aria-label="Field guidance"]')).toBeNull();
    });

    it('F-030: a link in a field value is clickable and opens in a new tab, the rest of the value stays text', async () => {
      const view = viewFixture();
      const general = view.sections[0];
      const evidence = field({
        key: 'evidence.items',
        label: 'Evidence',
        type: 'list',
        value: [
          { link: 'https://cgspace.cgiar.org/handle/10568/1', is_public_file: true, gender_related: false, description: 'Table 3' },
          { link: 'https://example.org/private.pdf', is_public_file: false, description: null },
        ],
      });
      api.view.mockReturnValue(of({ ...view, sections: [{ ...general, fields: [...general.fields, evidence] }, ...view.sections.slice(1)] }));
      const el = await open();
      const links = [...card(el, 'Evidence').querySelectorAll('a')];
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://cgspace.cgiar.org/handle/10568/1', 'https://example.org/private.pdf']);
      for (const a of links) {
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toContain('noopener');
      }
      expect(text(card(el, 'Evidence'))).toContain('Where to find it: Table 3');
      expect(text(card(el, 'Evidence'))).toContain('(Private)');
      // A value with no link has no anchor.
      expect(card(el, 'Description of Result').querySelector('a')).toBeNull();
    });

    it('Core tag on the core Assessed field only', async () => {
      const el = await open();
      expect(text(card(el, 'Title of Result'))).toContain('Core');
      expect(text(card(el, 'Description of Result'))).not.toContain('Core');
      // F-008 (Yeck 2026-11-30): the Core tag is gold (its own tint) with a star, so it is told apart at a glance.
      const core = card(el, 'Title of Result').querySelector('.qa-tag--core');
      expect(core?.textContent?.trim()).toBe('Core');
      expect(core?.querySelector('svg.qa-star[aria-hidden="true"]')).not.toBeNull();
    });

    it('no AI: no review-ai-note and no "flagged by AI" count', async () => {
      const el = await open();
      expect(el.querySelector('qa-review-ai-note')).toBeNull();
      expect(text(el)).not.toContain('flagged by AI');
    });

    it('the comment action opens the field thread, by nickname, without withdrawn comments', async () => {
      const el = await open();
      byName(card(el, 'Description of Result'), 'View comments1 for Description of Result')!.click();
      harness.detectChanges();
      await harness.fixture.whenStable();
      const thread = document.querySelector('ol[aria-label="Comments"]')!;
      expect(text(thread)).toContain('mchen · Assessor');
      expect(text(thread)).toContain('Add the evidence link.');
      expect(text(thread)).not.toContain('Old remark');
    });

    it('P2-4137 AC14: a comment shows its date and time (Rome), its step and the field value when it was written', async () => {
      const el = await open();
      byName(card(el, 'Description of Result'), 'View comments1 for Description of Result')!.click();
      harness.detectChanges();
      await harness.fixture.whenStable();
      const row = document.querySelector('ol[aria-label="Comments"] > li')!;
      expect(text(row)).toContain('mchen · Assessor');
      expect(text(row)).toContain('Step 1');
      expect(text(row)).toContain('12 Nov 2026, 11:15 CET');
      const copy = row.querySelector('[data-testid="comment-value-copy"]')!;
      expect([...copy.querySelectorAll('span')].map(text)).toEqual(['Value when commented', 'Old']);
    });
  });

  describe('actions (T-20)', () => {
    describe('green / grey (FR-10, FR-14)', () => {
      it('Approve sets the field green with one request, and the card shows what the server holds', async () => {
        api.setValidations.mockReturnValueOnce(
          of(summary({ validations: [{ fieldKey: 'general.title', validated: true }, { fieldKey: 'general.description', validated: true }] })),
        );
        const el = await open();
        byName(el, 'Approve Description of Result')!.click();
        await settle();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.description'] });
        // F-068: the page went on to the next pending field (next section); back to see the card.
        expect(text(el.querySelector('#review-section-title')!)).not.toBe('General information');
        byName(el, '← Previous section')!.click();
        await settle();
        expect(byName(el, 'Undo approval of Description of Result')).toBeDefined();
        expect(byName(el, 'Approve Description of Result')).toBeUndefined();
      });

      it('Undo sets it back to grey', async () => {
        const el = await open();
        byName(el, 'Undo approval of Title of Result')!.click();
        await settle();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: false, fieldKeys: ['general.title'] });
        expect(byName(el, 'Approve Title of Result')).toBeDefined();
      });

      it('while the write is on its way the button is busy, and a second tap sends nothing', async () => {
        const slow = new Subject<ValidationSummary>();
        api.setValidations.mockReturnValueOnce(slow);
        const el = await open();
        const approve = byName(el, 'Approve Description of Result')!;
        approve.click();
        harness.detectChanges();
        expect(approve.getAttribute('aria-busy')).toBe('true');
        approve.click();
        slow.next(summary({ validations: [{ fieldKey: 'general.description', validated: true }] }));
        slow.complete();
        await settle();
        expect(api.setValidations).toHaveBeenCalledTimes(1);
      });

      it('FR-3, round 1: the write that leaves every core field green does not ask and does not end anything: it goes straight out', async () => {
        api.view.mockImplementation(() => of(uncommented(viewFixture())));
        const el = await open();
        byName(el, 'Theory of Change, 1 pending')!.click();
        harness.detectChanges();
        // The only grey core field of the fixture is the ToC contributions.
        byName(el, 'Approve Contribution 1')!.click();
        await settle();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        expect(api.setValidations).toHaveBeenCalledTimes(1);
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['toc.entries'] });
      });

      it('in step 1 a commented result does not ask: the last core going green does not end it (Finish returns it)', async () => {
        const el = await open();
        byName(el, 'Theory of Change, 1 pending')!.click();
        harness.detectChanges();
        byName(el, 'Approve Contribution 1')!.click();
        await settle();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['toc.entries'] });
      });

      it('Check all is one request for every Assessed field (round 1 never ends on it, so nothing is asked first)', async () => {
        api.view.mockImplementation(() => of(uncommented(viewFixture())));
        const el = await open();
        approveAll(el)!.click();
        await settle();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        expect(api.setValidations).toHaveBeenCalledTimes(1);
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, all: true });
      });

      it('409 ASSESSMENT_FINISHED: someone ended it first, so the page shows the end and who did it (FR-16, FR-17)', async () => {
        const el = await open();
        api.setValidations.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FINISHED', 'This assessment is already finished.'));
        api.view.mockReturnValueOnce(of(finishedView()));
        byName(el, 'Approve Description of Result')!.click();
        await settle();
        expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toContain('Finished by jdoe');
        expect(buttons(el).some((b) => /^(Approve|Undo)/.test(b.getAttribute('aria-label') ?? ''))).toBe(false);
        expect(byName(el, 'Finish assessment')).toBeUndefined();
        expect(toasts.error).toHaveBeenCalledWith('This assessment is already finished.');
      });

      it('409 ASSESSMENT_STEP_CLOSED: the page turns read only with the reason', async () => {
        const el = await open();
        api.setValidations.mockReturnValueOnce(refusal(409, 'ASSESSMENT_STEP_CLOSED', 'The step is closed.'));
        api.view.mockReturnValueOnce(of(viewFixture({ writable: false, readOnlyReason: 'step_closed' })));
        byName(el, 'Approve Description of Result')!.click();
        await settle();
        expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toContain('is closed');
        expect(byName(el, 'Approve Description of Result')).toBeUndefined();
      });
    });

    it('lifts the toasts above its footer while it is open (they land on "Finish assessment" otherwise), and puts them back when it leaves', async () => {
      await open();
      // F-067: one line more on a phone while the footer shows the reviewer's progress.
      expect(toasts.bottomOffset()).toEqual({ desktop: '96px', phone: '174px' });
      await harness.navigateByUrl('/results');
      expect(toasts.bottomOffset()).toBeNull();
    });

    describe('another result on the same page (the router reuses it)', () => {
      it('the question of an ending write (round 2) does not travel: confirming it later writes nothing on the other result', async () => {
        // Round 1 never ends on a green write (FR-3): the question exists for the Lead only. Title is a carried green, so
        // validating the description is the write that ends the review.
        api.view.mockImplementation(() => of(withField('general.description', (f) => ({ ...f, thread: [], comments: [] }))));
        const el = await open();
        byName(el, 'Approve Description of Result')!.click();
        await settle();
        expect(document.body.textContent).toContain('Finish as Quality Assessed?');
        await harness.navigateByUrl('/results/8793?timeline=29');
        await settle();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        (harness.routeDebugElement!.componentInstance as { confirmEnd(): void }).confirmEnd();
        await settle();
        expect(api.setValidations).not.toHaveBeenCalled();
      });

      it('the comment box keeps a rem min-height and never shrinks under the footer (large text, narrow phone)', async () => {
        const el = await open();
        byName(el, 'Add comment for Title of Result')!.click();
        await settle();
        const cls = draftBox().classList;
        expect(cls.contains('min-h-32')).toBe(true);
        expect(cls.contains('shrink-0')).toBe(true);
      });

      it('a comment draft does not travel either: the same field of another result opens with an empty box', async () => {
        const el = await open();
        byName(el, 'Add comment for Title of Result')!.click();
        await settle();
        type('About result 9890 only');
        await harness.navigateByUrl('/results/8793?timeline=29');
        await settle();
        byName(harness.routeNativeElement as HTMLElement, 'Add comment for Title of Result')!.click();
        await settle();
        expect(draftBox().value).toBe('');
      });
    });

    describe('comments (FR-11, FR-12, FR-13)', () => {
      const openThread = async (el: HTMLElement, button: string) => {
        byName(el, button)!.click();
        await settle();
      };

      describe('a comment sent after the step closed (Santi QA run 27-nov #4)', () => {
        const closed = async (el: HTMLElement) => {
          api.addComment.mockReturnValueOnce(refusal(409, 'ASSESSMENT_STEP_CLOSED', 'The step is closed.'));
          api.view.mockReturnValueOnce(of(viewFixture({ writable: false, readOnlyReason: 'step_closed' })));
          await openThread(el, 'Add comment for Title of Result');
          type('Too late but true');
          anywhere('Add comment')!.click();
          await settle();
          await settle();
        };

        it('the drawer says it in an alert next to the thread and keeps the unsent text', async () => {
          const el = await open();
          await closed(el);
          const alert = [...document.querySelectorAll('[role="alert"]')].find((a) => text(a).includes('The step is closed.'));
          expect(alert).toBeDefined();
          expect(text(alert!.parentElement!)).toContain('Too late but true');
          expect(text(alert!.parentElement!)).toContain('not sent');
        });

        it('the page keeps the place the reviewer was at: the banner that appears on top pushes the content, so the scroll follows it', async () => {
          const el = await open();
          const scroller = el.querySelector('div.overflow-y-auto') as HTMLElement;
          let top = 480;
          Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
          const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
          await closed(el);
          height.mockRestore();
          expect(top).toBe(480 + 40 + 16);
        });
      });

      it('adds a comment: the thread shows it and the box is empty again', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('  The title is too long.  ');
        anywhere('Add comment')!.click();
        await settle();
        expect(api.addComment).toHaveBeenCalledWith(29, 9890, 'general.title', 'The title is too long.');
        // F-068: the drawer closes on a saved comment; opened again, the thread shows it and the box is empty.
        expect(document.querySelector('#review-comment-draft')).toBeNull();
        el.querySelector<HTMLButtonElement>('[id="review-field-general.title"] [data-comments-button]')!.click();
        await settle();
        expect(text(document.querySelector('ol[aria-label="Comments"]')!)).toContain('The title is too long.');
        expect(draftBox().value).toBe('');
      });

      it('F-068: a saved comment closes the drawer and the card says Commented', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('The title is too long.');
        anywhere('Add comment')!.click();
        await settle();
        expect(document.querySelector('#review-comment-draft')).toBeNull();
        expect(text(el.querySelector('[id="review-field-general.title"]')!)).toContain('Commented');
      });

      it('F-068: a refused comment keeps the drawer open with the text', async () => {
        api.addComment.mockReturnValueOnce(refusal(400, 'VALIDATION_FAILED', 'This field cannot be commented.'));
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('Check this');
        anywhere('Add comment')!.click();
        await settle();
        expect(document.querySelector('#review-comment-draft')).not.toBeNull();
        expect(draftBox().value).toBe('Check this');
      });

      it('an empty comment is not sent, and the box says so', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        anywhere('Add comment')!.click();
        await settle();
        expect(api.addComment).not.toHaveBeenCalled();
        expect(draftBox().getAttribute('aria-invalid')).toBe('true');
      });

      it('more than 2,000 characters is not sent', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('x'.repeat(2001));
        anywhere('Add comment')!.click();
        await settle();
        expect(api.addComment).not.toHaveBeenCalled();
        expect(document.querySelector('#review-comment-server-error')?.textContent).toContain('within 2,000 characters');
      });

      it('a comment the server refuses keeps the text, with the server\'s message under the box', async () => {
        api.addComment.mockReturnValueOnce(refusal(400, 'VALIDATION_FAILED', 'This field cannot be commented.'));
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('Check this');
        anywhere('Add comment')!.click();
        await settle();
        expect(draftBox().value).toBe('Check this');
        expect(document.querySelector('#review-comment-server-error')?.textContent).toContain('This field cannot be commented.');
      });

      it('a quick comment of the role fills the box, where it can still be changed', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        expect(api.quickComments).toHaveBeenCalledWith('ASSESSOR');
        const comp = harness.routeDebugElement!.componentInstance as { pickQuick(text: string): void };
        comp.pickQuick('Please add the evidence link.');
        harness.detectChanges();
        expect(draftBox().value).toBe('Please add the evidence link.');
        expect(api.addComment).not.toHaveBeenCalled();
      });

      describe('F-006: edit and delete of the quick comments the assessor saved', () => {
        const OWN = { id: 3, body: 'Please add the evidence link.', createdAt: '2026-11-10T10:00:00.000Z', editable: true };
        const COLLEAGUE = { id: 4, body: 'Name the partner.', createdAt: '2026-11-11T10:00:00.000Z', editable: false };
        const openPicker = async () => {
          api.quickComments.mockReturnValue(of([OWN, COLLEAGUE]));
          const el = await open();
          await openThread(el, 'Add comment for Title of Result');
          anywhere('Quick comment')!.click();
          await settle();
        };
        const editButtons = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.getAttribute('aria-label')?.startsWith('Edit quick comment:'));

        it('the drawer\'s picker offers Edit and Delete on the own text only', async () => {
          await openPicker();
          expect(editButtons().map((b) => b.getAttribute('aria-label'))).toEqual(['Edit quick comment: Please add the evidence link.']);
          expect(anywhere('Delete quick comment: Name the partner.')).toBeUndefined();
        });

        it('Edit saves the new text through the API, and the list shows it', async () => {
          await openPicker();
          editButtons()[0].click();
          await settle();
          const box = document.querySelector<HTMLTextAreaElement>('#quick-edit-3')!;
          box.value = 'Please add the evidence link (DOI).';
          box.dispatchEvent(new Event('input'));
          harness.detectChanges();
          anywhere('Save')!.click();
          await settle();
          expect(api.editQuickComment).toHaveBeenCalledWith(3, 'Please add the evidence link (DOI).');
          expect(anywhere('Please add the evidence link (DOI).')).toBeDefined();
        });

        it('Delete asks, then removes the text from the list; the comment draft is untouched', async () => {
          await openPicker();
          type('A draft that stays.');
          anywhere('Delete quick comment: Please add the evidence link.')!.click();
          await settle();
          anywhere('Delete quick comment')!.click();
          await settle();
          expect(api.deleteQuickComment).toHaveBeenCalledWith(3);
          expect(anywhere('Please add the evidence link.')).toBeUndefined();
          expect(anywhere('Name the partner.')).toBeDefined();
          expect(draftBox().value).toBe('A draft that stays.');
        });
      });

      it('"Save as quick comment" saves what is in the box for the role', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('Name the partner.');
        anywhere('Save as quick comment')!.click();
        await settle();
        expect(api.saveQuickComment).toHaveBeenCalledWith('ASSESSOR', 'Name the partner.');
        expect(toasts.success).toHaveBeenCalledWith('Saved as a quick comment.');
      });

      it('the author can withdraw an own open comment; another assessor\'s has no such button', async () => {
        const view = viewFixture();
        const general = view.sections[0];
        api.view.mockReturnValue(
          of({
            ...view,
            sections: [
              {
                ...general,
                fields: general.fields.map((f) =>
                  f.key === 'general.description'
                    ? { ...f, comments: [comment(), comment({ id: 4, author: { id: 77, nickname: 'jdoe' }, body: 'Mine is another one.' })] }
                    : f,
                ),
              },
              ...view.sections.slice(1),
            ],
          }),
        );
        const el = await open();
        await openThread(el, 'View comments2 for Description of Result');
        const items = [...document.querySelectorAll('ol[aria-label="Comments"] li')];
        expect(items.map((li) => !![...li.querySelectorAll('button')].find((b) => text(b) === 'Withdraw comment'))).toEqual([true, false]);
        // Each one says which comment it takes back (they all read "Withdraw comment").
        anywhere('Withdraw your comment of 12 Nov 2026, 11:15 CET')!.click();
        await settle();
        expect(api.withdrawComment).toHaveBeenCalledWith(1);
        expect(text(document.querySelector('ol[aria-label="Comments"]')!)).not.toContain('Add the evidence link.');
      });

      it('a withdraw that fails says why inside the thread (a toast would sit behind the drawer)', async () => {
        api.withdrawComment.mockReturnValueOnce(refusal(503, 'SERVICE_UNAVAILABLE', 'Try again in a moment.'));
        const el = await open();
        await openThread(el, 'View comments1 for Description of Result');
        anywhere('Withdraw your comment of 12 Nov 2026, 11:15 CET')!.click();
        await settle();
        expect(document.querySelector('#review-thread-error')?.textContent).toContain('Try again in a moment.');
        expect(text(document.querySelector('ol[aria-label="Comments"]')!)).toContain('Add the evidence link.');
      });

      it('after saving a quick comment the link says so, until the text changes', async () => {
        const el = await open();
        await openThread(el, 'Add comment for Title of Result');
        type('Name the partner.');
        anywhere('Save as quick comment')!.click();
        await settle();
        expect(anywhere('Saved as quick comment')).toBeDefined();
        type('Name the partner and the country.');
        expect(anywhere('Save as quick comment')).toBeDefined();
      });

      describe("F-036: a Lead in round 1 deletes another assessor's comment (header.canDeleteComments)", () => {
        const LEAD = 77;
        /** Round 1 as a Lead works it: the server names ASSESSOR; mchen's open comment and the Lead's own. */
        const leadRoundOne = (flag: boolean | undefined): AssessmentView => {
          const view = viewFixture();
          const header = { ...view.header, reviewerRole: 'ASSESSOR' as const, ...(flag === undefined ? {} : { canDeleteComments: flag }) };
          return {
            ...view,
            header,
            sections: view.sections.map((s) => ({
              ...s,
              fields: s.fields.map((f) =>
                f.key === 'general.description' ? { ...f, comments: [comment(), comment({ id: 4, author: { id: LEAD, nickname: 'lea' }, body: 'Mine.' })] } : f,
              ),
            })),
          };
        };

        beforeEach(() => {
          TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: LEAD, assignments: [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }] }) } });
        });

        it('true: Delete on the other assessor\'s comment only, asked first; confirming sends one POST (a second tap sends nothing) and reads the view again', async () => {
          api.view.mockReturnValue(of(leadRoundOne(true)));
          const slow = new Subject<AssessmentComment>();
          api.deleteComment.mockReturnValueOnce(slow);
          const el = await open();
          await openThread(el, 'View comments2 for Description of Result');
          expect(anywhere('Delete the comment by mchen')).toBeDefined();
          expect(anywhere('Delete the comment by lea')).toBeUndefined();
          // The round-1 page stays the assessor's: no round-2 decisions on the card.
          expect(el.querySelector('[data-testid="lead-thread"]')).toBeNull();
          anywhere('Delete the comment by mchen')!.click();
          harness.detectChanges();
          const confirm = anywhere('Delete comment')!;
          confirm.click();
          harness.detectChanges();
          expect(confirm.getAttribute('aria-busy')).toBe('true');
          confirm.click();
          slow.next(comment({ id: 1 }));
          slow.complete();
          await settle();
          await settle();
          expect(api.deleteComment).toHaveBeenCalledTimes(1);
          expect(api.deleteComment).toHaveBeenCalledWith(1);
          expect(api.view).toHaveBeenCalledTimes(2);
        });

        it.each([false, undefined])('%s: no Delete in round 1 (an older server sends no flag)', async (flag) => {
          api.view.mockReturnValue(of(leadRoundOne(flag)));
          const el = await open();
          await openThread(el, 'View comments2 for Description of Result');
          expect(anywhere('Delete the comment by mchen')).toBeUndefined();
          expect([...document.querySelectorAll('button')].some((b) => text(b) === 'Withdraw comment')).toBe(true);
        });

        it('a step-1 close refusal names the assessors step, not the Lead step', async () => {
          api.view.mockReturnValue(of(leadRoundOne(true)));
          api.deleteComment.mockReturnValueOnce(refusal(409, 'ASSESSMENT_STEP_CLOSED', 'raw'));
          const el = await open();
          await openThread(el, 'View comments2 for Description of Result');
          anywhere('Delete the comment by mchen')!.click();
          harness.detectChanges();
          anywhere('Delete comment')!.click();
          await settle();
          const alerts = [...document.querySelectorAll('[role="alert"]')].map(text).join(' ');
          expect(alerts).toContain('The assessors step is closed');
          expect(alerts).not.toContain('Lead assessors step');
        });
      });

      it('a view-only field never gets the comment form', async () => {
        const el = await open();
        expect(byName(el, 'Add comment for Result code')).toBeUndefined();
      });
    });

    describe('AI suggestion on a field (P2-3918 T-9)', () => {
      const EXPLANATION = 'The description names an activity, not a change.';
      const suggestion: AiSuggestionView = {
        status: 'available',
        fieldKey: 'general.description',
        suggestionId: 's1',
        signal: 'red',
        valueKind: 'level',
        suggestedValue: 0,
        explanation: EXPLANATION,
        evidenceQuote: 'trained farmers',
        quoteVerified: true,
        evidenceSource: null,
        promptVersion: 'v2-1.0.0',
        modelId: 'anthropic.claude-haiku-5-5',
      };
      const savedEvents = () => ai.sendEvent.mock.calls.filter(([, , , e]) => e.action === 'comment_saved');
      const copy = async (el: HTMLElement) => {
        byName(card(el, 'Description of Result'), 'Use as comment')!.click();
        await settle();
      };
      beforeEach(() => ai.list.mockReturnValue(of([suggestion])));

      it('"Use as comment" leaves the AI text in the comment box of that field and saves nothing', async () => {
        const el = await open();
        await copy(el);
        expect(draftBox().value).toBe(EXPLANATION);
        expect(api.addComment).not.toHaveBeenCalled();
        expect(savedEvents()).toEqual([]);
      });

      it('saving that comment tells the AI side which comment it became (the id the server gave)', async () => {
        const el = await open();
        await copy(el);
        anywhere('Add comment')!.click();
        await settle();
        expect(api.addComment).toHaveBeenCalledWith(29, 9890, 'general.description', EXPLANATION);
        expect(savedEvents()).toEqual([[29, 9890, 's1', { action: 'comment_saved', commentId: '50' }]]);
      });

      it('a comment the server refuses is not reported as saved', async () => {
        api.addComment.mockReturnValueOnce(refusal(409, 'ASSESSMENT_STEP_CLOSED', 'This step is closed.'));
        const el = await open();
        await copy(el);
        anywhere('Add comment')!.click();
        await settle();
        expect(savedEvents()).toEqual([]);
      });

      it('a comment on a field no suggestion was copied to reports nothing', async () => {
        const el = await open();
        byName(el, 'Add comment for Title of Result')!.click();
        await settle();
        type('The title is too long.');
        anywhere('Add comment')!.click();
        await settle();
        expect(api.addComment).toHaveBeenCalledTimes(1);
        expect(savedEvents()).toEqual([]);
      });
    });

    describe('reason before an IRL / IUL validation 2+ above the AI (P2-3918 T-10)', () => {
      const IRL = 'innovation_dev.readiness_level';
      const irl = (aiLevel: number): AiSuggestionView => ({
        status: 'available',
        fieldKey: IRL,
        suggestionId: 's-irl',
        signal: 'red',
        valueKind: 'level',
        suggestedValue: aiLevel,
        explanation: 'The evidence shows a pilot only.',
        evidenceQuote: 'piloted in two villages',
        quoteVerified: true,
        evidenceSource: null,
        promptVersion: 'v2-1.0.0',
        modelId: 'anthropic.claude-haiku-5-5',
      });
      /** The readiness level, reported 6; core when it is the last grey core field (its write ends the assessment). */
      const irlView = (core: boolean) =>
        viewFixture({
          sections: [
            {
              key: 'general_information',
              label: 'General information',
              fields: [
                field({ key: 'general.title', label: 'Title of Result', core: true, validated: true }),
                field({ key: IRL, label: 'Readiness level', type: 'number', core, value: 6, reportedLevel: 6 }),
                // Another grey core field: the IRL write alone does not end the assessment.
                ...(core ? [] : [field({ key: 'general.description', label: 'Description of Result', core: true })]),
              ],
            },
          ],
        });
      const reasonEvents = () => ai.sendEvent.mock.calls.filter(([, , , e]) => e.action === 'validated_above_ai');
      const reasonBox = () => document.querySelector<HTMLInputElement>('#ai-reason');
      const writeReason = (value: string) => {
        reasonBox()!.value = value;
        reasonBox()!.dispatchEvent(new Event('input'));
        harness.detectChanges();
      };
      const approveIrl = async (el: HTMLElement) => {
        byName(el, 'Approve Readiness level')!.click();
        await settle();
      };

      // Santi, 14-Dec (F-068): the page goes outdated in round 1 only (the presence beat names changes there). Approve all
      // with an IRL above the AI asks a reason first, and saving it is a write: an outdated page reads again before that.
      it('Approve all on an outdated page reads the result again first: no reason asked or saved, no validation (Santi, 14-Dec)', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        harness.routeDebugElement!.injector.get(ReviewStore).outdated.set(true);
        const reads = api.view.mock.calls.length;
        el.querySelector<HTMLButtonElement>('[data-testid="review-approve-all"]')!.click();
        await settle();
        expect(reasonBox()).toBeNull();
        expect(reasonEvents()).toEqual([]);
        expect(api.setValidations).not.toHaveBeenCalled();
        expect(api.view.mock.calls.length).toBeGreaterThan(reads);
        expect(toasts.info).toHaveBeenCalledWith('This result changed. Look at the fields again, then try again.');
      });

      it('a second tap while the outdated page is read again does nothing: the button is busy, one toast', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        const el = await open();
        harness.routeDebugElement!.injector.get(ReviewStore).outdated.set(true);
        api.view.mockReturnValue(new Subject<AssessmentView>()); // the read again does not answer yet
        const button = () => el.querySelector<HTMLButtonElement>('[data-testid="review-approve-all"]')!;
        button().click();
        await settle();
        expect(button().disabled).toBe(true);
        button().click();
        await settle();
        const changed = toasts.info.mock.calls.filter(([m]) => m === 'This result changed. Look at the fields again, then try again.');
        expect(changed).toHaveLength(1);
      });

      it('order: the reason, then validated_above_ai, then the validation (round 1 asks no end confirmation, FR-3)', async () => {
        api.view.mockReturnValue(of(irlView(true)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        await approveIrl(el);
        expect(document.body.textContent).toContain('Why does the reported level hold?');
        expect(reasonEvents()).toEqual([]);

        writeReason('A second pilot is in the annex');
        anywhere('Save and validate')!.click();
        await settle();
        expect(reasonEvents()).toEqual([
          [29, 9890, 's-irl', { action: 'validated_above_ai', aiLevel: 3, validatedLevel: 6, reason: 'A second pilot is in the annex' }],
        ]);
        expect(reasonBox()).toBeNull();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: [IRL] });
        const eventAt = ai.sendEvent.mock.invocationCallOrder[ai.sendEvent.mock.calls.findIndex(([, , , e]) => e.action === 'validated_above_ai')];
        expect(eventAt).toBeLessThan(api.setValidations.mock.invocationCallOrder[0]);
      });

      // Assessor feedback 14-Dec-2026 (Edwin, decision Mariagiulia): the reason is optional and never blocks the validation.
      it('while the reason is posted the dialog and the card are busy; a failed POST still validates and says the note was lost', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const slow = new Subject<void>();
        ai.sendEvent.mockImplementation((_t, _c, _id, e) => (e.action === 'validated_above_ai' ? slow : of(undefined)));
        const el = await open();
        await approveIrl(el);
        writeReason('Field visit report');
        anywhere('Save and validate')!.click();
        harness.detectChanges();
        expect(anywhere('Save and validate')!.getAttribute('aria-busy')).toBe('true');
        expect(anywhere('Validate without a reason')!.disabled).toBe(true);
        expect(byName(el, 'Approve Readiness level')!.getAttribute('aria-busy')).toBe('true');

        slow.error(new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'reported_level_mismatch' }));
        await settle();
        expect(reasonEvents()).toHaveLength(1);
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: [IRL] });
        expect(reasonBox()).toBeNull();
        expect(document.body.textContent).not.toContain('nothing was validated');
        expect(toasts.info).toHaveBeenCalledWith('Approved. Your note about the AI could not be saved.');
      });

      it('an empty reason validates without posting validated_above_ai (the server refuses an empty reason)', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        await approveIrl(el);
        anywhere('Save and validate')!.click();
        await settle();
        expect(reasonEvents()).toEqual([]);
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: [IRL] });
        expect(reasonBox()).toBeNull();
        expect(toasts.info).not.toHaveBeenCalled();
      });

      it('"Validate without a reason" validates and posts nothing, even with text typed', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        await approveIrl(el);
        writeReason('Half a thought');
        anywhere('Validate without a reason')!.click();
        await settle();
        expect(reasonEvents()).toEqual([]);
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: [IRL] });
        expect(reasonBox()).toBeNull();
      });

      it('double tap: two clicks on Save and validate post once and validate once', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const slow = new Subject<void>();
        ai.sendEvent.mockImplementation((_t, _c, _id, e) => (e.action === 'validated_above_ai' ? slow : of(undefined)));
        const el = await open();
        await approveIrl(el);
        writeReason('Field visit report');
        const save = anywhere('Save and validate')!;
        save.click();
        save.click();
        harness.detectChanges();
        anywhere('Save and validate')?.click();
        slow.next();
        slow.complete();
        await settle();
        expect(reasonEvents()).toHaveLength(1);
        expect(api.setValidations).toHaveBeenCalledTimes(1);
      });

      it('double tap: two clicks on Validate without a reason validate once', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        await approveIrl(el);
        const skip = anywhere('Validate without a reason')!;
        skip.click();
        skip.click();
        await settle();
        expect(reasonEvents()).toEqual([]);
        expect(api.setValidations).toHaveBeenCalledTimes(1);
      });

      it('no reason when the reported level is less than 2 above the AI, or there is no AI level', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(5)]));
        const el = await open();
        await approveIrl(el);
        expect(reasonBox()).toBeNull();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: [IRL] });
        expect(reasonEvents()).toEqual([]);
      });

      it('F-068: once the reason is saved and the field validated, the next pending field takes the focus', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const write = new Subject<ValidationSummary>();
        api.setValidations.mockReturnValueOnce(write);
        const el = await open();
        await approveIrl(el);
        writeReason('A second pilot is in the annex');
        anywhere('Save and validate')!.click();
        await settle();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: [IRL] });
        // Not before the write is saved.
        expect(document.activeElement?.id).not.toBe('review-field-general.description');
        write.next(summary({ validations: [{ fieldKey: 'general.title', validated: true }, { fieldKey: IRL, validated: true }] }));
        write.complete();
        await settle();
        expect(document.activeElement?.id).toBe('review-field-general.description');
        expect(el.querySelector('[data-flash="true"]')?.id).toBe('review-field-general.description');
      });

      it('F-068: the reason asked for another field while an Approve was on its way: no jump behind the dialog', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const write = new Subject<ValidationSummary>();
        api.setValidations.mockReturnValueOnce(write);
        const el = await open();
        byName(el, 'Approve Description of Result')!.click();
        await settle();
        await approveIrl(el);
        writeReason('Half a reason');
        reasonBox()!.focus();
        write.next(summary({ validations: [{ fieldKey: 'general.title', validated: true }, { fieldKey: 'general.description', validated: true }] }));
        write.complete();
        await settle();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.description'] });
        // The dialog keeps the focus and what was typed; the readiness card behind it does not take it nor light up.
        expect(document.activeElement?.id).toBe('ai-reason');
        expect(reasonBox()!.value).toBe('Half a reason');
        expect(el.querySelector('[data-flash="true"]')).toBeNull();
      });

      it('F-068: Cancel on the reason stays where it was (nothing validated, no jump)', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        await approveIrl(el);
        writeReason('Half a thought');
        anywhere('Cancel')!.click();
        await settle();
        expect(api.setValidations).not.toHaveBeenCalled();
        expect(document.activeElement?.id).not.toBe('review-field-general.description');
        expect(el.querySelector('[data-flash="true"]')).toBeNull();
      });

      it('Cancel validates nothing and posts nothing', async () => {
        api.view.mockReturnValue(of(irlView(false)));
        ai.list.mockReturnValue(of([irl(3)]));
        const el = await open();
        await approveIrl(el);
        writeReason('Half a thought');
        anywhere('Cancel')!.click();
        await settle();
        expect(api.setValidations).not.toHaveBeenCalled();
        expect(reasonEvents()).toEqual([]);
      });
    });

    describe('finish (FR-15)', () => {
      const toConfirm = async (el: HTMLElement) => {
        byName(el, 'Finish assessment')!.click();
        await settle();
        byName(el, 'Finish anyway')?.click(); // only while the fixture still has open fields
        await settle();
      };
      /** The Admin finishing after step 1 closed (FR-10): the finish ends the result, so the confirm announces it. */
      const afterClose = () => stepOne('closed');

      /**
       * toc.entries (core, grey) carries a comment that still stands: the server takes the finish (Returned to program). Round 1
       * names every shown Assessed field not reviewed (changes/round-one-finish-all-fields), so the fixture's grey non-core
       * fields (Countries, Regions) are approved here: these rows are about the core field.
       */
      const tocCommented = (): AssessmentView => {
        const base = viewFixture();
        const reviewed = (f: AssessmentField): AssessmentField => (f.key === 'toc.entries' ? { ...f, comments: [comment({ id: 9 })] } : f.mode === 'assessed' && !f.core ? { ...f, validated: true } : f);
        return { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map(reviewed) })) };
      };

      it('P2-4138: a grey core field with no comment: the confirm step names it, announces no outcome and offers no finish', async () => {
        afterClose(); // round 1 reaches the confirm with open fields only for the Admin after the step-1 close (T-5a)
        const el = await open(); // the fixture: toc.entries is core, grey and uncommented
        await toConfirm(el);
        const dialog = text(el.querySelector('[role="alertdialog"]')!);
        expect(dialog).not.toContain('Returned to program');
        expect(dialog).not.toContain('The result becomes');
        // RFA-R-2: the footer names every shown Assessed field not reviewed (the fixture's Countries and Regions are grey too), and says "field", not "core field".
        expect(text(el.querySelector('qa-review-footer [role="alert"]')!)).toBe('Approve or comment this core field first: ToC contributions.');
        const confirm = byName(el.querySelector('qa-review-footer')!, 'Finish assessment')!;
        expect(confirm.disabled).toBe(true);
        confirm.click();
        await settle();
        expect(api.finish).not.toHaveBeenCalled();
      });

      it('P2-4138: the named core field is a link that opens its section and puts the focus on its card', async () => {
        afterClose(); // round 1 reaches the confirm with open fields only for the Admin after the step-1 close (T-5a)
        const el = await open();
        await toConfirm(el);
        byName(el.querySelector('qa-review-footer')!, 'Go to ToC contributions')!.click();
        await settle();
        expect(document.activeElement?.id).toBe('review-field-toc.entries');
      });

      it('F-033: with a section the page leaves out (only empty optional fields), the named core field still opens its own section', async () => {
        afterClose(); // round 1 reaches the confirm with open fields only for the Admin after the step-1 close (T-5a)
        const v = viewFixture();
        const empty = { key: 'optional_only', label: 'Optional only', fields: [field({ key: 'opt.null', label: 'Opt null', mode: 'view', required: false, value: null })] };
        api.view.mockReturnValue(of({ ...v, sections: [empty, ...v.sections] }));
        const el = await open();
        expect(text(el)).not.toContain('Optional only');
        await toConfirm(el);
        byName(el.querySelector('qa-review-footer')!, 'Go to ToC contributions')!.click();
        await settle();
        expect(document.activeElement?.id).toBe('review-field-toc.entries');
      });

      // RFA-R-2 (amended 2026-12-19): round 1 with step 1 open or unknown has no "Finish anyway", so the WARN step names every
      // shown Assessed field not reviewed and links each to its card (the twins of the three after-close rows above).
      it('RFA-R-2, P2-4138: round 1, step open: the warn step names every open field, offers no "Finish anyway", and opens no confirm', async () => {
        stepOne('in_progress');
        const el = await open(); // the fixture: ToC contributions, Countries and Regions are grey and uncommented
        await toConfirm(el);
        const bar = el.querySelector('qa-review-footer')!;
        expect(text(bar.querySelector('[role="alert"]')!)).toBe('Approve or comment on these fields first: ToC contributions, Countries, Regions.');
        expect(text(bar)).toContain('Approve or comment on them to finish.');
        expect(byName(bar, 'Finish anyway')).toBeUndefined();
        expect(byName(bar, 'Review them')).toBeDefined();
        expect(el.querySelector('[role="alertdialog"]')).toBeNull();
        expect(api.finish).not.toHaveBeenCalled();
      });

      it('RFA-R-2, P2-4138: round 1, step unknown: the same warn step names the fields', async () => {
        const el = await open();
        await toConfirm(el);
        expect(text(el.querySelector('qa-review-footer [role="alert"]')!)).toBe('Approve or comment on these fields first: ToC contributions, Countries, Regions.');
      });

      it('RFA-R-2, P2-4138: in the warn step a named field is a link that opens its section and puts the focus on its card', async () => {
        stepOne('in_progress');
        const el = await open();
        await toConfirm(el);
        byName(el.querySelector('qa-review-footer')!, 'Go to ToC contributions')!.click();
        await settle();
        expect(document.activeElement?.id).toBe('review-field-toc.entries');
      });

      it('RFA-R-2, F-033: in the warn step, with a section the page leaves out, the named field still opens its own section', async () => {
        stepOne('in_progress');
        const v = viewFixture();
        const empty = { key: 'optional_only', label: 'Optional only', fields: [field({ key: 'opt.null', label: 'Opt null', mode: 'view', required: false, value: null })] };
        api.view.mockReturnValue(of({ ...v, sections: [empty, ...v.sections] }));
        const el = await open();
        expect(text(el)).not.toContain('Optional only');
        await toConfirm(el);
        byName(el.querySelector('qa-review-footer')!, 'Go to ToC contributions')!.click();
        await settle();
        expect(document.activeElement?.id).toBe('review-field-toc.entries');
      });

      it('P2-4138, F-034: a grey core field with a comment: the footer announces Assessed', async () => {
        afterClose();
        api.view.mockImplementation(() => of(tocCommented()));
        const el = await open();
        await toConfirm(el);
        expect(text(el.querySelector('[role="alertdialog"]')!)).toContain('The result becomes Assessed. This cannot be undone.');
        expect(el.querySelector('qa-review-footer [role="alert"]')).toBeNull();
      });

      it('P2-4138: every core green and no comment: the footer announces Quality Assessed', async () => {
        afterClose();
        const base = uncommented(viewFixture());
        const clean = { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.core ? { ...f, validated: true } : f)) })) };
        api.view.mockImplementation(() => of(clean));
        const el = await open();
        await toConfirm(el);
        expect(text(el.querySelector('[role="alertdialog"]')!)).toContain('The result becomes Quality Assessed. This cannot be undone.');
      });

      it('after the step-1 close the Admin\'s finish says what it does now and that it cannot be undone, then finishes with one request', async () => {
        afterClose();
        api.view.mockReturnValue(of(tocCommented()));
        const el = await open();
        await toConfirm(el);
        expect(text(el.querySelector('[role="alertdialog"]')!)).toContain('The result becomes Assessed. This cannot be undone.');
        api.view.mockReturnValueOnce(of(finishedView()));
        byName(el, 'Finish assessment')!.click();
        await settle();
        expect(api.finish).toHaveBeenCalledTimes(1);
        expect(api.finish).toHaveBeenCalledWith(29, 9890);
        expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toContain('Finished by jdoe');
        expect(byName(el, 'Finish assessment')).toBeUndefined();
        expect(toasts.success).toHaveBeenCalledWith('Assessment finished: returned to the program.');
      });

      it('step 1, every core green and a comment on another field: the footer announces Assessed (OQ-2, F-034)', async () => {
        afterClose();
        const base = viewFixture(); // step 1, one open comment on general.description (not core)
        const coreGreen = { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.core ? { ...f, validated: true } : f)) })) };
        api.view.mockImplementation(() => of(coreGreen));
        const el = await open();
        await toConfirm(el);
        expect(text(el.querySelector('[role="alertdialog"]')!)).toContain('The result becomes Assessed. This cannot be undone.');
      });

      it('409 ASSESSMENT_CORE_UNCOMMENTED: names the core fields still open, by their label, and stays on the page', async () => {
        // The page saw a comment on toc.entries; the server no longer does (withdrawn from another tab).
        api.view.mockReturnValue(of(tocCommented()));
        api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_CORE_UNCOMMENTED', 'Core fields are still open.', ['toc.entries']));
        const el = await open();
        await toConfirm(el);
        byName(el, 'Finish assessment')!.click();
        await settle();
        expect(text(el.querySelector('qa-review-footer [role="alert"]')!)).toBe('Approve or comment this core field first: ToC contributions.');
        expect(api.view).toHaveBeenCalledTimes(1);
        expect(byName(el, 'Keep working')).toBeDefined();
      });

      it('409 ASSESSMENT_FINISHED on finish: the page shows who finished it', async () => {
        api.view.mockReturnValue(of(tocCommented()));
        api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FINISHED', 'This assessment is already finished.'));
        const el = await open();
        await toConfirm(el);
        api.view.mockReturnValueOnce(of(finishedView()));
        byName(el, 'Finish assessment')!.click();
        await settle();
        expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toContain('Finished by jdoe');
        expect(el.querySelector('[role="alertdialog"]')).toBeNull();
      });
    });
  });

  describe("the program's responses and the clarification answer (P2-3911)", () => {
    /** The assessment ended as returned and the program asked about the caller's comment (its step is open). */
    const asked = (): AssessmentView => {
      const v = finishedView();
      return {
        ...v,
        header: { ...v.header, status: 'clarification_requested' },
        sections: v.sections.map((sec) => ({
          ...sec,
          fields: sec.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ state: 'clarification_requested' })] } : f)),
        })),
      };
    };
    const thread = () => document.querySelector('ol[aria-label="Comments"]')!;
    const openAsked = async () => {
      api.view.mockReturnValue(of(asked()));
      api.programResponses.mockReturnValue(of([clarificationThread()]));
      const el = await open();
      await settle();
      // The card of a field that owes an answer offers it by name (same click as "View comments").
      byName(el, 'Answer clarification1 for Description of Result')!.click();
      await settle();
      return el;
    };

    it('shows what the program asked under the comment, with who asked, and the form for the answer', async () => {
      await openAsked();
      const rows = [...thread().querySelectorAll('li')].map(text);
      expect(rows).toHaveLength(2);
      expect(rows[1]).toContain('Pepa Program · Program');
      expect(rows[1]).toContain('Requested clarification');
      expect(rows[1]).toContain('pepa@program.org');
      expect(rows[1]).toContain('Which evidence link do you mean?');
      expect(document.querySelector('label[for="review-comment-draft"]')?.textContent).toContain('Your answer to the program');
      expect(anywhere('Send answer')).toBeDefined();
      // The comment tools of step 1 are not offered here.
      expect(anywhere('Add comment')).toBeUndefined();
      expect(text(document.body)).not.toContain('Quick comment');
    });

    it('sends the answer, shows it under the request and takes the form away', async () => {
      await openAsked();
      const answered = clarificationThread({
        state: 'open',
        clarifications: [{ requestId: 70, question: 'Which evidence link do you mean?', requestedAt: '2026-11-18T14:00:00.000Z', answer: { body: 'The one in the evidence section.', answeredAt: '2026-11-19T10:00:00.000Z' } }],
      });
      api.answerClarification.mockReturnValueOnce(of(answered));
      api.programResponses.mockReturnValue(of([answered]));
      api.view.mockReturnValue(of({ ...asked(), header: { ...asked().header, status: 'returned_to_program' }, sections: finishedView().sections }));
      type('The one in the evidence section.');
      anywhere('Send answer')!.click();
      await settle();

      expect(api.answerClarification).toHaveBeenCalledWith(1, 'The one in the evidence section.');
      const rows = [...thread().querySelectorAll('li')].map(text);
      expect(rows).toHaveLength(3);
      expect(rows[2]).toContain('mchen · Answer');
      expect(rows[2]).toContain('The one in the evidence section.');
      expect(anywhere('Send answer')).toBeUndefined();
      expect(anywhere('Close')).toBeDefined();
    });

    it('an empty answer is not sent, and a refused text says why under the box', async () => {
      await openAsked();
      anywhere('Send answer')!.click();
      await settle();
      expect(api.answerClarification).not.toHaveBeenCalled();
      expect(document.querySelector('#review-comment-error')?.textContent).toContain('Write your answer before sending it.');

      api.answerClarification.mockReturnValueOnce(refusal(400, 'VALIDATION_FAILED', 'Keep it within 2,000 characters.'));
      type('An answer');
      anywhere('Send answer')!.click();
      await settle();
      expect(document.querySelector('#review-comment-server-error')?.textContent).toContain('Keep it within 2,000 characters.');
      expect(draftBox().value).toBe('An answer');
    });

    it('says which request the answer goes to, and after "step closed" takes the form away with what was typed', async () => {
      await openAsked();
      expect(document.querySelector('#review-clarify-question')?.textContent).toContain('Which evidence link do you mean?');

      api.answerClarification.mockReturnValueOnce(refusal(409, 'ASSESSMENT_STEP_CLOSED', 'The step is closed.'));
      type('Too late');
      anywhere('Send answer')!.click();
      await settle();
      expect(toasts.error).toHaveBeenCalledWith('The step is closed.');
      expect(document.querySelector('#review-comment-draft')).toBeNull();
      expect(anywhere('Close')).toBeDefined();
      expect([...thread().querySelectorAll('li')]).toHaveLength(2);
    });

    it('another assessor reads the same thread with no form', async () => {
      api.view.mockReturnValue(of({ ...asked(), sections: asked().sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => ({ ...f, comments: f.comments.map((c) => ({ ...c, author: { id: 7, nickname: 'other' } })) })) })) }));
      api.programResponses.mockReturnValue(of([clarificationThread()]));
      const el = await open();
      await settle();
      byName(el, 'View comments1 for Description of Result')!.click();
      await settle();
      expect([...thread().querySelectorAll('li')]).toHaveLength(2);
      expect(document.querySelector('#review-comment-draft')).toBeNull();
      expect(anywhere('Close')).toBeDefined();
    });

    describe('the page tells the author an answer is owed and takes them there', () => {
      const cue = (el: Element) => el.querySelector('[data-testid="review-clarification-pending"]');
      const readOnly = (el: Element) => el.querySelector('[data-testid="review-read-only"]');
      const note = (el: Element) => text(el.querySelector('qa-review-aside')!);
      const EXCEPTION = 'This assessment is read only for you, except for the clarification the program asked on your comment.';
      /** `asked()` plus the caller's comment 5 on Regions (Geographic location), also awaiting an answer. */
      const askedTwice = (): AssessmentView => {
        const v = asked();
        return {
          ...v,
          sections: v.sections.map((sec) => ({
            ...sec,
            fields: sec.fields.map((f) => (f.key === 'geo.regions' ? { ...f, comments: [comment({ id: 5, fieldKey: f.key, state: 'clarification_requested' })] } : f)),
          })),
        };
      };
      const regionsThread = () => clarificationThread({ commentId: 5, fieldKey: 'geo.regions' });
      const openWith = async (view: AssessmentView, threads: readonly CommentThread[]) => {
        api.view.mockReturnValue(of(view));
        api.programResponses.mockReturnValue(of(threads));
        const el = await open();
        await settle();
        return el;
      };

      it('one: names the field instead of the read-only sentence, relabels its button and the note', async () => {
        const el = await openWith(asked(), [clarificationThread()]);
        expect(text(cue(el)!)).toContain(
          "The program asked for a clarification on your comment in “Description of Result”. You can answer it while the program's step is open.",
        );
        expect(cue(el)!.getAttribute('role')).toBe('status');
        expect(readOnly(el)).toBeNull();
        expect(byName(el, 'Answer clarification1 for Description of Result')).toBeDefined();
        expect(byName(el, 'View comments1 for Description of Result')).toBeUndefined();
        expect(note(el)).toContain(EXCEPTION);
      });

      it('several: counts them; the other fields keep "View comments"', async () => {
        const v = askedTwice();
        // A third field with a comment that owes nothing.
        const withOther: AssessmentView = {
          ...v,
          sections: v.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.key === 'geo.countries' ? { ...f, comments: [comment({ id: 9, fieldKey: f.key })] } : f)) })),
        };
        const el = await openWith(withOther, [clarificationThread(), regionsThread()]);
        expect(text(cue(el)!)).toContain("The program asked for a clarification on 2 of your comments. You can answer them while the program's step is open.");
        expect(readOnly(el)).toBeNull();
        const goGeo = [...el.querySelectorAll<HTMLButtonElement>('nav button')].find((b) => text(b).startsWith('Geographic location'))!;
        goGeo.click();
        await settle();
        expect(byName(el, 'Answer clarification1 for Regions')).toBeDefined();
        expect(byName(el, 'View comments1 for Countries')).toBeDefined();
      });

      it('the button opens the comments of the first owing field with the answer form', async () => {
        const el = await openWith(asked(), [clarificationThread()]);
        byName(cue(el)!, 'Answer clarification')!.click();
        await settle();
        expect(document.querySelector('label[for="review-comment-draft"]')?.textContent).toContain('Your answer to the program');
        expect(document.querySelector('#review-clarify-question')?.textContent).toContain('Which evidence link do you mean?');
        expect(anywhere('Send answer')).toBeDefined();
      });

      it('the button moves to the section of that field when it is another one', async () => {
        const v = askedTwice();
        // Only Regions owes an answer (the Description thread was answered already).
        const el = await openWith(v, [clarificationThread({ state: 'open', answerable: false }), regionsThread()]);
        expect(text(el.querySelector('#review-section-title')!)).toBe('General information');
        byName(cue(el)!, 'Answer clarification')!.click();
        await settle();
        expect(text(el.querySelector('#review-section-title')!)).toBe('Geographic location');
        expect(anywhere('Send answer')).toBeDefined();
        type('The regions are East Africa.');
        anywhere('Send answer')!.click();
        await settle();
        expect(api.answerClarification).toHaveBeenCalledWith(5, 'The regions are East Africa.');
      });

      it('once answered, the page goes back to the read-only texts by itself', async () => {
        const el = await openWith(asked(), [clarificationThread()]);
        const answered = clarificationThread({
          state: 'open',
          answerable: false,
          clarifications: [{ requestId: 70, question: 'Which evidence link do you mean?', requestedAt: '2026-11-18T14:00:00.000Z', answer: { body: 'That one.', answeredAt: '2026-11-19T10:00:00.000Z' } }],
        });
        api.answerClarification.mockReturnValueOnce(of(answered));
        // What a read answers from now on (the store may read the threads again).
        api.programResponses.mockReturnValue(of([answered]));
        byName(cue(el)!, 'Answer clarification')!.click();
        await settle();
        type('That one.');
        anywhere('Send answer')!.click();
        await settle();
        expect(cue(el)).toBeNull();
        expect(text(readOnly(el)!)).toContain('Finished by jdoe');
        expect(byName(el, 'View comments1 for Description of Result')).toBeDefined();
        expect(note(el)).not.toContain(EXCEPTION);
        expect(note(el)).toContain('This assessment is read only for you. You can read every field and its comments.');
      });

      it('after the server said the step closed, the cue goes away', async () => {
        const el = await openWith(asked(), [clarificationThread()]);
        api.answerClarification.mockReturnValueOnce(refusal(409, 'ASSESSMENT_STEP_CLOSED', 'The step is closed.'));
        byName(cue(el)!, 'Answer clarification')!.click();
        await settle();
        type('Too late');
        anywhere('Send answer')!.click();
        await settle();
        expect(cue(el)).toBeNull();
        expect(readOnly(el)).not.toBeNull();
        expect(byName(el, 'View comments1 for Description of Result')).toBeDefined();
        expect(note(el)).not.toContain(EXCEPTION);
      });
    });

    it("says so in the thread when the program's responses could not be read", async () => {
      api.view.mockReturnValue(of(asked()));
      api.programResponses.mockReturnValue(refusal(503, 'SERVICE_UNAVAILABLE', 'Try again in a moment.'));
      const el = await open();
      await settle();
      byName(el, 'View comments1 for Description of Result')!.click();
      await settle();
      expect(document.querySelector('#review-thread-error')?.textContent).toContain("The program's responses could not be loaded.");
    });
  });

  describe('round 2: the Lead decides in the card (P2-3912 tramo 3)', () => {
    const thread = (el: Element) => card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]') as HTMLDetailsElement | null;
    const inThread = (el: Element, name: string) => {
      const t = thread(el);
      return t ? buttons(t).find((b) => (b.getAttribute('aria-label') ?? text(b)) === name) : undefined;
    };
    const decisionBox = () => document.querySelector<HTMLTextAreaElement>('#lead-decision-41');
    const write = (value: string) => {
      const box = decisionBox()!;
      box.value = value;
      box.dispatchEvent(new Event('input'));
      harness.detectChanges();
    };

    beforeEach(() => api.view.mockReturnValue(of(roundTwoViewFixture())));

    it('the round-1 thread sits in the core field card, open, with the comment, the program answer and the choices', async () => {
      const el = await open();
      const t = thread(el)!;
      expect(t).not.toBeNull();
      expect(t.open).toBe(true);
      expect(text(t)).toContain('The description does not match the evidence.');
      expect(text(t)).toContain('Pepa Program · Program');
      expect(text(t)).toContain('Disagreed');
      expect(text(t)).toContain('Old description');
      expect(inThread(el, 'Agree with the program')).toBeDefined();
      expect(inThread(el, 'Escalate to TPB')).toBeDefined();
      // Not on the carried-green title, nor on the context field.
      expect(card(el, 'Title of Result').querySelector('[data-testid="lead-thread"]')).toBeNull();
    });

    it('F-068: typing a decision while an Approve was on its way: the jump does not take the focus from the box', async () => {
      api.view.mockReturnValue(of(withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false }))));
      const slow = new Subject<ValidationSummary>();
      api.setValidations.mockReturnValueOnce(slow);
      const el = await open();
      byName(el, 'Approve Title of Result')!.click();
      await settle();
      inThread(el, 'Escalate to TPB')!.click();
      harness.detectChanges();
      write('TPB should');
      decisionBox()!.focus();
      slow.next(summary({ validations: [{ fieldKey: 'general.title', validated: true }] }));
      slow.complete();
      await settle();
      expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.title'] });
      expect(document.activeElement?.id).toBe('lead-decision-41');
      expect(decisionBox()!.value).toBe('TPB should');
      expect(el.querySelector('[data-flash="true"]')).toBeNull();
    });

    it('a decision needs a comment: an empty Save sends nothing and says why next to the control', async () => {
      const el = await open();
      inThread(el, 'Escalate to TPB')!.click();
      harness.detectChanges();
      expect(text(thread(el)!)).toContain('Why escalate to TPB?');
      inThread(el, 'Save decision')!.click();
      await settle();
      expect(api.decide).not.toHaveBeenCalled();
      expect(text(thread(el)!.querySelector('[role="alert"]')!)).toBe('Write a comment before saving the decision.');
    });

    it('Save sends the decision; while on its way it spins and a second tap does nothing; then the view is read again', async () => {
      const slow = new Subject<DecisionResult>();
      api.decide.mockReturnValueOnce(slow);
      const el = await open();
      inThread(el, 'Escalate to TPB')!.click();
      harness.detectChanges();
      write('TPB should check the evidence.');
      const save = inThread(el, 'Save decision')!;
      save.click();
      harness.detectChanges();
      expect(save.getAttribute('aria-busy')).toBe('true');
      save.click();
      api.view.mockReturnValueOnce(
        of(withThread({ decision: { decision: 'escalate', body: 'TPB should check the evidence.', decidedAt: '2026-11-25T11:00:00.000Z' } })),
      );
      slow.next(decisionResultFixture({ decision: { decision: 'escalate', body: 'TPB should check the evidence.', decidedAt: '2026-11-25T11:00:00.000Z' }, validations: [] }));
      slow.complete();
      await settle();
      await settle();
      expect(api.decide).toHaveBeenCalledTimes(1);
      expect(api.decide).toHaveBeenCalledWith(29, 9890, 41, 'escalate', 'TPB should check the evidence.');
      expect(api.view).toHaveBeenCalledTimes(2);
      expect(text(thread(el)!.querySelector('[data-testid="lead-decision"]')!)).toContain('Escalated to TPB');
      expect(decisionBox()).toBeNull();
    });

    it('a decided comment shows Change and Clear; Clear sends the DELETE', async () => {
      api.view.mockReturnValue(of(withThread({ decision: { decision: 'agree_program', body: 'Fine.', decidedAt: '2026-11-25T11:00:00.000Z' } })));
      const el = await open();
      expect(inThread(el, 'Agree with the program')).toBeUndefined();
      inThread(el, 'Change')!.click();
      harness.detectChanges();
      expect(inThread(el, 'Escalate to TPB')).toBeDefined();
      inThread(el, 'Cancel')!.click();
      harness.detectChanges();
      inThread(el, 'Clear')!.click();
      await settle();
      expect(api.clearDecision).toHaveBeenCalledWith(29, 9890, 41);
    });

    it('Change to the same decision keeps the text the Lead wrote', async () => {
      api.view.mockReturnValue(of(withThread({ decision: { decision: 'agree_program', body: 'Fine.', decidedAt: '2026-11-25T11:00:00.000Z' } })));
      const el = await open();
      inThread(el, 'Change')!.click();
      harness.detectChanges();
      inThread(el, 'Agree with the program')!.click();
      harness.detectChanges();
      await harness.fixture.whenStable();
      expect(decisionBox()!.value).toBe('Fine.');
    });

    it('a refusal shows the message for its code next to the control, not in a toast', async () => {
      api.decide.mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'ASSESSMENT_FIELD_ESCALATED', message: 'raw server text' })));
      const el = await open();
      inThread(el, 'Agree with the program')!.click();
      harness.detectChanges();
      write('The program is right.');
      inThread(el, 'Agree and finish')!.click();
      await settle();
      expect(text(thread(el)!.querySelector('[role="alert"]')!)).toContain('Another comment on this field is escalated to TPB');
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('an agree that would finish the review says so and its button reads "Agree and finish"', async () => {
      const el = await open();
      inThread(el, 'Agree with the program')!.click();
      harness.detectChanges();
      expect(inThread(el, 'Agree and finish')).toBeDefined();
      expect(text(thread(el)!)).toContain('the review finishes as Quality Assessed');
    });

    it('the decision that ends the review leaves the page read only (no more controls)', async () => {
      api.decide.mockReturnValueOnce(
        of(decisionResultFixture({ status: 'quality_assessed', assessedBy: [{ id: 14, nickname: 'lea' }], finishedAt: '2026-11-25T12:00:00.000Z' })),
      );
      const el = await open();
      api.view.mockReturnValue(of(withThread({ decidable: false, choices: [], decision: { decision: 'agree_program', body: 'Right.', decidedAt: '2026-11-25T11:00:00.000Z' } }, [], endedRoundTwo('quality_assessed'))));
      inThread(el, 'Agree with the program')!.click();
      harness.detectChanges();
      write('Right.');
      inThread(el, 'Agree and finish')!.click();
      await settle();
      expect(toasts.success).toHaveBeenCalledWith('Assessment finished: Quality Assessed.');
      expect(inThread(el, 'Change')).toBeUndefined();
      expect(inThread(el, 'Clear')).toBeUndefined();
      expect(text(el.querySelector('[data-testid="review-read-only"]')!)).toContain('Finished by lea');
    });

    describe('item 1: an accepted comment the Lead may escalate (lead-review-mg-feedback)', () => {
      const accepted = threadItem({
        commentId: 42,
        body: 'Add the partner list.',
        state: 'accepted',
        response: { id: 71, kind: 'accept', body: null, respondedBy: { name: 'Pepa Program' }, respondedAt: '2026-11-18T14:00:00.000Z' },
        decidable: true,
        choices: ['escalate'],
        decisionRequired: false,
      });
      const itemOf = (el: Element, id: number) => thread(el)!.querySelector(`[data-comment-id="${id}"]`)!;

      it('offers exactly one button, "Escalate to TPB", and it is not counted in "to decide"', async () => {
        api.view.mockReturnValue(of(withThread({ decisionRequired: true }, [accepted])));
        const el = await open();
        expect(buttons(itemOf(el, 42)).map(text)).toEqual(['Escalate to TPB']);
        expect(text(thread(el)!.querySelector('summary')!)).toContain('1 to decide');
      });

      it('escalating it still needs a comment', async () => {
        api.view.mockReturnValue(of(withThread({ ...accepted, commentId: 41 })));
        const el = await open();
        inThread(el, 'Escalate to TPB')!.click();
        harness.detectChanges();
        inThread(el, 'Save decision')!.click();
        await settle();
        expect(api.decide).not.toHaveBeenCalled();
        expect(text(thread(el)!.querySelector('[role="alert"]')!)).toBe('Write a comment before saving the decision.');
      });

      it('left undecided, it does not hold the field: Approve goes to the end confirmation like any free field', async () => {
        api.view.mockReturnValue(of(withThread({ ...accepted, commentId: 41 })));
        const el = await open();
        expect(text(thread(el)!.querySelector('summary')!)).not.toContain('to decide');
        byName(el, 'Approve Description of Result')!.click();
        await settle();
        expect(document.body.textContent).toContain('Finish as Quality Assessed?');
      });
    });

    describe("item 2: whether the program changed the field, and its answer's colour (lead-review-mg-feedback)", () => {
      const accept = { id: 71, kind: 'accept' as const, body: null, respondedBy: { name: 'Pepa Program' }, respondedAt: '2026-11-18T14:00:00.000Z' };
      const answerLabel = (el: Element) => thread(el)!.querySelector('[data-testid="program-answer"]')!;

      it('accepted and the field not updated: the item says "Not changed since round 1"', async () => {
        api.view.mockReturnValue(of(withThread({ state: 'accepted', response: accept, valueCopy: { value: 'New description' } }, [], withField('general.description', (f) => ({ ...f, updated: false })))));
        const el = await open();
        expect(text(thread(el)!)).toContain('Not changed since round 1');
      });

      it('accepted and the field updated: no such note', async () => {
        api.view.mockReturnValue(of(withThread({ state: 'accepted', response: accept })));
        const el = await open();
        expect(text(thread(el)!)).not.toContain('Not changed since round 1');
      });

      it('Accepted reads green', async () => {
        api.view.mockReturnValue(of(withThread({ state: 'accepted', response: accept })));
        const el = await open();
        expect(text(answerLabel(el))).toBe('Accepted');
        expect(answerLabel(el).className).toContain('text-(--st-approved-fg)');
      });

      it('Disagreed reads red', async () => {
        const el = await open();
        expect(text(answerLabel(el))).toBe('Disagreed');
        expect(answerLabel(el).className).toContain('text-(--danger)');
        expect(answerLabel(el).className).not.toContain('text-(--st-editing-fg)');
      });
    });

    describe('item 5: the comment is optional on Agree, required on Escalate (lead-review-mg-feedback)', () => {
      it('Agree: the box says "(optional)", is not required, and an empty Save sends the agree without a body', async () => {
        const el = await open();
        inThread(el, 'Agree with the program')!.click();
        harness.detectChanges();
        expect(decisionBox()!.placeholder).toBe('Add a comment (optional)');
        expect(decisionBox()!.getAttribute('aria-required')).toBeNull();
        inThread(el, 'Agree and finish')!.click();
        await settle();
        expect(api.decide).toHaveBeenCalledWith(29, 9890, 41, 'agree_program', null);
        expect(thread(el)!.querySelector('[role="alert"]')).toBeNull();
      });

      it('Escalate: the box says "(required)", is marked required, and an empty Save sends nothing and announces why', async () => {
        const el = await open();
        inThread(el, 'Escalate to TPB')!.click();
        harness.detectChanges();
        expect(decisionBox()!.placeholder).toBe('Write a comment (required)');
        expect(decisionBox()!.getAttribute('aria-required')).toBe('true');
        inThread(el, 'Save decision')!.click();
        await settle();
        expect(api.decide).not.toHaveBeenCalled();
        const alert = thread(el)!.querySelector('[role="alert"]')!;
        expect(text(alert)).toBe('Write a comment before saving the decision.');
        expect(decisionBox()!.getAttribute('aria-describedby')).toBe(alert.id);
        expect(decisionBox()!.getAttribute('aria-invalid')).toBe('true');
      });

      it('the label (the accessible name) says whether the comment is optional or required, not only the placeholder', async () => {
        const el = await open();
        const label = () => document.querySelector<HTMLLabelElement>('label[for="lead-decision-41"]')!;
        inThread(el, 'Agree with the program')!.click();
        harness.detectChanges();
        expect(text(label())).toBe('Why do you agree with the program? (optional)');
        inThread(el, 'Cancel')!.click();
        harness.detectChanges();
        inThread(el, 'Escalate to TPB')!.click();
        harness.detectChanges();
        expect(text(label())).toBe('Why escalate to TPB? (required)');
      });

      it('an old refusal does not stick: Escalate, empty Save (error), Cancel, then Agree opens a clean box', async () => {
        const el = await open();
        inThread(el, 'Escalate to TPB')!.click();
        harness.detectChanges();
        inThread(el, 'Save decision')!.click();
        await settle();
        expect(thread(el)!.querySelector('[role="alert"]')).not.toBeNull();
        inThread(el, 'Cancel')!.click();
        harness.detectChanges();
        expect(thread(el)!.querySelector('[role="alert"]')).toBeNull();
        inThread(el, 'Agree with the program')!.click();
        harness.detectChanges();
        expect(thread(el)!.querySelector('[role="alert"]')).toBeNull();
        expect(decisionBox()!.getAttribute('aria-invalid')).toBe('false');
        expect(decisionBox()!.className).not.toContain('border-(--danger)');
      });
    });

    it('not decidable (an admin reading): the thread shows, no control', async () => {
      api.view.mockReturnValue(of(withThread({ decidable: false, choices: [] }, [], roundTwoViewFixture({ writable: false, readOnlyReason: 'admin_read_only' }))));
      const el = await open();
      expect(thread(el)).not.toBeNull();
      expect(buttons(thread(el)!).map(text)).toEqual([]);
    });

    it('Approve refused with ASSESSMENT_CORE_COMMENT_UNDECIDED: the reason under the field, no toast', async () => {
      api.setValidations.mockReturnValueOnce(
        throwError(() => new ApiError({ status: 409, code: 'ASSESSMENT_CORE_COMMENT_UNDECIDED', message: 'raw', fields: ['general.description'] })),
      );
      const el = await open();
      byName(el, 'Approve Description of Result')!.click();
      await settle();
      expect(text(card(el, 'Description of Result'))).toContain('Decide the round-1 comments on this field first');
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('the confirmation before a green write that ends the review reads the effective green (a carried green counts)', async () => {
      // Title is carried green (validated false): validating the description is the write that ends the review.
      api.view.mockReturnValue(of(withField('general.description', (f) => ({ ...f, thread: [], comments: [] }))));
      const el = await open();
      byName(el, 'Approve Description of Result')!.click();
      await settle();
      expect(document.body.textContent).toContain('Finish as Quality Assessed?');
      expect(api.setValidations).not.toHaveBeenCalled();
    });

    it('Approve on a ToC core field refused with ASSESSMENT_CORE_COMMENT_UNDECIDED: the reason shows on its card, no toast', async () => {
      const toc = viewFixture().sections.find((s) => s.key === 'theory_of_change')!;
      api.view.mockReturnValue(
        of(
          roundTwoViewFixture({
            sections: [
              ...roundTwoViewFixture().sections,
              {
                ...toc,
                fields: toc.fields.map((f) =>
                  f.key === 'toc.entries'
                    ? { ...f, actionable: true, effectiveValidated: false, carried: false, updated: false, thread: [threadItem({ commentId: 61 })] }
                    : { ...f, actionable: false, thread: [] },
                ),
              },
            ],
          }),
        ),
      );
      api.setValidations.mockReturnValueOnce(refusal(409, 'ASSESSMENT_CORE_COMMENT_UNDECIDED', 'raw', ['toc.entries']));
      const el = await open();
      byName(el, 'Next →')!.click();
      await settle();
      const tocCard = el.querySelector('[id="review-field-toc.entries"]')!;
      buttons(tocCard).find((b) => (b.getAttribute('aria-label') ?? '').startsWith('Approve'))!.click();
      await settle();
      expect(text(tocCard)).toContain('Decide the round-1 comments on this field first');
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('a ToC core field shows its round-1 thread and the decisions on its first card', async () => {
      const toc = viewFixture().sections.find((s) => s.key === 'theory_of_change')!;
      api.view.mockReturnValue(
        of(
          roundTwoViewFixture({
            sections: [
              ...roundTwoViewFixture().sections,
              {
                ...toc,
                fields: toc.fields.map((f) =>
                  f.key === 'toc.entries'
                    ? { ...f, actionable: true, effectiveValidated: false, carried: false, updated: false, thread: [threadItem({ commentId: 61, body: 'The KPI is not the right one.' })] }
                    : { ...f, actionable: false, thread: [] },
                ),
              },
            ],
          }),
        ),
      );
      const el = await open();
      byName(el, 'Next →')!.click();
      await settle();
      const tocCard = el.querySelector('[id="review-field-toc.entries"]')!;
      const t = tocCard.querySelector('[data-testid="lead-thread"]')!;
      expect(t).not.toBeNull();
      expect(text(t)).toContain('The KPI is not the right one.');
      byName(t, 'Escalate to TPB')!.click();
      harness.detectChanges();
      const box = document.querySelector<HTMLTextAreaElement>('#lead-decision-61')!;
      box.value = 'TPB should check the KPI.';
      box.dispatchEvent(new Event('input'));
      harness.detectChanges();
      byName(t, 'Save decision')!.click();
      await settle();
      expect(api.decide).toHaveBeenCalledWith(29, 9890, 61, 'escalate', 'TPB should check the KPI.');
    });

    describe('Finish for the Lead (tramo 5)', () => {
      const escalate = { decision: 'escalate' as const, body: 'TPB.', decidedAt: '2026-11-25T11:00:00.000Z' };
      const footer = (el: Element) => el.querySelector('qa-review-footer')!;

      it('Check all with an escalated core field never asks "Finish as Quality Assessed?" (it cannot end the review)', async () => {
        api.view.mockReturnValue(of(withThread({ decision: escalate }, [], withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false })))));
        const el = await open();
        approveAll(el)!.click();
        await settle();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.title'] });
      });

      it('with the grey core field escalated, the confirm step says the result becomes Pending for TPB review', async () => {
        api.view.mockReturnValue(of(withThread({ decision: escalate })));
        const el = await open();
        byName(el, 'Finish assessment')!.click();
        await settle();
        expect(text(el.querySelector('[role="alertdialog"]')!)).toContain('The result becomes Pending for TPB review. This cannot be undone.');
      });

      it('a grey core field with no escalate: the confirm step names it ("validate or escalate"), links to it and offers no finish', async () => {
        const el = await open();
        byName(el, 'Finish assessment')!.click();
        await settle();
        byName(el, 'Finish anyway')!.click();
        await settle();
        expect(text(footer(el).querySelector('[role="alert"]')!)).toBe('Approve or escalate this core field first: Description of Result.');
        expect(byName(footer(el), 'Finish assessment')!.disabled).toBe(true);
        byName(footer(el), 'Go to Description of Result')!.click();
        await settle();
        expect(document.activeElement?.id).toBe('review-field-general.description');
      });

      it('RFA-R-2: round 2: the warn step keeps "Finish anyway" and carries no reason nor link row (the list is round 1 only)', async () => {
        const el = await open();
        byName(el, 'Finish assessment')!.click();
        await settle();
        expect(text(footer(el))).toContain('still need');
        expect(byName(footer(el), 'Finish anyway')).toBeDefined();
        expect(footer(el).querySelector('[role="alert"]')).toBeNull();
        expect([...footer(el).querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') ?? '').startsWith('Go to '))).toBe(false);
      });

      it('409 ASSESSMENT_CORE_UNDECIDED from the server: the fields it names are listed and linked', async () => {
        api.view.mockReturnValue(of(withThread({ decision: escalate })));
        api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_CORE_UNDECIDED', 'raw server text', ['general.description']));
        const el = await open();
        byName(el, 'Finish assessment')!.click();
        await settle();
        byName(footer(el), 'Finish assessment')!.click();
        await settle();
        expect(text(footer(el).querySelector('[role="alert"]')!)).toBe('Approve or escalate this core field first: Description of Result.');
        expect(byName(footer(el), 'Go to Description of Result')).toBeDefined();
      });
    });

    describe('F-068: with an escalated core field, "Approve all" counts only what it sends', () => {
      const escalate = { decision: 'escalate' as const, body: 'TPB.', decidedAt: '2026-11-25T11:00:00.000Z' };
      /** The description escalated; the title grey (not carried) unless `titleGreen`. */
      const escalatedView = (titleGreen: boolean) =>
        withThread({ decision: escalate }, [], titleGreen ? undefined : withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false })));

      it('escalated + grey: the count is the grey field it sends, not every field that is not green; then nothing is promised', async () => {
        api.view.mockReturnValue(of(escalatedView(false)));
        api.setValidations.mockReturnValueOnce(of(summary({ validations: [{ fieldKey: 'general.title', validated: true }] })));
        const el = await open();
        // 2 core fields not green, but the escalated one stays out of the request.
        const all = approveAll(el)!;
        expect(text(all)).toBe('Approve all (1)');
        expect(all.disabled).toBe(false);
        all.click();
        await settle();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.title'] });
        // The grey one went green: only the escalated one is left, which Approve all never sends.
        expect(text(approveAll(el)!)).toBe('Approve all');
        expect(approveAll(el)!.getAttribute('aria-disabled')).toBe('true');
      });

      it('escalated only (the rest green): no number, quiet and aria-disabled, so it never asks for a click that sends nothing', async () => {
        api.view.mockReturnValue(of(escalatedView(true)));
        const el = await open();
        const all = approveAll(el)!;
        expect(text(all)).toBe('Approve all');
        expect(all.getAttribute('aria-disabled')).toBe('true');
        expect(all.className).not.toContain('bg-(--tint-2)');
        expect(await tooltipOf(all)).toBe('Every core field is already approved or escalated to TPB.');
        expect(byName(el, 'Uncheck all')).toBeUndefined();
        all.click();
        await settle();
        expect(api.setValidations).not.toHaveBeenCalled();
        expect(toasts.info).not.toHaveBeenCalled();
      });
    });

    describe('F-068: a core field with an undecided round-1 comment stays out of "Approve all" (the server refuses it whole)', () => {
      it('undecided + grey: the count is the grey field it sends, and the request leaves the undecided field out', async () => {
        api.view.mockReturnValue(of(withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false }))));
        api.setValidations.mockReturnValueOnce(of(summary({ validations: [{ fieldKey: 'general.title', validated: true }] })));
        const el = await open();
        const all = approveAll(el)!;
        expect(text(all)).toBe('Approve all (1)');
        expect(all.disabled).toBe(false);
        all.click();
        await settle();
        expect(document.body.textContent).not.toContain('Finish as Quality Assessed?');
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.title'] });
      });

      it('a decidable item that is not pending (already decided, escalate still offered) lets the field in: counted and sent', async () => {
        // Still decidable (escalate stays offered) but decided: not pending, so the server does not block it.
        api.view.mockReturnValue(
          of(withThread({ decidable: true, choices: ['escalate'], decision: { decision: 'agree_program', body: 'Fine.', decidedAt: '2026-11-25T11:00:00.000Z' } })),
        );
        const el = await open();
        const all = approveAll(el)!;
        expect(text(all)).toBe('Approve all (1)');
        expect(all.disabled).toBe(false);
        all.click();
        await settle();
        // Every core field would be green after it, so the end is confirmed first (and only then sent).
        expect(document.body.textContent).toContain('Finish as Quality Assessed?');
        expect(api.setValidations).not.toHaveBeenCalled();
        (harness.routeDebugElement!.componentInstance as { confirmEnd(): void }).confirmEnd();
        await settle();
        expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, all: true });
      });

      it('only undecided fields left: no number, aria-disabled (still reachable by tap and keyboard), the reason in a tooltip, nothing is sent (UX sweep 15-Dec)', async () => {
        api.view.mockReturnValue(of(roundTwoViewFixture()));
        const el = await open();
        const all = approveAll(el)!;
        expect(text(all)).toBe('Approve all');
        expect(all.disabled).toBe(false);
        expect(all.getAttribute('aria-disabled')).toBe('true');
        expect(all.getAttribute('title')).toBeNull();
        expect(await tooltipOf(all)).toBe('Decide the round-1 comments first: agree with the program or escalate them.');
        all.click();
        await settle();
        expect(api.setValidations).not.toHaveBeenCalled();
        expect(toasts.info).not.toHaveBeenCalled();
      });
    });

    describe("the Lead's own comment and the delete (tramo 4)", () => {
      /** The signed-in Lead (author of the fixture's own round-2 comment 8101). */
      const LEAD = 14;
      const ownBlock = (el: Element) => card(el, 'Description of Result').querySelector('[data-testid="lead-own"]') as HTMLElement | null;
      const inBlock = (block: Element | null, name: string) =>
        block ? buttons(block).find((b) => (b.getAttribute('aria-label') ?? text(b)) === name) : undefined;
      const unanswered = () => withThread({ state: 'open', response: undefined });

      beforeEach(() => {
        TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: LEAD, assignments: [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }] }) } });
      });

      it("the Lead's own comment sits in the card with only \"Escalate to TPB\"; Save sends the decision on that comment", async () => {
        const el = await open();
        const block = ownBlock(el)!;
        expect(block).not.toBeNull();
        expect(text(block)).toContain('The core field is still wrong.');
        expect(inBlock(block, 'Agree with the program')).toBeUndefined();
        inBlock(block, 'Escalate to TPB')!.click();
        harness.detectChanges();
        const box = document.querySelector<HTMLTextAreaElement>('#lead-decision-8101')!;
        box.value = 'Escalating my own finding.';
        box.dispatchEvent(new Event('input'));
        harness.detectChanges();
        inBlock(ownBlock(el), 'Save decision')!.click();
        await settle();
        expect(api.decide).toHaveBeenCalledWith(29, 9890, 8101, 'escalate', 'Escalating my own finding.');
      });

      it('after a reload the own escalate reads "Escalated to TPB", with Change and Clear', async () => {
        api.view.mockReturnValue(
          of(
            withField('general.description', (f) => ({
              ...f,
              comments: f.comments.map((c) => ({ ...c, decision: { decision: 'escalate' as const, body: 'Mine.', decidedAt: '2026-11-25T11:00:00.000Z' } })),
            })),
          ),
        );
        const el = await open();
        expect(text(ownBlock(el)!.querySelector('[data-testid="lead-decision"]')!)).toContain('Escalated to TPB');
        expect(inBlock(ownBlock(el), 'Clear')).toBeDefined();
      });

      it('Delete on a round-1 comment the program never answered asks first; Cancel sends nothing', async () => {
        api.view.mockReturnValue(of(unanswered()));
        const el = await open();
        const t = card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')!;
        expect(byName(t, 'Delete the comment by mchen')).toBeDefined();
        byName(t, 'Delete the comment by mchen')!.click();
        harness.detectChanges();
        expect(text(t)).toContain('Delete this comment by mchen?');
        byName(t, 'Cancel')!.click();
        harness.detectChanges();
        expect(api.deleteComment).not.toHaveBeenCalled();
        expect(text(t)).not.toContain('Delete this comment by mchen?');
      });

      it('Delete keeps a 24px hit area without looking bigger, and the confirmation says what happens', async () => {
        api.view.mockReturnValue(of(unanswered()));
        const el = await open();
        const t = card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')!;
        const del = byName(t, 'Delete the comment by mchen')!;
        expect(del.classList.contains('min-w-6')).toBe(true);
        expect(del.className).toMatch(/min-h-(6|8|9|10)\b/);
        del.click();
        harness.detectChanges();
        expect(text(t)).toContain('Delete this comment by mchen? It is removed from this result for everyone, together with any decision on it.');
      });

      it('confirming sends one POST (it spins, a second tap does nothing), then the view is read again', async () => {
        api.view.mockReturnValue(of(unanswered()));
        const slow = new Subject<AssessmentComment>();
        api.deleteComment.mockReturnValueOnce(slow);
        const el = await open();
        const t = () => card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')!;
        byName(t(), 'Delete the comment by mchen')!.click();
        harness.detectChanges();
        const confirm = byName(t(), 'Delete comment')!;
        confirm.click();
        harness.detectChanges();
        expect(confirm.getAttribute('aria-busy')).toBe('true');
        confirm.click();
        api.view.mockReturnValue(of(withField('general.description', (f) => ({ ...f, thread: [] }))));
        slow.next(comment({ id: 41 }));
        slow.complete();
        await settle();
        await settle();
        expect(api.deleteComment).toHaveBeenCalledTimes(1);
        expect(api.deleteComment).toHaveBeenCalledWith(41);
        expect(api.view).toHaveBeenCalledTimes(2);
        expect(card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')).toBeNull();
      });

      it('a refused delete says why next to the control, by code, not in a toast', async () => {
        api.view.mockReturnValue(of(unanswered()));
        api.deleteComment.mockReturnValueOnce(refusal(409, 'ASSESSMENT_COMMENT_NOT_DELETABLE', 'raw server text'));
        const el = await open();
        const t = () => card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')!;
        byName(t(), 'Delete the comment by mchen')!.click();
        harness.detectChanges();
        byName(t(), 'Delete comment')!.click();
        await settle();
        expect(text(t().querySelector('[role="alert"]')!)).toContain('This comment can no longer be deleted');
        expect(toasts.error).not.toHaveBeenCalled();
      });

      it('a round-2 reader without the Lead role (a TPB) sees no Delete', async () => {
        TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: 20, assignments: [{ role: 'TPB' }] }) } });
        api.view.mockReturnValue(of(unanswered()));
        const el = await open();
        const t = card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')!;
        expect(byName(t, 'Delete the comment by mchen')).toBeUndefined();
      });

      it('an answered round-1 comment offers no Delete', async () => {
        const el = await open();
        const t = card(el, 'Description of Result').querySelector('[data-testid="lead-thread"]')!;
        expect(byName(t, 'Delete the comment by mchen')).toBeUndefined();
      });

      it("in the drawer another Lead's comment offers Delete with its confirmation; one's own offers Withdraw", async () => {
        api.view.mockReturnValue(
          of(
            withField('general.description', (f) => ({
              ...f,
              comments: [...f.comments, comment({ id: 8200, fieldKey: 'general.description', author: { id: 15, nickname: 'leo' }, body: 'Another Lead.', stepPosition: 3, round: 2 })],
            })),
          ),
        );
        const el = await open();
        buttons(card(el, 'Description of Result')).find((b) => text(b).startsWith('View comments'))!.click();
        await settle();
        expect(anywhere('Delete the comment by leo')).toBeDefined();
        expect(anywhere('Delete the comment by lea')).toBeUndefined();
        expect([...document.querySelectorAll('button')].some((b) => text(b) === 'Withdraw comment')).toBe(true);
        anywhere('Delete the comment by leo')!.click();
        harness.detectChanges();
        anywhere('Delete comment')!.click();
        await settle();
        expect(api.deleteComment).toHaveBeenCalledWith(8200);
      });
    });
  });

  describe('navigator and keyboard path (FR-8, NFR-8)', () => {
    it('sections are buttons with their pending count; the current one is marked', async () => {
      const el = await open();
      const nav = el.querySelector('nav[aria-labelledby="review-sections-label"]')!;
      const items = [...nav.querySelectorAll('button')];
      expect(items.map(text)).toEqual(['General information', 'Theory of Change, 1 pending', 'Geographic location, 2 pending', 'Other fields']);
      expect(items[0].getAttribute('aria-current')).toBe('step');
    });

    it('a keyboard path: every field action is a focusable button, in reading order, and Next moves through the sections', async () => {
      const el = await open();
      const section = el.querySelector('section[aria-labelledby="review-section-title"]')!;
      expect(buttons(section).map((b) => b.getAttribute('aria-label') ?? text(b))).toEqual([
        // Léa 2.4: the comments button comes right after the state chips, before the card's other buttons.
        'Add comment for Title of Result',
        'Undo approval of Title of Result',
        'View comments1 for Description of Result',
        'Approve Description of Result',
      ]);
      for (const b of buttons(section)) expect(b.tabIndex).toBeGreaterThanOrEqual(0);

      const next = byName(el, 'Next →')!;
      next.focus();
      next.click();
      harness.detectChanges();
      expect(text(el.querySelector('#review-section-title')!)).toBe('Theory of Change');
      byName(el, 'Next →')!.click();
      harness.detectChanges();
      expect(text(el.querySelector('#review-section-title')!)).toBe('Geographic location');
      expect(buttons(el.querySelector('section')!).map((b) => b.getAttribute('aria-label') ?? text(b))).toEqual([
        'Add comment for Countries',
        'Approve Countries',
        'Add comment for Regions',
        'Approve Regions',
      ]);
    });

    it('the ToC section shows every contribution with the field mark on its first card', async () => {
      const el = await open();
      byName(el, 'Theory of Change, 1 pending')!.click();
      harness.detectChanges();
      const toc = el.querySelector('section')!;
      expect(text(toc)).toContain('3 contributions across 1 science program');
      expect(text(toc)).toContain('Contribution 1');
      expect(text(toc)).toContain('Seed policy adopted');
      expect(text(toc)).toContain('SP06 Climate Action');
      expect(text(toc)).toContain('Required review');
      expect(text(toc)).toContain('0 approved');
      expect(text(toc).match(/Not approved/g)).toHaveLength(1);
    });

    it('measures its own width: the element it watches is still on the page after the skeleton leaves (wide layout on a wide screen)', async () => {
      const observed: Element[] = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe(el: Element): void {
            observed.push(el);
          }
          readonly disconnect = vi.fn();
        },
      );
      try {
        const el = await open();
        expect(el.querySelector('qa-review-skeleton')).toBeNull();
        expect(observed).toContain(el);
        expect(observed.filter((o) => !o.isConnected)).toEqual([]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('a ToC with no Assessed field is context only: no "Required review" tag and no approved count', async () => {
      const view = viewFixture();
      api.view.mockReturnValue(
        of({ ...view, sections: view.sections.map((s) => ({ ...s, fields: s.fields.map((f) => ({ ...f, mode: 'view' as const })) })) }),
      );
      const el = await open();
      byName(el, 'Theory of Change')!.click();
      harness.detectChanges();
      const toc = el.querySelector('section')!;
      expect(text(toc)).toContain('3 contributions across 1 science program');
      expect(text(toc)).not.toContain('Required review');
      expect(text(toc)).not.toContain('approved');
    });

    it('a slower answer for a result left behind never replaces the one on screen', async () => {
      const first = new Subject<AssessmentView>();
      api.view.mockReturnValueOnce(first);
      const el = await open('/results/9890?timeline=29');
      const other = viewFixture();
      api.view.mockReturnValueOnce(of({ ...other, header: { ...other.header, resultCode: 8793, title: 'Dairy value chain' } }));
      await harness.navigateByUrl('/results/8793?timeline=29');
      await harness.fixture.whenStable();
      first.next(viewFixture());
      first.complete();
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(el.querySelector('h1')?.textContent).toContain('Dairy value chain');
    });

    it('an auto-validated result is not assessed: no pending count, no "Not approved" mark and no write button, even when the caller may write', async () => {
      api.view.mockReturnValue(of(viewFixture({ header: { ...viewFixture().header, status: 'auto_validated' } })));
      const el = await open();
      expect(text(el)).toContain('Auto-validated: this result is not assessed.');
      expect(text(el)).toContain('No fields to assess in this result');
      expect(text(el)).not.toMatch(/\d+ of \d+ fields approved/);
      expect(text(el)).not.toMatch(/\d+ pending/);
      expect(text(el)).not.toContain('Not approved');
      const names = buttons(el).map((b) => b.getAttribute('aria-label') ?? text(b));
      expect(names.filter((n) => /^(Approve|Undo|Add comment|Uncheck all|Finish assessment)/.test(n))).toEqual([]);
    });

    it('nothing to assess: the navigator says so instead of "0 of 0 fields approved"', async () => {
      const view = viewFixture();
      api.view.mockReturnValue(
        of({ ...view, sections: view.sections.map((s) => ({ ...s, fields: s.fields.map((f) => ({ ...f, mode: 'view' as const })) })) }),
      );
      const el = await open();
      const aside = el.querySelector('qa-review-aside')!;
      expect(text(aside)).toContain('No fields to assess in this result');
      expect(text(aside)).not.toContain('0 of 0');
    });

    it('a value keeps its line breaks (one line per entry of a list, the paragraphs of a narrative)', async () => {
      const el = await open();
      // F-011: the body wrapper holds the value alone too, so take the innermost div that reads as the value.
      const value = [...card(el, 'Description of Result').querySelectorAll('div')].filter((d) => text(d) === 'A long description').at(-1)!;
      expect(value.classList.contains('whitespace-pre-line')).toBe(true);
    });

    it('ToC cards: a yes/no answer carries the help of its field, a contribution the note about contributions', async () => {
      const view = viewFixture();
      api.view.mockReturnValue(
        of({
          ...view,
          sections: view.sections.map((s) => ({
            ...s,
            fields: s.fields.map((f) => (f.key === 'toc.planned_result' ? { ...f, description: 'Say whether the result maps to a KPI.' } : f)),
          })),
        }),
      );
      const el = await open();
      byName(el, 'Theory of Change, 1 pending')!.click();
      harness.detectChanges();
      const toc = el.querySelector('section')!;
      expect(toc.querySelectorAll('button[aria-label="Field guidance"]')).toHaveLength(1);
      // 3 contributions in the fixture (2 of toc.entries, 1 of the contributing program).
      expect(toc.querySelectorAll('button[aria-label="About theory of change contributions"]')).toHaveLength(3);
      expect(text(toc)).not.toContain('2026');
    });

    it('the focus control collapses the main menu and the navigator together (FR-8 AC2)', async () => {
      const el = await open();
      const layout = TestBed.inject(WorkspaceLayout);
      byName(el, 'Focus: collapse the menu and sections')!.click();
      harness.detectChanges();
      expect(layout.menuCollapsed()).toBe(true);
      expect(layout.navigatorCollapsed()).toBe(true);
      byName(el, 'Exit focus: show the menu and sections')!.click();
      harness.detectChanges();
      expect(layout.menuCollapsed()).toBe(false);
      expect(layout.navigatorCollapsed()).toBe(false);
    });
  });

  // @akili-spec escalation/round-2-live-result-list (LRL-R-4, LRL-R-6): one read-only flag feeds every write control.
  describe('read only: the Admin on round 1 and a removed result', () => {
    /** The author's own comment, asked about by the program: the clarification form and Withdraw would be offered. */
    const askedOf = (over: Partial<AssessmentView> & { status?: 'clarification_requested' | 'removed' | 'removed_not_submitted' } = {}): AssessmentView => {
      const { status = 'clarification_requested', ...rest } = over;
      const v = finishedView();
      return {
        ...v,
        header: { ...v.header, status },
        sections: v.sections.map((sec) => ({
          ...sec,
          fields: sec.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ state: 'clarification_requested' }), comment({ id: 2, state: 'open', body: 'Name the partner.' })] } : f)),
        })),
        ...rest,
      };
    };
    const cue = (el: Element) => el.querySelector('[data-testid="review-clarification-pending"]');
    const opensThread = async (el: HTMLElement) => {
      buttons(el).find((b) => /^(View comments|Answer clarification)[0-9] for Description of Result$/.test(b.getAttribute('aria-label') ?? text(b)))!.click();
      await settle();
    };

    it('writes are on for the comment author while the program asks (control case)', async () => {
      api.view.mockReturnValue(of(askedOf()));
      api.programResponses.mockReturnValue(of([clarificationThread()]));
      const el = await open();
      await settle();
      expect(cue(el)).not.toBeNull();
      await opensThread(el);
      expect(buttons(document.body).some((b) => text(b) === 'Withdraw comment')).toBe(true);
    });

    it.each(['removed', 'removed_not_submitted'] as const)('a %s result offers no Withdraw and no clarification answer', async (status) => {
      api.view.mockReturnValue(of(askedOf({ status })));
      api.programResponses.mockReturnValue(of([clarificationThread()]));
      const el = await open();
      await settle();
      expect(cue(el)).toBeNull();
      expect(buttons(el).some((b) => (b.getAttribute('aria-label') ?? '').startsWith('Answer clarification'))).toBe(false);
      await opensThread(el);
      expect(buttons(document.body).some((b) => text(b) === 'Withdraw comment')).toBe(false);
      expect(document.querySelector('#review-comment-draft')).toBeNull();
    });

    describe('an Admin on round 1', () => {
      const latest = (): AssessmentView => ({ ...askedOf(), round: 2, previousMembershipId: 77, actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' });
      const roundOne = (): AssessmentView => ({ ...askedOf(), round: 1, previousMembershipId: null, actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' });
      const asAdmin = () =>
        TestBed.overrideProvider(AuthSession, { useValue: { user: signal({ id: ME, assignments: [{ role: 'ADMIN' }] }) } });
      /** The tabs of the Round switch, in the order drawn. */
      const roundTabs = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[data-testid="review-round-switch"] [role="tablist"] > [role="tab"]')];
      const roundName = (t: Element) => text(t.querySelector('[data-round-name]') ?? t);
      const pickRoundOne = async (el: HTMLElement) => {
        roundTabs(el).find((t) => roundName(t) === 'Round 1')!.click();
        await settle();
      };

      it('shows the switch, and round 1 offers no Withdraw, no clarification answer and no role picker', async () => {
        asAdmin();
        api.view.mockImplementation((_t, _c, round) => of(round === 1 ? roundOne() : latest()));
        api.programResponses.mockReturnValue(of([clarificationThread()]));
        const el = await open();
        await settle();
        expect(el.querySelector('[data-testid="review-round-switch"]')).not.toBeNull();
        expect(el.querySelector('[data-testid="admin-role-picker"]')).not.toBeNull();

        await pickRoundOne(el);
        expect(api.view).toHaveBeenLastCalledWith(29, 9890, 1);
        expect(el.querySelector('[data-testid="review-round-switch"]')).not.toBeNull();
        expect(el.querySelector('[data-testid="admin-role-picker"]')).toBeNull();
        expect(cue(el)).toBeNull();
        expect(buttons(el).some((b) => (b.getAttribute('aria-label') ?? '').startsWith('Answer clarification'))).toBe(false);
        await opensThread(el);
        expect(buttons(document.body).some((b) => text(b) === 'Withdraw comment')).toBe(false);
      });

      /** The round the switch draws as picked: the selected tab's name, when its Tab order agrees. */
      const picked = (el: HTMLElement) => {
        if (!el.querySelector('[data-testid="review-round-switch"]')) return null;
        return roundTabs(el)
          .flatMap((t) => (t.getAttribute('aria-selected') === 'true' && t.tabIndex === 0 ? [roundName(t)] : []))
          .join('|');
      };

      it('a round-1 result whose view names a membership of an earlier timeline draws no "Round 2" (qatest 8575 TL51 with ?round=1)', async () => {
        // The latest IS round 1 (no round 2 in this timeline), yet the view carries the earlier timeline's membership.
        asAdmin();
        const own = (): AssessmentView => ({ ...askedOf(), round: 1, previousMembershipId: 429, actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' });
        api.view.mockImplementation(() => of(own()));
        const el = await open('/results/9890?timeline=29&round=1');
        await settle();
        expect(picked(el)).toBeNull();
        expect(el.querySelector('[data-testid="review-round-one-note"]')).toBeNull();
        // Round 1 is the round on screen and the latest one: the Admin's tool row stays (the page is not forced read only).
        expect(el.querySelector('[data-testid="admin-role-picker"]')).not.toBeNull();
      });

      // Control: the happy path drew the same with the old binding (`viewingEarlier ? 1 : 2`).
      it('the switch draws as picked the round on screen: Round 2 on the latest, Round 1 once it landed (control)', async () => {
        asAdmin();
        api.view.mockImplementation((_t, _c, round) => of(round === 1 ? roundOne() : latest()));
        const el = await open();
        await settle();
        expect(picked(el)).toBe('Round 2');
        await pickRoundOne(el);
        expect(picked(el)).toBe('Round 1');
        expect(el.querySelector('[data-testid="review-round-one-note"]')).not.toBeNull();
      });

      it('a round-1 read that fails after the page drew it loading goes back to "Round 2" (the round still on screen)', async () => {
        asAdmin();
        const roundOneRead = new Subject<AssessmentView>();
        api.view.mockImplementation((_t, _c, round) => (round === 1 ? roundOneRead : of(latest())));
        const el = await open();
        await settle();
        await pickRoundOne(el);
        expect(el.querySelector('[data-testid="review-round-switch"] [aria-busy="true"]')).not.toBeNull();
        roundOneRead.error(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again in a moment.' }));
        await settle();
        expect(toasts.error).toHaveBeenCalledWith('Try again in a moment.');
        expect(picked(el)).toBe('Round 2');
        expect(el.querySelector('[data-testid="review-round-one-note"]')).toBeNull();
      });

      it('a failed switch keeps the label and the content of the round on screen', async () => {
        asAdmin();
        api.view.mockImplementation((_t, _c, round) => (round === 1 ? refusal(503, 'SERVICE_UNAVAILABLE', 'Try again in a moment.') : of(latest())));
        const el = await open();
        await settle();
        await pickRoundOne(el);
        expect(toasts.error).toHaveBeenCalledWith('Try again in a moment.');
        expect(picked(el)).toBe('Round 2');
        expect(el.querySelector('[data-testid="review-round-one-note"]')).toBeNull();
        expect(el.querySelector('[data-testid="admin-role-picker"]')).not.toBeNull();
      });
    });
  });
});
