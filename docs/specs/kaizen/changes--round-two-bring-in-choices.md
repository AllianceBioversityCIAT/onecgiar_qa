# Kaizen Entry — changes/round-two-bring-in-choices

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/round-two-bring-in-choices` |
| Date | 2026-12-21 |
| Branch | feat/round-two-bring-in-choices (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated (Santi: "continue until the spec is done" after T-1) |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 5 (T-1..T-4 code, T-5 HITL walk) | tasks.md |
| Reviewer FAIL rework attempts | 2 (T-1 attempt 1, T-3 attempt 1) | execution.md — T-1, T-3 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0. There were 2 execute-time factual corrections: the `tasks.md` T-1 pin kinds, and the budget | execution.md — T-1 close, T-2 tripwire |
| Budget tripwires | 2: after T-2 (1018 vs ~950, raised to ~1900) and after T-4 (1969 vs ~1900, accepted) | execution.md — Budget Tripwire blocks |
| Runtime events | 2 (T-3: provider-limit death → rung 3; stall after resume → rung 4) | execution.md — T-3 attempt 1 |
| PRODUCT_BUGs | n/a (no `test-report.md`; per-task falsifiers plus the HITL walk stand in) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`; T-5 walk plus Santi's named waivers) | execution.md — T-5 |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 0 | execution.md — T-5 passes 1–3 |
| Drift attributable | none (no drift report for this spec) | — |

## Lessons

- **KZ-changes--round-two-bring-in-choices-1 — The Leader's brief narrowed a task's "Not touched" list past `tasks.md`, which blocked a requirement the task owned.** (Product + Methodology, Medium)
  - Root cause: the T-3 brief added `round-two-choice.copy.ts`, the T-2 copy file, to "Not touched". The `tasks.md` T-3 Scope did not list it. RBC-N-4 requires every user-facing string to sit in a copy file, so the Implementer had no legal home for the two skeleton labels and left them inline. The Reviewer failed T-3 on RBC-N-4, and the Leader had to lift its own narrowing.
  - Evidence: execution.md — T-3 attempt 1, Reviewer issue 1 (Violated Rule: requirements.md § 6 RBC-N-4), and "Leader decision on issue 1".
  - Standardization: → P1 (Product), P2 (upstream)

## Noted, not a lesson

- The `tasks.md` T-1 Tests line predicted the two `early-move.spec.ts` `track` pins as `'step-three'` / `'catch-up'`. Both fixtures open without the catch-up flag, so the catch-up coverage the task meant had no site, and attempt 1 failed review on that gap. This recurs KZ-auth--user-management--core-3 → P3.
- The test budget overran twice: specs were ≈600 of T-2's 877 lines (two 8-row precedence tables plus adjacent-row cases) and most of T-4's additions. This recurs KZ-auth--user-management--core-2 → P4.
- Runtime: the T-3 worker died on a provider limit, and its resumed context then stalled for 600 s ("No python; use node for the edit"). The rung-4 brief added a stall guard (`--watch=false`, timeouts, Edit/Write instead of node one-liners), and the next spawns ran clean. One occurrence, tooling.
- Walk: synthetic `KeyboardEvent('Escape')` and `click()` from page JavaScript stacked drawers and produced a false `aria-hidden="true"` reading. A clean reload with real input did not reproduce it. Accessibility findings from a walk are confirmed with real input events before they are reported. One occurrence.
- The card B preview returned 503 for about 10 s twice (the Reporting `/qa/results` timeout), then answered in 1.2 s. Environment, not code.
- Server question, outside this spec: a result that is both resubmitted and carried reads `carried` in the sync preview and `resubmitted` in readiness. The totals agree.
- The baseline captured only the tail of the build output and missed a pre-existing budget warning. A stash build confirmed the warning predates the spec. Friction only.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `.agents/leader.md` — project block (append) |
| Edit | "A brief's "Not touched" list may add files beyond `tasks.md` only after checking that no requirement the task covers needs one of them (a copy-file rule such as RBC-N-4 is the usual case); otherwise copy the task's list verbatim. (KZ-changes--round-two-bring-in-choices-1)" |
| Severity | Medium |
| Status | applied (2026-12-21) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | `/akili-execute` Brief contract (a) narrow-never-widen: a narrowing is checked against the task's requirements, and a "Not touched" addition that removes the only legal home for an owned requirement (for example a copy-file rule) is a widening of risk, not a narrowing (KZ-changes--round-two-bring-in-choices-1). |
| Severity | Medium |
| Status | upstreamed (2026-12-21, docs/specs/kaizen/upstream-2026-12-21.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-3 |
| Edit | Add source `changes/round-two-bring-in-choices`; recurrence 8 — the `tasks.md` T-1 Tests line named a `'catch-up'` pin on a fixture that opens in step-three mode; the claim was not read against the spec file. |
| Severity | Medium |
| Status | applied (2026-12-21) |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/round-two-bring-in-choices`; recurrence 33 — the budget was ~950 LOC and the final total was 1969 (two tripwires). The specs for two 8-row precedence tables, with adjacent-row cases, were not budgeted as their own lines. |
| Severity | High |
| Status | applied (2026-12-21) |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `.agents/reviewer.md`, `.agents/leader.md`, `.agents/tester.md` |
| Edit | Run `akili doctor --agents --fix` on `staging`. The run found reviewer `audit-checklist`, leader `test-harness` and tester `context-alignment` / `prove-behavior` outdated (matched 2.30.0, CLI v2.47.0). Keep the custom-edited sections. |
| Severity | Low |
| Status | applied (2026-12-21) — `akili doctor --agents --fix --allow-branch` on kaizen/apply-2026-12-21: leader test-harness, reviewer audit-checklist, tester context-alignment and prove-behavior fixed; custom-edited leader primary-instructions and implementer reporting kept |
