# Kaizen Entry — changes/cycle-reporting-phase

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/cycle-reporting-phase` |
| Date | 2026-12-02 |
| Branch | feat/cycle-reporting-phase (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 5 | tasks.md |
| Reviewer FAIL rework attempts | 2 (T-4 ×1: stored value not shown after a server error; T-5 ×1: stale route count) | execution.md — T-4, T-5 attempt 1 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (1 spec tension, resolved by amendment: FR-3 closed-cycle scenario marked forward-looking) | execution.md — T-2 *Spec tension* |
| PRODUCT_BUGs | 0 (no `test-report.md`) | — |
| Judgment-day severe findings | J-1 (severe, both judges: the screen only holds the active cycle) — resolved at specify | judgment.md |
| Validation FAIL / WARN | 0 / 1 overall (R-1 manual check, since closed) | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | validation-report.md, qatest check |
| Budget | ~1,212 LOC vs ~520 (×2.3; tests ≈ 75 %); 8 review rounds vs 7; tripwires at T-1 and T-4, both approved | execution.md, design.md § 12 |

## Lessons

- **KZ-changes--cycle-reporting-phase-1 — A `live-path` premise traced the code forward from the route and missed a gate that runs before it.** (Product + Methodology, Medium)
  - Root cause: premise P-1 followed `route → AssessmentService.open → resolveMembership → reportingUrlFor` and stopped there. It did not check the timeline-resolution step that runs first and serves only the active cycle (`worklist.store.ts:356-359`, `sp-view.store.ts:213-216`). FR-3 then specified an unreachable scenario ("closed cycle after a new one opens"). The T-2 Implementer had to fake two active cycles, and the spec needed an amendment at the gate.
  - Evidence: design.md § 11 P-1 (as corrected 2026-12-02); execution.md — T-2 *Not Done / Assumptions* (closed-cycle case) and *Spec tension*; requirements.md FR-3 amendment note.
  - Standardization: → P1 (local template), P2 (upstream)

## Noted, not a lesson

- **Restatement sweep scoped to the changed word.** T-5 attempt 1 grepped only the superseded count word ("nine"), so a second count in the same table survived (`CyclesController (3 routes)`). It is the same family as the auth entry's pending *claims check* item (`auth--user-management--core.md`); feeds that recurrence.
- **A test name that claims more than it asserts.** T-4 attempt 1's "…keeps the stored value" test checked only the toast. The Reviewer caught it, but the pattern is the same as the KZ falsifier-strength notes elsewhere. Below the lesson bar.
- **Brief carried T-3's forward pointers and they held.** All four pointers to T-4 were honored; the FAIL came from a clause no pointer named. Positive signal: forward pointers work when copied verbatim.
- **Manual 375 px check blocked by tooling.** The browser window could not shrink, and the app correctly refuses framing (`frame-ancestors`). A phone capture closed it. Worth noting for future UI specs: plan the phone check as a human step from the start.
- **qatest Results 503 after the deploy** was CLARISA (catalog) being unavailable, likely with the in-memory catalog copy lost on restart. Not attributable to this spec; recorded for the catalog owners.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` — Premise Ledger guidance |
| Edit | A `live-path` premise cites every step that can refuse or filter the request **before** the cited line (guards, scope or timeline resolution, status filters), not only the forward call chain; a scenario that needs a state one of those steps rejects is flagged at specify time. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | `/akili-specify` Premise Ledger, `live-path` class: require the citation to include the request's pre-steps (guards, resolution queries, status filters) that can 404 or filter, and cross-check each requirement scenario's GIVEN state against them. Source: KZ-changes--cycle-reporting-phase-1. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source spec `changes/cycle-reporting-phase` (≈ 1,212 LOC vs ≈ 520; tests ≈ 75 %), recurrence 5. Even with the budget sized "from the defect-class gates", T-1 alone used ~649 LOC: the every-role 401/403 table, OpenAPI pins and the P-9 sweep across 10 test files that build `cycles` rows by hand were not counted. Suggest the estimate add a line per **shared-row fan-out** (hand-built rows of a changed table). |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/admin-config/AGENTS.md:31` (Lock order) |
| Edit | Add the reporting-phase write to the lock-order list: `PUT /cycles/:id/reporting-phase` locks the cycle row `FOR UPDATE` and nothing else. |
| Severity | Low |
| Status | applied (2026-12-17) |
| Apply note | No verbatim edit (VAGUE) — compose and re-propose at next pass. |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/database/AGENTS.md:25` (`cycles` row) |
| Edit | Mark the 0017 down script **lossy** (it drops every set phase id), as the 0006 and 0008 entries are. |
| Severity | Low |
| Status | applied (2026-12-17) |
| Apply note | No verbatim edit (VAGUE) — compose and re-propose at next pass. |

### P6

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `server/src/database/AGENTS.md:14` (migration list) |
| Edit | The list stops at `0008`; extend it through `0017_cycle_reporting_phase` (pre-existing staleness, made more visible by this spec). |
| Severity | Low |
| Status | applied (2026-12-17) |
| Apply note | No verbatim edit (VAGUE): the migration list needs 0009–0025 written out — compose at next pass. |

### P7

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | root `AGENTS.md:171` (Skill Map) |
| Edit | `nestjs-expert` is reported RETIRED by `akili doctor --agents`; replace its row with `nestjs-feature` plus the official set (`nestjs`, `nestjs-auth`, `nestjs-data`, `nestjs-production`, `nestjs-testing`). Also run `akili doctor --agents --fix` (persona drift in `leader.md`, `reviewer.md`, `tester.md`). |
| Severity | Low |
| Status | applied (2026-12-15) |
| Apply note | Skill Map row replaced (Santi decision, 2026-12-15); the `akili doctor --agents --fix` half was not run (persona drift stays deferred with changes--admin-default-act-as-assessor#P2). |
