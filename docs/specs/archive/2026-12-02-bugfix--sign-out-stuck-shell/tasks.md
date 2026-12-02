# Sign-out leaves an empty shell — Tasks

Lite · Bug Mode · gated · budget (design § 10): 2 tasks · ~75 LOC production + ~140 LOC tests · 2 review rounds.
Branch: `fix/sign-out-stuck-shell` from `origin/staging` (`2caabc0`). The shared folder is in use by another session on `feat/cycle-create-activate` → execute in a separate git worktree.

## Dependency graph
T-1 → T-2

## Coverage (scenario / clause → task)
| Requirement clause | Task |
|---|---|
| FR-1 "Old tab signs out": THEN full load of `/login`; AND login shown; BUT not stay on empty shell; AND IT MUST still call server logout | T-2 |
| FR-1 "Normal sign-out": in-app, no full load | T-2 |
| FR-2 "Session expires in an old tab": THEN full load; AND deep link kept | T-2 |
| FR-3 "Old tab opens another page": THEN full load of that URL | T-1 |
| FR-3 "Page code still missing": no reload again; usable screen | T-1 |
| FR-3 "Other navigation errors": BUT must NOT full load | T-1 |
| FR-3 "Unsaved work": confirm before full load; AND also for `loadChildren`; BUT never discard without confirm | T-1 |
| NFR-1 no loop · NFR-2 SSR · NFR-3 no library/server | T-1 (NFR-1, NFR-2, NFR-3), T-2 (NFR-3) |
| Accepted gap: real deploy (no automated check) | T-2 Done (human check at HITL pause) |

## T-1: Recover a page whose code cannot be loaded
- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-3 (all four scenarios, incl. BUT "must NOT trigger a full page load" and BUT "must NOT discard work without a confirmation"), NFR-1, NFR-2, NFR-3
- **Design refs:** design.md § 3, § 8 (`isPageLoadError`, `FULL_PAGE_LOAD`, `reload`, `forceLoad`, loop-guard reset, router handler, `release()`), § 10 DD-1, DD-3..DD-6; § 11 P-2, P-3, P-4, P-7, P-11, P-12
- **Scope:** new `client/src/app/core/navigation/page-load-recovery.ts` (+ `.spec.ts`); `client/src/app/core/forms/unsaved-changes.ts` (add `release()` only); `client/src/app/app.config.ts` (add `withNavigationErrorHandler(...)` to `provideRouter`, plus `provideEnvironmentInitializer(() => void inject(PageLoadRecovery))` so the loop-guard reset runs from app start — added at execute, design § 8 "Loop-guard reset"). **First step:** settle P-7 — serve the app, block the login chunk in Chrome DevTools (Network → Block request URL), trigger a navigation, record `error.name` + message in `execution.md`; if it does not match § 8, Pivot Protocol. Keep every cross-file use lazy (`inject()` at call time, no top-level use) — import cycle `auth-session` → `page-load-recovery` → `unsaved-changes` → `auth-session` (N-5). Not touched: `auth-session.ts`, routes, guards, server.
  Design route: n/a — no UI surface (behavior only).
- **Tests:** `page-load-recovery.spec.ts` (Vitest, TestBed, `FULL_PAGE_LOAD` replaced by a spy):
  1. `isPageLoadError`: true for the 3 browser texts as `TypeError`; false for `TypeError("Cannot read properties of undefined (reading 'important')")`, for `Error('Failed to fetch dynamically imported module')` (not a `TypeError`), for `null`.
  2. `reload(url)`: first call → spy called with `url`, key stored; same `url` again (new service instance, same storage) → false, spy not called; sessionStorage `setItem` throwing → false, spy not called; second call while under way → false.
  3. Reset: `NavigationEnd` on the stored URL clears the key; `NavigationEnd` on another URL keeps it.
  4. Router integration (`provideRouter` with test routes + the real handler): `loadComponent` rejecting with `TypeError('Failed to fetch dynamically imported module: x')` → spy called with that URL; a guard throwing `TypeError("reading 'important'")` → spy not called; `loadChildren` rejecting while signed in with a dirty form and `window.confirm` → false → spy not called; same with confirm → true → `release()` then spy called.
  5. Server platform (`PLATFORM_ID` = `'server'`) → `reload`/`forceLoad` do nothing.
