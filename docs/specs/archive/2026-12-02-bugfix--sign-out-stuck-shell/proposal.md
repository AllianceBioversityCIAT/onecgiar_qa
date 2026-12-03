# Proposal — Sign-out leaves an empty shell on screen

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/sign-out-stuck-shell` |
| Slug | `sign-out-stuck-shell` — derived from free-text argument |
| Type | Bug |
| Deliverable | software |
| Approval Mode | gated |
| Requirement source | Santi's report + screenshot, 2026-12-01 (qatest `/cycle`). Jira ticket: none yet |
| Author | Santi Sánchez (reporter) · drafted with Claude, 2026-12-01 |
| Depends on | none |
| Parallel-safe | yes |

## Intent

Signing out must always land on the login screen. Never leave the user inside the app with an empty session.

## Problem / Current Behavior

- Sometimes, after **Sign out**, the page stays on the workspace (e.g. `/cycle`) with a blank avatar and a user menu holding only "Sign out" (screenshot, qatest, 2026-12-01).
- `signOut()` clears the local session **first** (`profile = null`, status `anonymous`) and only **then** navigates to `/login` — `client/src/app/core/auth/auth-session.ts:280-289`. If that navigation fails, the shell keeps rendering with no user.
- The login page is lazy-loaded (`loadComponent`) — `client/src/app/app.routes.ts:36-40`.
- The app registers **no navigation error handler** (`provideRouter(routes)` with no `withNavigationErrorHandler`) — `client/src/app/app.config.ts:25`; grep for `NavigationError|withNavigationErrorHandler|ChunkLoad` in `client/src/app` returns nothing.
- qatest answers a missing JS chunk with `302 → /` (HTML, not JS) — `curl -sD - https://qatest.ciat.cgiar.org/chunk-DOESNOTEXIST.js` → `HTTP/1.1 302 Found`, `location: /` (run 2026-12-01).

## Proposed Outcome

- Sign-out (and session expiry) always ends on `/login`, even right after a new deploy or a flaky network.
- If the in-app navigation cannot load the page, the browser does a full load of the target URL instead of staying on a broken screen.

## Scope

- Recover from lazy-chunk load failures during navigation (full page load of the target URL, once).
- Make `signOut()` and `expire()` fall back to a full page load of `/login` if the in-app navigation does not complete.
- Regression tests for both paths.

## Non-Goals

- No change to the server logout, refresh cookie or Cognito flow.
- No service worker / version-check banner ("a new version is available").
- No change to how deploys keep or remove old chunks.

## Affected Users, Systems, And Specs

| Area | Impact |
|---|---|
| All signed-in users (admins, assessors) | Sign-out / expiry reliability |
| `client/src/app/core/auth/auth-session.ts` | `signOut()`, `expire()` |
| `client/src/app/app.config.ts` | router navigation error handler |
| `client/src/app/shell/qa-shell.ts:187-202` | caller of `signOut()`, no change expected |
| Related spec | `docs/specs/auth/` (Cognito native session) |

## Visual Reference

- Source: None
- Location: Santi's screenshot in the 2026-12-01 conversation (qatest `/cycle`)
- Notes: no visual change; the fix is behavior only.

## Bug Diagnosis

### Observed Symptom

After clicking **Sign out**, the URL stays on a workspace page (`/cycle`), the shell renders with an empty avatar and an empty user-menu header. The user is signed out locally but never reaches the login screen.

### Reproduction Steps

1. Open qatest in a tab and **reload it while signed in** (session restored from the refresh cookie, so the login chunk was never loaded in this tab).
2. A new frontend build is deployed (Jenkins); the old hashed chunks disappear from the container.
3. In the old tab, click avatar → **Sign out**.
4. Expected: login screen. Actual: empty shell stays on `/cycle`.

Status: steps derived from the code path and the server behavior below — **not yet reproduced end to end in a browser** (needs a deploy between steps 1 and 3; can be simulated locally by blocking the `login` chunk in DevTools → Network → Block request URL).

### Root Cause (mechanism derived from code and server behavior; browser repro pending)

1. `signOut()` → `clearLocal()` → session is `anonymous`, `user()` is `null` (`auth-session.ts:286-287`, `:348-359`).
2. `router.navigateByUrl('/login')` needs the login chunk (`app.routes.ts:36`). The tab still points at the **old** chunk hash.
3. The server redirects the missing chunk to `/` and returns HTML (curl above) → the dynamic `import()` fails → the router emits `NavigationError`, the navigation is cancelled and the current route stays active.
4. Nothing handles `NavigationError` (`app.config.ts:25`), so the shell stays mounted with a null user — exactly the screenshot. A second "Sign out" repeats the same failing navigation.

