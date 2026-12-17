# Kaizen Entry — bugfix/lead-round-one-delete

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/lead-round-one-delete` |
| Date | 2026-12-02 |
| Branch | fix/lead-assessor-round-one (spec branch; the apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 4 | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-1 ×1 whitespace; T-2 ×2: two lens FAILs on attempt 2) + 1 implicit (T-2 attempt 1, consumer tests red) | execution.md — T-1, T-2 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 1 (T-2 — FR-4 vs design § 7.2 check 3) | execution.md — ## Pivot Record: T-2 |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | none open | judgment.md |
| Validation FAIL / WARN | 0 / ~12 (7 remediation items; 1–6 fixed) | validation-report.md § 11 |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | validation-report.md |
| Budget | 4/4 tasks; prod 84 vs ~50; tests ~887 vs ~260 (×3.4); 8 Reviewer verdicts vs 5 (tripwire after T-2, accepted) | execution.md — Budget Tripwire: after T-2 |
| Continuations | 1 (T-3, Leader caught an unrelated Prettier reflow) | execution.md — T-3 |

## Lessons

- **KZ-bugfix--lead-round-one-delete-1 — A "tests stay unchanged" clause was approved without listing the tests that exercise the reverted behavior.** (Product + Methodology, High)
  - Root cause: FR-4 said the existing round-2 delete tests "pass unchanged", and the design's Reversion challenge (§ 10) named only two of them by line (`:470`, `:501`). Nobody grepped for tests whose fixture reaches the behavior being reverted (F-036's 404 for every round-1 membership). Two round-2 tests did reach it (`noMembership`, `otherType`, and the e2e "outside the result types of the Lead" case), so T-2 hit a spec tension and a Pivot.
  - Evidence: execution.md — ## Pivot Record: T-2; requirements.md FR-4 (amended 2026-12-02); design.md § 10 Reversion challenge.
  - Standardization: → P1 (local), P2 (upstream)

- **KZ-bugfix--lead-round-one-delete-2 — The "not a fixture 404" pre-check was required for the regression test only, not for each 404 refusal.** (Product + Methodology, Medium)
  - Root cause: T-2's Disqualifier asked the fixture to prove "the Lead's view opens writable" for the regression test. The "type not led" refusal test had no such check, so it passed on a scope miss (the caller was Lead-only on the timeline) and could not fail on the rule it named. A Reviewer caught it at attempt 2, costing one rework attempt.
  - Evidence: execution.md — T-2 attempt 2, Reviewer B FAIL issue 1 (Violated Rule: T-2 Disqualifier; FR-1 Refusals).
  - Standardization: → P3 (local), P4 (upstream)

## Noted, not a lesson

- **A false premise in a Falsifier:** T-3's "remove the OpenAPI model key → `pnpm build` red (typed contract)" was never probed at specify time. The model is not type-linked to the interface. It cost nothing (spec corrected at T-3), but it is the same class as an unprobed premise; it feeds the recurrence check.
- **A coverage claim argued instead of tested:** at T-2 attempt 1, the Implementer argued that "gone from the program view" could not be tested over HTTP. Both Reviewers showed it could be, through the real round-1 end path. This fits under lesson 2's root cause (evidence substitutes).
- **Windows checkout noise:** 6 unit failures (`no-qa-tokens` path separators, `ai-contract` checkout hash) and an `ingestion-ai-jobs` e2e flake under full load. They were recorded as a baseline at T-0 so later tasks could tell new failures apart. Environment friction; a candidate for the infra contract if it recurs.
- **An open question nearly closed by inference:** the validation audit recommended closing OQ-3 ("contract agreed with Yeck" at `proposal.md:35` covers the flag, not round 2); the Leader kept it open at validation.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` (Reversion challenge / Step 2.3 block) |
| Edit | "A clause that keeps existing tests 'unchanged' while a behavior is reverted MUST cite a grep for the tests whose fixtures reach the reverted path (not only the tests named for it), and list every hit as kept or updated." |
| Severity | High |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | `/akili-specify` Reversion challenge: when a requirement keeps existing tests unchanged across a reverted behavior, require a fixture-reach grep (tests that exercise the reverted path, whatever their name or round) with each hit classified kept/updated. Field case: bugfix/lead-round-one-delete T-2 Pivot. |
| Severity | High |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/tasks.md` (Disqualifier guidance) |
| Edit | "Every refusal test that asserts a 404 must first show the same caller in scope (a positive read or write on the same fixture), so the 404 cannot come from a fixture scope miss." |
| Severity | Medium |
| Status | applied (2026-12-17) — re-targeted to `docs/specs/general-setup/task.md` (Disqualifier row) |
| Apply note | Target `general-setup/tasks.md` does not exist; the template is `task.md` — re-target at next pass. |

### P4

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Tasks template, Disqualifier: a 404/403 refusal test must carry a positive in-scope pre-check on the same fixture; otherwise the refusal can pass on setup. Field case: bugfix/lead-round-one-delete T-2 attempt 2. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P5

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `bugfix/lead-round-one-delete` (tests ~887 vs ~260, ×3.4; the T-2 refusal matrix plus the program-view release path, sized by ratio not by gates). Recurrence 5; severity Medium → High. |
| Severity | High |
| Status | applied (2026-12-15) |

### P6

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-admin-config--cycle-timelines-2 |
| Edit | Add source `bugfix/lead-round-one-delete`: T-1 attempt 1 carried an unreported whitespace edit (`scope.ts:261`), and T-3 carried an unrelated Prettier reflow (`assessment.service.spec.ts` ~:407) that the report did not name. Recurrence noted; severity stays Medium. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P7

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` (near the Round 2 / Lead section) |
| Edit | "F-036 (`bugfix/lead-round-one-delete` T-0): a `LEAD_ASSESSOR` works step 1 as an `ASSESSOR` on the types they lead (`roleCovers`/`IMPLIED_ROLES`, `server/src/users/permissions.ts`); the worklist `step` is the step of the caller's role in force, and `roleSteps` lists the step of each of the caller's reviewer roles." |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P8

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/users/AGENTS.md` |
| Edit | "`IMPLIED_ROLES`: `LEAD_ASSESSOR` implies `ASSESSOR` (one way; an Assessor never stands for a Lead). Read it through `roleCovers(held, wanted)` only (F-036, `bugfix/lead-round-one-delete`)." |
| Severity | Low |
| Status | applied (2026-12-15) |

### P9

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/specs/assessment/step-1-assessment/front-contract.md` (worklist section) |
| Edit | "Worklist `step` = the step of the caller's role in force (in progress, else next to open, else last closed); `roleSteps[]` = the step of each reviewer role of the caller (F-036). For a plain Assessor nothing changes." |
| Severity | Low |
| Status | rejected (archived specs are frozen history) |
