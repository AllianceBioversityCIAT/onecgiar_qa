import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '../../../core/http/api-envelope';
import { ActingRole, ActingRoleState } from '../../../core/api/acting-role';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { Toasts } from '../../../core/http/toasts';
import { viewFixture } from './review.api-fixture';
import { ReviewStore } from './review-store';

/** What the server answers an Admin: read only with no role, writable as the role it sent. */
const adminView = (actingRole: 'ASSESSOR' | null): AssessmentView =>
  viewFixture({
    writable: actingRole !== null,
    readOnlyReason: actingRole === null ? 'admin_read_only' : null,
    actingRoles: ['ASSESSOR'],
    actingRole,
  });

describe('ReviewStore: the Admin acting as a reviewer (admin/acts-as-reviewer)', () => {
  let acting: ActingRoleState;
  let store: ReviewStore;
  const makeApi = () => ({
    // The fake transport answers as the server would for the header the interceptor would send.
    view: vi.fn<(t: number, c: number) => Observable<AssessmentView>>(() =>
      of(adminView(acting.pick()?.role === 'ASSESSOR' ? 'ASSESSOR' : null)),
    ),
    quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
    programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
  });
  let api: ReturnType<typeof makeApi>;
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    api = makeApi();
    toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: toasts },
        { provide: AuthSession, useValue: { user: signal({ id: 1 }) } },
      ],
    });
    acting = TestBed.inject(ActingRoleState);
    store = TestBed.inject(ReviewStore);
    await store.load('9890', '29');
  });

  it('opens as the offered reviewer role, and offers the roles of the result', () => {
    expect(acting.pick()).toEqual({ timelineId: 29, resultCode: 9890, role: 'ASSESSOR' });
    expect(store.actingRoles()).toEqual(['ASSESSOR']);
    expect(store.actingRole()).toBe('ASSESSOR');
    expect(store.view()!.writable).toBe(true);
  });

  it('a pick is kept for this result and the view is read again, built for the role', async () => {
    // Read only first: this drops the default pick that load() made, then the pick is made again by hand.
    await store.actAs(null);
    await store.actAs('ASSESSOR');
    expect(acting.pick()).toEqual({ timelineId: 29, resultCode: 9890, role: 'ASSESSOR' });
    expect(api.view).toHaveBeenCalledTimes(4);
    expect(store.actingRole()).toBe('ASSESSOR');
    expect(store.view()!.writable).toBe(true);
    expect(store.switchingRole()).toBe(false);
  });

  it('back to Read only drops the role', async () => {
    await store.actAs('ASSESSOR');
    await store.actAs(null);
    expect(acting.pick()).toBeNull();
    expect(store.actingRole()).toBeNull();
  });

  it('refuses a role the result does not offer', async () => {
    await store.actAs('LEAD_ASSESSOR');
    expect(acting.pick()?.role).toBe('ASSESSOR');
    expect(api.view).toHaveBeenCalledTimes(2);
  });

  it('quick comments follow the picked role', async () => {
    await store.actAs('ASSESSOR');
    await store.loadQuickComments();
    expect(api.quickComments).toHaveBeenCalledWith('ASSESSOR');
  });

  it('a role switch whose read fails (500) goes back to the role on screen and says why', async () => {
    await store.actAs(null);
    api.view.mockReturnValueOnce(throwError(() => new ApiError({ status: 500, code: 'INTERNAL', message: 'Something went wrong on our side.' })));
    await store.actAs('ASSESSOR');
    expect(acting.pick()).toBeNull();
    expect(store.actingRole()).toBeNull();
    expect(toasts.error).toHaveBeenCalledWith('Something went wrong on our side.');
  });

  it('a read again that fails (500) is said in a toast: the view GET is silent, so the store says it', async () => {
    api.view.mockReturnValueOnce(throwError(() => new ApiError({ status: 500, code: 'INTERNAL', message: 'Something went wrong on our side.' })));
    await store.refresh();
    expect(toasts.error).toHaveBeenCalledWith('Something went wrong on our side.');
    expect(store.view()).not.toBeNull();
  });

  it('the pick never travels to another result', async () => {
    await store.load('9891', '29');
    expect(acting.pick()).toEqual({ timelineId: 29, resultCode: 9891, role: 'ASSESSOR' });
  });

  it('leaving the page drops the pick', async () => {
    await store.actAs('ASSESSOR');
    store.ngOnDestroy();
    expect(acting.pick()).toBeNull();
  });
});

