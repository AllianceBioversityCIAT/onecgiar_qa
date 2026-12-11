import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { WritableSignal, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthSession } from '../auth/auth-session';
import { UserProfile } from '../auth/auth.models';
import { APP_CONFIG } from '../config/app-config';
import { requestSafetyInterceptor } from '../http/request-safety.interceptor';
import { Toasts } from '../http/toasts';
import { reviewerLabel, reviewersLabel } from './acting-role';
import { ReviewerNames, provideReviewerNames } from './reviewer-names';
import type { UserSummary } from './users.models';

const API = 'https://api.test/api/v1';
const meta = { requestId: 'r', timestamp: 't' };

const ADMIN: UserProfile = { id: 5, email: 'admin@cgiar.org', firstName: 'Carla', lastName: 'Admin', authSource: 'custom', assignments: [{ role: 'ADMIN' }] };
const ASSESSOR: UserProfile = { id: 1064, email: 'ca@cgiar.org', firstName: 'Camila', lastName: 'Arango', authSource: 'custom', assignments: [{ role: 'ASSESSOR', resultTypeKey: 'innovation_development' }] };

const summary = (id: number, firstName: string | null, lastName: string | null, nickname: string | null): UserSummary => ({
  id,
  email: `u${id}@cgiar.org`,
  firstName,
  lastName,
  nickname,
  accountType: 'custom',
  status: 'active',
  lastSignInAt: null,
  invitation: 'none',
  roles: [],
  programs: 'all',
  exclusions: [],
});
const TEAM = [summary(1060, 'Mariagiulia', 'Mariani', 'Assessor MC'), summary(1064, 'Camila', 'Arango', 'Assessor CA'), summary(8, null, null, null)];

/**
 * F-055 (Yeck, 11-dic-2026): the QA Admin sees the name of who assessed beside the alias. The names come from the
 * Admin's own users list (`GET /users`, ADMIN only), read once per session; nobody else ever gets them.
 */
describe('ReviewerNames (F-055)', () => {
  let http: HttpTestingController;
  let user: WritableSignal<UserProfile | null>;
  let toasts: { error: ReturnType<typeof vi.fn> };

  /** `app`: started by `provideReviewerNames()` as `app.config.ts` does, with no page asking for it. */
  const setup = (who: UserProfile | null, start: 'page' | 'app' = 'page') => {
    user = signal(who);
    toasts = { error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([requestSafetyInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
        { provide: AuthSession, useValue: { user, isSignedIn: () => user() !== null } },
        { provide: Toasts, useValue: toasts },
        ...(start === 'app' ? [provideReviewerNames()] : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    if (start === 'page') TestBed.inject(ReviewerNames);
    TestBed.tick();
  };
  const usersCall = (): TestRequest => http.expectOne((r) => r.method === 'GET' && r.url === `${API}/users`);
  /** The resource hands its first value over in a microtask. */
  const settle = async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  };
  const flushTeam = async (req: TestRequest) => {
    req.flush({ success: true, data: TEAM, meta: { ...meta, page: { nextCursor: null } } });
    await settle();
  };

  afterEach(() => http.verify());

  it('an Admin reads every user once (inactive and guests too) and sees "First Last (alias)"', async () => {
    setup(ADMIN);
    const req = usersCall();
    expect(req.request.params.get('status')).toBe('all');
    expect(req.request.params.get('population')).toBe('all');
    await flushTeam(req);
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Mariagiulia Mariani (Assessor MC)');
    expect(reviewersLabel([{ id: 1064, nickname: 'Assessor CA' }, { id: 8, nickname: null }])).toBe('Camila Arango (Assessor CA), Assessor #8');
    // A person missing from the list (created after the load) keeps the label of before.
    expect(reviewerLabel({ id: 2000, nickname: 'Assessor NN' })).toBe('Assessor NN');
  });

  it('starts with the app (app.config.ts): the Admin gets the names on any page, with no page asking', async () => {
    setup(ADMIN, 'app');
    await flushTeam(usersCall());
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Mariagiulia Mariani (Assessor MC)');
  });

  it('one load per session: a second page asking for the names reads no list again', async () => {
    setup(ADMIN);
    await flushTeam(usersCall());
    TestBed.inject(ReviewerNames);
    TestBed.tick();
    http.expectNone(`${API}/users`);
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Mariagiulia Mariani (Assessor MC)');
  });

  it('while the list is on its way the label is the one of before, and it updates by itself when it lands', async () => {
    setup(ADMIN);
    const req = usersCall();
    const label = TestBed.runInInjectionContext(() => computed(() => reviewerLabel({ id: 1060, nickname: 'Assessor MC' })));
    expect(label()).toBe('Assessor MC');
    await flushTeam(req);
    expect(label()).toBe('Mariagiulia Mariani (Assessor MC)');
  });

  it('a failed load keeps the label of before, silently: no toast', async () => {
    setup(ADMIN);
    usersCall().flush({ success: false, error: { status: 500, code: 'INTERNAL', message: 'Boom' }, meta }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Assessor MC');
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('a viewer who is not an Admin never asks for the list and sees no names', async () => {
    setup(ASSESSOR);
    await settle();
    http.expectNone(`${API}/users`);
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Assessor MC');
    expect(reviewerLabel({ id: 8, nickname: null })).toBe('Assessor #8');
  });

  it('the names leave with the Admin: signed out, or another user in the same tab, sees none', async () => {
    setup(ADMIN);
    await flushTeam(usersCall());
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Mariagiulia Mariani (Assessor MC)');
    user.set(null);
    TestBed.tick();
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Assessor MC');
    user.set(ASSESSOR);
    TestBed.tick();
    http.expectNone(`${API}/users`);
    expect(reviewerLabel({ id: 1060, nickname: 'Assessor MC' })).toBe('Assessor MC');
  });
});
