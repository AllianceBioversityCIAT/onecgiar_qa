# Kaizen Entry — changes/worklist-kp-type-melia

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/worklist-kp-type-melia` |
| Date | 2026-12-16 |
| Branch | feat/worklist-kp-type-melia (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 7 (T-1..T-7) + 4 merge reviews (staging-in, dev, staging; plus the archive fixes) | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 2 (T-4 failure log without counts; T-7 contract example with `"KP"` instead of `knowledge_product`) | execution.md — T-4, T-7 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Budget tripwires | 2 (after T-4: 1,098 vs ~850 LOC → ~1,800; after T-6: 1,887 vs ~1,800 → ~2,050); overrun is tests | execution.md — Gates |
| Runtime events | 4 provider-limit deaths (T-1 Reviewer, T-2 Implementer, staging-in merge Implementer + Reviewer), all recovered at rung 3 | execution.md |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | 0 / 6 (3 fixed at archive, 3 accepted) | validation-report.md §11 |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 0 (the staging journal order was caught before the push) | execution.md — Merge to staging |
| Drift attributable | none (`docs/specs/audits/` holds no drift report) | — |

## Lessons

- **KZ-changes--worklist-kp-type-melia-1 — A migration's `when` is per environment, and the spec assumed one value.** (Product, High; recurrence of the note in `changes--move-ahead-early-step-two`)
  - Root cause: DD-8 said "its `when` stays the generation time", but dev and staging receive migrations in different orders. 0027 needed one `when` above dev's 0028 and another above staging's 0025. The auto-merged staging journal first placed 0027 below 0025, which PROD would have skipped silently. The rule (re-stamp at each staging merge; keep dev's applied rows when staging comes into dev) existed only in the coordinator session and in personal memory, not in a repo guide.
  - Evidence: execution.md — "Merge to staging" (when 1797387167073, carry forward) and "Merge to dev" (staging-order risk); design.md DD-8, §13.
  - Standardization: → P1

- **KZ-changes--worklist-kp-type-melia-2 — The test budget was sized from production LOC again.** (Product, Medium; recurrence of KZ-auth--user-management--core-2)
  - Root cause: design §12 set ~850 LOC (≈300 production + 550 tests). The tests alone reached 773 by T-4 because each defect-class gate (SQL shape, in-memory parity, e2e 400s, falsifiers) needed its own suite. Both tripwires fired on test LOC.
  - Evidence: execution.md — Gate after T-3/T-4 and Gate after T-6; Summary "the overrun is tests".
  - Standardization: → P2 (digest-update)

- **KZ-changes--worklist-kp-type-melia-3 — Written facts drifted from the code and from what was verified.** (Product, Medium; recurrence of KZ-auth--user-management--core-3)
  - Root cause: the T-7 contract example used the result type `"KP"`, which the code never returns. After the qatest walk, `qa-context.md` and `front-contract.md` still said the TEST data was unverified. Neither was re-read against the code or the latest evidence before it was reported done.
  - Evidence: execution.md — T-7 attempt 1, Reviewer FAIL; validation-report.md §10 (stale text) and §11 WARN 1.
  - Standardization: → P3 (digest-update)

## Noted, not a lesson

- T-4 FAIL: the failure log left out the counts that KPM-NFR-4 asks for. This was a single miss caught by review, with no pattern behind it.
- Advisory carried forward: the JSDoc on `WorklistService.options` still names the removed load check. This is product code, so it is left for the next change that touches the file.
- The test file for the archive fix was committed with `✅ test(...)`. The team's commit list in `CLAUDE.md` §2.2 has no test emoji.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `server/src/database/AGENTS.md` — rules section |
| Edit | "Drizzle applies a migration only when its journal `when` is greater than the last applied one; the number is a label. At each staging merge, regenerate the branch's migration on top of staging's last entry with `when` = now. When staging's journal comes into dev, keep dev's `when` for entries TEST already applied. A migration can therefore carry two `when` values (dev ≠ staging). (KZ-changes--worklist-kp-type-melia-1)" |
| Severity | High |
| Status | applied (2026-12-16) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Recurrence +1 (KZ-changes--worklist-kp-type-melia-2): two tripwires on test LOC (~850 → ~2,050). |
| Severity | Medium |
| Status | applied (2026-12-16) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-3 |
| Edit | Recurrence +1 (KZ-changes--worklist-kp-type-melia-3): widen the lesson to "re-read after new evidence arrives (a HITL walk), not only before reporting". |
| Severity | Medium |
| Status | applied (2026-12-16) |
