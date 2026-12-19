// @akili-spec changes/round-one-shared-assessment
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AccessControl } from '../../../core/access/access-control';
import { AiSuggestionsApi } from '../../../core/api/ai-suggestions-api';
import { AiSuggestionEvent, AiSuggestionView } from '../../../core/api/ai-suggestions.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentField, AssessmentView, CommentThread, QuickComment, Signoff, ValidationSummary, ValidationsBody, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { comment, field, viewFixture } from './review.api-fixture';
import { roundTwoViewFixture, withField, withThread } from './review.round2-fixture';
import { ReviewView } from './review-view';
import { signoffLines, toReviewVm } from './review.mapper';

/*
 * changes/round-one-shared-assessment, T-12: the Review page of a shared round 1 (sign-off, notice, Admin actions) and of
 * the Lead's `all` scope. Behaviour and wording only; layout and contrast are judged by a person at G-1.
 */
const ME = 1053;
const NOW = '2026-12-09T10:00:00.000Z';

const refusal = (status: number, code: string, message: string, fields?: readonly string[]) =>
  throwError(() => new ApiError({ status, code, message, ...(fields ? { fields } : {}) }));
const signoff = (over: Partial<Signoff> = {}): Signoff => ({ id: ME, nickname: 'mchen', signedAt: NOW, changedLaterBy: [], ...over });
const summary = (over: Partial<ValidationSummary> = {}): ValidationSummary => ({ status: 'pending', assessedBy: [], finishedAt: null, validations: [], ...over });

class FakeApi {
  // review-live-presence: the page beats and leaves; no one else is here in these specs.
  beat = vi.fn(() => of({ present: [], changes: [] }));
  leave = vi.fn(() => of(undefined));
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(viewFixture()));
  timelines = vi.fn<(silent?: boolean) => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
  setValidations = vi.fn<(timelineId: number, code: number, body: ValidationsBody) => Observable<ValidationSummary>>(() => of(summary()));
  finish = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() => of(summary({ signoffs: [signoff()] })));
  releaseAsIs = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() =>
    of(summary({ status: 'quality_assessed', assessedBy: [{ id: 9, nickname: 'ana', admin: true }], finishedAt: NOW })),
  );
  quickComments = vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([]));
  programResponses = vi.fn<(timelineId: number, code: number) => Observable<readonly CommentThread[]>>(() => of([]));
}
class FakeAiApi {
  list = vi.fn<(timelineId: number, code: number) => Observable<readonly AiSuggestionView[]>>(() => of([]));
  sendEvent = vi.fn<(timelineId: number, code: number, suggestionId: string, event: AiSuggestionEvent) => Observable<void>>(() => of(undefined));
}

/** Every core field green: the fixture's only open field is then the non-core description. */
const coreGreen = (): AssessmentView => {
  const base = viewFixture();
  return {
    ...base,
    sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => ({ ...f, comments: [], ...(f.core ? { validated: true } : {}) })) })),
  };
};

/**
 * Every Assessed field approved and no comment. Round 1 with step 1 open names every shown Assessed field, core or not
 * (changes/round-one-finish-all-fields, RFA-R-2), so a sign-off that must go through needs all of them reviewed.
 */
const allReviewed = (): AssessmentView => {
  const base = coreGreen();
  return { ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.mode === 'assessed' ? { ...f, validated: true } : f)) })) };
};

