// @akili-spec bugfix/sign-out-stuck-shell
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, ROUTES, provideRouter } from '@angular/router';
import { appConfig } from '../../app.config';
import { AuthSession } from '../auth/auth-session';
import { UnsavedChanges } from '../forms/unsaved-changes';
import { FULL_PAGE_LOAD, PageLoadRecovery, isPageLoadError } from './page-load-recovery';

const KEY = 'qa.pageLoadRetry';
const FAILED_IMPORT = new TypeError('Failed to fetch dynamically imported module: https://qa.test/chunk-ABC.js');

describe('isPageLoadError', () => {
  it.each([
    ['Chrome / Edge', 'Failed to fetch dynamically imported module: https://qa.test/chunk-ABC.js'],
    ['Firefox', 'error loading dynamically imported module: https://qa.test/chunk-ABC.js'],
    ['Safari', 'Importing a module script failed.'],
  ])('is true for the %s text of a failed dynamic import', (_browser, message) => {
    expect(isPageLoadError(new TypeError(message))).toBe(true);
  });

  it('is false for a guard bug whose message only contains "import" (as in "important")', () => {
    expect(isPageLoadError(new TypeError("Cannot read properties of undefined (reading 'important')"))).toBe(false);
  });

  it('is false when the error is not a TypeError, or not an error at all', () => {
    expect(isPageLoadError(new Error('Failed to fetch dynamically imported module'))).toBe(false);
    expect(isPageLoadError(null)).toBe(false);
  });
});

describe('PageLoadRecovery', () => {
  let load: ReturnType<typeof vi.fn>;

  /** A fresh app instance over the same sessionStorage (what a full page load gives). */
  function newInstance(platform: 'browser' | 'server' = 'browser'): PageLoadRecovery {
    TestBed.resetTestingModule();
    load = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: PLATFORM_ID, useValue: platform },
        { provide: FULL_PAGE_LOAD, useValue: load },
      ],
    });
    return TestBed.inject(PageLoadRecovery);
  }

  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  describe('reload (guarded)', () => {
    it('does the full load and remembers the URL', () => {
      const recovery = newInstance();
      expect(recovery.reload('/results')).toBe(true);
      expect(load).toHaveBeenCalledExactlyOnceWith('/results');
      expect(sessionStorage.getItem(KEY)).toBe('/results');
    });

    it('refuses the same URL again after the page restarted (no loop)', () => {
      expect(newInstance().reload('/results')).toBe(true);
      const afterRestart = newInstance();
      expect(afterRestart.reload('/results')).toBe(false);
      expect(load).not.toHaveBeenCalled();
    });

    it('refuses when sessionStorage is blocked (no guard possible)', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      expect(newInstance().reload('/results')).toBe(false);
      expect(load).not.toHaveBeenCalled();
    });

    it('refuses a second load while one is under way', () => {
      const recovery = newInstance();
      expect(recovery.reload('/results')).toBe(true);
      expect(recovery.reload('/cycle')).toBe(false);
      expect(load).toHaveBeenCalledOnce();
    });
  });

  describe('forceLoad (unguarded)', () => {
    it('loads once, ignores the stored key, and does nothing while a load is under way', () => {
      sessionStorage.setItem(KEY, '/login');
      const recovery = newInstance();
      recovery.forceLoad('/login');
      recovery.forceLoad('/login');
      expect(load).toHaveBeenCalledExactlyOnceWith('/login');
    });
  });

  describe('loop-guard reset', () => {
    it('clears the key when the stored URL finally loads, keeps it for another URL', async () => {
      newInstance();
      const router = TestBed.inject(Router);
      sessionStorage.setItem(KEY, '/results');

      await router.navigateByUrl('/cycle');
      expect(sessionStorage.getItem(KEY)).toBe('/results');

      await router.navigateByUrl('/results');
      expect(sessionStorage.getItem(KEY)).toBeNull();
    });
  });

  describe('server render', () => {
    it('never loads a page on the server', () => {
      const recovery = newInstance('server');
      expect(recovery.reload('/results')).toBe(false);
      recovery.forceLoad('/login');
      expect(load).not.toHaveBeenCalled();
    });
  });
});

describe('router navigation error handler (the app config wiring)', () => {
  let load: ReturnType<typeof vi.fn>;
  let signedIn: boolean;

  function boot(): Router {
    TestBed.resetTestingModule();
    load = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        // Registered first so these test routes sit before the app's `**` redirect.
        {
          provide: ROUTES,
          multi: true,
          useValue: [
            { path: 'broken-page', loadComponent: () => Promise.reject(FAILED_IMPORT) },
            { path: 'broken-area', loadChildren: () => Promise.reject(FAILED_IMPORT) },
            {
              path: 'guard-bug',
              canActivate: [
                () => {
                  throw new TypeError("Cannot read properties of undefined (reading 'important')");
                },
              ],
              children: [],
            },
          ],
        },
        ...appConfig.providers,
        { provide: FULL_PAGE_LOAD, useValue: load },
        {
          provide: AuthSession,
          useValue: {
            isSignedIn: () => signedIn,
            bootstrap: async () => {
              // No session work in this test.
            },
            startAnonymous: async () => {
              // No session work in this test.
            },
          },
        },
      ],
    });
    return TestBed.inject(Router);
  }

  const navigate = (router: Router, url: string) => router.navigateByUrl(url).catch(() => false);

  beforeEach(() => {
    signedIn = true;
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('a page whose code cannot be loaded gets a full page load of that URL', async () => {
    const router = boot();
    await navigate(router, '/broken-page');
    expect(load).toHaveBeenCalledExactlyOnceWith('/broken-page');
  });

  it('a guard that throws another error does not trigger a full page load', async () => {
    const router = boot();
    await navigate(router, '/guard-bug');
    expect(load).not.toHaveBeenCalled();
  });

  it('the same URL failing again after the load does not load again', async () => {
    await navigate(boot(), '/broken-page');
    expect(load).toHaveBeenCalledOnce();
    const afterRestart = boot();
    await navigate(afterRestart, '/broken-page');
    expect(load).not.toHaveBeenCalled();
  });

  describe('unsaved work on a page that fails before its guards (loadChildren)', () => {
    it('the user declines: nothing is loaded and the work stays', async () => {
      const router = boot();
      TestBed.inject(UnsavedChanges).register(() => true);
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await navigate(router, '/broken-area');
      expect(confirm).toHaveBeenCalledOnce();
      expect(load).not.toHaveBeenCalled();
    });

    it('the user accepts: the browser leave prompt is switched off, then the page is loaded', async () => {
      const router = boot();
      TestBed.inject(UnsavedChanges).register(() => true);
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      let promptedAtLoad: boolean | undefined;
      load.mockImplementation(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        promptedAtLoad = event.defaultPrevented;
      });
      await navigate(router, '/broken-area');
      expect(load).toHaveBeenCalledExactlyOnceWith('/broken-area');
      expect(promptedAtLoad).toBe(false);
    });
  });

  it('signed out: no confirmation is asked, the page is loaded', async () => {
    signedIn = false;
    const router = boot();
    TestBed.inject(UnsavedChanges).register(() => true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await navigate(router, '/broken-page');
    expect(confirm).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledExactlyOnceWith('/broken-page');
  });
});
