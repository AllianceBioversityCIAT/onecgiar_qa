# Kaizen Entry — changes/move-ahead-early-step-two

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/move-ahead-early-step-two` |
| Date | 2026-12-15 |
| Branch | feat/move-ahead-early-step-two (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 10 | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-3 ×1, T-4 ×1 lens B, T-9 ×1) | execution.md — T-3, T-4, T-9 attempt 1 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (migration renumber 0024 → 0025 by coordinator decision, not a pivot) | execution.md — Migration renumber |
| Budget tripwire | 1 (T-6: ≈7,540 vs ~6,000 LOC; final ≈14,100 lines incl. snapshot JSON, tests ≈6,300 vs 4,500 planned) | execution.md — Budget Tripwire: T-6 |
| PRODUCT_BUGs | 0 (no test-report.md) | — |
| Judgment-day severe findings | 0 open (design `JUDGMENT: APPROVED`, I-1 applied) | judgment.md |
| Validation FAIL / WARN | 0 / 4 | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 in code; 1 Leader-authored expectation error found at the qatest walk (step 8) | execution.md — T-10 walk run 1 |

## Lessons

- **KZ-changes--move-ahead-early-step-two-1 — Leader-authored text restated a spec rule in its own words, twice, and was wrong both times.** (Product + Methodology, Medium)
  - Root cause: the Leader wrote the T-9 forward pointer as "every **pending** round-1 result" instead of quoting the glossary "In step 2 (for a cell)". The Implementer copied it, and the Reviewer failed T-9. The Leader also wrote walk step 8 as "unmoved result not visible (404 / not listed)" instead of quoting MAS-R-5's BUT clause ("must NOT see their **comments**"). The SP list already showed every row before this spec (P2-3911), so the walk raised a false finding. The persona's "pointer briefs, verbatim at the source" rule covers briefs only. It does not cover forward pointers or walk scripts, and nothing asked for the pre-change behaviour as the walk baseline.
  - Evidence: execution.md — T-9 attempt 1, Reviewer FAIL + "Leader note: the wrong word 'pending' came from the Leader's own brief"; execution.md — T-10 walk run 1, "Step 8 finding, settled … The script's '404 / not listed' expectation was the Leader's error".
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- T-3 FAIL: every readiness test went through the in-memory fake; the real Drizzle adapter's predicates had no `toSQL()` pin. This is the same family as KZ-admin-config--cycle-timelines-1 (decided on fakes) and KZ-changes--review-live-presence-2 (a fixture the store never returns). It was caught by the Reviewer, so below the lesson bar, but it is a third sighting of "fake-only evidence for a real adapter".
- T-4 lens-B FAIL: the acting-Admin write refusals and the comment delete had no test, though tasks.md:39 assigned them. Caught by review.
- The migration number collided across parallel branches (0024 taken by QA-11 → renumber; re-chained on `dev` and again at the staging merge; `when` must be the merge time). The coordinator handled it by rule; it caused no rework, but it cost two re-chains.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `.agents/leader.md` (append after the *Brief contract* bullet) |
| Edit | `* **Forward pointers and qatest walk scripts quote the spec clause verbatim** (requirement ID + scenario line), never a paraphrase; each walk "Expect" that concerns behaviour the spec did not change cites today's behaviour on staging as its baseline. (changes/move-ahead-early-step-two)` |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Extend the Leader persona's "pointer briefs, verbatim at the source" rule to every Leader-authored artifact that restates a spec rule (forward pointers, manual walk / HITL scripts), and require walk expectations about unchanged behaviour to cite the pre-change baseline. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/move-ahead-early-step-two`: budget ~6,000 LOC (≈4,500 tests) vs ≈6,300 test lines and a T-6 tripwire; the overrun came from one test row per § 7.3 reader and the T-3/T-4 rework suites (one suite per defect-class gate). Recurrence 5. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` (the *Assessed vs Returned to program* bullet, ~line 184) |
| Edit | Replace "Input `programsStepStarted` is a per-timeline literal" with: `programsStepStarted` is the timeline flag **or** the row's `moved_to_step_two_at` stamp (changes/move-ahead-early-step-two P-12): a result moved to step 2 early reads `returned_to_program` while step 2 is upcoming. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` (routes / idempotency section, ~line 152) |
| Edit | Add: `GET/POST timelines/:id/step-two-moves` and `GET …/step-two-moves/readiness` (ADMIN): moves ready cells to step 2 early and stamps `timeline_results.moved_to_step_two_at` + `step_two_move_id`. The POST is `@Idempotent({ required: true })` but does not call `markExecuted` (the replay reader reads comment ids). A crash between commit and stored answer re-runs as a 409 (design § 6.2, accepted). |
| Severity | Low |
| Status | applied (2026-12-15) |

### P6

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/ingestion/AGENTS.md` (early step-3 move section) |
| Edit | Add: the early step 2 → 3 move also accepts a cell **in step 2 by move** (every round-1 result under assessment stamped, at least one) while step 1 is in progress or step 2 is upcoming; readiness carries `inStepTwo: true` only then (changes/move-ahead-early-step-two MAS-R-6). |
| Severity | Low |
| Status | applied (2026-12-15) |
