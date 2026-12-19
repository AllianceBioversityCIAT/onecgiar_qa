// @akili-spec changes/round-one-shared-assessment
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { AccessControl } from '../../../core/access/access-control';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QA_STATUSES, QuickComment, Signoff, ValidationSummary, ValidationsBody, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { viewFixture } from './review.api-fixture';
import { ReviewView } from './review-view';

/*
 * changes/round-one-shared-assessment — Tester suite (frontend-unit). Negative constraints of the Review page that the
 * T-12 author tests (`review-view.round-one.spec.ts`) leave open. Behaviour and copy only: layout, contrast and 360 px
 * are judged by a person at G-1.
 */
const ME = 1053;
const A_DAY = '2026-12-09T10:00:00.000Z';
const B_DAY = '2026-12-11T09:00:00.000Z';

const signoff = (over: Partial<Signoff> = {}): Signoff => ({ id: 7, nickname: 'ana', signedAt: A_DAY, changedLaterBy: [], ...over });
const summary = (over: Partial<ValidationSummary> = {}): ValidationSummary => ({ status: 'pending', assessedBy: [], finishedAt: null, validations: [], ...over });

class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(viewFixture()));
  timelines = vi.fn<(silent?: boolean) => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
  setValidations = vi.fn<(timelineId: number, code: number, body: ValidationsBody) => Observable<ValidationSummary>>(() => of(summary()));
  finish = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() => of(summary()));
  releaseAsIs = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() => of(summary({ status: 'quality_assessed' })));
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}
class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

/** Every core field green and no comment: only the non-core description stays grey. */
const coreGreen = (over: Partial<AssessmentView> = {}): AssessmentView => {
  const base = viewFixture();
  return {
    ...base,
    sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => ({ ...f, comments: [], ...(f.core ? { validated: true } : {}) })) })),
    ...over,
  };
};

/**
 * Every Assessed field approved and no comment. Round 1 with step 1 open names every shown Assessed field, core or not
 * (changes/round-one-finish-all-fields, RFA-R-2), so a sign-off that must go through needs all of them reviewed.
 */
const allReviewed = (over: Partial<AssessmentView> = {}): AssessmentView => {
  const base = coreGreen(over);
  return { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.mode === 'assessed' ? { ...f, validated: true } : f)) })) };
};

