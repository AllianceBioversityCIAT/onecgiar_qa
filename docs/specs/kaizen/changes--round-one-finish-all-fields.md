# Kaizen Entry — changes/round-one-finish-all-fields

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/round-one-finish-all-fields` |
| Date | 2026-12-19 |
| Branch | feat/round-one-finish-all-fields (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 7 (T-1..T-6 + T-5a added at the T-5 gate) | tasks.md |
| Reviewer FAIL rework attempts | 5 (T-4 ×1, T-5 ×1, T-5a ×2, T-6 ×1) | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (5 owner-approved amendments at gates) | execution.md — decisions |
| Budget tripwires | 3 (after T-2, T-3, T-4); ~800 → ~5,500 LOC; final ≈4,700 | execution.md |
| Runtime events | 0 | execution.md |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted; HITL walk) | — |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 1 caught before merge: T-4 attempt-1 `Errors 1 error` (unit exit 1) passed the Leader re-run | execution.md — T-4 |
| Drift attributable | none (no drift report) | — |

## Lessons

- **KZ-changes--round-one-finish-all-fields-1 — A table "copied" into a second spec had no completeness gate, and three FAILs were rows left out.** (Product + Methodology, High)
  - Root cause: DD-5 said the parity table is copied into the server and front specs, but no task Done asked for a mechanical row-by-row diff. The front copy missed a ToC row (T-5 attempt 1), then the amended rows were derived as a subset (T-5a attempt 2), and the server label lookup diverged from the page (T-4 attempt 1). Each was caught only by a Reviewer reading both files.
  - Evidence: execution.md — T-5 attempt 1 FAIL, T-4 attempt 1 FAIL, T-5a attempt 2 FAIL; the sweep that finally closed it (78 rows, 0 missing) came from a Leader brief, not the task.
  - Standardization: → P1 (Product), P2 (upstream)

- **KZ-changes--round-one-finish-all-fields-2 — Removing a control removed what was reachable only through it.** (Product, Medium)
  - Root cause: the §7 amendment hid "Finish anyway" in round 1 without asking what lived only behind it; the named list with links rendered only in the confirm step, so the first T-5a attempt lost RFA-R-2. A second hidden path (acting Admin with no step read) surfaced only in review.
  - Evidence: execution.md — T-5a attempt 1 FAIL (count-only warn step), attempt 2 ADVISORY (acting Admin), design.md §7 Exception.
  - Standardization: → P3

- **KZ-changes--round-one-finish-all-fields-3 — The test budget was sized from production LOC again.** (Product, Medium; recurrence of KZ-auth--user-management--core-2)
  - Root cause: ~800 LOC (≈260 prod) ignored the parity tables, a generated `open()` snapshot (742 lines) and e2e fixture changes; three tripwires fired on test lines.
  - Evidence: execution.md — tripwires after T-2, T-3, T-4.
  - Standardization: → P4 (digest-update)

## Noted, not a lesson

- The Leader's evidence re-run grepped test counts only and recorded VERIFIED over a unit run that exited 1 (T-4 attempt 1); the re-run now checks the exit code and the `Errors` line. The command already requires a faithful re-run; single miss.
- Implementers ran past the 60-call checkpoint bound without a checkpoint report (168, 225, 136 calls); persona drift was reported at start (`akili doctor --agents`), not fixed on the feature branch.
- QA's load feed serves only W1/W2 results; test data on Reporting TEST must be created via "Report emerging result" (recorded in personal memory, environment fact).
- Pre-existing flaky e2e `admin-config-cycles.e2e-spec.ts` (`3606` vs a random request id) failed CI once.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` — Consumers / Done conventions |
| Edit | "When a design says a case table is copied into a second spec (parity), the task that owns the second copy carries a mechanical completeness check in its Done: a row-by-row diff of inputs and expected values between the two files, reported as `<n> rows, 0 missing`. (KZ-changes--round-one-finish-all-fields-1)" |
| Severity | High |
| Status | applied (2026-12-19) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | AKILI methodology — `/akili-specify` task template (parity / copied tables) |
| Edit | Same rule as P1, for the methodology's task template. |
| Severity | High |
| Status | upstreamed (2026-12-19, docs/specs/kaizen/upstream-2026-12-19.md) |

### P3

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` — Conventions → Reversion challenge |
| Edit | "When a change removes or hides a UI control, list what the user could reach only through it (content, links, server paths) and say where each one lives after the change. (KZ-changes--round-one-finish-all-fields-2)" |
| Severity | Medium |
| Status | applied (2026-12-19) |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Recurrence +1 (KZ-changes--round-one-finish-all-fields-3): three tripwires on test LOC (~800 → ~5,500); count generated snapshots and copied parity tables as their own lines in the budget. |
| Severity | Medium |
| Status | applied (2026-12-19) |
