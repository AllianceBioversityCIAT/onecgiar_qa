// @akili-spec changes/round-one-shared-assessment
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentComment, AssessmentSummary, AssessmentView, CommentThread, QuickComment, Signoff, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { WorkspaceLayout } from '../../../shell/workspace-layout';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { clarificationThread, comment, viewFixture } from './review.api-fixture';
import { ReviewView } from './review-view';
import { toCommentVm, toReviewVm, withPendingAnswers } from './review.mapper';

/*
 * F-055 (Mariagiulia, Excel of findings, 10-dic-2026): "see inside the result who assessed it". Result 9637 of timeline 55
 * on qatest, round 1, read by an Admin acting as Assessor, showed two near-identical notices on top ("Finished by —,
 * Assessor CA on 09 Dec 2026." with the lock, and "Finished by Assessor CA on 09 Dec 2026" under it) and "Assessed by —,
 * Assessor CA" on the side: reviewer #5 has no nickname.
 * Santi, 10-dic-2026 16:27: a person without a nickname reads "Assessor #<id>" (never a name or an email, FR-11/FR-12).
 */
const ME = 1053;
const SIGNED = '2026-12-09T14:14:37.000Z';
const LOCK = 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4';

const signoff = (over: Partial<Signoff> = {}): Signoff => ({ id: 1064, nickname: 'Assessor CA', signedAt: SIGNED, changedLaterBy: [], ...over });
/** What the server answered for 9637 / TL55 on 10-dic-2026: two reviewers, #5 without a nickname; Assessor CA signed and the end is that sign-off. */
const ended = (over: Partial<AssessmentSummary> = {}): AssessmentView => {
  const base = viewFixture();
  return {
    ...base,
    writable: false,
    readOnlyReason: 'finished',
    header: { ...base.header, status: 'quality_assessed' },
    assessment: { status: 'quality_assessed', assessedBy: [{ id: 5, nickname: null }, { id: 1064, nickname: 'Assessor CA' }], signoffs: [signoff()], finishedAt: SIGNED, ...over },
  };
};

class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(ended()));
  timelines = vi.fn<(silent?: boolean) => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
  addComment = vi.fn<(timelineId: number, code: number, fieldKey: string, body: string) => Observable<AssessmentComment>>((_t, _c, fieldKey, body) =>
    of(comment({ id: 50, fieldKey, body })),
  );
}
class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

