// @akili-spec changes/lead-not-implemented-highlight
// QA-02 (a): the writes around the Lead's "Not implemented" (front contract of `changes/lead-not-implemented-highlight`
// § 1): the decision and its text, Check all beside it, Finish and its refusal, and what the end says.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, DecisionKind, DecisionResult, ValidationSummary, ValidationsBody, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { ReviewStore } from './review-store';
import { ESCALATE, NI, acceptedItem, leadView } from './review.not-implemented-fixture';
import { decisionResultFixture, threadItem, withField } from './review.round2-fixture';

const ME = 14;
const PPU_STEP_MISSING_TEXT =
  'This timeline has no PPU step, so a not-implemented comment cannot be sent on. Ask an administrator to add the PPU step, or clear the not-implemented decision.';

const summary = (over: Partial<ValidationSummary> = {}): ValidationSummary => ({ status: 'pending', assessedBy: [], finishedAt: null, validations: [], ...over });
const refusal = (status: number, code: string, message: string, fields?: readonly string[]) =>
  throwError(() => new ApiError({ status, code, message, ...(fields ? { fields } : {}) }));

/** The description marked not implemented, and the title grey with nothing on it (so Check all has something to send). */
const markedWithGreyTitle = (): AssessmentView =>
  withField('general.title', (f) => ({ ...f, effectiveValidated: false, carried: false }), leadView([acceptedItem({ decision: NI })]));

/** What a read answers once the Lead's review ended `escalated` and the result went straight to the PPU. */
const endedStraightToPpu = (): AssessmentView => {
  const view = leadView([acceptedItem({ state: 'not_implemented', decision: NI, decidable: false, choices: [] })]);
  return {
    ...view,
    writable: false,
    readOnlyReason: 'finished',
    assessment: { status: 'escalated', assessedBy: [{ id: ME, nickname: 'lea' }], finishedAt: '2026-12-16T12:00:00.000Z' },
    header: { ...view.header, status: 'pending_ppu' },
  };
};

