// @akili-spec assessment/step-1-assessment
// An Admin acting as Assessor: the page must know where step 1 stands as soon as the view is ready, not only after Finish,
// because the planned-result hiding (and F-033) must not apply once step 1 is closed (the server then asks every Assessed field).
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, WorklistTimelines } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { field, viewFixture } from './review.api-fixture';
import { ReviewStore } from './review-store';

/** Yes to the ToC Yes/No, so the No-branch question `toc.narrative` does not apply while step 1 is open. */
const adminYes = (): AssessmentView => {
  const v = viewFixture({ writable: true, readOnlyReason: null, actingRoles: ['ASSESSOR'], actingRole: 'ASSESSOR' });
  return {
    ...v,
    sections: v.sections.map((s) =>
      s.key === 'theory_of_change' ? { ...s, fields: [...s.fields, field({ key: 'toc.narrative', label: 'Narrative', value: 'Text' })] } : s,
    ),
  };
};
const steps = (state: 'in_progress' | 'closed'): WorklistTimelines => {
  const step = { position: 1, name: 'Assessment', opensAt: '2026-12-01T00:00', closesAt: '2026-12-20T23:59', state };
  return { timelines: [{ id: 29, name: 'Official timeline 2026', kind: 'official', roles: ['ADMIN'], step, roleSteps: [] }], defaultTimelineId: 29, timeZone: 'Europe/Rome' };
};
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('ReviewStore: step 1 is read when the Admin acting page opens', () => {
  let timelines: ReturnType<typeof vi.fn<(all?: boolean) => Observable<WorklistTimelines>>>;
  let store: ReviewStore;
  const cards = () => store.vm()!.sections.find((s) => s.isToc)!.toc!.groups.flatMap((g) => g.items).map((c) => c.id);

  const setup = async (answer: Observable<WorklistTimelines>) => {
    timelines = vi.fn(() => answer);
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        {
          provide: AssessmentApi,
          useValue: {
            view: vi.fn(() => of(adminYes())),
            timelines,
            programResponses: vi.fn<() => Observable<readonly CommentThread[]>>(() => of([])),
          },
        },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { user: signal({ id: 1 }) } },
      ],
    });
    store = TestBed.inject(ReviewStore);
    await store.load('9890', '29');
    await flush();
  };

  it('step 1 open: after the load the questions the Yes does not ask are hidden, with no Finish pressed', async () => {
    await setup(of(steps('in_progress')));
    expect(timelines).toHaveBeenCalledTimes(1);
    expect(store.stepOne()?.state).toBe('in_progress');
    expect(cards()).not.toContain('toc.narrative');
  });

  it('step 1 closed: nothing is hidden', async () => {
    await setup(of(steps('closed')));
    expect(cards()).toContain('toc.narrative');
  });

  it('the step list cannot be read: nothing is hidden (the Admin is taken for the closed case)', async () => {
    await setup(throwError(() => new Error('down')));
    expect(store.stepOne()).toBeNull();
    expect(cards()).toContain('toc.narrative');
  });

  it('while the step list is on its way nothing is hidden, and Finish asking again reads it once', async () => {
    const pending = new Subject<WorklistTimelines>();
    await setup(pending);
    expect(cards()).toContain('toc.narrative');
    await store.loadStepOne();
    expect(timelines).toHaveBeenCalledTimes(1);
    pending.next(steps('in_progress'));
    pending.complete();
    await flush();
    expect(cards()).not.toContain('toc.narrative');
  });
});

