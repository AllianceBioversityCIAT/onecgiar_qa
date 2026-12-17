# Kaizen Entry — changes/reopen-step-one

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/reopen-step-one` |
| Date | 2026-12-16 |
| Branch | feat/reopen-step-one (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 11 code tasks (T-2…T-12) + 2 human gates | tasks.md |
| Reviewer FAIL rework attempts | 4 (T-3, T-5, T-6, T-11 — one each) | execution.md — T-3, T-5, T-6, T-11 |
| HALTs / FATAL_FAILs | 0 · budget tripwire stops: 2 (after T-4, before T-6) | execution.md — Gate after T-4, Gate before T-6 |
| Pivots | 1 (step-1 reopen allowed while step 2 is in progress, option A) | execution.md — 2026-12-15 Pivot |
| PRODUCT_BUGs | 0 (no test-report.md) | — |
| Judgment-day severe findings | amendments in judgment rounds 1 and 2, all approved by Santi 2026-12-11 | judgment.md |
| Validation FAIL / WARN | 0 / 6 | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | execution.md |
| Escaped defects (§3) | 0 | validation-report.md |

## Lessons

- **KZ-changes--reopen-step-one-1 — A migration on a branch that reaches `dev` before `staging` must be written safe to run twice and regenerated at the staging merge.** (Product, Medium)
  - Root cause: the migration number and `when` were fixed at T-2 (0022). The branch went to `dev`, so TEST applied 0022. Other branches then landed 0023–0028 on `staging`. Drizzle runs only entries whose `when` is above the last applied one, so 0022 would have been skipped on staging and PROD. Fixing it needed a regeneration as 0029, a guard on every DDL, and a special rule for `dev`'s journal. This is the fourth sighting of migration collisions across parallel branches (noted in `changes--move-ahead-early-step-two`, `changes--move-ahead-early`, `bugfix--ai-usage-admin-role-code`); this time it reached a real fix.
  - Evidence: execution.md — HANDOVER items 5 and 7; T-11 Reviewer round 18 issue 1; *Staging merge preparation* (3e95bfce).
  - Standardization: → P1
- **KZ-changes--reopen-step-one-2 — A time-window rule (allowed "before step N opens") is checked against the real step schedule before approval.** (Product, High)
  - Root cause: FR-1 limited the reopen to "before step 2 opens", from MG's answer to Q-5. No one checked how timelines are scheduled. QA steps run back to back (step 2 opens the minute after step 1 closes), so the approved rule could almost never apply. A pivot, T-12 and a second front round followed after T-8.
  - Evidence: requirements.md § 4 Q-5; execution.md — 2026-12-15 Pivot (option A); tasks.md T-12 *Decision*.
  - Standardization: → P2

## Noted, not a lesson

- Recurrence of KZ-auth--user-management--core-2 (budget): the LOC budget was raised three times, and the test LOC finished at 6,961 against the original 1,800 → P3.
- When part of a task (the client of T-9 and T-10) is done by another person on another branch, `tasks.md` statuses stayed stale until validation. One sighting.
- The G-2 walk left out the down script on a copy and the close-log checks. That gap was accepted at validation, not caught by a gate.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `server/src/database/AGENTS.md` § Migrations and seeds |
| Edit | "A migration on a feature branch that goes to `dev` before `staging` is written safe to run twice (`CREATE TABLE IF NOT EXISTS`; an `information_schema` guard + PREPARE per DDL). At the staging merge it is regenerated with the next free number and a `when` above staging's last entry. `dev` keeps every journal row TEST already applied." |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P2

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/requirements.md` (requirements checklist) |
| Edit | "A rule that depends on a step window ('before step N opens', 'while step N is open') cites the real gap between the steps on an existing timeline (qatest or PROD) before the requirement is approved." |
| Severity | High |
| Status | applied (2026-12-17) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add `changes/reopen-step-one` to the source specs; recurrence 24 → 25 (three budget raises; test LOC 1,800 → 7,300). |
| Severity | High |
| Status | applied (2026-12-17) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` (file table) |
| Edit | Add rows: "`step-reopen-rules.ts`, `step-reopen.service.ts`, `step-reopen.store.ts`, `step-reopen.controller.ts` — Admin reopen of a closed step 1 (preview, reopen, latest; F-060)" and "`relock.service.ts`, `relock.store.ts` — the re-lock outbox to Reporting intake, dispatched by `release-sweeper.ts`". |
| Severity | Low |
| Status | applied (2026-12-17) |

### P5

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/trd/trd.md` § 5 Data Model (row of `assessment_releases`) |
| Edit | Replace "`assessment_releases` is the release outbox (unique `assessment_id`)" with "`assessment_releases` is the release outbox (one live release per assessment through the stored `live_key`; `cancelled` and superseded rows allowed, migration 0029). `assessment_relocks` (re-lock outbox) and `timeline_reopens` (reopen record) come with 0029". |
| Severity | Medium |
| Status | applied (2026-12-17) |