describe('ReviewView of a shared round 1 (changes/round-one-shared-assessment, T-12)', () => {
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
  const buttons = (el: Element) => [...el.querySelectorAll('button')];
  const byName = (el: Element, name: string) => buttons(el).find((b) => (b.getAttribute('aria-label') ?? text(b)) === name);
  /** F-068: "Approve all" (was "Check all") carries the pending count in its name. */
  const approveAll = (el: Element) => buttons(el).find((b) => /^Approve all( \(\d+\))?$/.test(text(b)));
  const card = (el: Element, label: string) => [...el.querySelectorAll('qa-review-field-card')].find((c) => text(c).startsWith(label))!;
  /** A button of the confirmation dialog: it renders outside the route element, the page's own button of the same name does not. */
  const inDialog = (el: Element, name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => !el.contains(b) && (b.getAttribute('aria-label') ?? text(b)) === name);
  /** Where step 1 of timeline 29 stands, as the caller's step list says it. */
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

  describe('FR-2, FR-3, FR-4: Finish is a sign-off', () => {
    const toConfirm = async (el: HTMLElement) => {
      byName(el, 'Finish assessment')!.click();
      await settle();
      byName(el, 'Finish anyway')?.click(); // only while a field is still open (none left in `allReviewed`)
      await settle();
    };
    const footer = (el: Element) => el.querySelector('qa-review-footer')!;

    it('the confirm says the reviewer can keep editing until step 1 closes, with the day, and never "cannot be undone"', async () => {
      // Santi, 14-Dec-2026: a round-1 Finish while step 1 is open is only a sign-off; assessors read "cannot be undone"
      // or "finished" as final and asked to undo it.
      stepOne('in_progress');
      api.view.mockReturnValue(of(allReviewed()));
      const el = await open();
      await toConfirm(el);
      const confirm = text(el.querySelector('[role="alertdialog"]'));
      expect(confirm).toContain(
        'Finish your review? You and the other assessors can keep editing this result until step 1 closes on 20 Dec 2026. Finishing tells the team your review is done.',
      );
      expect(confirm).not.toContain('cannot be undone');
      expect(confirm).not.toContain('The result becomes');
    });

    it('without the closing day (the step list could not be read) it still says until step 1 closes', async () => {
      api.view.mockReturnValue(of(allReviewed()));
      const el = await open();
      await toConfirm(el);
      expect(text(el.querySelector('[role="alertdialog"]'))).toContain(
        'Finish your review? You and the other assessors can keep editing this result until step 1 closes. Finishing tells the team your review is done.',
      );
    });

    it('after the step-1 close the confirm keeps "cannot be undone": the Admin\'s finish really ends the result', async () => {
      asAdmin();
      stepOne('closed');
      api.view.mockReturnValue(of({ ...coreGreen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      const el = await open();
      await toConfirm(el);
      const confirm = text(el.querySelector('[role="alertdialog"]'));
      expect(confirm).toContain('This cannot be undone.');
      expect(confirm).not.toContain('keep editing');
    });

    it('RFA-R-2/R-3: round 1, step open, open fields: the warn step has "Review them", no "Finish anyway", and says Finish needs them approved or commented', async () => {
      stepOne('in_progress');
      api.view.mockReturnValue(of(coreGreen()));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(text(footer(el))).toContain('3 fields still need your review. Approve or comment on them to finish.');
      expect(byName(el, 'Review them')).toBeDefined();
      expect(byName(el, 'Finish anyway')).toBeUndefined();
      expect(text(footer(el))).not.toContain('Finish anyway');
    });

    it('RFA-R-2 (c): with the step not read (unknown) the warn step has no "Finish anyway" either, for an assessor (no acting role: the exception is the Admin\'s)', async () => {
      api.view.mockReturnValue(of(coreGreen()));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(byName(el, 'Review them')).toBeDefined();
      expect(byName(el, 'Finish anyway')).toBeUndefined();
    });

    // Exception (design 7, Santi 2026-12-19, T-5a attempt-2 gate): an acting Admin whose step read ended without a step is shown
    // the core-only list ("unknown = closed"); with that list empty the warn step keeps "Finish anyway" so the server's 409 can
    // still name the fields. The click-through to that 409 is in `changes/round-one-finish-all-fields, T-5`.
    it('RFA-R-2 exception: an acting Admin with an unknown step and no core field open keeps "Finish anyway" in round 1, with today\'s warning text', async () => {
      asAdmin();
      api.view.mockReturnValue(of({ ...coreGreen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(byName(el, 'Review them')).toBeDefined();
      expect(byName(el, 'Finish anyway')).toBeDefined();
      expect(text(footer(el))).toContain('3 fields still need your review.');
      expect(text(footer(el))).not.toContain('Approve or comment on');
      expect(footer(el).querySelector('[role="alert"]')).toBeNull();
    });

    it('after the step-1 close the Admin keeps "Finish anyway" and today\'s warning text in round 1', async () => {
      asAdmin();
      stepOne('closed');
      api.view.mockReturnValue(of({ ...coreGreen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(byName(el, 'Finish anyway')).toBeDefined();
      expect(text(footer(el))).toContain('3 fields still need your review.');
      expect(text(footer(el))).not.toContain('Approve or comment on');
    });

    it('after the sign-off the page stays writable, says it in a toast, and the notice lists who finished and who changed it later', async () => {
      stepOne('in_progress');
      api.view.mockReturnValue(of(allReviewed()));
      api.finish.mockReturnValue(of(summary({ signoffs: [signoff({ changedLaterBy: [{ id: 7, nickname: 'bob' }, { id: 8, nickname: 'eve' }] }), signoff({ id: 7, nickname: 'bob', signedAt: '2026-12-11T09:00:00.000Z' })] })));
      const el = await open();
      expect(el.querySelector('[data-testid="review-signoffs"]')).toBeNull();
      await toConfirm(el);
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(api.finish).toHaveBeenCalledTimes(1);
      expect(toasts.success).toHaveBeenCalledWith('Your review is marked as done. You can keep editing this result until step 1 closes.');
      const notice = el.querySelector('[data-testid="review-signoffs"]')!;
      expect(notice.getAttribute('role')).toBe('status');
      expect(text(notice)).toContain('Finished by mchen on 09 Dec 2026 · changed later by bob; eve');
      expect(text(notice)).toContain('Finished by bob on 11 Dec 2026');
      // Still writable: no read-only banner, the cards keep their buttons and Finish stays for a second sign-off.
      expect(el.querySelector('[data-testid="review-read-only"]')).toBeNull();
      expect(byName(el, 'Approve Description of Result')).toBeDefined();
      expect(byName(el, 'Finish assessment')).toBeDefined();
    });

    it('a write after the sign-off is allowed, and the signoffs of the answer replace the notice ("changed later by")', async () => {
      api.view.mockReturnValue(
        of({ ...coreGreen(), assessment: { status: 'pending' as const, assessedBy: [{ id: 7, nickname: 'bob' }], signoffs: [signoff({ id: 8, nickname: 'eve' })], finishedAt: null } }),
      );
      api.setValidations.mockReturnValue(of(summary({ signoffs: [signoff({ id: 8, nickname: 'eve', changedLaterBy: [{ id: ME, nickname: 'mchen' }] })] })));
      const el = await open();
      expect(text(el.querySelector('[data-testid="review-signoffs"]'))).toBe('Finished by eve on 09 Dec 2026');
      byName(el, 'Approve Description of Result')!.click();
      await settle();
      expect(api.setValidations).toHaveBeenCalledTimes(1);
      expect(text(el.querySelector('[data-testid="review-signoffs"]'))).toBe('Finished by eve on 09 Dec 2026 · changed later by mchen');
    });

    it('no notice when nobody signed off', async () => {
      const el = await open();
      expect(el.querySelector('[data-testid="review-signoffs"]')).toBeNull();
    });

    it('the header lists every reviewer in round 1 while the result is still open (FR-5)', async () => {
      api.view.mockReturnValue(
        of({ ...coreGreen(), assessment: { status: 'pending' as const, assessedBy: [{ id: 1, nickname: 'ana' }, { id: 2, nickname: 'bob' }], finishedAt: null } }),
      );
      const el = await open();
      expect(text(el)).toContain('Assessed by ana, bob');
    });
  });

  describe('FR-10: the Admin on a result not finished in round 1', () => {
    const notFinished = (over: Partial<AssessmentView> = {}): AssessmentView => {
      const base = coreGreen();
      return { ...base, header: { ...base.header, status: 'not_finished' }, actingRoles: ['ASSESSOR', 'LEAD_ASSESSOR'], actingRole: 'ASSESSOR', ...over };
    };

    it('shows the banner and "Release as is" to an Admin; nobody else, and no other status, gets them', async () => {
      asAdmin();
      api.view.mockReturnValue(of(notFinished()));
      const el = await open();
      const banner = el.querySelector('[data-testid="review-not-finished"]')!;
      expect(banner.getAttribute('role')).toBe('status');
      expect(text(banner)).toContain('Not finished in round 1 — review the remaining fields and finish, or release it as is.');
      expect(byName(banner, 'Release as is')).toBeDefined();
    });

    it('not for a caller who is not an Admin', async () => {
      api.view.mockReturnValue(of(notFinished()));
      const el = await open();
      expect(el.querySelector('[data-testid="review-not-finished"]')).toBeNull();
    });

    it('not on a result in any other status', async () => {
      asAdmin();
      api.view.mockReturnValue(of(notFinished({ header: { ...coreGreen().header, status: 'pending' } })));
      const el = await open();
      expect(el.querySelector('[data-testid="review-not-finished"]')).toBeNull();
    });

    it('"Release as is" opens the confirmation first: no call until it is confirmed, none when it is cancelled', async () => {
      asAdmin();
      api.view.mockReturnValueOnce(of(notFinished()));
      const el = await open();
      byName(el, 'Release as is')!.click();
      await settle();
      expect(document.body.textContent).toContain('Release as is?');
      expect(document.body.textContent).toContain('This cannot be undone.');
      expect(api.releaseAsIs).not.toHaveBeenCalled();

      inDialog(el, 'Cancel')!.click();
      await settle();
      expect(api.releaseAsIs).not.toHaveBeenCalled();

      byName(el, 'Release as is')!.click();
      await settle();
      api.view.mockReturnValueOnce(
        of({ ...notFinished(), header: { ...notFinished().header, status: 'quality_assessed' as const }, writable: false, readOnlyReason: 'finished' as const }),
      );
      inDialog(el, 'Release as is')!.click();
      await settle();
      expect(api.releaseAsIs).toHaveBeenCalledTimes(1);
      expect(api.releaseAsIs).toHaveBeenCalledWith(29, 9890);
      expect(toasts.success).toHaveBeenCalledWith('Released as is: the result is now Quality Assessed.');
      expect(el.querySelector('[data-testid="review-not-finished"]')).toBeNull();
    });

    it('409 ASSESSMENT_NOT_UNFINISHED (finished or carried meanwhile): the page reads the result again and says why', async () => {
      asAdmin();
      api.view.mockReturnValueOnce(of(notFinished()));
      api.releaseAsIs.mockReturnValueOnce(refusal(409, 'ASSESSMENT_NOT_UNFINISHED', 'raw server text'));
      const el = await open();
      byName(el, 'Release as is')!.click();
      await settle();
      api.view.mockReturnValueOnce(of({ ...notFinished(), header: { ...notFinished().header, status: 'quality_assessed' as const } }));
      inDialog(el, 'Release as is')!.click();
      await settle();
      expect(toasts.error).toHaveBeenCalledWith('This result is no longer "Not finished in round 1". The page now shows it as it is.');
      expect(api.view).toHaveBeenCalledTimes(2);
      expect(el.querySelector('[data-testid="review-not-finished"]')).toBeNull();
    });

    it('409 ASSESSMENT_FIELDS_UNREVIEWED on the Admin\'s finish: names the fields, each a link, and the result stays', async () => {
      asAdmin();
      stepOne('closed');
      api.view.mockReturnValue(of(notFinished()));
      api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELDS_UNREVIEWED', 'raw server text', ['general.description']));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      byName(el, 'Finish anyway')!.click();
      await settle();
      expect(text(el.querySelector('[role="alertdialog"]'))).toContain('The result becomes');
      byName(footerOf(el), 'Finish assessment')!.click();
      await settle();
      const alert = footerOf(el).querySelector('[role="alert"]')!;
      expect(text(alert)).toBe('Review or comment on this field, or release the result as is: Description of Result.');
      expect(byName(footerOf(el), 'Go to Description of Result')).toBeDefined();
      expect(byName(el, 'Release as is')).toBeDefined();
    });
    const footerOf = (el: Element) => el.querySelector('qa-review-footer')!;
  });

  describe('FR-11, FR-12: the Lead with the all scope', () => {
    const own = comment({
      id: 8201,
      fieldKey: 'geo.regions',
      author: { id: 14, nickname: 'lea' },
      body: 'Check the regions against the evidence.',
      stepPosition: 3,
      round: 2,
      decision: null,
      decidable: true,
      choices: ['escalate'],
    });
    /** Round 2, not finished in round 1: Regions (non-core, listed) and Countries (non-core, not listed) take a write. */
    const allScope = (): AssessmentView => {
      const base = roundTwoViewFixture();
      const sections = base.sections.map((s) => ({
        ...s,
        fields: [
          ...s.fields.map((f) => (f.key === 'geo.regions' ? { ...f, actionable: true, notReviewedInRoundOne: true, comments: [own] } : f)),
          field({ key: 'geo.countries', label: 'Countries', core: false, actionable: true, effectiveValidated: true, validated: true, thread: [] }),
        ],
      }));
      return { ...base, leadScope: 'all', header: { ...base.header, reviewerRole: 'LEAD_ASSESSOR' as const }, sections };
    };
    const ownBlock = (el: Element, label: string) => card(el, label).querySelector('[data-testid="lead-own"]');
    const escalate = { decision: 'escalate' as const, body: 'TPB.', decidedAt: '2026-11-25T11:00:00.000Z' };

    it('every Assessed field takes a validation and a comment; only the listed fields carry "Not reviewed in round 1"', async () => {
      api.view.mockReturnValue(of(allScope()));
      const el = await open();
      expect(byName(el, 'Approve Regions')).toBeDefined();
      expect(byName(el, 'Add comment for Countries') ?? byName(el, 'Undo approval of Countries')).toBeDefined();
      expect(text(card(el, 'Regions'))).toContain('Not reviewed in round 1');
      expect(text(card(el, 'Countries'))).not.toContain('Not reviewed in round 1');
      expect(text(card(el, 'Title of Result'))).not.toContain('Not reviewed in round 1');
      expect(text(card(el, 'Description of Result'))).not.toContain('Not reviewed in round 1');
    });

    it('with the core scope a non-core field stays context: no button, no tag', async () => {
      api.view.mockReturnValue(of(roundTwoViewFixture()));
      const el = await open();
      expect(byName(el, 'Approve Regions')).toBeUndefined();
      expect(text(card(el, 'Regions'))).not.toContain('Not reviewed in round 1');
    });

    it('"Escalate to TPB" is offered on a core field and never on a non-core one, whatever the server lists in choices (§ 7.7)', async () => {
      api.view.mockReturnValue(of(allScope()));
      const el = await open();
      const coreOwn = ownBlock(el, 'Description of Result')!;
      expect(buttons(coreOwn).some((b) => text(b) === 'Escalate to TPB')).toBe(true);
      const nonCoreOwn = ownBlock(el, 'Regions')!;
      expect(text(nonCoreOwn)).toContain('Check the regions against the evidence.');
      expect(buttons(nonCoreOwn).some((b) => text(b) === 'Escalate to TPB')).toBe(false);
    });

    it('Check all, with a core field escalated, sends the grey non-core fields of the scope too', async () => {
      const view = withThread({ decision: escalate }, [], withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false }), allScope()));
      api.view.mockReturnValue(of(view));
      const el = await open();
      approveAll(el)!.click();
      await settle();
      expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.title', 'geo.regions'] });
    });

    it('a grey non-core field blocks Finish, and the reason says "field" and where escalation is possible', async () => {
      api.view.mockReturnValue(of(withThread({ decision: escalate }, [], allScope())));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      byName(el, 'Finish anyway')!.click();
      await settle();
      const alert = el.querySelector('qa-review-footer [role="alert"]')!;
      expect(text(alert)).toBe('Validate this field first (a core field can be escalated to the TPB instead): Regions.');
      expect(byName(el.querySelector('qa-review-footer')!, 'Finish assessment')!.hasAttribute('disabled')).toBe(true);
    });

    it('with the core scope the same grey non-core field blocks nothing', async () => {
      api.view.mockReturnValue(of(withThread({ decision: escalate })));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(el.querySelector('qa-review-footer [role="alert"]')).toBeNull();
    });
  });

  // @akili-spec changes/reopen-step-one (T-10, client part; FR-6): a round-1 result Reporting locked again after a reopen.
  describe('reopen-step-one FR-6: a re-locked round-1 result shows what the program changed in Reporting', () => {
    const AT = '2026-12-14T09:30:00.000Z';
    const TAG = 'Changed in Reporting Tool on 14 Dec 2026';
    /** The fixture's first section, with `changes` laid on its fields by key and `extra` fields appended. */
    const relocked = (changes: Readonly<Record<string, Partial<AssessmentField>>>, extra: readonly AssessmentField[] = []): AssessmentView => {
      const base = viewFixture({ round: 1 });
      const [general, ...rest] = base.sections;
      return { ...base, sections: [{ ...general, fields: [...general.fields.map((f) => ({ ...f, ...changes[f.key] })), ...extra] }, ...rest] };
    };

    it('the tag and "Now in Reporting" on an Assessed card and on a View only card; nothing on a field that did not change', async () => {
      api.view.mockReturnValue(
        of(
          relocked({
            'general.title': { actionable: true, changedInReporting: { detectedAt: AT, value: 'Seed systems for maize and beans' } },
            'general.result_code': { actionable: false, changedInReporting: { detectedAt: AT, value: 9891 } },
          }),
        ),
      );
      const el = await open();
      const title = card(el, 'Title of Result');
      expect(text(title)).toContain(TAG);
      expect(text(title)).toContain('Now in Reporting: Seed systems for maize and beans');
      // The value QA assessed stays the card's value, and the field is still the assessor's to review.
      expect(text(title)).toContain('Seed systems for maize');
      expect(byName(title, 'Undo approval of Title of Result')).toBeDefined();
      const code = card(el, 'Result code');
      expect(text(code)).toContain('View only');
      expect(text(code)).toContain(TAG);
      expect(text(code)).toContain('Now in Reporting: 9891');
      const description = card(el, 'Description of Result');
      expect(text(description)).not.toContain('Changed in Reporting Tool');
      expect(text(description)).not.toContain('Now in Reporting');
    });

    it('Reporting down: the tag shows without the "Now in Reporting" line', async () => {
      api.view.mockReturnValue(of(relocked({ 'general.title': { actionable: true, changedInReporting: { detectedAt: AT } } })));
      const el = await open();
      const title = card(el, 'Title of Result');
      expect(text(title)).toContain(TAG);
      expect(text(title)).not.toContain('Now in Reporting');
    });

    it('an empty field Reporting does not require is on the page once the program filled it in Reporting', async () => {
      const optional = (key: string, label: string, over: Partial<AssessmentField> = {}) =>
        field({ key, label, mode: 'view', required: false, value: null, ...over });
      api.view.mockReturnValue(
        of(relocked({}, [optional('general.lead_contact', 'Lead contact'), optional('general.partners_note', 'Partners note', { changedInReporting: { detectedAt: AT, value: 'Added after the release' } })])),
      );
      const el = await open();
      // F-033 still hides the empty optional field nobody changed.
      expect(card(el, 'Lead contact')).toBeUndefined();
      const note = card(el, 'Partners note');
      expect(note).toBeDefined();
      expect(text(note)).toContain(TAG);
      expect(text(note)).toContain('Now in Reporting: Added after the release');
    });
  });

  // @akili-spec changes/round-one-finish-all-fields
  // RFA-R-2, DD-3, DD-6: the round-1 footer names every shown Assessed field in the words of the sign-off; "release as is"
  // (an Admin-only action) only appears for a step KNOWN to be closed.
  describe('changes/round-one-finish-all-fields, T-5: the round-1 Finish block and its words', () => {
    const footer = (el: Element) => el.querySelector('qa-review-footer')!;
    const toConfirm = async (el: HTMLElement) => {
      byName(el, 'Finish assessment')!.click();
      await settle();
      byName(el, 'Finish anyway')?.click();
      await settle();
    };
    /** Every Assessed field approved but the non-core description, which stays grey with no comment. */
    const descriptionOpen = (over: Partial<AssessmentView> = {}): AssessmentView => {
      const base = coreGreen();
      return {
        ...base,
        sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.mode === 'assessed' && f.key !== 'general.description' ? { ...f, validated: true } : f)) })),
        ...over,
      };
    };

    // T-5a (amendment 2026-12-19): with an Assessed field still open the round-1 page stops at the warn step while step 1 is
    // open or unknown: there is no "Finish anyway" to reach the confirm, so the warn step carries the words AND the links (RFA-R-2).
    it('round 1 step open, the non-core description open: Finish stops at the warn step, which names the field and links to it (no "Finish anyway", no confirm, no finish call)', async () => {
      stepOne('in_progress');
      api.view.mockReturnValue(of(descriptionOpen()));
      const el = await open();
      await toConfirm(el);
      expect(text(footer(el))).toContain('1 field still needs your review. Approve or comment on it to finish.');
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Approve or comment on this field first: Description of Result.');
      expect(byName(footer(el), 'Go to Description of Result')).toBeDefined();
      expect(byName(footer(el), 'Review them')).toBeDefined();
      expect(byName(footer(el), 'Finish anyway')).toBeUndefined();
      expect(el.querySelector('[role="alertdialog"]')).toBeNull();
      expect(api.finish).not.toHaveBeenCalled();
      byName(footer(el), 'Go to Description of Result')!.click();
      await settle();
      expect(document.activeElement?.id).toBe('review-field-general.description');
    });

    it('step 1 not known (the step list says nothing): the same warn step, with the name and the link, no "Finish anyway"', async () => {
      api.view.mockReturnValue(of(descriptionOpen()));
      const el = await open();
      await toConfirm(el);
      expect(text(footer(el))).toContain('1 field still needs your review. Approve or comment on it to finish.');
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Approve or comment on this field first: Description of Result.');
      expect(byName(footer(el), 'Go to Description of Result')).toBeDefined();
      expect(byName(footer(el), 'Finish anyway')).toBeUndefined();
      expect(el.querySelector('[role="alertdialog"]')).toBeNull();
    });

    it('approving one of two open fields drops it from the warn step list without a reload', async () => {
      stepOne('in_progress');
      const base = descriptionOpen();
      // Description (General information) and Regions (Geography) are the two open fields.
      api.view.mockReturnValue(of({ ...base, sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.key === 'geo.regions' ? { ...f, validated: false } : f)) })) }));
      const el = await open();
      await toConfirm(el);
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Approve or comment on these fields first: Description of Result, Regions.');
      expect(byName(footer(el), 'Go to Regions')).toBeDefined();
      // The write answers with the whole green set: every Assessed field but Regions is green once Description is approved.
      const greens = base.sections.flatMap((sec) => sec.fields).filter((f) => f.mode === 'assessed' && f.key !== 'geo.regions').map((f) => ({ fieldKey: f.key, validated: true }));
      api.setValidations.mockReturnValueOnce(of(summary({ validations: greens })));
      byName(el, 'Approve Description of Result')!.click();
      await settle();
      expect(api.view).toHaveBeenCalledTimes(1); // no reload
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Approve or comment on this field first: Regions.');
      expect(byName(footer(el), 'Go to Description of Result')).toBeUndefined();
      expect(byName(footer(el), 'Go to Regions')).toBeDefined();
      expect(text(footer(el))).toContain('1 field still needs your review.');
    });

    it('the footer after the step-1 close keeps the core-only list and its words (the Admin\'s Finish after the close)', async () => {
      asAdmin();
      stepOne('closed');
      const base = coreGreen();
      api.view.mockReturnValue(
        of({
          ...base,
          sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.key === 'toc.entries' ? { ...f, validated: false } : f)) })),
          actingRoles: ['ASSESSOR'],
          actingRole: 'ASSESSOR',
        }),
      );
      const el = await open();
      await toConfirm(el);
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Approve or comment this core field first: ToC contributions.');
    });

    // Exception to "no Finish anyway" (design 7, Santi 2026-12-19, T-5a attempt-2 gate; DD-6 fallback). An acting Admin whose step
    // read ended without a step sees the core-only list: with every core field green the page has nothing to name, so Finish
    // anyway stays and the server's 409 `ASSESSMENT_FIELDS_UNREVIEWED` names the non-core fields it asks.
    it('(a) an acting Admin, step unknown, core green, non-core grey: "Finish anyway" is there, and clicking through to Finish shows the server\'s 409 naming the fields', async () => {
      asAdmin();
      api.view.mockReturnValue(of({ ...descriptionOpen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELDS_UNREVIEWED', 'raw server text', ['general.description']));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(text(footer(el))).toContain('1 field still needs your review.');
      expect(text(footer(el))).not.toContain('Approve or comment on it to finish');
      expect(footer(el).querySelector('[role="alert"]')).toBeNull(); // the page names nothing: the core-only list is empty
      expect(byName(footer(el), 'Review them')).toBeDefined();
      byName(footer(el), 'Finish anyway')!.click();
      await settle();
      expect(el.querySelector('[role="alertdialog"]')).not.toBeNull();
      expect(byName(footer(el), 'Finish assessment')!.hasAttribute('disabled')).toBe(false);
      byName(footer(el), 'Finish assessment')!.click();
      await settle();
      expect(api.finish).toHaveBeenCalledTimes(1);
      const alert = text(footer(el).querySelector('[role="alert"]'));
      expect(alert).toBe('Approve or comment on this field first: Description of Result.');
      expect(alert).not.toMatch(/release/i);
      expect(byName(footer(el), 'Go to Description of Result')).toBeDefined();
    });

    it('(b) an acting Admin, step unknown, a core field grey: the warn step names it and links to it, with no "Finish anyway"', async () => {
      asAdmin();
      const base = coreGreen();
      api.view.mockReturnValue(
        of({
          ...base,
          sections: base.sections.map((sec) => ({ ...sec, fields: sec.fields.map((f) => (f.key === 'toc.entries' ? { ...f, validated: false } : f)) })),
          actingRoles: ['ASSESSOR'],
          actingRole: 'ASSESSOR',
        }),
      );
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Approve or comment on this field first: ToC contributions.');
      expect(byName(footer(el), 'Go to ToC contributions')).toBeDefined();
      expect(text(footer(el))).toContain('Approve or comment on them to finish.');
      expect(byName(footer(el), 'Review them')).toBeDefined();
      expect(byName(footer(el), 'Finish anyway')).toBeUndefined();
      expect(el.querySelector('[role="alertdialog"]')).toBeNull();
      expect(api.finish).not.toHaveBeenCalled();
    });

    it('(d) an acting Admin with the step KNOWN open never gets "Finish anyway", even with no core field open', async () => {
      asAdmin();
      stepOne('in_progress');
      api.view.mockReturnValue(of({ ...descriptionOpen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      const el = await open();
      byName(el, 'Finish assessment')!.click();
      await settle();
      expect(text(footer(el))).toContain('1 field still needs your review. Approve or comment on it to finish.');
      expect(byName(footer(el), 'Review them')).toBeDefined();
      expect(byName(footer(el), 'Finish anyway')).toBeUndefined();
    });

    it('409 ASSESSMENT_FIELDS_UNREVIEWED with the step UNKNOWN: reloads and names the fields in the round-one words, never "release as is"', async () => {
      // The page saw every field reviewed; the server refuses (a teammate withdrew a comment). No step list: signoffMode is on, step unknown.
      api.view.mockReturnValue(of(allReviewed()));
      api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELDS_UNREVIEWED', 'raw server text', ['general.description']));
      const el = await open();
      await toConfirm(el);
      api.view.mockReturnValueOnce(of(descriptionOpen()));
      byName(footer(el), 'Finish assessment')!.click();
      await settle();
      const alert = text(footer(el).querySelector('[role="alert"]'));
      expect(alert).toBe('Approve or comment on this field first: Description of Result.');
      expect(alert).not.toMatch(/release/i);
      expect(byName(footer(el), 'Go to Description of Result')).toBeDefined();
      expect(api.view).toHaveBeenCalledTimes(2);
    });

    it('409 with the step unknown also for an Admin acting whose step read failed (DD-6 fallback): the round-one words', async () => {
      asAdmin();
      api.timelines.mockReturnValue(throwError(() => new Error('down')));
      api.view.mockReturnValue(of({ ...allReviewed(), header: { ...coreGreen().header }, actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELDS_UNREVIEWED', 'raw server text', ['general.description']));
      const el = await open();
      expect(byName(el, 'Finish assessment')).toBeDefined(); // the read ended without a step: Finish is not left disabled
      await toConfirm(el);
      api.view.mockReturnValueOnce(of({ ...descriptionOpen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      byName(footer(el), 'Finish assessment')!.click();
      await settle();
      const alert = text(footer(el).querySelector('[role="alert"]'));
      expect(alert).toBe('Approve or comment on this field first: Description of Result.');
      expect(alert).not.toMatch(/release/i);
    });

    it('the Admin after the close (step KNOWN closed): the 409 keeps "or release the result as is"', async () => {
      asAdmin();
      stepOne('closed');
      api.view.mockReturnValue(of({ ...allReviewed(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELDS_UNREVIEWED', 'raw server text', ['general.description']));
      const el = await open();
      await toConfirm(el);
      api.view.mockReturnValueOnce(of({ ...descriptionOpen(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      byName(footer(el), 'Finish assessment')!.click();
      await settle();
      expect(text(footer(el).querySelector('[role="alert"]'))).toBe('Review or comment on this field, or release the result as is: Description of Result.');
    });

    it('DD-6: an acting Admin has no Finish while the step read is on its way, and has it once the read lands', async () => {
      asAdmin();
      const pending = new Subject<WorklistTimelines>();
      api.timelines.mockReturnValue(pending);
      api.view.mockReturnValue(of({ ...allReviewed(), actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' }));
      const el = await open();
      expect(byName(el, 'Finish assessment')).toBeUndefined();
      const step = { position: 1, name: 'Assessment', opensAt: '2026-12-01T00:00', closesAt: '2026-12-20T23:59', state: 'in_progress' as const };
      pending.next({ timelines: [{ id: 29, name: 'Official timeline 2026', kind: 'official', roles: ['ASSESSOR'], step, roleSteps: [{ ...step, role: 'ASSESSOR' }] }], defaultTimelineId: 29, timeZone: 'Europe/Rome' });
      pending.complete();
      await settle();
      expect(byName(el, 'Finish assessment')).toBeDefined();
    });
  });

  describe('mappers', () => {
    it('signoffLines: one line per signer, the others who changed it later after "changed later by"', () => {
      const view = viewFixture({
        assessment: { status: 'pending', assessedBy: [], signoffs: [signoff({ changedLaterBy: [{ id: 7, nickname: 'bob' }, { id: 8, nickname: 'eve', admin: true }] }), signoff({ id: 7, nickname: 'bob', signedAt: '2026-12-11T09:00:00.000Z' })], finishedAt: null },
      });
      expect(signoffLines(view)).toEqual(['Finished by mchen on 09 Dec 2026 · changed later by bob; Admin · eve', 'Finished by bob on 11 Dec 2026']);
    });

    it('signoffLines: none without a sign-off, and none in round 2', () => {
      expect(signoffLines(viewFixture())).toEqual([]);
      expect(signoffLines({ round: 2, assessment: { status: 'pending', assessedBy: [], signoffs: [signoff()], finishedAt: null } })).toEqual([]);
    });

    it('the banner of an ended result names every reviewer (T-11 reviewersLabel)', () => {
      const ended = viewFixture({
        writable: false,
        readOnlyReason: 'finished',
        assessment: { status: 'returned', assessedBy: [{ id: 1, nickname: 'ana' }, { id: 2, nickname: 'bob' }], finishedAt: NOW },
      });
      expect(toReviewVm(ended).banner).toBe('Finished by ana, bob on 09 Dec 2026.');
    });
  });
});
