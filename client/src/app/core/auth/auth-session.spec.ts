// @akili-spec bugfix/sign-out-stuck-shell
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { APP_CONFIG } from '../config/app-config';
import { ApiError } from '../http/api-envelope';
import { FULL_PAGE_LOAD } from '../navigation/page-load-recovery';
import { authInterceptor } from './auth.interceptor';
import { AuthSession } from './auth-session';
import { API, err, ok, session, setupAuthTesting, tick } from './auth-testing';
import { PENDING_REDIRECT_KEY } from './deep-link';
import { TokenStore } from './token-store';

describe('AuthSession', () => {
  let http: ReturnType<typeof setupAuthTesting>;
  let auth: AuthSession;

  beforeEach(() => {
    http = setupAuthTesting();
    auth = TestBed.inject(AuthSession);
  });
  afterEach(() => http.verify());

  describe('startup', () => {
    it('recovers the session with the refresh cookie and stores nothing in the browser', async () => {
      const done = auth.bootstrap();
      const req = http.expectOne(`${API}/auth/session/refresh`);
      expect(req.request.withCredentials).toBe(true);
      req.flush(ok(session('tok-start')));
      await done;
      expect(auth.status()).toBe('authenticated');
      expect(TestBed.inject(TokenStore).accessToken()).toBe('tok-start');
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
    });

    it('a page that never uses this session starts signed out: no refresh call, nothing read or written in the browser', async () => {
      auth.startAnonymous();
      http.expectNone(`${API}/auth/session/refresh`);
      await auth.ready();
      expect(auth.status()).toBe('anonymous');
      expect(auth.user()).toBeNull();
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
    });

    it('starting signed out does nothing once the session started the normal way', async () => {
      const done = auth.bootstrap();
      http.expectOne(`${API}/auth/session/refresh`).flush(ok(session('tok-start')));
      await done;
      auth.startAnonymous();
      expect(auth.status()).toBe('authenticated');
    });

    it('a 401 means anonymous, not an error banner', async () => {
      const done = auth.bootstrap();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(401, 'AUTH_SESSION_MISSING'), { status: 401, statusText: 'x' });
      await done;
      expect(auth.status()).toBe('anonymous');
      expect(auth.startupError()).toBeNull();
    });

    it('a network failure resolves the status and reports the problem', async () => {
      const done = auth.bootstrap();
      http.expectOne(`${API}/auth/session/refresh`).error(new ProgressEvent('error'));
      await done;
      expect(auth.status()).toBe('anonymous');
      expect(auth.startupError()?.code).toBe('CLIENT_NETWORK_ERROR');
    });
  });

  describe('sign-in', () => {
    it('two quick submits make exactly one request', async () => {
      const a = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
      const b = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
      expect(a).toBe(b);
      http.expectOne(`${API}/auth/login`).flush(ok(session()));
      await a;
      expect(auth.isSignedIn()).toBe(true);
      expect(auth.signingIn()).toBe(false);
    });

    it('first login: challenge, then new password gives the session', async () => {
      const login = auth.signIn({ email: 'new@cgiar.org', password: 'temp' });
      http
        .expectOne(`${API}/auth/login`)
        .flush(ok({ challenge: 'NEW_PASSWORD_REQUIRED', session: 'chal-1' }));
      await login;
      expect(auth.pendingChallenge()?.email).toBe('new@cgiar.org');
      expect(auth.isSignedIn()).toBe(false);

      const done = auth.completeNewPassword('Secret123');
      const req = http.expectOne(`${API}/auth/complete-new-password`);
      expect(req.request.body).toEqual({
        email: 'new@cgiar.org',
        newPassword: 'Secret123',
        session: 'chal-1',
      });
      req.flush(ok(session()));
      await done;
      expect(auth.isSignedIn()).toBe(true);
      expect(auth.pendingChallenge()).toBeNull();
    });

    it('an expired challenge sends the user back to the first step', async () => {
      const login = auth.signIn({ email: 'new@cgiar.org', password: 'temp' });
      http
        .expectOne(`${API}/auth/login`)
        .flush(ok({ challenge: 'NEW_PASSWORD_REQUIRED', session: 'chal-1' }));
      await login;
      const done = auth.completeNewPassword('Secret123');
      http
        .expectOne(`${API}/auth/complete-new-password`)
        .flush(err(401, 'AUTH_CHALLENGE_EXPIRED'), { status: 401, statusText: 'x' });
      await expect(done).rejects.toBeInstanceOf(ApiError);
      expect(auth.pendingChallenge()).toBeNull();
    });
  });

  describe('refresh', () => {
    it('concurrent callers share one request', async () => {
      const a = auth.refresh();
      const b = auth.refresh();
      expect(a).toBe(b);
      http.expectOne(`${API}/auth/session/refresh`).flush(ok(session('tok-2')));
      expect(await a).toBe('renewed');
    });

    it('a 401 ends the session', async () => {
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(401, 'AUTH_SESSION_EXPIRED'), { status: 401, statusText: 'x' });
      expect(await p).toBe('ended');
      expect(auth.status()).toBe('anonymous');
    });

    it('a network blip or 503 keeps the session', async () => {
      const start = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
      http.expectOne(`${API}/auth/login`).flush(ok(session()));
      await start;
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(503, 'AUTH_SERVICE_UNAVAILABLE'), { status: 503, statusText: 'x' });
      expect(await p).toBe('unavailable');
      expect(auth.isSignedIn()).toBe(true);
    });
  });

  describe('admission refusals (back contract, 16-Oct-2026)', () => {
    const signedIn = async () => {
      const start = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
      http.expectOne(`${API}/auth/login`).flush(ok(session()));
      await start;
    };

    it.each([
      [403, 'AUTH_USER_INACTIVE'],
      [403, 'AUTH_NO_ACTIVE_ROLES'],
      [403, 'AUTH_USER_NOT_REGISTERED'],
      [409, 'AUTH_EMAIL_CONFLICT'],
      [409, 'USERS_DUPLICATE_USER'],
    ])('a %i %s on refresh ends the session and keeps the server message', async (status, code) => {
      await signedIn();
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(status, code, 'Your account is not active.'), { status, statusText: 'x' });
      expect(await p).toBe('ended');
      expect(auth.isSignedIn()).toBe(false);
      expect(auth.sessionEndReason()?.message).toBe('Your account is not active.');
    });

    it('a 403 on Origin keeps the session (the server keeps the cookies)', async () => {
      await signedIn();
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(403, 'AUTH_ORIGIN_NOT_ALLOWED'), { status: 403, statusText: 'x' });
      expect(await p).toBe('unavailable');
      expect(auth.isSignedIn()).toBe(true);
      expect(auth.sessionEndReason()).toBeNull();
    });

    it('a gateway 403 without our envelope keeps the session', async () => {
      await signedIn();
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush('<html>Forbidden</html>', { status: 403, statusText: 'Forbidden' });
      expect(await p).toBe('unavailable');
      expect(auth.isSignedIn()).toBe(true);
    });

    it('at startup an admission refusal is a reason to show, not a "service did not answer" banner', async () => {
      const start = auth.bootstrap();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(403, 'AUTH_NO_ACTIVE_ROLES', 'You have no active roles.'), {
          status: 403,
          statusText: 'x',
        });
      await start;
      expect(auth.status()).toBe('anonymous');
      expect(auth.startupError()).toBeNull();
      expect(auth.sessionEndReason()?.message).toBe('You have no active roles.');
    });

    it('a new sign-in clears the old reason', async () => {
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush(err(403, 'AUTH_USER_INACTIVE'), { status: 403, statusText: 'x' });
      await p;
      await signedIn();
      expect(auth.sessionEndReason()).toBeNull();
    });
  });

  describe('sign-out', () => {
    it('ends the local session even when the server cannot be reached', async () => {
      const start = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
      http.expectOne(`${API}/auth/login`).flush(ok(session()));
      await start;
      localStorage.setItem('qa.prefs', 'keep-me');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      const done = auth.signOut();
      const req = http.expectOne(`${API}/auth/session/logout`);
      expect(req.request.withCredentials).toBe(true);
      req.error(new ProgressEvent('error'));
      await done;
      await tick();

      expect(auth.status()).toBe('anonymous');
      expect(TestBed.inject(TokenStore).accessToken()).toBeNull();
      expect(navigate).toHaveBeenCalledWith('/login');
      expect(localStorage.getItem('qa.prefs')).toBe('keep-me');
    });
  });

  describe('review fixes (15-Oct-2026)', () => {
    const signedIn = async () => {
      const start = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
      http.expectOne(`${API}/auth/login`).flush(ok(session()));
      await start;
    };

    it('a 502 on refresh keeps the session (only 401 ends it)', async () => {
      await signedIn();
      const p = auth.refresh();
      http
        .expectOne(`${API}/auth/session/refresh`)
        .flush('<html>Bad gateway</html>', { status: 502, statusText: 'x' });
      expect(await p).toBe('unavailable');
      expect(auth.isSignedIn()).toBe(true);
    });

    it('a refresh answer that arrives after sign-out does not revive the session', async () => {
      await signedIn();
      const pending = auth.refresh();
      const out = auth.signOut();
      http.expectOne(`${API}/auth/session/logout`).flush(null, { status: 204, statusText: 'x' });
      await out;
      http.expectOne(`${API}/auth/session/refresh`).flush(ok(session('late')));
      expect(await pending).toBe('ended');
      expect(auth.status()).toBe('anonymous');
      expect(TestBed.inject(TokenStore).accessToken()).toBeNull();
    });

    it('a sign-out that could not reach the server is finished on the next start, not revived', async () => {
      await signedIn();
      const out = auth.signOut();
      http.expectOne(`${API}/auth/session/logout`).error(new ProgressEvent('error'));
      await out;
      expect(sessionStorage.getItem('qa.pendingLogout')).toBe('1');

      TestBed.resetTestingModule();
      http = setupAuthTesting();
      sessionStorage.setItem('qa.pendingLogout', '1');
      auth = TestBed.inject(AuthSession);
      const boot = auth.bootstrap();
      http.expectOne(`${API}/auth/session/logout`).flush(null, { status: 204, statusText: 'x' });
      await boot;
      http.expectNone(`${API}/auth/session/refresh`);
      expect(auth.status()).toBe('anonymous');
      expect(sessionStorage.getItem('qa.pendingLogout')).toBeNull();
    });
  });
});

