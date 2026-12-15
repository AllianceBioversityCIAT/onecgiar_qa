# Validation Report — Move groups of results ahead to step 2 early

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/move-ahead-early-step-two` |
| Branch / head | `feat/move-ahead-early-step-two` @ `1c5be674` (39 commits over `origin/staging`) |
| Validated on | 2026-12-15 |
| Auditor | Leader session (Opus 5.5). Author ≠ auditor holds only in part: the implementers were subagents of the same model family; every task already had an independent Reviewer verdict (`execution.md`) |
| AI Agent | no (no eval gate) · Deliverable: software |
| Inputs | requirements, design, tasks, execution (incl. qatest walk runs 1–3), proposal, front-contract. No `test-report.md` (no `/akili-test` run): coverage verified directly |

## 2. Summary

**Verdict: PASS with 4 WARN.** No FAIL. All 10 tasks are `[x]` with Reviewer PASS and evidence. Every requirement has code and automated tests. MAS-R-1..R-6 were also walked on qatest MySQL with Yeck's front. The suites are green at the known baseline.

| Result | Count | Where |
|---|---|---|
| PASS | 13 of 13 requirements (MAS-R-1..9, MAS-NFR-1..3) + build, lint, migration check, e2e | § 6 |
| WARN | 4 | MAS-NFR-4 not timed · Reporting side of the walk not observed · module guides not synced · P-24 open in another branch |
| FAIL | 0 | — |
| BLOCKED | 0 | — |

**Archive readiness:** the code is ready. Archive after the staging merge (§ 12).

## 3. Task Completion

| Task | Status | Reviewer | Evidence in `execution.md` |
|---|---|---|---|
| T-1 Migration and schema | [x] | PASS | SQL/rollback/journal pins; renumbered to 0025 |
| T-2 Extract the close's end | [x] | PASS | step-close specs unedited |
| T-3 Readiness matrix | [x] | PASS (after 1 FAIL) | toSQL pins + acting-Admin rows added |
| T-4 Move | [x] | PASS (after 1 FAIL, lens B) | comment-delete + acting-Admin refusals with controls |
| T-5 Withdraw refusal | [x] | PASS | stamp read from a stored row |
| T-6 Program side | [x] | PASS | one test row per § 7.3 reader; budget tripwire accepted by Santi |
| T-7 Chain to step 3 | [x] | PASS | window + mixed-cell tests |
| T-8 Regression | [x] | PASS | predicate table, exact key sets |
| T-9 Front contract | [x] | PASS (after 1 FAIL) | `inStepTwo` rule corrected |
| T-10 qatest walk | [x] | Santi "ok t-10" | runs 1–3, 2026-12-15 |

## 4. File Existence

Every path in design § 4 exists: `0025_move_ahead_early_step_two.sql`, `meta/0025_snapshot.json`, `rollback/0025_*.down.sql`, `schema/step-two-moves.ts`, `step-two-readiness.ts`, `step-two-move.{service,store,controller,unit-of-work}.ts`, `ingestion/early-readiness.ts`, `front-contract.md`, and the error codes `EARLY_STEP_NOT_ASSESSORS` and `EARLY_NO_PROGRAMS_STEP` in `error-codes.ts`. `http-exception.filter.ts` is unchanged; it already forwards `cells`, as the design expected. **PASS.**

## 5. Build Integrity

| Check (in `server/`) | Result |
|---|---|
| `npm run build` (nest build) | PASS |
| `npm run lint` (oxlint type-aware) | PASS. Only the known warning `schema.spec.ts:3887` |
| `npx drizzle-kit check` | PASS ("Everything's fine") |
| `npx tsc --noEmit` (specs included) | 48 errors = `origin/staging` baseline. None from this spec (`b16359c1`); `'not_round_1'` belongs to reopen |
| `npm test` | 5,759 passed, 6 failed (the known Windows-only baseline: `ai-contract.spec.ts` ×1, `no-qa-tokens.spec.ts` ×5), 9 skipped |
| `npm run test:e2e` | 1,791 / 1,791 passed (62 files) |

## 6. Requirement Coverage

Coverage is checked scenario by scenario and clause by clause against the coverage table in `tasks.md`. Tests are the 22 new spec files plus the qatest walk.

| Req | Scenarios / clauses | Tests | qatest walk | Result |
|---|---|---|---|---|
| MAS-R-1 | 5 / 5, incl. one-assessor IT MUST and the not-a-candidate BUT | `step-two-readiness.spec`, `step-two-move.service.readiness.spec`, `step-two-move.store.spec`, `assessment-step-two-readiness.e2e` (403 over the real guard) | run 1 steps 0/1 | PASS |
| MAS-R-2 | 7 / 7. Every refusal asserts nothing was written; re-check under the lock is falsified | `step-two-move.service.move.spec`, `assessment-step-two-move.e2e` | runs 1–2 step 2; steps 3/4 by e2e only | PASS |
| MAS-R-3 | 2 / 2. Withdraw refused on the stamp (`assessment.service.ts:2783`); writes refused through the ended assessment; acting Admin covered | `assessment.store-moved-step-two.spec`, `assessment-step-two-move.e2e` | run 1 steps 6/7 | PASS |
| MAS-R-4 | 4 / 4, incl. clarification after LRM-R-5, step 2 closed (visible kept, answer refused), QA stage | `role-steps-moved-step-two`, `scope-moved-step-two`, `sp-view.store-moved-step-two`, `worklist*-moved-step-two`, `moved-to-step-two.spec`, `sp-moved-step-two.e2e` | run 2 step 5 | PASS |
| MAS-R-5 | 1 / 1. Close skips moved results; BUT unmoved comments are not visible early | `step-two-move.service.move.spec` (close after move), `sp-moved-step-two.e2e` | runs 1–2 step 8 (rows listed, 0 comments; pre-existing P2-3911 list) | PASS |
| MAS-R-6 | 2 / 2. Judged per chosen cell; no jump; timelines already in step 2 by date unchanged | `early-readiness.step-two-chain`, `loads.service.early-chain`, `loads.store.step-two-chain`, `ingestion-early-chain.e2e` | run 3 steps 9/10 (mixed-cell 409 by e2e only) | PASS |
| MAS-R-7 | History with who, when, cells and counts | `assessment-step-two-move.e2e` | run 1 (history read by the front on retry) | PASS |
| MAS-R-8 | Existing suites unedited. The 12 modified existing specs change only schema-shape pins (`moved_to_step_two_at` select, `movedToStepTwoAt/stepTwoMoveId: null`) and prettier reflow | `regression-without-step-two-move` ×3 (assessment, ingestion, e2e) | — | PASS |
| MAS-R-9 | Front contract with the warning text | `front-contract.md`; Yeck built the screens from it (build #184) | — | PASS |
| MAS-NFR-1 | Compatibility | full suites green | — | PASS |
| MAS-NFR-2 | A result ends once | double-move and move-vs-close tests | — | PASS |
| MAS-NFR-3 | Stamp carries time and move id; move row carries the user | schema + detail key tests | — | PASS |
| MAS-NFR-4 | No Reporting read; cost of the close's own read | query-count pin in `step-two-move.store.spec` | latency on ~500 results not timed | **WARN** |

## 7. Linting & Code Quality

The lint is clean except for the known baseline warning. **4R advisories carried forward from `execution.md`** (non-gating):

| Lens | Advisory | Where |
|---|---|---|
| Reliability | A missing `field_config_versions` row turns the whole readiness answer into a 500. Consider `not_assessed` plus a log | T-3 |
| Reliability | A stamp mismatch is a plain `Error` → 500 without a log | T-4 (A) |
| Resilience | The gate is re-judged with the clock read before the lock | T-4 (A) |
| Readability | The comment "No `status` check for round 1 on purpose (OQ-8)" should say "(unstamped memberships only, DD-9)" | T-5 |
| Risk | The under-lock withdraw re-check is not falsified alone | T-5 |
| Risk | A timeline whose load disappeared reads every step `upcoming`, so a stamped result stays answerable (theoretical) | T-6 |
| Readability | `EarlyCellDto` / `EarlyCellsNotReadyError` are imported from `ingestion/` | T-4 (A) |

## 8. Design Conformance

- The implementation matches design §§ 5–7. Drift has been written back into the spec: migration renumbered to 0025 (§ 5), `moved_at NOT NULL DEFAULT now` on `step_two_moves` (§ 5), disjoint readiness counts (§ 6.1), the same-key residual after a crash (§ 6.2), and the MAS-R-4 clarification wording after LRM-R-5.
- **Cross-document figures:** the scenario counts in requirements § 8 match their sections (5/7/2/4/1/2/1). Budget: `tasks.md` planned about 6,000 LOC. The diff is about 14,100 lines (≈6,300 tests and ≈7,800 non-test, of which the Drizzle snapshot JSON is the bulk). The overrun went through the budget tripwire at T-6 and Santi accepted it. Recorded, not drift.
- **Proposal success criteria:**
  - (1) PASS for the program answering the same day.
  - "Reporting shows those results as returned" was not observed in Reporting itself; the walk saw "Returned to program" in the SP view. **WARN.**
  - (2) The assessor still writes on another group (run 1 step 6). A *withdraw* on an unmoved result and its later end at the step-1 close are covered by tests only.
  - (3) PASS.
- **Design Review (UI):** not applicable. This is a back-end spec, and Yeck owns the front (`feat/cycle-move-ahead-step-two`), so no impeccable gate runs here.

## 9. Test Evidence Summary

| Kind | Evidence |
|---|---|
| Unit / service | 17 new spec files; falsifiers recorded per task in `execution.md` |
| e2e | 5 new e2e files; 1,791 total green |
| Regression | 3 regression suites; existing specs changed only in schema-shape pins |
| Manual | qatest walk runs 1–3 on timeline 57 (SP06 × Other output, SP06 × Policy change → step 2 → resubmit → step 3 R2) |
| Not walked (e2e only) | step 3 idempotent replay, step 4 not-ready 409, step 10 mixed-cell 409, the withdraw refusal (not reachable from the UI) |

## 10. Agent Guide / Constitution Impact

**WARN: the module guides are not synced.** They still describe the code as it was before this spec:

- `server/src/assessment/AGENTS.md` (around line 152) should say that the move route does not call `markExecuted`.
- The same guide (around line 184) still says `programsStepStarted` is a per-timeline literal. It is now the timeline flag **or** the row's stamp (P-12).
- Neither guide lists the new routes `timelines/:id/step-two-moves*` or the `step_two_moves` table.
- `server/src/ingestion/AGENTS.md` should note the by-move window (`inStepTwo`).

These are pending work for `/akili-archive` (Constitution & Graph Sync).

## 11. Remediation

| # | Level | Item | Action | Owner / when |
|---|---|---|---|---|
| 1 | WARN | MAS-NFR-4 latency not timed | Time `GET …/step-two-moves/readiness` on a ~500-result timeline on qatest | Santi / any qatest session |
| 2 | WARN | Reporting side of an early release not observed | In prtest, check that 10187 (quality assessed) and 10185 (returned) show the QA outcome as at a normal close | Santi |
| 3 | WARN | Module guides not synced | Update `assessment/AGENTS.md` and `ingestion/AGENTS.md` | `/akili-archive` |
| 4 | WARN | P-24: a step-1 reopen could reopen moved results | Reopen's T-11 excludes `moved_to_step_two_at` | reopen session. It lands at reopen's own staging step and does not block this merge (coordinator, 2026-12-15) |

## 12. Archive Readiness Recommendation

**Not yet. Archive after the staging merge.** The code conforms, and the WARNs are accepted or owned. Do it in this order:

1. Prepare the staging merge on this branch:
   - merge `origin/staging`;
   - apply the QA-11 fixture fixes;
   - re-chain 0025 after 0024, with `when` set to now so it is greater than every entry on staging;
   - run `drizzle-kit check`, tsc parity and the full suites.
2. Merge to staging with Yeck's OK (the coordinator gets it).
3. Run `/akili-archive changes/move-ahead-early-step-two`. Remediation item 3 is done there.
