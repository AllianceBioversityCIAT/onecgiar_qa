# Kaizen Entry — bugfix/sign-out-stuck-shell

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/sign-out-stuck-shell` |
| Date | 2026-12-02 |
| Branch | docs/archive-sign-out-stuck-shell |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | none open | judgment.md |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md § 4 |
| Budget | 2/2 tasks, 2/2 review rounds; ~506 LOC vs ~215 (×2.4, tripwire after T-1, accepted) | execution.md — T-1 running totals |

## Lessons

- **KZ-bugfix--sign-out-stuck-shell-1 — The TEST check for a deploy-dependent bug was planned around a deploy nobody controls.** (Product, Low)
  - Root cause: T-2's verification said "after merge, Santi checks on qatest with a tab opened before a deploy". That needs a second deploy after the one that ships the fix, so the check waited more than an hour with no deploy in sight. Chrome DevTools request blocking on TEST reproduces the same missing chunk in two minutes, and it settled the check.
  - Evidence: tasks.md — T-2 Verification; execution.md — P-7 "Not done" (DevTools blocking left to a human) and § 4 (DevTools check on TEST).
  - Standardization: → P2

## Noted, not a lesson

- **Persona drift** at execute (Leader, Reviewer and Tester personas behind akili-specs v2.44.0). Santi chose to proceed and fix later; it is recorded in execution.md § 1, not here.
- **The SSR server refused `localhost:4320`** (`allowedHosts: []`) during the local production check; `NG_ALLOWED_HOSTS=localhost` worked around it. Environment friction only.
- **The Chrome extension cannot drive DevTools**, so request blocking stays a human step. That is why P2 names the human.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `client/CLAUDE.md` — "Angular Best Practices", after "Implement lazy loading for feature routes" |
| Edit | `- A lazy page whose code cannot load (an old tab after a deploy) is reloaded once by \`core/navigation/page-load-recovery.ts\` (router \`withNavigationErrorHandler\`, loop guard \`qa.pageLoadRetry\`); leaving for \`/login\` goes through \`AuthSession\`'s private \`goToLogin()\`. Do not add a second navigation error handler.` |
| Severity | Low |
| Status | applied (2026-12-02) |

### P2

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `client/CLAUDE.md` — new line at the end of "Angular Best Practices" |
| Edit | `- To check deploy-dependent behavior (missing lazy chunk, old tab) on TEST, block the page's \`chunk-*.js\` in Chrome DevTools (Network → Block request URL) instead of waiting for another deploy.` |
| Severity | Low |
| Status | applied (2026-12-02) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source spec `bugfix/sign-out-stuck-shell` (≈ 506 LOC vs ≈ 215; tests ≈ 2.5× their estimate, driven by the disqualifier that required router tests through the real `appConfig`). Recurrence 3: raise the priority of the pending budget-template item (auth entry P2). |
| Severity | Medium |
| Status | applied (2026-12-02) |

### Archive Step 3 (constitution sync)

- **Guide sync:** P1 above (new `core/navigation/` module; no child guide needed).
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified by this cycle.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` is absent, so no re-index applies.
