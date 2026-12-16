# Kaizen Entry — bugfix/ai-usage-admin-role-code

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 1 + G-1 | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | 3 confirmed (F-1 contradiction, F-2, F-3) + 1 fix-caused (rollback pre-check grouped NULL `dedupe_action`), all fixed before execute | judgment.md — Rounds 1–2 |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md — G-1 |
| Budget | ~350 LOC vs ~215 (×1.6); tests ~281 vs ~170 — accepted 2026-12-07 | execution.md — Budget |

## Lessons

No new lesson. Judgment found and fixed its findings before any code (the gate worked); the budget overrun is a recurrence (P1).

## Noted, not a lesson

- **Migration number collision across parallel branches** (`0018` here and on `feat/round-one-second-assessment`, P-12 / R-3). Same signal as in `changes--move-ahead-early-step-two` and `changes--move-ahead-early`; this spec is the earliest sighting (2026-12-07). Now handled by coordinator-assigned numbers, so it stays below the lesson bar. Recurrence feed.
- `tasks.md` assumed a human applies the migration; the `qa-dev-cicd` pipeline does it on TEST. Corrected in-run.
- `prettier --check` warns on a CRLF file (`ai-suggestions.controller.ts`). Line-ending friction, recurring.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `bugfix/ai-usage-admin-role-code` — recurrence (×1.6): the migration's schema-spec describe was 78 lines vs ~15 planned and the e2e 169 vs ~105; the down-script header (pre-check, 29 lines vs ~15) was not budgeted. Note: a migration gate budgets its schema-spec pins and its rollback script, not only the SQL. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** none — `server/src/assessment/AGENTS.md` and `server/src/database/AGENTS.md` updated inside the spec.
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent.