/**
 * admin-default-act-as-assessor (FR-1..FR-3): every Admin opens a result as the round's offered reviewer role, with
 * no grant needed. "Read only" in the picker stays a choice for that result.
 */
describe("ReviewStore: the Admin opens as the round's offered reviewer role (admin-default-act-as-assessor)", () => {
  let acting: ActingRoleState;
  type ReadLog = { state: string | undefined; painted: AssessmentView | null | undefined }[];
  const makeApi = (
    offered: readonly ActingRole[],
    round: 1 | 2,
    readOnlyReason: 'admin_read_only' | null,
    seen: () => ReviewStore | undefined,
    log: ReadLog,
  ) => ({
    // The fake answers by the pick the interceptor would send as the header, as the server does.
    view: vi.fn<(t: number, c: number) => Observable<AssessmentView>>(() => {
      // What the page would show at the moment of each read.
      log.push({ state: seen()?.state(), painted: seen()?.view() });
      const role = acting.pick()?.role ?? null;
      return of(
        viewFixture({
          round,
          writable: role !== null || readOnlyReason === null,
          readOnlyReason: role === null ? readOnlyReason : null,
          actingRoles: [...offered],
          actingRole: role,
        }),
      );
    }),
    quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
    programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
  });

  const open = async (offered: readonly ActingRole[], round: 1 | 2 = 1, readOnlyReason: 'admin_read_only' | null = 'admin_read_only') => {
    // The API fake reads the store lazily (it logs the page state on each view call), so it gets a holder.
    const ref: { store?: ReviewStore } = {};
    const log: ReadLog = [];
    const api = makeApi(offered, round, readOnlyReason, () => ref.store, log);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { user: signal({ id: 1 }) } },
      ],
    });
    acting = TestBed.inject(ActingRoleState);
    const store = TestBed.inject(ReviewStore);
    ref.store = store;
    await store.load('9890', '29');
    return { api, store, log };
  };

  it('a pure Admin on round 1 opens as Assessor, writable, without a flash of read only', async () => {
    const { api, store, log } = await open(['ASSESSOR']);
    expect(acting.pick()).toEqual({ timelineId: 29, resultCode: 9890, role: 'ASSESSOR' });
    expect(store.actingRole()).toBe('ASSESSOR');
    expect(store.view()!.writable).toBe(true);
    expect(api.view).toHaveBeenCalledTimes(2);
    // Both reads happen while the page is still loading with nothing painted: the read-only view never shows.
    expect(log).toEqual([
      { state: 'loading', painted: null },
      { state: 'loading', painted: null },
    ]);
    expect(store.state()).toBe('ready');
  });

  it('round 2 offering both opens as Lead Assessor; round 1 with the same offer opens as Assessor', async () => {
    const r2 = await open(['LEAD_ASSESSOR', 'ASSESSOR'], 2);
    expect(r2.store.actingRole()).toBe('LEAD_ASSESSOR');
    const r1 = await open(['LEAD_ASSESSOR', 'ASSESSOR'], 1);
    expect(r1.store.actingRole()).toBe('ASSESSOR');
  });

  it('round 1 offering only Lead Assessor opens as Lead Assessor', async () => {
    const { store } = await open(['LEAD_ASSESSOR'], 1);
    expect(store.actingRole()).toBe('LEAD_ASSESSOR');
  });

  it('an offer of only TPB stays read only, one read', async () => {
    const { api, store } = await open(['TPB']);
    expect(acting.pick()).toBeNull();
    expect(store.view()!.readOnlyReason).toBe('admin_read_only');
    expect(api.view).toHaveBeenCalledTimes(1);
  });

  it('nothing offered stays read only, one read', async () => {
    const { api, store } = await open([]);
    expect(acting.pick()).toBeNull();
    expect(store.actingRole()).toBeNull();
    expect(api.view).toHaveBeenCalledTimes(1);
  });

  it('a caller the server already reads as a reviewer gets no pick', async () => {
    const { api } = await open(['ASSESSOR'], 1, null);
    expect(acting.pick()).toBeNull();
    expect(api.view).toHaveBeenCalledTimes(1);
  });

  it('back to Read only after the default pick stays read only: 3 reads, no new pick (FR-2)', async () => {
    const { api, store } = await open(['ASSESSOR']);
    await store.actAs(null);
    expect(api.view).toHaveBeenCalledTimes(3);
    expect(acting.pick()).toBeNull();
    expect(store.actingRole()).toBeNull();
    expect(store.view()!.readOnlyReason).toBe('admin_read_only');
  });
});