describe('ReviewView, shared round 1 — Tester gaps (changes/round-one-shared-assessment)', () => {
  let api: FakeApi;
  let harness: RouterTestingHarness;
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; bottomOffset: ReturnType<typeof signal<null>> };

  const open = async () => {
    harness = await RouterTestingHarness.create('/results/9890?timeline=29');
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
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
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const byName = (el: Element, name: string) => [...el.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? text(b)) === name);
  const notice = (el: Element) => el.querySelector('[data-testid="review-signoffs"]');
  const toConfirm = async (el: HTMLElement) => {
    byName(el, 'Finish assessment')!.click();
    await settle();
    byName(el, 'Finish anyway')?.click(); // only while a field is still open (none left in `allReviewed`)
    await settle();
  };
  const stepOneOpen = () => {
    const step = { position: 1, name: 'Assessment', opensAt: '2026-12-01T00:00', closesAt: '2026-12-20T23:59', state: 'in_progress' as const };
    api.timelines.mockReturnValue(
      of({
        timelines: [{ id: 29, name: 'Official timeline 2026', kind: 'official' as const, roles: ['ASSESSOR'], step, roleSteps: [{ ...step, role: 'ASSESSOR' }] }],
        defaultTimelineId: 29,
        timeZone: 'Europe/Rome' as const,
      }),
    );
  };
  const asAdmin = () => TestBed.overrideProvider(AccessControl, { useValue: { isAdmin: signal(true) } });

  beforeEach(() => {
    api = new FakeApi();
    toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn(), bottomOffset: signal(null) };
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

  describe('FR-4 (amended 2026-12-09): a sign-off alone is not a change', () => {
    it('FR-4 "B changes after A": two bare sign-offs list both signers and never "changed later by" (the page adds nothing the server did not send)', async () => {
      api.view.mockReturnValue(
        of(coreGreen({ assessment: { status: 'pending', assessedBy: [{ id: 7, nickname: 'ana' }, { id: 8, nickname: 'bob' }], signoffs: [signoff(), signoff({ id: 8, nickname: 'bob', signedAt: B_DAY })], finishedAt: null } })),
      );
      const el = await open();
      const lines = text(notice(el));
      expect(lines).toContain('Finished by ana on 09 Dec 2026');
      expect(lines).toContain('Finished by bob on 11 Dec 2026');
      // BUT: bob signed after ana, and that sign-off alone is not a change.
      expect(lines).not.toContain('changed later by');
    });

    it('FR-4 / FR-2 "Two sign-offs": my sign-off after another reviewer\'s shows the server\'s list as sent: no "changed later by" on the earlier one', async () => {
      stepOneOpen();
      api.view.mockReturnValue(of(allReviewed({ assessment: { status: 'pending', assessedBy: [{ id: 7, nickname: 'ana' }], signoffs: [signoff()], finishedAt: null } })));
      api.finish.mockReturnValue(of(summary({ status: 'pending', signoffs: [signoff(), signoff({ id: ME, nickname: 'mchen', signedAt: B_DAY })] })));
      const el = await open();
      expect(text(notice(el))).toBe('Finished by ana on 09 Dec 2026');
      await toConfirm(el);
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(api.finish).toHaveBeenCalledTimes(1);
      const lines = text(notice(el));
      expect(lines).toContain('Finished by ana on 09 Dec 2026');
      expect(lines).toContain('Finished by mchen on 11 Dec 2026');
      expect(lines).not.toContain('changed later by');
    });

    it('FR-4: "changed later by" names exactly the reviewers the server sends, in its order, never the signer itself', async () => {
      api.view.mockReturnValue(
        of(coreGreen({ assessment: { status: 'pending', assessedBy: [], signoffs: [signoff({ changedLaterBy: [{ id: 9, nickname: 'eve' }, { id: 8, nickname: 'bob' }] })], finishedAt: null } })),
      );
      const el = await open();
      expect(text(notice(el))).toBe('Finished by ana on 09 Dec 2026 · changed later by eve; bob');
    });
  });

  describe('FR-2: Finish in round 1 is a sign-off, never an end, for a reviewer', () => {
    it('FR-2 "A signs off", AND IT MUST: without the closing day the reviewer\'s confirm never says "cannot be undone" nor announces an outcome', async () => {
      api.timelines.mockReturnValue(throwError(() => new Error('network down')));
      api.view.mockReturnValue(of(allReviewed()));
      const el = await open();
      await toConfirm(el);
      const confirm = text(el.querySelector('[role="alertdialog"]'));
      expect(confirm).toContain('You and the other assessors can keep editing this result until step 1 closes. Finishing tells the team your review is done.');
      expect(confirm).not.toContain('cannot be undone');
      expect(confirm).not.toContain('The result becomes');
      expect(confirm).not.toContain('Quality Assessed');
    });

    it('FR-2 "A signs off", BUT NOT: the toast is the sign-off one, never an end ("returned" / "Quality Assessed"), and no read-only banner follows', async () => {
      stepOneOpen();
      api.view.mockReturnValue(of(allReviewed()));
      api.finish.mockReturnValue(of(summary({ status: 'pending', signoffs: [signoff({ id: ME, nickname: 'mchen' })] })));
      const el = await open();
      await toConfirm(el);
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(toasts.success).toHaveBeenCalledTimes(1);
      expect(toasts.success).toHaveBeenCalledWith('Your review is marked as done. You can keep editing this result until step 1 closes.');
      expect(String(toasts.success.mock.calls[0][0])).not.toMatch(/returned|Quality Assessed/i);
      expect(el.querySelector('[data-testid="review-read-only"]')).toBeNull();
    });
  });

  describe('FR-9 / FR-10: the Admin banner and "Release as is" only on a writable round-1 "Not finished" result', () => {
    const notFinished = (over: Partial<AssessmentView> = {}): AssessmentView => {
      const base = coreGreen();
      return { ...base, header: { ...base.header, status: 'not_finished' }, actingRoles: ['ASSESSOR', 'LEAD_ASSESSOR'], actingRole: 'ASSESSOR', ...over };
    };
    const banner = (el: Element) => el.querySelector('[data-testid="review-not-finished"]');

    it.each(QA_STATUSES.filter((s) => s !== 'not_finished'))('FR-9 AND IT MUST: an Admin on a %s result gets no banner and no "Release as is"', async (status) => {
      asAdmin();
      api.view.mockReturnValue(of(notFinished({ header: { ...coreGreen().header, status } })));
      const el = await open();
      expect(banner(el)).toBeNull();
      expect(byName(el, 'Release as is')).toBeUndefined();
    });

    it('FR-9 AND IT MUST: a non-Admin on a Not finished result gets no "Release as is" button anywhere on the page', async () => {
      api.view.mockReturnValue(of(notFinished()));
      const el = await open();
      expect(banner(el)).toBeNull();
      expect(byName(el, 'Release as is')).toBeUndefined();
      expect(api.releaseAsIs).not.toHaveBeenCalled();
    });

    it('FR-10 AND IT MUST (carried into round 2): a round-2 view gets no banner and no "Release as is", even for an Admin', async () => {
      asAdmin();
      api.view.mockReturnValue(of(notFinished({ round: 2 })));
      const el = await open();
      expect(banner(el)).toBeNull();
      expect(byName(el, 'Release as is')).toBeUndefined();
    });
  });
});