// @akili-spec changes/round-one-finish-all-fields
// DD-6: an acting Admin's round-1 Finish waits while the step read is on its way, and the wait ends on EVERY exit of the read.
describe('ReviewStore: "step read pending" (changes/round-one-finish-all-fields, DD-6)', () => {
  let store: ReviewStore;
  let timelines: ReturnType<typeof vi.fn<(all?: boolean) => Observable<WorklistTimelines>>>;
  let view: ReturnType<typeof vi.fn<(timeline: number, code: number) => Observable<AssessmentView>>>;

  const acting = (): AssessmentView => adminYes();
  const notActing = (): AssessmentView => viewFixture({ writable: true, readOnlyReason: null });
  const setup = (...answers: Observable<WorklistTimelines>[]) => {
    timelines = vi.fn<(all?: boolean) => Observable<WorklistTimelines>>();
    answers.forEach((a) => timelines.mockReturnValueOnce(a));
    view = vi.fn<(timeline: number, code: number) => Observable<AssessmentView>>(() => of(acting()));
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: { view, timelines, programResponses: vi.fn<() => Observable<readonly CommentThread[]>>(() => of([])) } },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { user: signal({ id: 1 }) } },
      ],
    });
    store = TestBed.inject(ReviewStore);
  };
  const canFinish = () => store.vm()!.canFinish;

  it('set before the view is ready: Finish is off while the read is on its way, on once it lands (step open)', async () => {
    const pending = new Subject<WorklistTimelines>();
    setup(pending);
    await store.load('9890', '29');
    expect(store.state()).toBe('ready');
    expect(store.stepReadPending()).toBe(true);
    expect(canFinish()).toBe(false);
    pending.next(steps('in_progress'));
    pending.complete();
    await flush();
    expect(store.stepReadPending()).toBe(false);
    expect(store.stepOne()?.state).toBe('in_progress');
    expect(canFinish()).toBe(true);
  });

  it('step not found in the list (no step 1 for the caller): the flag is cleared and Finish is on', async () => {
    setup(of({ timelines: [{ id: 29, name: 'Official timeline 2026', kind: 'official', roles: ['ADMIN'], step: null, roleSteps: [] }], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
    await store.load('9890', '29');
    await flush();
    expect(store.stepOne()).toBeNull();
    expect(store.stepReadPending()).toBe(false);
    expect(canFinish()).toBe(true);
  });

  it('the timeline is not in the list at all: the flag is cleared and Finish is on', async () => {
    setup(of({ timelines: [], defaultTimelineId: 29, timeZone: 'Europe/Rome' }));
    await store.load('9890', '29');
    await flush();
    expect(store.stepReadPending()).toBe(false);
    expect(canFinish()).toBe(true);
  });

  it('the read fails: the flag is cleared and Finish is on (the server decides)', async () => {
    const failing = new Subject<WorklistTimelines>();
    setup(failing);
    await store.load('9890', '29');
    expect(canFinish()).toBe(false);
    failing.error(new Error('down'));
    await flush();
    expect(store.stepOne()).toBeNull();
    expect(store.stepReadPending()).toBe(false);
    expect(canFinish()).toBe(true);
  });

  it('the page moved to another result before the read came back (`!still`): the old read leaves the new result\'s flag alone', async () => {
    const first = new Subject<WorklistTimelines>();
    setup(first);
    await store.load('9890', '29');
    expect(store.stepReadPending()).toBe(true);
    // Another result, not an Admin acting: nothing is read for it, so nothing is waited for.
    view.mockReturnValueOnce(of(notActing()));
    await store.load('9891', '29');
    expect(store.stepReadPending()).toBe(false);
    first.next(steps('in_progress'));
    first.complete();
    await flush();
    expect(store.stepReadPending()).toBe(false);
    expect(canFinish()).toBe(true);
  });

  it('the page moved to another acting result: the old read does not clear that result\'s own wait', async () => {
    const first = new Subject<WorklistTimelines>();
    const second = new Subject<WorklistTimelines>();
    setup(first, second);
    await store.load('9890', '29');
    await store.load('9891', '29');
    expect(store.stepReadPending()).toBe(true);
    first.next(steps('in_progress'));
    first.complete();
    await flush();
    expect(store.stepReadPending()).toBe(true);
    expect(canFinish()).toBe(false);
    second.next(steps('in_progress'));
    second.complete();
    await flush();
    expect(store.stepReadPending()).toBe(false);
    expect(canFinish()).toBe(true);
  });

  it('reset on result change: a new load starts with no wait, whatever the last read was doing', async () => {
    const stuck = new Subject<WorklistTimelines>();
    setup(stuck);
    await store.load('9890', '29');
    expect(store.stepReadPending()).toBe(true);
    view.mockReturnValueOnce(of(notActing()));
    const next = store.load('9891', '29');
    expect(store.stepReadPending()).toBe(false);
    await next;
    expect(store.stepReadPending()).toBe(false);
  });

  it('a load that throws before the view lands leaves no wait behind', async () => {
    setup();
    view.mockReturnValueOnce(throwError(() => Object.assign(new Error('boom'), { status: 500 })));
    await store.load('9890', '29');
    expect(store.state()).toBe('error');
    expect(store.stepReadPending()).toBe(false);
  });

  it('an assessor who is not an Admin acting never waits (no step read on load)', async () => {
    setup();
    view.mockReturnValue(of(notActing()));
    await store.load('9890', '29');
    expect(store.stepReadPending()).toBe(false);
    expect(canFinish()).toBe(true);
    expect(timelines).not.toHaveBeenCalled();
  });

  it('round 2 never waits', async () => {
    setup();
    view.mockReturnValue(of({ ...acting(), round: 2 as const }));
    await store.load('9890', '29');
    expect(store.stepReadPending()).toBe(false);
    expect(timelines).not.toHaveBeenCalled();
  });

  it('the Finish press asking for the step while the first read is on its way does not clear the wait early', async () => {
    const pending = new Subject<WorklistTimelines>();
    setup(pending);
    await store.load('9890', '29');
    await store.loadStepOne();
    expect(timelines).toHaveBeenCalledTimes(1);
    expect(store.stepReadPending()).toBe(true);
    pending.next(steps('closed'));
    pending.complete();
    await flush();
    expect(store.stepReadPending()).toBe(false);
  });
});
