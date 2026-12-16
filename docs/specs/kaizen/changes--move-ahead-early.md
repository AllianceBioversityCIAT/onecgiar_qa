# Kaizen Entry — changes/move-ahead-early

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/move-ahead-early` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 8 (+ T-1 correction) | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-5, T-7, T-8 record) | execution.md — T-5, T-7, T-8 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 formal; 2 spec tensions amended at gates (T-1, T-4) | execution.md — T-1, T-4 Issues |
| Budget tripwire | 2 (T-2: ≈ 2,040 vs ~800; T-5: ≈ 6,300 vs ~5,000; final ≈ 6,630 vs ~7,000) | execution.md — T-2, T-5 |
| PRODUCT_BUGs | — (no test-report.md) | — |
| Judgment-day severe findings | 0 open | judgment.md |
| Validation FAIL / WARN | — (no validation-report.md) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md — T-8 walk |

## Lessons

- **KZ-changes--move-ahead-early-1 — A late-decided open question was folded into the design as a parenthetical that contradicted a requirement's BUT clause.** (Product + Methodology, Medium)
  - Root cause: when Santi decided Q3 (the TPB window opens too), the design gained "(or, Q3, `tpb`)" in § 7.4's withdraw window. Nobody re-read MAE-R-3's BUT clause ("must NOT stay writable after step 3 closes") or DD-7 ("closed never opens") against it. The Implementer built the `tpb`-upcoming branch literally, which let the Lead withdraw after step 3 had closed. The requirement won and the branch was removed.
  - Evidence: execution.md — T-5 attempt 1, Reviewer FAIL ("design.md § 7.4's '(or, Q3, tpb)' contradicts both if read literally; the requirement wins").
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- Migration number collision across parallel branches (0022 → 0023, re-chained on `dev`). Second sighting after `changes--move-ahead-early-step-two`; now handled by coordinator-assigned numbers.
- Two Leader sessions on one checkout during a merge (concurrency incident). No damage; stopped by hand.
- The 4R sweep-predicate risk was proven only as SQL text; it was carried to the qatest walk and observed there (step 4).

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` (§ 11 Premise Ledger guidance, append) |
| Edit | `When an open question is decided after requirements are approved, the edit that folds it into the design lists every requirement BUT / AND IT MUST clause and DD on the same window or state, and states that the new text does not contradict them. (changes/move-ahead-early)` |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | In the design template, require a contradiction check when a late-decided open question is folded into the design: cite each requirement BUT / AND IT MUST clause and design decision on the same window or state, and confirm the new text agrees with them. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/move-ahead-early`: ~800 LOC planned (≈ 480 tests); raised to ~5,000 at T-2 and ~7,000 at T-5; final ≈ 6,630. T-2 cause named in the log: the OpenAPI model, the in-memory fake and one suite per defect-class gate were not sized. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-3 |
| Edit | Add source `changes/move-ahead-early`: the T-7 front contract said the readiness read is "Always 200" and left 404 / 409 / 503 / 400 out of the POST error table, against `loads.controller.ts:167-205`. Reviewer FAIL, one rework. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-bugfix--lead-round-one-delete-1 |
| Edit | Add source `changes/move-ahead-early`: MAE-NFR-1 / MAE-R-8 ("no test edited") were approved while T-1's new columns forced schema-shape pin edits (`schema.spec.ts`, `loads.unit-of-work.spec.ts`) and DD-9 forced a pinned-predicate edit (`loads.store.reporting-state.spec.ts:87`). Amended twice at gates. |
| Severity | High |
| Status | applied (2026-12-15) |

### P6

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/ingestion/AGENTS.md` (`loads.controller.ts` row, ~line 14; add an *Early step-3 move* section) |
| Edit | Add `GET /timelines/:id/loads/early-readiness` (ADMIN) to the route list, and: `POST …/loads` with `earlyCells` runs an early load that takes only the chosen cells' candidates, stamps `timeline_results.moved_early_at`, records `timeline_loads.early_cells`, and skips the Reporting check and the not-submitted sweep (changes/move-ahead-early). |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P7

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` (Round 2 table, after the *Withdraw* row, ~line 76) |
| Edit | Add: a membership with `moved_early_at` opens the Lead (and TPB) write window while its step is `upcoming` (`RoleStepRow.earlyOpen`); the Lead withdraw window never reopens after step 3 closes (changes/move-ahead-early DD-7). |
| Severity | Low |
| Status | applied (2026-12-15) |

### P8

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/trd/trd.md` § 5.1 MySQL (TRD content; no ADR superseded, so not `trd-adr`) |
| Edit | Add `timeline_loads.early_cells` (json, nullable) and `timeline_results.moved_early_at` (datetime, nullable), migration `0023_move_ahead_early` (changes/move-ahead-early). |
| Severity | Low |
| Status | applied (2026-12-15) |