- **Verification:** `cd client && npx ng test --watch=false && npx ng build`
- **Falsifier:** (a) remove the `withNavigationErrorHandler` line → test 4 "loadComponent rejecting" red (spy not called); (b) widen the fallback to `/import|module/i` → test 1 "important" red; (c) drop the storage check → test 2 "same url again" red; (d) skip `confirmLeave()` in the handler → test 4 "confirm false" red. Fixtures as listed in Tests.
- **Red run:** predicted — greenfield artifact (observed in T-1): with the spec written and `page-load-recovery.ts` exporting stubs (`isPageLoadError = () => false`, `reload = () => false`, handler not registered), tests 1, 2, 4 fail on their assertions; quote the failing assertion lines in `execution.md`.
- **Disqualifier:** a red caused by a missing import / setup error instead of an assertion; router tests that call the handler function directly instead of through a real navigation (does not prove registration); a `FULL_PAGE_LOAD` spy that is never reached because the route loader resolves synchronously before the handler is installed; P-7 left unsettled.
- **Consumers:** `client/src/app/app.config.server.ts` (merges `appConfig` — server must stay no-op); `UnsavedChanges` users (`grep -rln "UnsavedChanges" client/src --include=*.ts`, as run at implementation; API only grows); `client/src/app/shell/qa-shell.spec.ts`, `client/src/app/core/access/permission-guard.spec.ts` (use `appConfig`-like providers — re-run).
- **Review:** full — new app-wide router behavior and a change to a shared form service.
- **Done when:** P-7 recorded; tests 1–5 green; falsifiers (a)–(d) executed and the red lines quoted in `execution.md`; full client test suite and `ng build` green.
- **Skills:** angular-developer, tdd, systematic-debugging

## T-2: Sign-out and expiry always reach the login screen (regression)
- **Status:** [x]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-1 (both scenarios, incl. BUT "must NOT stay on a workspace URL with an empty user" and AND IT MUST "still call the server logout"), FR-2 (deep link kept), NFR-3; accepted-gap human check (requirements § 7)
- **Design refs:** design.md § 3 (order of events), § 8 (`forceLoad`, `AuthSession.goToLogin()`), § 10 DD-2; § 11 P-1, P-6, P-8, P-9, P-10
- **Scope:** `client/src/app/core/auth/auth-session.ts` — private `goToLogin()` (navigate; on rejection `forceLoad(LOGIN_PATH)`), used by `signOut()` both branches (`:275`, `:287`) and `expire()` (`:268`); `inject(PageLoadRecovery)` lazily per N-5. `client/src/app/core/auth/auth-session.spec.ts` — regression tests. Not touched: logout/refresh calls, `clearLocal()`, pending-logout logic, interceptor, shell.
- **Tests:** in `auth-session.spec.ts`, router configured with a `login` route whose `loadComponent` rejects with `TypeError('Failed to fetch dynamically imported module: login')`, `FULL_PAGE_LOAD` spied:
  1. **Regression (the reproduction):** signed in → `signOut()` → logout request flushed → `FULL_PAGE_LOAD` called with `/login`; `signOut()` resolves (no rejection).
  2. Same with sessionStorage `setItem`/`getItem` throwing → still called with `/login` (JD-1).
  3. Logout request is made before the full load (FR-1 AND IT MUST).
  4. `expire()` from `/results?x=1` → deep link saved (`qa.pendingRedirect`) and `FULL_PAGE_LOAD('/login')`.
  5. Normal case (login route loads) → navigation to `/login`, `FULL_PAGE_LOAD` not called.
- **Verification:** `cd client && npx ng test --watch=false && npx ng build`. Manual (HITL pause): `npm start`, sign in, reload, block the login chunk in DevTools, **Sign out** → lands on `/login`; repeat with session expiry if feasible; after merge, Santi checks on qatest with a tab opened before a deploy.
- **Falsifier:** revert `goToLogin()` to a plain `navigateByUrl` → tests 1, 2, 4 red (spy not called, promise rejects); route `goToLogin()` through the guarded `reload()` → test 2 red. Fixture: the rejecting `login` route above; test 5 is the control where correct and mutated code agree.
- **Red run:** predicted — greenfield artifact (observed in T-2): write tests 1–5 first against the T-1 code with `auth-session.ts` unchanged; tests 1, 2, 4 must fail on the `FULL_PAGE_LOAD` assertion (not on a timeout or setup) — quote them in `execution.md`.
- **Disqualifier:** a red from an unhandled rejection or timeout rather than the spy assertion; `navigateByUrl` mocked with `vi.spyOn(...).mockResolvedValue` (never exercises the real router failure); a green on test 1 where the logout request was never flushed.
- **Consumers:** `client/src/app/core/auth/auth-session.spec.ts:223` (spies `navigateByUrl` — still called); `client/src/app/core/auth/auth.interceptor.spec.ts` (calls `expire()` via 401 path); `client/src/app/shell/qa-shell.spec.ts` (`signOut`); interceptor callers `auth.interceptor.ts:53`, `:66`, timer `auth-session.ts:372` (no change needed).
- **Review:** full — auth/session code.
- **Done when:** tests 1–5 green; red run quoted; falsifier executed and quoted; full client suite and `ng build` green; manual DevTools check recorded in `execution.md`; qatest check after deploy noted as Santi's follow-up.
- **Skills:** angular-developer, tdd

## Estimate
~75 LOC production + ~140 LOC tests (~215 total) · single PR to `staging-center` (`git merge --no-ff`), then Yeck's OK for `staging`.
