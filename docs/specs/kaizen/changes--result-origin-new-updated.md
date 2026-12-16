# Kaizen Entry — changes/result-origin-new-updated

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/result-origin-new-updated` |
| Date | 2026-12-15 |
| Branch | feat/result-origin-new-updated (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 4 (T-1..T-4) | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 3: T-2 (implicit FAIL, Leader re-run MISMATCH: `schema.spec.ts`), T-3 (vacuous AND case; JSDoc order), T-4 (P-10 overstated; staging proof missing) | execution.md — T-2, T-3, T-4 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0; execute-time spec edits 1 (T-1 Done-when "key-only additions") | execution.md — T-1 |
| Runtime events | 1 provider-limit death (T-3 Implementer), recovered by resume | execution.md — T-3 |
| Budget | 7 Reviewer verdicts (+1 implicit FAIL) against a 7-round tripwire (at the limit); test LOC ~430 vs ~300 | execution.md — Summary |
| Judgment-day severe findings | 2 (stale citations J-1, J-2), fixed before execute | judgment.md |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted); qatest walk passed | execution.md — qatest walk |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 0 | — |
| Drift attributable | none recorded | docs/specs/audits/ |

## Lessons

- **KZ-changes--result-origin-new-updated-1 — A migration task did not list the test that pins the migration set.** (Product, Medium; recurrence of KZ-ingestion--timeline-sync-2)
  - Root cause: T-2's *Consumers* field named the readers of the new types, but not `server/src/database/drizzle/schema/schema.spec.ts`. That spec pins the migration count, the `timeline_results` column map and the last journal tag. Adding 0024 broke all three. Like KZ-ingestion--timeline-sync-2, the task was cut by the files it edits, not by the tests that pin what it changes. The Implementer ran `src/ingestion` and the e2e tests but not `src/database`.
  - Evidence: execution.md — T-2 attempt 1 (Leader re-run: `expected … length of 23 but got 24`, `'0024_result_origin'` vs `'0023_move_ahead_early'`) and "Issues encountered".
  - Standardization: → P1 (local), P2 (digest-update)

## Noted, not a lesson

- T-3's AND-with-another-filter case was vacuous: `programId=2` alone already gave the expected row. The tasks.md Disqualifier named this risk, and the Reviewer caught it. The gate worked as designed. Recorded once.
- T-4's note said P-10 was "confirmed" when it had only been relayed. Doc claims written ahead of the source are the class of KZ-auth--user-management--core-3. The Reviewer caught it. Recorded for recurrence.
- Judgment J-1/J-2 were stale line and grep citations at specify time. They belong to the class of KZ-admin-config--timeline-step-times-2 (commands and citations not re-run against HEAD) and were fixed before execute.
- 7 environmental unit failures on the Windows worktrees (`no-qa-tokens` paths, `ai-contract` manifest, `node:sqlite`) cost a staging proof run in T-4. Earlier entries counted 6. Fixing them would save every spec this step.
- A provider rate limit killed one Implementer, and the resume ladder recovered it. Recorded once.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `server/src/database/AGENTS.md` — Rules (after "Change the schema in `drizzle/schema/*.ts`, then generate a new migration") |
| Edit | "A new migration also updates `drizzle/schema/schema.spec.ts`: it pins the migration count, each table's column map and the last journal tag. List it in the task's Consumers and run `npx vitest run src/database` with the task. (KZ-changes--result-origin-new-updated-1)" |
| Severity | Medium |
| Status | applied (2026-12-16) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-ingestion--timeline-sync-2 |
| Edit | Recurrence +1 (KZ-changes--result-origin-new-updated-1, `changes/result-origin-new-updated`): the tests that pin what a task changes include structural pins (migration count, column map, journal tag), not only behaviour pins. Add this spec as a source. |
| Severity | Medium |
| Status | applied (2026-12-16) |
| Apply note | Merged with changes--lead-round-two-counts#P2. |

### P3

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — new row in the round-2 / worklist rules table, or a short section after "Worklist counters" |
| Edit | "Origin (QA-11, spec `changes/result-origin-new-updated`): each worklist row carries `isReplicated` (`true` updated from an earlier report, `false` new, `null` unknown; key never omitted). It is NOT `updated` (round-2 changed fields). `origin=new\|updated` (CSV, de-duplicated, max 50) filters `is_replicated = 0 / 1`; `null` rows never match; counters ignore `origin`. Map with `?? null`, never `Number(x) === 1`." |
| Severity | Medium |
| Status | applied (2026-12-16) |
| Apply note | Added as the section "Worklist origin (QA-11 …)". |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/database/AGENTS.md` — `../../drizzle/` row |
| Edit | "**`0024` (`result_origin`, QA-11)** is additive: one nullable `timeline_results.is_replicated` boolean, no default, no back-fill (old memberships read `NULL`). It is set once, when a load creates the membership. Manual down script: `drizzle/rollback/0024_result_origin.down.sql` (lossy)." |
| Severity | Low |
| Status | applied (2026-12-16) |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/ingestion/AGENTS.md` — Rules |
| Edit | "`FeedListItem.isReplicated` comes from the list item's `is_replicated` through `boolOrNull`: only a JSON boolean is kept, and anything else is `null`. Every load kind copies it once onto the new membership (`load-runner.ts` literal); it is never updated afterwards and is not part of the snapshot or hash." |
| Severity | Low |
| Status | applied (2026-12-16) |
| Apply note | `boolOrNull` located in `reporting-results-feed.client.ts`. |
