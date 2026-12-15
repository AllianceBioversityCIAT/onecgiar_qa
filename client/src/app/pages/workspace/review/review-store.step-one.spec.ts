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
