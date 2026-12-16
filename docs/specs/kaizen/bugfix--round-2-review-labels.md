# Kaizen Entry — bugfix/round-2-review-labels

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/round-2-review-labels` |
| Date | 2026-12-03 |
| Branch | fix/review-round2-uat-findings |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 6 (back 3 · front 3) | tasks.md |
| Reviewer FAIL rework attempts | 1 (T-5 attempt 1: `value` dropped on the no-change path) | execution.md — T-5 Attempt 1 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0. T-5 was reopened once for a design amendment (DD-5 labels) after qatest | execution.md — T-5 reopened |
| PRODUCT_BUGs | n/a (no test-report.md; Lite Bug Mode, tests per task) | — |
| Judgment-day severe findings | none open (round 1, JD-1…JD-16 applied) | judgment.md |
| Validation FAIL / WARN | 0 / 6 | validation-report.md § 2 |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0. One defect was found after T-5 closed (raw id "2" with no label, at the qatest check), but T-5 had a Reviewer PASS, not REVIEW_SKIPPED | execution.md — T-5 reopened |
| Budget | 6 / 6 tasks; production ≈ 175 / ~140 LOC, tests ≈ 345 / ~250; review rounds 5 / 8 | execution.md — budget running totals |

## Lessons

- **KZ-bugfix--round-2-review-labels-1 — The design showed a value from outside the snapshot but assumed the snapshot's labels could name it.** (Product, Medium)
  - Root cause: P-12 verified that the view sends raw values plus `labels`. It did not ask whose labels those are. A field's `labels` come from the snapshot and hold only the options chosen then. So a current Reporting value with a new option ("2" = Significant) had no label, and the screen showed "Now in Reporting: 2". T-5 had to be reopened, design § 9 and DD-5 amended, and T-6 re-scoped.
  - Evidence: design.md — § 11 P-12 and DD-5 ("amended 2026-12-03 after qatest"); execution.md — "T-5 reopened — labels addendum"; tasks.md — T-5 Status.
  - Standardization: → P1

- **KZ-bugfix--round-2-review-labels-2 — The live check for a pending-step read named a result without the state it must keep, and the check consumed it.** (Product, Medium)
  - Root cause: T-5 and T-6 verification said "PPU on a case changed in Reporting" on 10200. They did not say the PPU step must stay pending, or that finishing it releases the result to Reporting as `qaed` and takes it out of `details`. The PPU finished 10200, and the next check saw only `detectedAt`. Reopening needed five hand edits in QA's database and one in Reporting TEST. It took about two hours, plus a false lead ("is the deploy missing?").
  - Evidence: validation-report.md — § 8 (qatest data note) and A-1; tasks.md — T-5 and T-6 Verification; archive-summary.md — § 8.
  - Standardization: → P2

## Noted, not a lesson

- **Budget over again** (×1.25 production, ×1.38 tests), but its cause is the KZ-…-1 amendment, not sizing. This spec listed one suite per gate (design § 10). It is not a recurrence of KZ-auth--user-management--core-2.
- **Persona drift**, recurrence 5 (sign-out-stuck-shell, step-1-loads, timeline-sync, ai-enqueue-field-version, this spec). It is still deferred from spec branches. The fix is one `akili doctor --agents --fix` run on `staging`, by an owner.
- **Retired `nestjs-expert` in the Skill Map.** Already pending as `factual-sweep` P3 in `bugfix--ai-enqueue-field-version.md`; not duplicated here.
- **Split executors.** The front tasks were done outside the triad log (no `execution.md` entries, non-AKILI commit format: validation W-4, W-5). The work was test-first by commit order. This is a first occurrence; watch whether it repeats.
- **Silent skip** when Reporting leaves a result out of `details` (validation A-1). It is a code follow-up, not a process rule.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` — Conventions table, after the `Premise Ledger` row |
| Edit | `\| Values from another source \| A view that shows a value the snapshot does not hold (a live Reporting read) names, in a Premise Ledger row, where that value's display labels come from \|` |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` — Conventions table, `Verification` row |
| Edit | Append: `A live check on TEST that needs a step still open names the result, the state it must keep, and the actions that would consume it (e.g. "do not finish: finishing releases it to Reporting").` |
| Severity | Medium |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** none. No `## Constitution Impact` notes; no module created or moved.
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** only the retired `nestjs-expert` row (`AGENTS.md:171`), already pending as P3 of `bugfix--ai-enqueue-field-version.md`.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` is absent, so no re-index applies.