class FakeApi {
  view = vi.fn<(timelineId: number, code: number, round?: 1 | 2) => Observable<AssessmentView>>(() => of(leadView([acceptedItem()])));
  timelines = vi.fn<() => Observable<WorklistTimelines>>(() => of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
  setValidations = vi.fn<(timelineId: number, code: number, body: ValidationsBody) => Observable<ValidationSummary>>(() => of(summary()));
  finish = vi.fn<(timelineId: number, code: number) => Observable<ValidationSummary>>(() => of(summary()));
  quickComments = vi.fn(() => of([]));
  programResponses = vi.fn(() => of([]));
  decide = vi.fn<(timelineId: number, code: number, commentId: number, decision: DecisionKind, body: string | null) => Observable<DecisionResult>>(() =>
    of(decisionResultFixture({ decision: NI, validations: [] })),
  );
  clearDecision = vi.fn<(timelineId: number, code: number, commentId: number) => Observable<DecisionResult>>(() =>
    of(decisionResultFixture({ decision: null, validations: [] })),
  );
}

describe('ReviewStore, QA-02 (a): the Lead marks a comment "Not implemented"', () => {
  let api: FakeApi;
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
  let store: ReviewStore;

  const field = (key: string) => store.view()!.sections.flatMap((s) => s.fields).find((f) => f.key === key)!;
  const loadWith = async (view: AssessmentView) => {
    api.view.mockReturnValue(of(view));
    await store.load('9890', '29');
    api.view.mockClear();
  };

  beforeEach(async () => {
    api = new FakeApi();
    toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: toasts },
        { provide: AuthSession, useValue: { user: signal({ id: ME }) } },
      ],
    });
    store = TestBed.inject(ReviewStore);
    await store.load('9890', '29');
    api.view.mockClear();
  });

  describe('the decision', () => {
    it('sends `not_implemented` with the trimmed text, paints it and reads the view again', async () => {
      api.view.mockReturnValueOnce(of(leadView([acceptedItem({ decision: NI })])));
      expect(await store.decide(41, 'not_implemented', '  Accepted, but the value is the same.  ')).toEqual({ ok: true });
      expect(api.decide).toHaveBeenCalledWith(29, 9890, 41, 'not_implemented', 'Accepted, but the value is the same.');
      expect(api.view).toHaveBeenCalledTimes(1);
      expect(field('general.description').thread![0].decision?.decision).toBe('not_implemented');
    });

    it('the text is required: empty or only spaces sends nothing and says why next to the control', async () => {
      for (const text of ['', '   ', '\n\t ']) {
        expect(await store.decide(41, 'not_implemented', text)).toEqual({ ok: false, message: 'Write a comment before saving the decision.' });
      }
      expect(store.decisionErrors().get(41)).toBe('Write a comment before saving the decision.');
      expect(api.decide).not.toHaveBeenCalled();
    });

    it('2,000 characters at most, as an escalate', async () => {
      expect(await store.decide(41, 'not_implemented', 'x'.repeat(2001))).toEqual({ ok: false, message: 'Keep the comment within 2,000 characters (it has 2,001).' });
      expect(api.decide).not.toHaveBeenCalled();
      api.view.mockReturnValueOnce(of(leadView([acceptedItem({ decision: NI })])));
      expect((await store.decide(41, 'not_implemented', 'x'.repeat(2000))).ok).toBe(true);
      expect(api.decide).toHaveBeenCalledTimes(1);
    });

    it('a second tap while it is on its way sends nothing (double tap safe)', async () => {
      const slow = new Subject<DecisionResult>();
      api.decide.mockReturnValueOnce(slow);
      const first = store.decide(41, 'not_implemented', 'Same value.');
      expect(store.deciding()).toEqual({ commentId: 41, action: 'decide' });
      expect((await store.decide(41, 'not_implemented', 'Same value.')).ok).toBe(false);
      expect((await store.decide(41, 'escalate', 'Changed my mind.')).ok).toBe(false);
      slow.next(decisionResultFixture({ decision: NI, validations: [] }));
      slow.complete();
      await first;
      expect(api.decide).toHaveBeenCalledTimes(1);
      expect(store.deciding()).toBeNull();
    });

    it('409 ASSESSMENT_DECISION_INVALID (not offered there any more): its message, and the view is read again', async () => {
      api.decide.mockReturnValueOnce(refusal(409, 'ASSESSMENT_DECISION_INVALID', 'raw server text'));
      await store.decide(41, 'not_implemented', 'Same value.');
      expect(store.decisionErrors().get(41)).toBe('This comment cannot take that decision now. The page now shows what it can take.');
      expect(api.view).toHaveBeenCalledTimes(1);
    });

    it('an agree refused beside a not-implemented comment says so in its own words (one server code for both highlights)', async () => {
      // The page did not know: after the refusal it reads the view, which shows the other comment marked not implemented.
      await loadWith(leadView([threadItem(), acceptedItem({ commentId: 42 })]));
      api.decide.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELD_ESCALATED', 'raw server text'));
      api.view.mockReturnValueOnce(of(leadView([threadItem({ choices: ['escalate'] }), acceptedItem({ commentId: 42, decision: NI })])));
      const outcome = await store.decide(41, 'agree_program', 'Right.');
      const message =
        'Another comment on this field is marked as not implemented, so you cannot agree with the program here. Escalate this one or clear that decision first.';
      expect(outcome).toEqual({ ok: false, message });
      expect(store.decisionErrors().get(41)).toBe(message);
    });
  });

  describe('Approve all beside a not-implemented field', () => {
    it('leaves the not-implemented field out: it goes by keys with the other grey fields', async () => {
      await loadWith(markedWithGreyTitle());
      expect(store.approveAllCount()).toBe(1);
      await store.setAllValidated(true);
      expect(api.setValidations).toHaveBeenCalledWith(29, 9890, { validated: true, fieldKeys: ['general.title'] });
    });

    it('nothing left but a not-implemented field: sends nothing and says so, without calling it escalated', async () => {
      await loadWith(leadView([acceptedItem({ decision: NI })]));
      expect(await store.setAllValidated(true)).toBe(false);
      expect(api.setValidations).not.toHaveBeenCalled();
      expect(toasts.info).toHaveBeenCalledWith('Every core field is already approved or marked as not implemented.');
      expect(store.approveAllHint()).toBe('Every core field is already approved or marked as not implemented.');
    });

    it('both kinds left: the message names both', async () => {
      await loadWith(
        withField(
          'general.title',
          (f) => ({ ...f, effectiveValidated: false, carried: false, thread: [threadItem({ commentId: 44, decision: ESCALATE })] }),
          leadView([acceptedItem({ decision: NI })]),
        ),
      );
      expect(await store.setAllValidated(true)).toBe(false);
      expect(toasts.info).toHaveBeenCalledWith('Every core field is already approved, escalated to TPB or marked as not implemented.');
    });

    it('a green write refused on a field the page shows as not implemented says so next to the field', async () => {
      await loadWith(leadView([acceptedItem({ decision: NI })]));
      api.setValidations.mockReturnValueOnce(refusal(409, 'ASSESSMENT_FIELD_ESCALATED', 'raw server text'));
      await store.setValidated('general.description', true);
      expect(store.fieldErrors().get('general.description')).toBe('This field is marked as not implemented, so it cannot be approved.');
      expect(toasts.error).not.toHaveBeenCalled();
    });
  });

  describe('Finish review', () => {
    it('409 ASSESSMENT_PPU_STEP_MISSING: the server\'s message, nothing ended, and the view is read again', async () => {
      await loadWith(leadView([acceptedItem({ decision: NI })]));
      api.finish.mockReturnValueOnce(refusal(409, 'ASSESSMENT_PPU_STEP_MISSING', PPU_STEP_MISSING_TEXT));
      // The step is gone: the server offers the choice no more.
      api.view.mockReturnValueOnce(of(leadView([acceptedItem({ decision: NI, choices: ['escalate'] })])));
      const outcome = await store.finish();
      expect(outcome).toMatchObject({ ok: false, message: PPU_STEP_MISSING_TEXT, code: 'ASSESSMENT_PPU_STEP_MISSING' });
      expect(api.view).toHaveBeenCalledTimes(1);
      expect(store.view()!.writable).toBe(true);
      expect(store.finishing()).toBe(false);
      expect(toasts.success).not.toHaveBeenCalled();
    });

    it('ended `escalated` with the result at Pending PPU: the toast says Pending PPU, never "Pending for TPB review"', async () => {
      await loadWith(leadView([acceptedItem({ decision: NI })]));
      api.finish.mockReturnValueOnce(of(summary({ status: 'escalated', assessedBy: [{ id: ME, nickname: 'lea' }], finishedAt: '2026-12-16T12:00:00.000Z' })));
      api.view.mockReturnValueOnce(of(endedStraightToPpu()));
      expect(await store.finish()).toEqual({ ok: true });
      expect(toasts.success).toHaveBeenCalledWith('Assessment finished: Pending PPU.');
      expect(toasts.success).not.toHaveBeenCalledWith('Assessment finished: Pending for TPB review.');
    });

    it('a second Finish while one is on its way sends nothing', async () => {
      await loadWith(leadView([acceptedItem({ decision: NI })]));
      const slow = new Subject<ValidationSummary>();
      api.finish.mockReturnValueOnce(slow);
      const first = store.finish();
      expect((await store.finish()).ok).toBe(false);
      slow.next(summary());
      slow.complete();
      await first;
      expect(api.finish).toHaveBeenCalledTimes(1);
    });
  });

  describe('the Round 2 tab of an Admin (front contract § 4: no TPB route from the status alone)', () => {
    it('ended `escalated` with not-implemented decisions and no escalate: straight to the PPU', async () => {
      await loadWith(endedStraightToPpu());
      expect(store.roundTwoStraightToPpu()).toBe(true);
    });

    it('with an escalate on the result, or while the review is open: not said', async () => {
      const ended = endedStraightToPpu();
      await loadWith(withField('general.title', (f) => ({ ...f, thread: [threadItem({ commentId: 44, decision: ESCALATE, decidable: false, choices: [] })] }), ended));
      expect(store.roundTwoStraightToPpu()).toBe(false);
      await loadWith(leadView([acceptedItem({ decision: NI })]));
      expect(store.roundTwoStraightToPpu()).toBe(false);
    });

    it('the server says Pending for TPB review (the Lead escalated an own comment the Admin reads without its decision): not said', async () => {
      const ended = endedStraightToPpu();
      await loadWith({ ...ended, header: { ...ended.header, status: 'pending_tpb_review' } });
      expect(store.roundTwoStraightToPpu()).toBe(false);
    });
  });
});
