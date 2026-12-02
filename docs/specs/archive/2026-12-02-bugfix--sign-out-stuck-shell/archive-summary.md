# Sign-out leaves an empty shell — Archive Summary

**Outcome:** fixed and checked on TEST. A tab opened before a deploy no longer stays on an empty shell. When a page's code cannot load, the app reloads that URL once (with a confirm if a form has unsaved work). Sign-out and session expiry fall back to a full load of `/login`.

## Document Control

| | |
|---|---|
| Original spec path | `docs/specs/bugfix/sign-out-stuck-shell` |
| Archive date | 2026-12-02 |
| Final status | Complete: T-1 PASS, T-2 PASS (Reviewer, attempt 1 each); TEST check passed |
| Branch | `fix/sign-out-stuck-shell`, merged into `dev` (`8f57e71`), `staging-center` (`ac63f72`), `staging` (`10897e6`, Yeck OK 1-dic); in `main` via PR #15 |
| Archived by | Santi Sánchez, via `/akili-archive` on `docs/archive-sign-out-stuck-shell` |

## Requirements Delivered

| ID | Delivered by | Evidence |
|---|---|---|
| FR-1 Sign-out reaches login (old tab: full load; normal: in-app; server logout still called) | T-2 | 5 regression tests, red run + 2 falsifiers; local prod build with the login chunk removed; normal sign-out on TEST |
| FR-2 Expiry reaches login, deep link kept | T-2 | Unit test 4 (not checked by hand) |
| FR-3 A page whose code cannot load is reloaded once; other errors untouched; unsaved work confirmed | T-1 | 18 tests through the real `appConfig`, falsifiers (a)–(e); TEST with the Assessors chunk blocked |
| NFR-1 No reload loop | T-1 | Loop-guard tests; TEST: one reload, then stayed put; key cleared after a good load |
| NFR-2 SSR safe | T-1 | Server-platform tests; Reviewer check |
| NFR-3 No library, no server change | T-1, T-2 | Diff |

## Files Changed

| File | Change |
|---|---|
| `client/src/app/core/navigation/page-load-recovery.ts` | New: `isPageLoadError`, `FULL_PAGE_LOAD`, `PageLoadRecovery` (guarded `reload`, `forceLoad`, reset), router handler |
| `client/src/app/core/navigation/page-load-recovery.spec.ts` | New, 18 tests |
| `client/src/app/core/forms/unsaved-changes.ts` | `release()` |
| `client/src/app/app.config.ts` | `withNavigationErrorHandler(handlePageLoadError)` + environment initializer |
| `client/src/app/core/auth/auth-session.ts` | Private `goToLogin()` used by `expire()` and both `signOut()` exits |
| `client/src/app/core/auth/auth-session.spec.ts` | 5 regression tests |

## Test Evidence

- Client suite 1239 passed / 1 skipped on the branch; 1283 / 1 skipped on the merged `staging`. `ng build` green (2 budget warnings, pre-existing).
- No `test-report.md`: Bug Mode Lite, tests were part of T-1 and T-2. Absence accepted by Santi (2026-12-02, archive request).

## Validation

- No `validation-report.md`. Validation was the T-2 manual check on a local production build plus the TEST check in `execution.md` § 4. Absence accepted by Santi (2026-12-02).
- The planned TEST check ("sign out from a tab opened before a deploy") needed a second deploy; it was replaced by DevTools request blocking on TEST, which reproduces the same missing chunk.

## Accepted Warnings And Follow-Ups

| Item | Status |
|---|---|
| LOC ~506 vs ~215 budget | Accepted by Santi after the T-1 tripwire |
| Reviewer advisory: no test for the environment-initializer wiring | Open, not scheduled |
| Reviewer advisory: no test with the T-1 handler and `goToLogin()` together; no test for the design-user branch of `signOut()` | Open, not scheduled |
| Reviewer advisory: an aborted guarded load leaves `forceLoad` a no-op in that tab (design N-3) | Accepted by design |
| Sign-out with a blocked login chunk and session expiry not checked on TEST | Covered locally / by unit test |
| Persona drift (`akili doctor --agents --fix`) | To run on `staging` |
| `client/CLAUDE.md` note and HITL guidance | Pending items in `docs/specs/kaizen/bugfix--sign-out-stuck-shell.md` |

## Historical Notes

- Root cause: after a deploy, qatest answers a missing chunk with `302 → /`; the router rejects the lazy `login` route, `navigateByUrl` rejects, and the shell stays with an empty user.
- At archive, design § 8 "Loop-guard reset" and T-1's scope were aligned with what was built (`urlAfterRedirects`, environment initializer).
- After a blocked retry the router ends on `/` with a blank page (JD-8). It only happens when the chunk is still missing after the reload, which a real deploy does not cause.

## Diagrams

None: the spec has no `diagrams/` folder and makes no baseline diagram stale.
