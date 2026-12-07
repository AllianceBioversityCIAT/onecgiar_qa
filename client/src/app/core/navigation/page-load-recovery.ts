// @akili-spec bugfix/sign-out-stuck-shell
import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, InjectionToken, Injector, PLATFORM_ID, Service, inject } from '@angular/core';
import { NavigationEnd, NavigationError, Router } from '@angular/router';
import { AuthSession } from '../auth/auth-session';
import { UnsavedChanges } from '../forms/unsaved-changes';

/**
 * An old tab can no longer fetch the page code of a newer deploy (the hashed chunk is gone).
 * The fix is one full page load of the target URL, never in a loop. `AuthSession` and
 * `UnsavedChanges` are reached only at call time (`inject()` inside a function): this file and
 * `auth-session.ts` import each other, so nothing here may use them while the module loads.
 */

/** sessionStorage key: the last URL a guarded full load was done for (cleared once that page loads). */
export const PAGE_LOAD_RETRY_KEY = 'qa.pageLoadRetry';

/** Known texts of a failed dynamic import; the regex is the fallback for other wordings. */
const FAILED_IMPORT_TEXTS = [
  'Failed to fetch dynamically imported module', // Chrome / Edge
  'error loading dynamically imported module', // Firefox
  'Importing a module script failed', // Safari
];
const FAILED_IMPORT_FALLBACK = /dynamically imported|module script/i;

/** True when `error` is the browser failing to load the code of a lazy page. Guard bugs are not. */
export function isPageLoadError(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false;
  return (
    FAILED_IMPORT_TEXTS.some((text) => error.message.includes(text)) || FAILED_IMPORT_FALLBACK.test(error.message)
  );
}

/** The full page load itself (test seam). A no-op on the server render. */
export const FULL_PAGE_LOAD = new InjectionToken<(url: string) => void>('FULL_PAGE_LOAD', {
  factory: () => {
    if (!isPlatformBrowser(inject(PLATFORM_ID)))
      return () => {
        // The server render has no page to reload.
      };
    const location = inject(DOCUMENT).location;
    return (url) => location.assign(url);
  },
});

@Service()
export class PageLoadRecovery {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly fullPageLoad = inject(FULL_PAGE_LOAD);
  /** A full load was started by this app instance and has not replaced the page yet. */
  private underWay = false;

  constructor() {
    if (!this.browser) return;
    // The page we reloaded for finally loaded: a later deploy may recover it again.
    inject(Router).events.subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      const stored = this.readKey();
      if (stored !== null && (stored === event.url || stored === event.urlAfterRedirects)) this.clearKey();
    });
  }

  /**
   * Router-error path, guarded: at most one full load per URL in a row. Returns false (and does
   * nothing) on the server, while a load is under way, for the URL already tried, or when the
   * guard cannot be kept because sessionStorage is blocked.
   */
  reload(url: string): boolean {
    if (!this.browser || this.underWay) return false;
    try {
      if (sessionStorage.getItem(PAGE_LOAD_RETRY_KEY) === url) return false;
      sessionStorage.setItem(PAGE_LOAD_RETRY_KEY, url);
    } catch {
      return false;
    }
    this.start(url);
    return true;
  }

  /** Sign-out / session-expiry path, unguarded: the next start boots anonymous, so it cannot loop. */
  forceLoad(url: string): void {
    if (!this.browser || this.underWay) return;
    this.start(url);
  }

  private start(url: string): void {
    this.underWay = true;
    this.injector.get(UnsavedChanges).release();
    this.fullPageLoad(url);
  }

  private readKey(): string | null {
    try {
      return sessionStorage.getItem(PAGE_LOAD_RETRY_KEY);
    } catch {
      return null;
    }
  }

  private clearKey(): void {
    try {
      sessionStorage.removeItem(PAGE_LOAD_RETRY_KEY);
    } catch {
      // Blocked storage: `reload` already refuses to load in that case.
    }
  }
}

/**
 * Router navigation error handler (runs in the injection context of the app). Only a page whose
 * code could not be loaded is acted on; every other navigation error behaves as before. Signed in,
 * the unsaved-changes confirmation runs first: `loadChildren` pages fail before their guards do.
 */
export function handlePageLoadError(error: NavigationError): void {
  if (!isPlatformBrowser(inject(PLATFORM_ID)) || !isPageLoadError(error.error)) return;
  if (inject(AuthSession).isSignedIn() && !inject(UnsavedChanges).confirmLeave()) return;
  inject(PageLoadRecovery).reload(error.url);
}
