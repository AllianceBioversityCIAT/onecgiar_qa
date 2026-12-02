# Sign-out leaves an empty shell — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/sign-out-stuck-shell` |
| Approval Mode | gated |
| Branch | `fix/sign-out-stuck-shell` from `origin/staging` `302ee64` (git worktree `D:/Desarrollo Empresa/onecgiar_qa-signout`, `client/node_modules` junctioned from the main checkout — lockfile identical) |
| Citation check | `git diff --stat 2caabc0 origin/staging -- client/src/app/core client/src/app/app.config.ts client/src/app/app.routes.ts client/src/app/shell client/src/app/app.config.server.ts` → empty: design citations at `2caabc0` hold at `302ee64` |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Started | 2026-12-01 |
| Run by | Santi Sánchez |

### Pending items (apply on `staging`, not on this branch)

- Persona drift (`akili doctor --agents`, akili-specs v2.44.0): Leader `primary-instructions` (2.32.0), `test-harness` (2.30.0); Reviewer `audit-checklist` (2.30.0); Tester `context-alignment`, `prove-behavior` (2.30.0). Implementer current. Santi chose "proceed, fix later" (2026-12-01): run `akili doctor --agents --fix` on `staging`.

### Leader notes

- Step 0 deviation: `docs/prd.md`, `docs/ux-ui/design.md`, `docs/trd/trd.md` not read — behavior-only front fix with no UI surface, no API and no architecture change; the spec's design cites everything the tasks need.

## 2. Task Execution History

### P-7 settled (T-1 first step) — 2026-12-01, Leader inline