@Component({ template: '' })
class Blank {}

/** What a deploy leaves behind for an old tab: the code of the login page cannot be fetched. */
const LOGIN_CHUNK_GONE = new TypeError('Failed to fetch dynamically imported module: login');

describe('AuthSession leaving for the login page', () => {
  let http: HttpTestingController;
  let auth: AuthSession;
  let load: ReturnType<typeof vi.fn>;

  /**
   * The real router, with no navigation error handler: the sign-out path must reach the login screen on
   * its own (the handler's guarded reload is refused in some tabs, e.g. when sessionStorage is blocked).
   */
  function boot(loginLoads: boolean): void {
    sessionStorage.clear();
    localStorage.clear();
    load = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          loginLoads
            ? { path: 'login', component: Blank }
            : { path: 'login', loadComponent: () => Promise.reject(LOGIN_CHUNK_GONE) },
          { path: '**', component: Blank },
        ]),
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
        { provide: FULL_PAGE_LOAD, useValue: load },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthSession);
  }

  const signedIn = async () => {
    const start = auth.signIn({ email: 'ana@cgiar.org', password: 'x' });
    http.expectOne(`${API}/auth/login`).flush(ok(session()));
    await start;
  };

  /** Settles a promise into a value so an assertion on the spy can come first. */
  const settle = (p: Promise<void>) =>
    p.then(
      () => 'resolved',
      (error: unknown) => error,
    );

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  describe('the login page code cannot be loaded', () => {
    beforeEach(() => boot(false));

    it('sign-out still ends on a full page load of /login and does not reject', async () => {
      await signedIn();
      const outcome = settle(auth.signOut());
      http.expectOne(`${API}/auth/session/logout`).flush(null, { status: 204, statusText: 'x' });

      const result = await outcome;
      expect(load).toHaveBeenCalledExactlyOnceWith('/login');
      expect(result).toBe('resolved');
      expect(auth.status()).toBe('anonymous');
    });

    it('does the same when sessionStorage is blocked', async () => {
      await signedIn();
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      const outcome = settle(auth.signOut());
      http.expectOne(`${API}/auth/session/logout`).flush(null, { status: 204, statusText: 'x' });

      const result = await outcome;
      expect(load).toHaveBeenCalledExactlyOnceWith('/login');
      expect(result).toBe('resolved');
    });

    it('still calls the server logout, and before the full page load', async () => {
      await signedIn();
      const outcome = settle(auth.signOut());
      const logout = http.expectOne(`${API}/auth/session/logout`);
      expect(logout.request.withCredentials).toBe(true);
      expect(load).not.toHaveBeenCalled();
      logout.flush(null, { status: 204, statusText: 'x' });

      const result = await outcome;
      expect(load).toHaveBeenCalledExactlyOnceWith('/login');
      expect(result).toBe('resolved');
    });

    it('a session expiry keeps the deep link and ends on a full page load of /login', async () => {
      await signedIn();
      await TestBed.inject(Router).navigateByUrl('/results?x=1');
      const outcome = settle(auth.expire());

      const result = await outcome;
      expect(sessionStorage.getItem(PENDING_REDIRECT_KEY)).toBe('/results?x=1');
      expect(load).toHaveBeenCalledExactlyOnceWith('/login');
      expect(result).toBe('resolved');
      expect(auth.status()).toBe('anonymous');
    });
  });

  describe('the login page code loads (control)', () => {
    beforeEach(() => boot(true));

    it('sign-out navigates to /login and does no full page load', async () => {
      await signedIn();
      const done = auth.signOut();
      http.expectOne(`${API}/auth/session/logout`).flush(null, { status: 204, statusText: 'x' });
      await done;

      expect(TestBed.inject(Router).url).toBe('/login');
      expect(load).not.toHaveBeenCalled();
    });
  });
});
