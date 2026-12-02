import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { ActingRole, ActingRoleState } from '../../../core/api/acting-role';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { AssessmentView, CommentThread, QuickComment } from '../../../core/api/assessment.models';
import { AuthSession } from '../../../core/auth/auth-session';
import type { Assignment } from '../../../core/auth/auth.models';
import { Toasts } from '../../../core/http/toasts';
import { viewFixture } from './review.api-fixture';
import { ReviewStore, ownActingRole } from './review-store';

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

  beforeEach(async () => {
    api = makeApi();
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { user: signal({ id: 1 }) } },
      ],
    });
    acting = TestBed.inject(ActingRoleState);
    store = TestBed.inject(ReviewStore);
    await store.load('9890', '29');
  });

  it('reads only until the Admin picks a role, and offers the roles of the result', () => {
    expect(acting.pick()).toBeNull();
    expect(store.actingRoles()).toEqual(['ASSESSOR']);
    expect(store.actingRole()).toBeNull();
    expect(store.view()!.writable).toBe(false);
  });

  it('a pick is kept for this result and the view is read again, built for the role', async () => {
    await store.actAs('ASSESSOR');
    expect(acting.pick()).toEqual({ timelineId: 29, resultCode: 9890, role: 'ASSESSOR' });
    expect(api.view).toHaveBeenCalledTimes(2);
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
    expect(acting.pick()).toBeNull();
    expect(api.view).toHaveBeenCalledTimes(1);
  });

  it('quick comments follow the picked role', async () => {
    await store.actAs('ASSESSOR');
    await store.loadQuickComments();
    expect(api.quickComments).toHaveBeenCalledWith('ASSESSOR');
  });

  it('the pick never travels to another result', async () => {
    await store.actAs('ASSESSOR');
    await store.load('9891', '29');
    expect(acting.pick()).toBeNull();
  });

  it('leaving the page drops the pick', async () => {
    await store.actAs('ASSESSOR');
    store.ngOnDestroy();
    expect(acting.pick()).toBeNull();
  });
});

/**
 * F-035 (QA lead, 2026-12-02): an Admin who also holds a reviewer grant for the result's type opens it as that role,
 * not read only. A pure Admin still reads only. The "Act as" picker keeps working, Read only included.
 */
describe('ReviewStore: the Admin opens as the reviewer role she also holds (F-035)', () => {
  let acting: ActingRoleState;
  const makeApi = (offered: readonly ActingRole[], round: 1 | 2 = 1) => ({
    view: vi.fn<(t: number, c: number) => Observable<AssessmentView>>(() => {
      const role = acting.pick()?.role ?? null;
      return of(
        viewFixture({
          round,
          writable: role !== null,
          readOnlyReason: role === null ? 'admin_read_only' : null,
          actingRoles: [...offered],
          actingRole: role,
        }),
      );
    }),
    quickComments: vi.fn<(role: string) => Observable<readonly QuickComment[]>>(() => of([])),
    programResponses: vi.fn<(t: number, c: number) => Observable<readonly CommentThread[]>>(() => of([])),
  });

  const open = async (assignments: readonly Assignment[], offered: readonly ActingRole[] = ['ASSESSOR'], round: 1 | 2 = 1) => {
    const api = makeApi(offered, round);
    TestBed.configureTestingModule({
      providers: [
        ReviewStore,
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { user: signal({ id: 1, assignments }) } },
      ],
    });
    acting = TestBed.inject(ActingRoleState);
    const store = TestBed.inject(ReviewStore);
    await store.load('9890', '29');
    return { api, store };
  };

  it('an Admin with an Assessor grant for the type opens it as Assessor, writable, without a flash of read only', async () => {
    const { api, store } = await open([{ role: 'ADMIN' }, { role: 'ASSESSOR', resultTypeKey: 'policy_change' }]);
    expect(acting.pick()).toEqual({ timelineId: 29, resultCode: 9890, role: 'ASSESSOR' });
    expect(store.actingRole()).toBe('ASSESSOR');
    expect(store.view()!.writable).toBe(true);
    expect(api.view).toHaveBeenCalledTimes(2);
  });

  it('a pure Admin still reads only (no grant, no pick, one read)', async () => {
    const { api, store } = await open([{ role: 'ADMIN' }]);
    expect(acting.pick()).toBeNull();
    expect(store.view()!.readOnlyReason).toBe('admin_read_only');
    expect(api.view).toHaveBeenCalledTimes(1);
  });

  it('a grant for another result type does not count', async () => {
    const { store } = await open([{ role: 'ADMIN' }, { role: 'ASSESSOR', resultTypeKey: 'innovation_use' }]);
    expect(store.actingRole()).toBeNull();
  });

  it('a role the result does not offer is never picked', async () => {
    const { store } = await open([{ role: 'ADMIN' }, { role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }], ['ASSESSOR']);
    expect(store.actingRole()).toBeNull();
  });

  it('round 2: a Lead grant opens it as Lead Assessor', async () => {
    const { store } = await open([{ role: 'ADMIN' }, { role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }], ['LEAD_ASSESSOR'], 2);
    expect(store.actingRole()).toBe('LEAD_ASSESSOR');
  });

  it('holding both on a round-1 result: Assessor first; on round 2: Lead first', () => {
    const both: readonly Assignment[] = [
      { role: 'ASSESSOR', resultTypeKey: 'policy_change' },
      { role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' },
    ];
    const offered = (round: 1 | 2) =>
      viewFixture({ round, writable: false, readOnlyReason: 'admin_read_only', actingRoles: ['ASSESSOR', 'LEAD_ASSESSOR'], actingRole: null });
    expect(ownActingRole(offered(1), both)).toBe('ASSESSOR');
    expect(ownActingRole(offered(2), both)).toBe('LEAD_ASSESSOR');
  });

  it('the picker still goes back to Read only: the view read again stays read only (no new pick)', async () => {
    const { api, store } = await open([{ role: 'ADMIN' }, { role: 'ASSESSOR', resultTypeKey: 'policy_change' }]);
    await store.actAs(null);
    expect(api.view).toHaveBeenCalledTimes(3);
    expect(acting.pick()).toBeNull();
    expect(store.actingRole()).toBeNull();
    expect(store.view()!.readOnlyReason).toBe('admin_read_only');
  });
});
