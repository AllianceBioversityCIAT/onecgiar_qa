# Kaizen Entry — bugfix/ai-enqueue-field-version

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-enqueue-field-version` |
| Date | 2026-12-02 |
| Branch | docs/archive-ai-enqueue-field-version |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 3 | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| PRODUCT_BUGs | 0 | test-report.md |
| Judgment-day severe findings | 1 at round 1 (J-1, settled before execute); 0 open | judgment.md |
| Validation FAIL / WARN | 0 / 6 | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md § 4 |
| Budget | 3/3 tasks, 3/4 review rounds; ≈615 LOC vs ~250 (×2.5, tripwire after T-2, re-baselined ≈700) | execution.md — Budget Tripwire |

## Lessons

None new. The budget overrun repeats an existing root cause (P1).

## Noted, not a lesson

- **Persona drift again** (`akili doctor --agents`, v2.47.0), recurrence 2 after `bugfix/sign-out-stuck-shell`. The fix (`akili doctor --agents --fix`) is a shared-file write, so spec branches keep deferring it to `staging`. It needs an owner and one run on `staging`, not a new rule.
- **TEST check found a real stalled run** (load 39, 726/740) and the re-enqueue completed it, so the check doubled as a recovery proof.
- **645 of 740 jobs `unavailable` on TEST.** Outside this spec; a question for the AI worker owners.
- **Commit type `🧪 test`** (validation R-5) is not in `CLAUDE.md` § 2.2. One-off, cosmetic.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source spec `bugfix/ai-enqueue-field-version` (≈615 LOC vs ~250; tests ≈360 of it). Recurrence 5, and the first after the Budget convention was applied (`general-setup/design.md` Conventions → Budget, 06:59 the same day): the design § 10 line (12:04) still gave one test total ("≈170 tests/fakes/docs") with no per-gate list, while T-2 needed a disagreeing fake and per-lot log spies. The convention exists but was not applied at specify time; see P4. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/specs/assessment/ai-suggestions/requirements.md:19` — FR-1 (design § 10 reversion challenge, validation R-2) |
| Edit | Replace `(\`effectiveFor(cycleId, timelineId, resultTypeKey)\`, or the version its assessment pinned)` with `(the version its assessment pinned, else the cycle's latest published version — \`bugfix/ai-enqueue-field-version\`, 2026-12-02)`. |
| Severity | Medium |
| Status | rejected (archived specs are frozen history) |

### P3

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `AGENTS.md:171` — Skill Map |
| Edit | Delete the row `` | `nestjs-expert` | `server/` | Any NestJS module, DI, guards, interceptors, testing | `` (retired skill; `nestjs-best-practices` on the next row stays). |
| Severity | Low |
| Status | superseded (resolved by cycle-reporting-phase#P7, Santi 2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | upstream |
| Target | AKILI `/akili-specify` Step 2.4 (Budget) |
| Edit | Before writing the `**Budget (tripwire):**` line, list the requirements' defect-class gates and give each one suite with its LOC; a single "≈N tests" total fails the step. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### Archive Step 3 (constitution sync)

- **Guide sync:** none. `server/src/ingestion/AGENTS.md:58` was already updated in T-3; no new module.
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** P3 (retired skill row). Nothing else falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` is absent, so no re-index applies.
