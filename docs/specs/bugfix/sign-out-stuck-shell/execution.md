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