describe('F-055: who assessed a result, seen inside it', () => {
  describe('(a) a reviewer without a nickname is named by id, never "—"', () => {
    it('in "Assessed by", the end banner and a comment', () => {
      const vm = toReviewVm(ended({ signoffs: undefined }));
      expect(vm.header.assessor).toBe('Assessor #5, Assessor CA');
      expect(vm.banner).toBe('Finished by Assessor #5, Assessor CA on 09 Dec 2026.');
      expect(toCommentVm(comment({ author: { id: 5, nickname: null } })).who).toBe('Assessor #5');
    });
  });

  describe('(b) the end and the sign-off it repeats are one notice', () => {
    it('mapper: the end on the day of a sign-off puts the sign-off lines in the read-only notice', () => {
      const vm = toReviewVm(ended());
      expect(vm.signoffs).toEqual(['Finished by Assessor CA on 09 Dec 2026']);
      expect(vm.signoffsInBanner).toBe(true);
    });

    it('mapper: an end on another day (the step-1 close, an Admin later) keeps its own sentence', () => {
      const vm = toReviewVm(ended({ finishedAt: '2026-12-12T22:00:00.000Z' }));
      expect(vm.signoffsInBanner).toBe(false);
      expect(vm.banner).toBe('Finished by Assessor #5, Assessor CA on 12 Dec 2026.');
      expect(vm.signoffs).toEqual(['Finished by Assessor CA on 09 Dec 2026']);
    });

    it('mapper: an Admin end on the day of a sign-off keeps its own sentence, so the Admin who ended it stays named', () => {
      // endAsAdmin (server assessment.service.ts) adds the Admin to assessedBy without a sign-off: the end is not a sign-off.
      const vm = toReviewVm(ended({ assessedBy: [{ id: 1064, nickname: 'Assessor CA' }, { id: 1, nickname: 'jd', admin: true }], finishedAt: '2026-12-09T17:00:00.000Z' }));
      expect(vm.signoffsInBanner).toBe(false);
      expect(vm.banner).toBe('Finished by Assessor CA, Admin · jd on 09 Dec 2026.');
      expect(vm.signoffs).toEqual(['Finished by Assessor CA on 09 Dec 2026']);
    });

    it('mapper: an Admin who signed off as a reviewer is one of the signers, so the notices still join', () => {
      const vm = toReviewVm(ended({ assessedBy: [{ id: 1, nickname: 'jd', admin: true }], signoffs: [signoff({ id: 1, nickname: 'jd', admin: true })] }));
      expect(vm.signoffsInBanner).toBe(true);
    });

    it('mapper: a writable page (a sign-off ends nothing) and another read-only reason never take the lines', () => {
      const writable = toReviewVm({ ...ended({ status: 'pending', finishedAt: null }), writable: true, readOnlyReason: null });
      expect(writable.banner).toBeNull();
      expect(writable.signoffsInBanner).toBe(false);
      const closed = toReviewVm({ ...ended(), readOnlyReason: 'step_closed' });
      expect(closed.banner).toContain('is closed');
      expect(closed.signoffsInBanner).toBe(false);
    });

    it('mapper: when an answer is owed the clarification cue replaces the read-only notice, so the sign-offs keep their own', () => {
      const owed = withPendingAnswers(toReviewVm(ended()), [{ sectionKey: 'general', fieldKey: 'general.description', fieldLabel: 'Description of Result', commentId: 1 }]);
      expect(owed.signoffsInBanner).toBe(false);
      expect(owed.signoffs).toEqual(['Finished by Assessor CA on 09 Dec 2026']);
    });

    describe('on the page', () => {
      let api: FakeApi;
      let harness: RouterTestingHarness;
      const open = async () => {
        harness = await RouterTestingHarness.create('/results/9637?timeline=55');
        harness.detectChanges();
        await harness.fixture.whenStable();
        harness.detectChanges();
        return harness.routeNativeElement as HTMLElement;
      };
      const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const readOnly = (el: Element) => el.querySelector('[data-testid="review-read-only"]');
      const signoffs = (el: Element) => el.querySelector('[data-testid="review-signoffs"]');
      const finishedNotices = (el: Element) => [...el.querySelectorAll('[role="status"]')].filter((n) => text(n).includes('Finished by'));
      const lines = (box: Element) => [...box.querySelectorAll('li')].map(text);

      beforeEach(() => {
        api = new FakeApi();
        TestBed.configureTestingModule({
          providers: [
            provideRouter([
              { path: 'results', children: [] },
              { path: 'results/:code', component: ReviewView },
            ]),
            { provide: AssessmentApi, useValue: api },
            { provide: AiSuggestionsApi, useValue: new FakeAiApi() },
            { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
            { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
          ],
        });
      });

      it('9637: one notice, with the lock, saying who signed and when; "Assessed by" names reviewer #5', async () => {
        const el = await open();
        expect(finishedNotices(el)).toHaveLength(1);
        const notice = readOnly(el)!;
        expect(notice.querySelector('svg path')?.getAttribute('d')).toBe(LOCK);
        expect(lines(notice)).toEqual(['Finished by Assessor CA on 09 Dec 2026']);
        expect(signoffs(el)).toBeNull();
        expect(text(el.querySelector('qa-review-aside'))).toContain('Assessed by Assessor #5, Assessor CA');
        expect(text(el)).not.toContain('—, ');
        // The side panel says who assessed it: the header does not repeat it.
        expect(text(el.querySelector('[data-testid="review-header-context"]'))).not.toContain('Assessed by');
      });

      it('on a phone (no side panel) the header says who assessed it, so the one notice loses nobody', async () => {
        const phone = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
        vi.stubGlobal('matchMedia', vi.fn(() => phone));
        try {
          const el = await open();
          await harness.fixture.whenStable();
          harness.detectChanges();
          expect(el.querySelector('qa-review-aside')).toBeNull();
          expect(finishedNotices(el)).toHaveLength(1);
          expect(text(el.querySelector('[data-testid="review-header-context"]'))).toContain('· Assessed by Assessor #5, Assessor CA');
        } finally {
          vi.unstubAllGlobals();
        }
      });

      it('on a phone (no side panel) the lock note under the instructions still says who sees the comments (Santi, 15-Dec)', async () => {
        api.view.mockReturnValue(of(viewFixture()));
        const phone = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
        vi.stubGlobal('matchMedia', vi.fn(() => phone));
        try {
          const el = await open();
          await harness.fixture.whenStable();
          harness.detectChanges();
          expect(el.querySelector('qa-review-aside')).toBeNull();
          expect(text(el.querySelector('[data-testid="review-instructions-note"]'))).toBe('Your comments are not visible to the program yet.');
        } finally {
          vi.unstubAllGlobals();
        }
      });

      it('on a phone, when the end keeps its own sentence (it names every assessor), the header does not repeat "Assessed by"', async () => {
        api.view.mockReturnValue(of(ended({ finishedAt: '2026-12-12T22:00:00.000Z' })));
        const phone = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
        vi.stubGlobal('matchMedia', vi.fn(() => phone));
        try {
          const el = await open();
          await harness.fixture.whenStable();
          harness.detectChanges();
          expect(text(readOnly(el))).toBe('Finished by Assessor #5, Assessor CA on 12 Dec 2026.');
          expect(text(el.querySelector('[data-testid="review-header-context"]'))).not.toContain('Assessed by');
        } finally {
          vi.unstubAllGlobals();
        }
      });

      it('desktop in focus mode (the side panel is a rail with no "Assessed by"): the header says who assessed it', async () => {
        const el = await open();
        TestBed.inject(WorkspaceLayout).setFocus(true);
        harness.detectChanges();
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(el.querySelector('qa-review-aside')).not.toBeNull();
        expect(text(el.querySelector('qa-review-aside'))).not.toContain('Assessed by');
        expect(finishedNotices(el)).toHaveLength(1);
        expect(text(el.querySelector('[data-testid="review-header-context"]'))).toContain('· Assessed by Assessor #5, Assessor CA');
      });

      it('desktop in focus mode with the end in its own sentence: the header does not repeat "Assessed by"', async () => {
        api.view.mockReturnValue(of(ended({ finishedAt: '2026-12-12T22:00:00.000Z' })));
        const el = await open();
        TestBed.inject(WorkspaceLayout).setFocus(true);
        harness.detectChanges();
        await harness.fixture.whenStable();
        harness.detectChanges();
        expect(text(readOnly(el))).toBe('Finished by Assessor #5, Assessor CA on 12 Dec 2026.');
        expect(text(el.querySelector('[data-testid="review-header-context"]'))).not.toContain('Assessed by');
      });

      it('several sign-offs and "changed later by" all stay, under the lock', async () => {
        api.view.mockReturnValue(
          of(
            ended({
              assessedBy: [{ id: 7, nickname: 'ana' }, { id: 8, nickname: null }],
              signoffs: [signoff({ id: 7, nickname: 'ana', signedAt: '2026-12-08T09:00:00.000Z', changedLaterBy: [{ id: 8, nickname: null }] }), signoff({ id: 8, nickname: null })],
            }),
          ),
        );
        const el = await open();
        expect(finishedNotices(el)).toHaveLength(1);
        expect(lines(readOnly(el)!)).toEqual(['Finished by ana on 08 Dec 2026 · changed later by Assessor #8', 'Finished by Assessor #8 on 09 Dec 2026']);
        expect(signoffs(el)).toBeNull();
      });

      it('an end on another day: the end sentence and the sign-offs, as before', async () => {
        api.view.mockReturnValue(of(ended({ finishedAt: '2026-12-12T22:00:00.000Z' })));
        const el = await open();
        expect(text(readOnly(el))).toBe('Finished by Assessor #5, Assessor CA on 12 Dec 2026.');
        expect(text(signoffs(el))).toBe('Finished by Assessor CA on 09 Dec 2026');
      });

      it('a comment refused because the result ended meanwhile: the sign-off notice turns into the read-only one in place, so the scroll stays', async () => {
        const base = viewFixture();
        api.view.mockReturnValue(of({ ...base, assessment: { status: 'pending', assessedBy: [{ id: 1064, nickname: 'Assessor CA' }], signoffs: [signoff()], finishedAt: null } }));
        const el = await open();
        expect(signoffs(el)).not.toBeNull();
        const scroller = el.querySelector('div.overflow-y-auto') as HTMLElement;
        let top = 480;
        Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
        const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
        api.addComment.mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'ASSESSMENT_FINISHED', message: 'This assessment has already finished.' })));
        api.view.mockReturnValue(of(ended()));
        const press = async (root: ParentNode, name: string) => {
          [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? text(b)) === name)!.click();
          for (let i = 0; i < 4; i++) {
            await Promise.resolve();
            harness.detectChanges();
          }
          await harness.fixture.whenStable();
          harness.detectChanges();
        };
        await press(el, 'Add comment for Title of Result');
        const box = document.querySelector<HTMLTextAreaElement>('#review-comment-draft')!;
        box.value = 'Too late but true';
        box.dispatchEvent(new Event('input'));
        await press(document, 'Add comment');
        await harness.fixture.whenStable();
        harness.detectChanges();
        height.mockRestore();
        expect(readOnly(el)).not.toBeNull();
        expect(signoffs(el)).toBeNull();
        // Before F-055 the banner came on top of the sign-off notice (+40 +16); now the notice only changes its icon.
        expect(top).toBe(480);
      });

      it('an answer owed: the clarification cue replaces the read-only notice and the sign-offs keep their own notice', async () => {
        const base = ended();
        api.view.mockReturnValue(
          of({
            ...base,
            header: { ...base.header, status: 'clarification_requested' },
            sections: base.sections.map((sec) => ({
              ...sec,
              fields: sec.fields.map((f) => (f.key === 'general.description' ? { ...f, comments: [comment({ state: 'clarification_requested' })] } : f)),
            })),
          }),
        );
        api.programResponses.mockReturnValue(of([clarificationThread()]));
        const el = await open();
        for (let i = 0; i < 4; i++) {
          await Promise.resolve();
          harness.detectChanges();
        }
        expect(el.querySelector('[data-testid="review-clarification-pending"]')).not.toBeNull();
        expect(readOnly(el)).toBeNull();
        expect(text(signoffs(el))).toBe('Finished by Assessor CA on 09 Dec 2026');
      });
    });
  });
});