"Sometimes" = only tabs opened before a deploy and that never loaded `/login` (signed-in by reload, not by the login form). A network drop while fetching the chunk gives the same result.

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all --oneline -i --grep="sign.out\|signout\|logout\|sign-out"` and `git log --all --since=10.days -- client/src/app/core/auth/auth-session.ts client/src/app/app.config.ts` (run 2026-12-01) | No commit handles navigation/chunk errors on sign-out. `82965fa` (results memory on sign-out) and `bf2fcb1` (confirm before sign-out) are unrelated. Not fixed |
| **Live path?** | Avatar menu `(click)` → `QaShell.signOut()` `qa-shell.ts:187` → `AuthSession.signOut()` `auth-session.ts:272` → `clearLocal()` `:286` → `navigateByUrl(LOGIN_PATH)` `:287` → lazy `loadComponent` `app.routes.ts:36`. `unsavedChangesGuard` is bypassed once signed out (`unsaved-changes.ts:45-46`) and `guestGuard` passes for `anonymous` (`auth-guards.ts:19-25`), so the chunk load is the only failing step | On path |
| **Siblings on the same state** | `AuthSession.expire()` `auth-session.ts:265-268` (same clear-then-navigate; reached from the interceptor `auth.interceptor.ts:53,66` and the refresh timer `auth-session.ts:372`) → same empty shell on session expiry. Every other lazy route (`results`, `cycle`, `fields`, `assessors`, `notifications`) fails silently the same way after a deploy (click does nothing) | Fix in scope via the global handler |
| **Downstream consumers** | `core/auth/auth-session.spec.ts`, `shell/qa-shell.spec.ts`, `core/auth/auth.interceptor.spec.ts` (call `signOut`/`expire`). `server.ts` static/302 behavior is the trigger, not changed | Tests to extend |

- Security: low. The session **is** cleared locally and the server logout runs before the navigation; the screen only looks signed-in. No data from the previous user is shown (profile is null) and API calls carry no token.

### Fix Strategy

Logic change → `/akili-specify` (Lite) in **Bug Mode**, with a regression test red before / green after.

## Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Fallback in `signOut`/`expire`** | If `navigateByUrl('/login')` rejects, full load of `/login` (a `false` result is left as is — design § 8) | Tiny, local to auth | Other lazy routes still fail silently after a deploy |
| **B. Global navigation error handler** | `withNavigationErrorHandler`: on a chunk-load error, `location.assign(target URL)` once (sessionStorage guard against reload loops) | Fixes sign-out, expiry and every lazy route after a deploy | Touches `app.config.ts`; needs a loop guard |
| **C. Shell watches the session** | Effect in `QaShell`: when status becomes `anonymous`, hard-redirect to `/login` | Covers any future clear-without-navigate path | Duplicates the guard logic; does not fix other routes |

## Recommended Approach

**B + A.** B is the root fix for "old tab after a deploy" across the whole app; A is a small safety net (unguarded full load of `/login`) so sign-out and expiry never depend on the router alone. After a full load, `bootstrap()` finds the revoked cookie (or the `qa.pendingLogout` flag) and lands on login — no extra logic needed.

## Risks, Dependencies, And Open Questions

- Reload loop if the chunk is missing even after a full load → guard with a one-shot sessionStorage flag per target URL.
- A full reload drops in-memory state; acceptable on sign-out/expiry (session already gone). For normal navigation, `unsavedChangesGuard` or, for `loadChildren` routes, the handler's own confirm runs before the load (design DD-6).
- Open: is there a Jira ticket to link? (`P2-…`)
- Open: confirm in the browser with a blocked login chunk before specifying (5 min).

## Success Criteria

- With the login chunk blocked/missing, **Sign out** ends on `/login` (full load), never on an empty shell.
- Same for session expiry.
- After a deploy, clicking a menu item in an old tab opens the page instead of doing nothing.
- No reload loop when the chunk is missing permanently.
- `ng build` and existing auth/shell tests green.

## Next Step

```text
/akili-specify bugfix/sign-out-stuck-shell
```

Bug Mode (Lite): regression test required.
