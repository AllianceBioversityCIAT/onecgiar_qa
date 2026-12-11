import {
  ApplicationConfig,
  DOCUMENT,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideEnvironmentInitializer,
} from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { provideClientHydration } from '@angular/platform-browser';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { requestSafetyInterceptor } from './core/http/request-safety.interceptor';
import { actingRoleInterceptor } from './core/api/acting-role';
import { AuthSession } from './core/auth/auth-session';
import { startSession } from './core/auth/session-start';
import { provideErrorStateMatcher } from '@spartan-ng/brain/forms';
import { QaErrorStateMatcher } from './core/forms/field-error';
import { PageLoadRecovery, handlePageLoadError } from './core/navigation/page-load-recovery';
import { provideReviewerNames } from './core/api/reviewer-names';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Red field borders only after a change (or a save attempt), like the error messages (UX-6).
    provideErrorStateMatcher(QaErrorStateMatcher),
    // A page whose code cannot be loaded (old tab after a deploy) gets one full page load (FR-3).
    provideRouter(routes, withNavigationErrorHandler(handlePageLoadError)),
    // Starts the loop-guard reset listener with the app (the service is otherwise created on first error).
    provideEnvironmentInitializer(() => void inject(PageLoadRecovery)),
    // F-055: a QA Admin sees the name beside each reviewer's alias; the names are read once per Admin session.
    provideReviewerNames(),
    provideClientHydration(),
    provideHttpClient(withFetch(), withInterceptors([requestSafetyInterceptor, actingRoleInterceptor, authInterceptor])),
    // Recover the session from the refresh cookie before the first navigation (browser only; never on
    // the Science Program view, see `startSession`;
    // on the server the status is `anonymous` and protected pages render on the client).
    provideAppInitializer(() => startSession(inject(AuthSession), inject(DOCUMENT).location?.pathname ?? '')),
  ],
};