- Method: dev server from the worktree (`npx ng serve --port 4310`), Chrome, page `http://localhost:4310/login`; ran `await import('/chunk-DOESNOTEXIST.js')` (dev server answers a non-JS response, same class as qatest's 302 → HTML) and `await import('http://localhost:1/chunk-x.js')` (connection refused = network failure).
- Result, both cases: `e.constructor.name = "TypeError"`, `e.name = "TypeError"`, `e instanceof TypeError = true`, message starts `"Failed to fetch dynamically imported module"` (followed by `: <url>`).
- Verdict: matches design § 8 (`isPageLoadError`, Chrome/Edge text). Firefox and Safari texts not observed here — they stay the known strings of § 8 plus the `/dynamically imported|module script/i` fallback (P-7 residual: UNVERIFIED for those two browsers; FR-1/FR-2 do not depend on it, design P-7 "If false"). No Pivot.
- Not done: blocking the real `login` chunk in DevTools (Network → Block request URL) — the extension cannot drive DevTools; the import probe exercises the same browser error path. The real-chunk check stays in T-2's manual HITL step.

### T-1: Recover a page whose code cannot be loaded — PASS (2026-12-01)

- **Final status:** PASS on attempt 1 (1 Implementer attempt, 1 Reviewer verdict).
- **Requirements covered:** FR-3 (all four scenarios), NFR-1, NFR-2, NFR-3.
- **Skills / effort:** angular-developer, tdd (systematic-debugging dropped: only on a misbehaving test — not needed). Implementer T2 `sonnet` at `high` (router integration + loop guard; one level above default). Reviewer T3 `opus` at `high`.
- **Attempt 1**
  - Files changed: `client/src/app/core/navigation/page-load-recovery.ts` (new), `client/src/app/core/navigation/page-load-recovery.spec.ts` (new, 18 tests), `client/src/app/core/forms/unsaved-changes.ts` (`release()` + private `released` flag checked by `beforeunload`), `client/src/app/app.config.ts` (`withNavigationErrorHandler(handlePageLoadError)` + `provideEnvironmentInitializer(() => void inject(PageLoadRecovery))`).
  - Implementer verification: `cd client && npx ng test --watch=false && npx ng build` → Test Files 101 passed (101), Tests 1234 passed | 1 skipped (1235); build exit 0 (2 budget warnings, pre-existing).
  - Red run (spec + stubs): 13 failed / 5 passed. All failures are assertions, e.g. `isPageLoadError` ×3 `AssertionError: expected false to be true`; Router loadComponent `expected "vi.fn()" to be called once with arguments: [ '/broken-page' ]`; loop-guard reset `AssertionError: expected '/results' to be null`; confirm false `expected "bound " to be called once, but got 0 times`. The 5 passes are negative cases that pass vacuously against stubs (blocked storage, server platform, guard bug, non-TypeError, null).
  - Falsifiers (mutate → run → revert, byte-identical restore):
    - (a) handler removed → 5 router tests red; first `AssertionError: expected "vi.fn()" to be called once with arguments: [ '/broken-page' ]`.
    - (b) fallback `/import|module/i` → `AssertionError: expected true to be false` ("important" case); router guard test `expected "vi.fn()" to not be called at all, but actually been called 1 times`.
    - (c) storage check dropped → `expected true to be false` ("refuses the same URL again after the page restarted (no loop)") + router `expected "vi.fn()" to not be called at all, but actually been called 1 times`.
    - (d) `confirmLeave()` skipped → `AssertionError: expected "bound " to be called once, but got 0 times`.
    - (e, extra) `release()` not called → `expected true to be false`.
  - Evidence re-run (Leader inline, non-author): VERIFIED — `npx ng test --watch=false` → 101 files / 1234 passed / 1 skipped; `npx ng build` exit 0. Budget warnings checked against a baseline build of the main checkout (staging-equivalent): initial +170.26 kB / qa-tokens.css +163 B before, +171.81 kB / +163 B after → pre-existing, T-1 adds ~1.5 kB.
  - Reviewer: **PASS** — every § 8 contract row checked against the diff; Disqualifier not hit (router tests go through real `navigateByUrl` with the real `appConfig.providers`); NFR-2 holds (all `location`/`sessionStorage` behind the browser check); conventions met (`@Service()`, `inject()`, English, lazy cross-file use per N-5).
  - runtime events: none.
- **spawns:** implementer 29 calls, 123441 tokens, ended partial (Not Done / Assumptions present, no owed item); reviewer 10 calls, 56071 tokens, ended complete.
- **Not Done / Assumptions (Implementer, verbatim summary of its six items):**
  1. Extra provider in `app.config.ts`, beyond the one-line scope: `provideEnvironmentInitializer(() => void inject(PageLoadRecovery))` — the loop-guard reset needs a `Router.events` subscription from app start; otherwise the key never resets after the full load.
  2. Router integration tests use the real `appConfig` (test routes via a `ROUTES` multi provider; `FULL_PAGE_LOAD`/`AuthSession` replaced); the handler is never called directly.
  3. `AuthSession.isSignedIn` exists as a `computed` at `auth-session.ts:86`; no change to `auth-session.ts`.
  4. Reset clears when `NavigationEnd.url` or `urlAfterRedirects` equals the stored key — slightly wider than "URL equals the key".
  5. Server behavior tested via `PLATFORM_ID = 'server'`; the real `FULL_PAGE_LOAD` factory is not exercised.
  6. Import cycle (N-5): every cross-file use is at runtime; build green.
  - Leader adjudication: no blocker and no owed item → no continuation. Item 1 is required by design § 8 "Loop-guard reset" (a design ref T-1 names) and is its minimal mechanism; Reviewer confirmed conformance and SSR safety. Item 4: Reviewer confirmed it keeps NFR-1 / N-2 (a `NavigationEnd` only fires when the page activated).
- **Decisions made:** accepted items 1 and 4 above as conforming. No execute-time spec edit (the § 8 wording "whose URL equals the stored key" and T-1's one-line `app.config.ts` scope can be aligned at archive).
- **ADVISORY (Reviewer, 4R — recorded, not tasks):**
  - Reliability: no test covers the environment-initializer wiring — removing `provideEnvironmentInitializer(...)` leaves the suite green (reset test injects the service directly). Suggested router-level test: stored key `/login`, boot, navigate to a working route at that URL without injecting the service, assert key `null`.
  - Readability: record items 1 and 4 as execute-time notes (done above).
  - Resilience: `underWay` is set before `fullPageLoad`; an aborted load leaves later `reload`/`forceLoad` as no-ops in that tab (accepted by § 8 N-3) — T-2 must not count on `forceLoad` after an aborted guarded load.
  - Risk: low.
- **Issues encountered:** none.
- **Final verification:** VERIFIED (see re-run).
- **Running totals vs budget (design § 10: 2 tasks · ~75 LOC prod + ~140 LOC tests · 2 review rounds):** tasks 1/2 · LOC so far ~132 prod (116 new + ~16 edited) + 218 tests = 350 (budget 215 for both tasks) · review rounds 1/2. **BUDGET TRIPWIRE: LOC over budget after T-1 alone** (prod ~1.8×, tests ~1.6× of the full-spec estimate). Cause: the 18-test router-integration spec (5 test groups through the real `appConfig`) and the service's four refusal cases + reset subscription were under-estimated at ~75 LOC for both tasks. Run stopped at this gate for Santi's decision before T-2 — not auto-approved.

### Budget tripwire decision (after T-1) — 2026-12-01

Santi, in chat after the T-1 gate: "sigue hasta qye termines" — continue past the LOC overrun and finish the spec. Recorded as a user decision, not auto-approved.

### T-2: Sign-out and expiry always reach the login screen (regression) — PASS (2026-12-01)

- **Final status:** PASS on attempt 1 (1 Implementer attempt, 1 Reviewer verdict).
- **Requirements covered:** FR-1 (both scenarios, incl. BUT not stay on an empty shell and AND IT MUST call the server logout), FR-2 (deep link kept), NFR-3; requirements § 7 accepted-gap human check (below).
- **Skills / effort:** angular-developer, tdd (as listed). Implementer T2 `sonnet` at `high` (auth/session surface). Reviewer T3 `opus` at `high`.
- **Attempt 1**
  - Files changed: `client/src/app/core/auth/auth-session.ts` (private `goToLogin()`: awaits `navigateByUrl(LOGIN_PATH)`, on rejection `injector.get(PageLoadRecovery).forceLoad(LOGIN_PATH)`, `false` left alone; replaces the three plain calls in `expire()`, the design-user branch and the `finally` of `signOut()`; `Injector` field), `client/src/app/core/auth/auth-session.spec.ts` (new describe, 5 tests, real `provideRouter` without the T-1 handler, rejecting `login` `loadComponent`, `FULL_PAGE_LOAD` spy, `settle()` helper).
  - Implementer verification: `cd client && npx ng test --watch=false && npx ng build` → Test Files 101 passed (101), Tests 1239 passed | 1 skipped (1240); build complete.
  - Red run (`auth-session.ts` unchanged): `Tests 4 failed | 25 passed (29)` — tests 1, 2, 3, 4 each `AssertionError: expected "vi.fn()" to be called once with arguments: [ '/login' ]  Number of calls: 0`; test 5 (control) green. Test 3 red is extra (it also asserts the final load).
  - Falsifiers: A (plain `navigateByUrl`, no catch) → tests 1–4 red, same assertion, test 5 green. B (guarded `reload` instead of `forceLoad`) → only test 2 (storage blocked) red, same assertion. Restored → 29/29.
  - Evidence re-run (Leader inline, non-author): VERIFIED — 101 files / 1239 passed / 1 skipped; `ng build` complete; budget warnings unchanged from the staging baseline (+171.80 kB initial, +163 B qa-tokens.css, pre-existing).
  - Reviewer: **PASS** — § 8 `goToLogin()` row and DD-2 met, all three call sites replaced, scope held; Disqualifier not hit (real router, logout flushed, failures land on the spy line); `signOut()`/`expire()` no longer reject (the old unhandled promise from `qa-shell.ts:201` and from the interceptor's `void session.expire()` is gone); `Injector` + `injector.get` is the correct lazy reading of N-5 (`inject()` cannot run after an `await`).
  - runtime events: none.
- **spawns:** implementer 18 calls, 114852 tokens, ended partial (Not Done / Assumptions present, no owed item); reviewer 11 calls, 57522 tokens, ended complete.
- **Not Done / Assumptions (Implementer, summary):** (1) manual DevTools check left to Leader/Santi (HITL, done below); (2) no test with the T-1 handler wired in — with it, the guarded `reload('/login')` fires first and `forceLoad` is a no-op (design § 3), still one full load; (3) test 3 also red under falsifier A (extra). Deviation: `inject(Injector)` field + `injector.get(PageLoadRecovery)` at call time instead of `inject(PageLoadRecovery)` — `inject()` is invalid after an `await`. Leader adjudication: no blocker, no owed item → no continuation; the Reviewer confirmed the deviation conforms.
- **Manual check (requirements § 7 accepted gap) — Leader, 2026-12-01, Chrome, production build served locally:**
  - Setup: `npx ng build` output of this branch served with `PORT=4320 NG_ALLOWED_HOSTS=localhost node dist/onecgiar-qa/server/server.mjs`. Signed in with the project's design user (sessionStorage `qa.designSession`; localhost is a design host), opened `/cycle` by full load: the login chunk `chunk-CKoTs6YS.js` was never loaded in the tab (resource timing).
  - "Deploy": renamed `browser/chunk-CKoTs6YS.js`; `curl` → `302` (same as qatest, P-5).
  - Avatar → **Sign out**: a full page load happened (window marker gone) and the request went to `/login` (title "Sign in · PRMS Quality Assurance", `qa.designSession` cleared, `qa.pageLoadRetry = "/login"` → the router handler's guarded load ran first, design § 3). No empty shell. The screen was then blank at `/` because the simulated chunk was still missing after the reload — the accepted JD-8 case (in a real deploy the reload brings the new build).
  - Chunk restored (= the new build), `/login` loaded: login screen shown, `qa.pageLoadRetry = null` → the loop-guard reset via the T-1 environment initializer works in the real app.
  - Control, chunk present: `/cycle` → **Sign out** → `/login` in-app, no full load (marker kept).
  - Not checked by hand: session expiry (the design user never calls the API; no local backend) — covered by unit test 4. **Santi's follow-up:** on qatest after the next deploy, sign out from a tab opened before the deploy.
- **Decisions made:** accepted the `Injector` deviation. No execute-time spec edit.
- **ADVISORY (Reviewer, 4R — recorded, not tasks):**
  - Reliability: no test with the T-1 handler wired in (would catch a double load); suggested: same fixture + `withNavigationErrorHandler(handlePageLoadError)`, assert `FULL_PAGE_LOAD` once. (The manual check above exercised that path once.)
  - Reliability: the design-user branch of `signOut()` has no regression test (one line, same helper; exercised by the manual check).
  - Resilience: T-1 forward pointer accepted, not fixed — if the guarded `reload('/login')` is cancelled after setting `underWay`, `forceLoad` is a no-op and the tab stays on the shell (design § 8 N-3; `release()` already silences the app's own prompt). Not coverage.
  - Risk: `goToLogin()` catches every rejection, not only page-load errors (as DD-2 says); P-10 shows no loop or revived session.
  - Readability: the `// @akili-spec` line sits between the previous method and the JSDoc.
- **Issues encountered:** the SSR server refused `localhost:4320` (`Header "host" … is not allowed`, `angular.json` `allowedHosts: []`) — worked around for the check with `NG_ALLOWED_HOSTS=localhost`; no code change.
- **Final verification:** VERIFIED + manual check above.
- **Running totals vs budget (2 tasks · ~75 LOC prod + ~140 LOC tests · 2 review rounds):** tasks 2/2 · LOC ~152 prod + 354 tests ≈ 506 (budget 215; overrun accepted by Santi after T-1) · review rounds 2/2.

## 3. Summary

| Task | Result | Attempts | Review |
|---|---|---|---|
| T-1 Recover a page whose code cannot be loaded | PASS | 1 | Reviewer PASS |
| T-2 Sign-out and expiry always reach login | PASS | 1 | Reviewer PASS |

- Branch `fix/sign-out-stuck-shell` (worktree `D:/Desarrollo Empresa/onecgiar_qa-signout`). Next per team flow: `git merge --no-ff` into `staging-center`; `staging` needs Yeck's OK.
- Open follow-ups: Santi's qatest check after a deploy; the Reviewer advisories above (not tasks); persona drift fix on `staging`; at archive, align design § 8 wording (reset also on `urlAfterRedirects`) and the T-1 scope (environment initializer).

## 4. Post-merge check on TEST (qatest) — 2026-12-01 / 2026-12-02

- **Merges (Yeck OK 1-dic):** `dev` `8f57e71`, `staging-center` `ac63f72`, `staging` `10897e6` (full client suite on the merged `staging` before push: 102 files, 1283 passed, 1 skipped; `ng build` green). `main` reached through PR #15 (`d16fa0a`).
- **Fix deployed:** qatest served `main-H7OZGCAE.js`, which contains `qa.pageLoadRetry`.
- **Normal paths (Leader, Chrome, `admin@prms.pr` session):** Results, Cycle, Fields, Assessors, Overview opened in-app, no full load, `qa.pageLoadRetry` null throughout. **Sign out** → `/login` in-app, no full load, Sign in screen shown.
- **Old-tab case (Santi, Chrome DevTools request blocking, replaces waiting for a second deploy):** fresh load on `/cycle`; the Assessors chunk blocked (Network → Block request URL); page reloaded on Cycle; click **Assessors** → one full load, `qa.pageLoadRetry = "/assessors"`, the page stayed blank with no further reload (loop guard held; the blocked retry ended at `/`, the accepted JD-8 case). Blocking removed, F5 → Overview; click **Assessors** → page shown in-app and `qa.pageLoadRetry` cleared.
- **Not checked on TEST:** sign-out with the login chunk blocked (same handler path, checked locally in T-2's manual check) and session expiry (unit test 4).
- **Verdict:** FR-3 and NFR-1 confirmed on TEST; FR-1 normal sign-out confirmed on TEST. Spec closed.
