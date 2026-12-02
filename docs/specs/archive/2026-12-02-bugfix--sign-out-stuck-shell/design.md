# Sign-out leaves an empty shell — Design

## 1. Document Control
| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/bugfix/sign-out-stuck-shell | `requirements.md` (FR-1..3, NFR-1..3) | Draft — judgment APPROVED (`judgment.md`); round-2 notes N-1, N-2, N-3, N-6 applied | 2026-12-01 |

Depth Lite · Bug Mode · gated. Code citations verified at `2caabc0` (`origin/staging`, where the fix branch starts; `git diff e00db79 2caabc0 --stat` over the cited client paths is empty). Router citations: `client/node_modules/@angular/router` `22.2.1`.

## 2. Executive Summary
One small front-end helper, `PageLoadRecovery`, does full page loads. The router calls its **guarded** load when a navigation fails because page code cannot be loaded (FR-3). `AuthSession` calls its **forced** load when the navigation to `/login` fails (FR-1, FR-2) — sign-out and expiry never depend on the loop guard or on storage. No backend, no new library.

## 3. Architecture Overview
| Piece | Role |
|---|---|
| Router navigation error handler (`app.config.ts`) | On a page-code load error: if signed in, ask the unsaved-changes confirm; if accepted → `PageLoadRecovery.reload(target URL)` (guarded). Other errors: ignored (today's behavior) |
| `PageLoadRecovery` (new, `core/navigation/`) | `reload(url)` guarded against loops · `forceLoad(url)` unguarded · browser only |
| `AuthSession.signOut()` / `expire()` | Navigate to `/login` in-app; if that navigation **rejects** → `PageLoadRecovery.forceLoad('/login')` |
| `UnsavedChanges` (existing) | Gains `release()`: turns off its `beforeunload` prompt right before a full load the user already approved (or that has nothing to save) |

Order inside one failing sign-out: the router handler runs first (user is signed out → no confirm → `reload('/login')`), then `navigateByUrl` rejects (P-8) and `AuthSession` calls `forceLoad('/login')` → no-op, a load is already under way. If the guarded call was refused (storage blocked, or key already `/login`), `forceLoad` performs the load (JD-1).

## 4. Extended Directory Structure
```
client/src/app/
  core/navigation/page-load-recovery.ts        (new: error check, service, router handler, FULL_PAGE_LOAD token)
  core/navigation/page-load-recovery.spec.ts   (new)
  app.config.ts                                (add withNavigationErrorHandler)
  core/forms/unsaved-changes.ts                (add release())
  core/auth/auth-session.ts                    (signOut / expire fallback)
  core/auth/auth-session.spec.ts               (regression tests)
```

## 5. Data Model
n/a — one sessionStorage key `qa.pageLoadRetry` (target URL of the last guarded load). Not user data.

## 6. API Design
n/a — no endpoint changes.

## 7. Backend Module Design
n/a.

## 8. Frontend / UX Component Architecture
No visual change (no new screen, token or copy). Behavior only:

| Unit | Contract |
|---|---|
| `isPageLoadError(error)` | True when `error` is a `TypeError` whose message is a failed dynamic import: one of the known browser texts (Chrome/Edge "Failed to fetch dynamically imported module", Firefox "error loading dynamically imported module", Safari "Importing a module script failed") **or**, as fallback, a `TypeError` whose message matches `/dynamically imported|module script/i` (no bare `import`/`module` substrings: they match guard bugs like "important" — N-1). Everything else → false. No `ChunkLoadError` (webpack-only; this build uses esbuild — JD-4) |
| `FULL_PAGE_LOAD` token | Lazy factory: on the browser `(url) => document.location.assign(url)`; on the server a no-op (NFR-2). The test seam |
| `PageLoadRecovery.reload(url): boolean` | **Guarded** — router handler only. Returns false and does nothing when: not in the browser; a load is already under way in this app instance; sessionStorage's `qa.pageLoadRetry` equals `url` (NFR-1); sessionStorage is blocked (no guard possible → no load). Otherwise stores `url`, calls `UnsavedChanges.release()`, then `FULL_PAGE_LOAD`, returns true |
| `PageLoadRecovery.forceLoad(url): void` | **Unguarded** — `AuthSession` only. Browser only; no-op if a load is already under way; else `release()` + `FULL_PAGE_LOAD`. Cannot loop: it only runs after a user sign-out or a server-ended session, and the next app start boots anonymous (P-10) |
| Loop-guard reset | `qa.pageLoadRetry` is cleared on a `NavigationEnd` **whose `url` or `urlAfterRedirects` equals the stored key** (that page finally loaded; widened at execute, T-1 Not Done item 4). The reset subscription starts at app boot through `provideEnvironmentInitializer(() => void inject(PageLoadRecovery))` in `app.config.ts` (T-1 Not Done item 1), so a later deploy can recover it again. A failing URL therefore gets at most one guarded load until it loads once — no loop even if other pages load in between (N-2). If a load is aborted (e.g. another `beforeunload` cancels it), the in-memory flag and `release()` stay set for that page: accepted, the tab is already leaving or broken (N-3). A confirm accepted before a refused `reload()` discards nothing (N-3) |
| Router handler | `withNavigationErrorHandler(e => …)`: browser only; if `isPageLoadError(e.error)` and (`!AuthSession.isSignedIn()` or `UnsavedChanges.confirmLeave()`) → `reload(e.url)`. Returns nothing (no `RedirectCommand`). Same rule as `unsavedChangesGuard`. Covers `loadChildren`, which fails before `canDeactivate` runs (P-11, JD-2). For a `loadComponent` failure with a dirty form the confirm can appear twice (guard, then handler) — accepted: rare, and never loses work silently |
| `UnsavedChanges.release()` | Makes the `beforeunload` listener stop prompting for the rest of this page's life (called only right before a full load) |
| `AuthSession.goToLogin()` (private) | `navigateByUrl(LOGIN_PATH)`; on rejection → `forceLoad(LOGIN_PATH)`. Used by `signOut()` (both branches) and `expire()`. A navigation that resolves `false` (cancelled / superseded) is left as is. The rejection no longer escapes as an unhandled promise from `qa-shell.ts:201` |

Out of scope, recorded: a guarded load whose **initial** navigation still fails shows a blank app (no page rendered yet) — needs a deploy problem on the server, not this fix (JD-8). Offline: a forced load during an outage shows the browser's offline page; `qa.pendingLogout` stays set and finishes the sign-out on the next start (JD-6).

## 9. Shared Contracts or Package Extensions
`UnsavedChanges.release()` (new public method). Nothing else exported beyond `core/navigation/`.

## 10. Design Decisions
| ID | Issue | Decision | Alternatives rejected | Covers |
|---|---|---|---|---|
| DD-1 | Old tabs after a deploy break every lazy page, not only login | Global router error handler with one guarded full load (Option B) | Only patch sign-out (A alone): leaves silent dead links | FR-3 |
| DD-2 | Sign-out/expiry must never depend on the router, the guard or storage | `AuthSession` falls back to an **unguarded** `forceLoad('/login')` on any navigation rejection (Option A) | Shared guarded `reload` (JD-1: blocked storage left the bug in place); shell effect on `anonymous` (Option C) | FR-1, FR-2 |
| DD-3 | A permanently missing chunk could reload forever | sessionStorage guard on the router path only: same URL twice in a row → no load; storage blocked → no guarded load | In-memory flag only: lost on reload, loops | NFR-1 |
| DD-4 | Detect "page code failed" without catching guard errors | `TypeError` + dynamic-import text, with a `/dynamically imported|module script/i` fallback | Reload on every `NavigationError`: hides real bugs, loops on guard errors; webpack `ChunkLoadError`: never emitted here | FR-3 (other errors) |
| DD-5 | SSR | Handler and service check the platform; `FULL_PAGE_LOAD` is a no-op on the server | — | NFR-2 |
| DD-6 | Unsaved work on routes that load before guards (`loadChildren`) | Handler asks `confirmLeave()` when signed in; `release()` silences `beforeunload` only after an approved or nothing-to-save load | Track `GuardsCheckEnd` per navigation to avoid the double confirm: more state for a rare case | FR-3 (unsaved work) |

Step 2.3: no DD reverts delivered behavior — challenge not required.

**Budget (tripwire):** 2 tasks · ~75 LOC production + ~140 LOC tests · 2 review rounds.

## 11. Premise Ledger
Count: 13 rows · 11 verified · 1 env-dated (P-5) · 1 UNVERIFIED (Impact Medium).
Blast-radius triggers: `live-path` (sign-out action), `shared-state` (`signOut`/`expire` share the clear-then-navigate path; router config shared by all routes; `UnsavedChanges` read by the guard, the shell and the new handler), `consumer` (changes `AuthSession` navigation, `appConfig` providers, `UnsavedChanges` API).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Sign-out reaches the failing navigation | live-path | Avatar menu → `QaShell.signOut()` `client/src/app/shell/qa-shell.ts:187` → `void this.session.signOut()` `:201` → `AuthSession.signOut()` `core/auth/auth-session.ts:272` → not design user (`:273`) → `clearLocal()` `:286` → `navigateByUrl(LOGIN_PATH)` `:287` → lazy `loadComponent` `app.routes.ts:36`. `unsavedChangesGuard` passes when signed out (`core/forms/unsaved-changes.ts:45-46`); `guestGuard` passes for anonymous (`core/auth/auth-guards.ts:24`) | 2caabc0 | Root cause wrong; DD-2 changes (High) | — |
| P-2 | No navigation error handler exists today | existence | `grep -rn "NavigationError\|withNavigationErrorHandler\|ChunkLoad" client/src/app --include=*.ts` → 0 hits; `app.config.ts:25` `provideRouter(routes)` | 2caabc0 | DD-1 merges with an existing handler (Low) | — |
| P-3 | Router 22.2.1 offers `withNavigationErrorHandler`, run in injection context; non-`RedirectCommand` returns ignored | data-env | `client/node_modules/@angular/router/types/router.d.ts:710-745`; router `22.2.1` | 2caabc0 | DD-1 needs `Router.events` instead (Low) | — |
| P-4 | For `loadComponent` routes, guards (incl. `canDeactivate`) run before the page code loads | data-env | `_router-chunk.mjs:3922` `checkGuards` → `:3958-3974` `loadComponents` | 2caabc0 | Double-confirm note in § 8 wrong (Low) | — |
| P-5 | qatest returns HTML (302 → `/`) for a missing chunk, so the import fails | data-env | `curl -sD - https://qatest.ciat.cgiar.org/chunk-DOESNOTEXIST.js` → `302`, `location: /` — env-dated 2026-12-01, not commit-bound | — | Trigger differs; fix still valid for network failures (Low) | — |
| P-6 | Siblings on the same path: `expire()` `auth-session.ts:265-268` (callers `auth.interceptor.ts:53`, `:66`, refresh timer `auth-session.ts:372`); every lazy route in `app.routes.ts` | shared-state | `grep -rn "expire()" client/src --include=*.ts`; `git show 2caabc0:client/src/app/core/auth/auth-session.ts \| grep -n "await this.expire"` → `372` | 2caabc0 | Scope grows (Low) | — |
| P-7 | Browser texts for a failed dynamic import match § 8 (or the `/dynamically imported|module script/i` fallback) | data-env | UNVERIFIED — confirm at source before relying on it | — | DD-4 misses a browser: FR-3 unmet there; FR-1/FR-2 still met through `forceLoad` (Medium) | T1 first step: block the login chunk in Chrome DevTools, record `e.error.name` and message; Firefox/Safari texts stay known strings |
| P-8 | `navigateByUrl` rejects on a navigation error (no `resolveNavigationPromiseOnError` set) | data-env | `_router-chunk.mjs:4056` handler, `:4069` `resolveNavigationPromiseOnError` branch; `grep -rn resolveNavigationPromiseOnError client/src` → 0 hits | 2caabc0 | `goToLogin()` must check a `false` result instead of a rejection (High) | — |
| P-9 | The deep link survives a full load (sessionStorage) | data-env | `core/auth/deep-link.ts:29` `sessionStorage.setItem(PENDING_REDIRECT_KEY…)`; `expire()` saves it before clearing `auth-session.ts:266` | 2caabc0 | FR-2 deep link lost (Low) | — |
| P-10 | After the forced load, startup ends anonymous → login: pending logout finishes (`auth-session.ts:114-119`) or the refresh fails and the session is cleared (`:129`); `authGuard` sends anonymous users to login (`auth-guards.ts:13-15`) | data-env | lines read at 2caabc0 | 2caabc0 | `forceLoad` could revive a session (High) | — |
| P-11 | `loadChildren` (`/sp`, `app.routes.ts:116-117`) loads during recognition, before guards | data-env | `_router-chunk.mjs:3870` `recognize(...)` → `:3235` `configLoader.loadChildren` → later `:3922` `checkGuards` | 2caabc0 | DD-6 not needed (Low) | — |
| P-12 | `UnsavedChanges` prompts on `beforeunload` while any form is dirty | shared-state | `core/forms/unsaved-changes.ts:22`, `:27`; readers: `unsavedChangesGuard` `:45-46`, `QaShell.signOut()` `qa-shell.ts:189` | 2caabc0 | `release()` not needed (Low) | — |
| P-13 | Readers of the changed contracts (`AuthSession.signOut/expire` navigation, `appConfig` providers, `UnsavedChanges` API) are the files listed below; none depends on `navigateByUrl` rejecting | consumer | `grep -rln "appConfig\|AuthSession\|UnsavedChanges" client/src --include=*.ts` (non-pages) at 2caabc0 — list below | 2caabc0 | A reader breaks; its task adds a fix (Low) | — |

Consumers (`grep -rln "appConfig\|AuthSession\|UnsavedChanges" client/src --include=*.ts`, non-pages, at 2caabc0): `app.config.server.ts` (merges `appConfig`; handler browser-guarded), `core/auth/auth-session.spec.ts` (spies `navigateByUrl`), `core/auth/auth.interceptor.spec.ts`, `shell/qa-shell.spec.ts`, `core/access/permission-guard.spec.ts`, plus every form registering with `UnsavedChanges` (API only grows). Copied into the tasks' `Consumers` fields.
