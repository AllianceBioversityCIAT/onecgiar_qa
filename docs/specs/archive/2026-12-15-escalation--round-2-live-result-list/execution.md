# Round 2: one live row per result, and removed states — Execution Log

## 1. Document Control

| | |
|---|---|
| Spec path | `docs/specs/escalation/round-2-live-result-list` |
| Branch | `feat/round-2-live-result-list` (from `docs/round-2-live-result-list`, which is `origin/staging` + the two spec commits) |
| Approval Mode | gated (from `proposal.md`) |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Implementer / Reviewer | `akili-implementer` / `akili-reviewer` — Step 8E wrappers |
| Started | 2026-11-30, invoked by Santi |
| Persona check | `akili doctor --agents` (akili-specs v2.44.0): drift — leader `primary-instructions`, `test-harness`; reviewer `audit-checklist`; tester `context-alignment`, `prove-behavior` OUTDATED. Implementer current. Santi chose to continue without `--fix` (fix in a separate branch, not mixed into this feature) |

**Run notes**
- `requirements.md` / `design.md` read `Draft`; execution started on Santi's explicit `/akili-execute` invocation, treated as approval of the spec.
- `docs/specs/kaizen-log.md` does not exist: no Active Lessons.
- **Execute-time spec edit (tasks.md), Santi 2026-11-30: no test DB.** The project has no MySQL test database (`server/vitest.config.e2e.ts` uses a dummy `DATABASE_URL`; store specs use `drizzle.mock()` + `toSQL()`; `docs/infrastructure.md` § 6: never reset the shared `qadb`). The "on the test DB" checks of T1/T2 are replaced by `toSQL()` pins, and the MySQL run moves to the qatest HITL in T6 (a dev applies `0016` up/down/up). Edited: tasks.md preamble (amendment paragraph), T1 Disqualifier and Done, T2 Tests, T6 Done. Carried as a named conformance check into the T1 and T2 Reviewer briefs.

## 2. Task Execution History

### T1: Migration, schema, status rules, contract — PASS

| | |
|---|---|
| Date | 2026-11-30 |
| Final status | PASS (attempt 1) |
| Requirements | LRL-R-6, LRL-NFR-2, LRL-NFR-4 |
| Skills / effort | `nestjs-expert` + `tdd` (Leader added `tdd`: rule-table logic with falsifiers) · medium |

**Attempt 1**
- Files changed: `server/drizzle/0016_reporting_state.sql` (drizzle-kit generated, ADD COLUMN ×2), `server/drizzle/rollback/0016_reporting_state.down.sql`, `server/drizzle/meta/_journal.json` (idx 16), `server/drizzle/meta/0016_snapshot.json`, `server/src/database/drizzle/schema/timeline-results.ts`, `server/src/assessment/qa-status.ts`, `server/src/assessment/qa-status.spec.ts`, `server/src/assessment/worklist.store.ts` (statusCase passes `reportingState: t.reportingState`), consumer specs kept green: `worklist.store.spec.ts`, `worklist.service.spec.ts`, `database/drizzle/schema/schema.spec.ts` (17 migrations, column map, new 0016 up/down text test), `ingestion/loads.unit-of-work.spec.ts` (INSERT column list); `docs/specs/escalation/round-2-live-result-list/front-contract.md`.
- Red run (tests first, `pnpm vitest run src/assessment/qa-status.spec.ts`): 12 failed / 32 passed — `expected 'returned_to_program' to be 'removed'`, `expected 'clarification_requested' to be 'removed'`, `expected 'pending' to be 'removed'`, parity `expected [...] to have a length of 13 but got 11`.
- Falsifier 1 (two rules moved after `returned_to_program`): 7 failed incl. `expected 'clarification_requested' to be 'removed'`. Falsifier 2 (drop `removed` from `statusSqlCase` only): 5 failed incl. CASE text, order, parity. Both restored → green.
- Implementer verification: `pnpm lint` clean · `pnpm build` clean · qa-status.spec 44 passed (parity 4500 combinations vs 13 CASE rows) · full `pnpm test` 4460 passed / 6 failed / 6 skipped — failures only in `src/auth/no-qa-tokens.spec.ts` (×5) and `src/ai-suggestions/ai-contract.spec.ts` (×1), Windows path/manifest failures the Implementer reproduced with its changes stashed; files untouched.
- Evidence re-run (Leader inline, non-author): **VERIFIED** — lint clean, build clean, the 5 touched specs 537 passed, full suite `6 failed | 4460 passed | 6 skipped`, same 6 tests in the same 2 files.
- Reviewer (`akili-reviewer`): **PASS** — meets LRL-R-6, NFR-2, NFR-4 and the amended no-test-DB Done; judgment call on rule placement (before the `pending` row, after the step rules) changes no reachable outcome and is required so a returned membership with no assessment row reads `removed`.
- runtime events: none
- spawns: implementer 44 calls, 143230 tokens, ended complete; reviewer 8 calls, 47546 tokens, ended complete

**Decisions made**
- The two rules sit right before the `pending` row (after `auto_validated` and the step rules), still before `clarification_requested` / `returned_to_program` as design § 7.4 requires; without it the `pending` rule catches a returned membership with no assessment row.
- Rules key on end reason `returned` + state, no `membershipStatus` (design § 7.4). New keys appended at the end of `QA_STATUSES`.
- Execute-time spec edit (no test DB) recorded in Document Control; carried as a named check to this Reviewer and to T2's.

**Issues encountered**
- 6 pre-existing Windows-only unit failures (above); not in scope.
- Owed to later tasks (scope of T2/T3, not gaps of T1): finished folding in `FINISHED_STATUSES` (`worklist.service.ts`), write refusal on these rows, SP view status input `reportingState`; MySQL run of 0016 at the T6 HITL.

**ADVISORY (4R, not gating)**
- Reliability: a one-line comment next to the two rules noting that `auto_validated` and the step rules win on purpose (unreachable combination today).
- Risk: no test pins `removed` vs step rules (e.g. returned + tpb + pending + removed → `pending_tpb_review`); relevant only if the check ever widens beyond round-1 memberships.
- Readability: the STATUS_RULES header still says "FR-5, row by row"; rows now come from three specs.

**Running totals vs budget (design § 12):** tasks 1/6 · LOC ~288 (268+/20−, incl. specs) of ~650 (tripwire ~850) · review rounds 1/8 (tripwire 11). Within budget.

### T2: Worklist — one row per code, chain counts, counters — PASS

| | |
|---|---|
| Date | 2026-11-30 |
| Requirements | LRL-R-1, LRL-R-2, LRL-R-7, LRL-NFR-1, D-7 |
| Skills / effort | `nestjs-expert` + `tdd` · high (authorization-adjacent SQL) |

**Attempt 1 — Reviewer FAIL**
- Files changed: `server/src/assessment/worklist.store.ts`, `worklist.store.spec.ts`, `worklist.service.ts` (`FINISHED_STATUSES` + the two statuses), `worklist.service.spec.ts`; continuation 1: `server/test/assessment-worklist.e2e-spec.ts`, `server/test/assessment-round-two-scope.e2e-spec.ts` (counters literals gain `removed: 0`, `removed_not_submitted: 0`). `dto/worklist.query.ts` untouched (derives from `QA_STATUSES`; pinned by a test).
- Red run (`pnpm exec vitest run src/assessment/worklist.store.spec.ts`): 10 failed — chain-count pins received `assessment_id = \`result_assessments\`.\`id\``; five NOT EXISTS pins `expected -1 to be greater than -1`.
- Falsifiers: drop `latestInScope` → 5 failed; drop the `previous_membership_id` leg → 4 failed; drop the withdrawn filter → 1 failed; drop `scopeCondition(scope.access, later)` → 3 failed. All restored.
- Implementer verification: lint clean, build clean, `pnpm test` 4471 passed / 6 failed (known Windows-only). e2e not run in the first report.
- Evidence re-run (Leader inline): first run **2 e2e failures** (`assessment-worklist.e2e-spec.ts:177`, `assessment-round-two-scope.e2e-spec.ts` FR-14 admin worklist): counters `byStatus` gained `removed`/`removed_not_submitted` — a T1 effect not caught because T1's verification (as briefed by the Leader) did not include `pnpm test:e2e`. Handled as an owed item, not a FAIL.
- continuations: 1 (two e2e counters literals)
- Evidence re-run after continuation: **VERIFIED** — lint clean; e2e 46 files / 1391 passed; unit 6 failed / 4471 passed (same known 6).
- Reviewer: **FAIL** (verbatim issue):
  > 1. **Discovered Issue:** The added "later membership must itself be listed" check (`endedListed(later)`) mirrors only half of `listedCondition`. It leaves out the FR-19 clarification lift (`worklist.store.ts:441-463`). This can produce two rows for one code: a user holds a round-1 role row and a round-2 role row; during the clarification window, the round-2 membership ended `timeline_closed` and the user wrote a `clarification_requested` comment on it; the lift lists that membership; `endedListed(later)` is false for it, so the NOT EXISTS does not hide the round-1 `returned` row; the list shows both rows for the code. The refinement is also an undeclared change to the design: § 7.1 says the sub-select uses the "Same scope SQL (`scopeCondition`)" on a later membership "that the caller's scope also admits". […] As shipped it is neither the spec's literal predicate nor a complete "latest listed" one.
  > * **Violated Rule:** requirements.md LRL-R-1; design.md § 7.1, DD-1.
  > * **Remediation Suggestion:** Make the sub-select use the whole listed predicate on `later` (`listedCondition(scope, later)`, lift EXISTS included), add a toSQL pin of the lift bound to `` `later`.`id` ``, and record the refinement ("latest **listed** membership in scope") in design § 7.1 / DD-1 as a stated deviation for Santi to confirm. It changes the post-close admin list: a code whose round 2 ended `timeline_closed` now shows its round-1 row, with a stale "Returned to program" status, instead of disappearing.
- ADVISORY (not gating): TPB test's `` `later`.`timeline_id` `` assertion passes trivially (pin negatively); chain-count `OR` correlation may not use the index — EXPLAIN on qatest at the HITL; in-memory e2e fake store does not model one row per code (e2e blind to LRL-R-1/R-7 — known gap, covered by the HITL); `isNull(...) as SQL` double cast.
- runtime events: none
- spawns: implementer 35 + 3 calls, 167897 + 174208 tokens (cumulative report), ended complete; reviewer 9 calls, 48678 tokens, ended fail

**Leader adjudication:** the FAIL exposes a spec tension — design § 7.1's literal predicate (scope only) makes a code whose round 2 ended `timeline_closed` vanish; the Implementer's refinement brings back a stale round-1 row. Business choice → asked Santi at this gate before attempt 2.
- **Santi's decision (2026-11-30, T2 gate):** "Disappear, like the rest" — follow § 7.1 literally: the later membership in scope hides the earlier one whatever its own end; no "is the later one listed" check. Execute-time spec edit: `design.md` § 7.1 gains one clarifying sentence (meaning unchanged: it states the literal predicate's consequence). Carried as a named conformance check into the T2 attempt-2 Reviewer brief and the T3 Reviewer brief.

**Attempt 2 — Reviewer PASS** (effort bumped high → xhigh; same Implementer resumed with the FAIL report verbatim and Santi's resolution)
- Files changed: `server/src/assessment/worklist.store.ts` (`latestInScope` without `endedListed(later)`; doc comment "whatever its own end (design 7.1)"), `worklist.store.spec.ts` (pin "asks nothing of the later membership beyond the scope: one ended timeline_closed still hides the earlier row (design 7.1)"; TPB pin asserts no outer-table binding after the correlation head).
- Falsifiers: re-add `endedListed(later)` → 1 failed (`expected 'NOT EXISTS ((select 1 from …' not to contain '\`later\`.\`ended_at\`'`); bind TPB escalation EXISTS to the outer table → 1 failed. Restored.
- Implementer verification: lint/build clean; store spec 28 passed; unit 4471 passed / 6 failed (known Windows-only); e2e 1391 passed.
- Evidence re-run (Leader inline): **VERIFIED** — lint clean, build clean, unit `6 failed | 4471 passed | 6 skipped` (same 6), e2e 46 files / 1391 passed.
- Reviewer (fresh `akili-reviewer`): **PASS** — sub-select reads exactly as amended § 7.1; with the unique `(timeline_id, result_code, entry_round)` key only the highest in-scope round is listed, so the two-rows case is closed; no regression from attempt 1 (NOT EXISTS in `scopeWhere` shared by page and counters before the keyset, scope on `later`, chain counts, finished folding, DTO filter validated, default-scope helpers byte-identical).
- ADVISORY (not gating): under the admin scope a round-2 membership with status `not_in_qa` does not hide its round-1 row (`scopeCondition` rejects it; per spec) — look at it in the qatest HITL beside the `timeline_closed` case; `isNull(...) as SQL` double cast; the TPB pin is textual, behavioural check stays with the HITL.
- runtime events: none
- spawns: implementer (resumed) 32 calls, 199155 tokens cumulative, ended complete; reviewer 5 calls, 40683 tokens, ended complete

**Final**
- Attempts: 2 (attempt 1 FAIL, attempt 2 PASS) · continuations: 1 · checkpoints: none.
- Requirements covered: LRL-R-1, LRL-R-2, LRL-R-7, D-7 (SQL pins); LRL-NFR-1 and row-level outcomes at the qatest HITL (T6).
- Known gap carried to the HITL: the in-memory e2e fake store does not model one row per code; EXPLAIN of the chain-count `OR` correlation on qatest (NFR-1).

**Running totals vs budget (design § 12):** tasks 2/6 · LOC ~630 (T1 ~288 + T2 ~343, specs included) of ~650 (tripwire ~850) · review rounds 3/8 (tripwire 11). Within budget, but LOC is near the estimate with 4 tasks left — flagged at this gate.

### T3: Science Program view — owner by latest program — PASS

| | |
|---|---|
| Date | 2026-11-30 |
| Requirements | LRL-R-3, LRL-R-6 (SP part) |
| Skills / effort | `nestjs-expert` + `tdd` · high (authorization) |

**Attempt 1 — Reviewer FAIL**
- Files changed: `server/src/assessment/sp-view/sp-view.store.ts` (owner = latest membership's program via `COALESCE` sub-select; `reportingState` selected; `findOwner`/`buildOwnerQuery`), `sp-view.service.ts` (`ownerOf`, `membershipFor` owner-only, list `statusOf` gets `reportingState`, `result()` read only when round 2 exists), `sp-response.service.ts` (session program vs owner, admin skips the compare, 409 `SP_STEP_CLOSED` when round 2 exists, before the step window), `sp-view.store.spec.ts` (toSQL pins); test world: `test/support/in-memory-sp.ts`, `in-memory-assessment.ts`, `sp-seed.ts` (result A's round-2 row moved to 7003), `test/sp-view.e2e-spec.ts` (`updated` A false, C true), new `test/sp-round-two-owner.e2e-spec.ts` (9 tests, step `IN_STEP_2`).
- Red run (new suite vs pre-change src): 7 of 9 failed — `expected 200 to be 404`, `expected 404 to be 409`, `expected true to be false`, `expected [] to deeply equal [ObjectContaining{…}]`.
- Falsifier 1 (respond + `membershipFor` back to `scope.programId`): `expected 409 to be 404` / `expected 404 to be 409` (not the predicted 200: the round-2 refusal still blocks; Reviewer accepted). Falsifier 2 (drop round-2 refusal): 3 × `expected 200 to be 409`.
- Implementer verification: lint/build clean; unit 4472 passed / 6 failed (known Windows-only); e2e 47 files / 1400 passed.
- Evidence re-run (Leader inline): **VERIFIED** — same numbers.
- Reviewer: **FAIL** (verbatim):
  > 1. **Discovered Issue:** The result-open header status in `server/src/assessment/sp-view/sp-view.service.ts:435-442` calls `statusOf` without `reportingState`. `StatusInputs.reportingState` is optional (`qa-status.ts:160`), so this compiles silently. A returned row with Reporting state `removed` reads "Removed" in the SP list but `returned_to_program` in the header of the same result.
  > * **Violated Rule:** design.md § 7.4: "The SP view's status input adds the same column." requirements.md LRL-R-6: "The QA status SHALL read … **Removed** when its stored Reporting state is `removed`". tasks.md T3 Scope: "status input `reportingState`".
  > * **Remediation Suggestion:** Carry the round-1 membership's `reporting_state` to `result()` (add it to `MembershipRecord` or read it next to `findOwner`). Pass it to the header `statusOf`. Add an e2e assertion that `header.status === 'removed'` for the removed fixture.
  > 2. **Discovered Issue:** An SP row whose status is `removed` or `removed_not_submitted` (returned, no round 2) opens with `writable: true` while the programs step is in progress, and `PUT /sp/comments/:id/response` accepts an answer. `writable` and the respond refusal only look at `owner.hasRoundTwo`.
  > * **Violated Rule:** requirements.md LRL-R-6: "A row in either status opens read only, with its comments." tasks.md § Coverage maps "LRL-R-6 … read only, must NOT accept writes" to "T3 (SP)". T6 only renders the server's `writable` flag.
  > * **Remediation Suggestion:** In `result()`, set `writable: false` with a `readOnlyReason` when the membership's Reporting state is non-null. In `respondAt`, refuse with 409 `SP_STEP_CLOSED` in the same place as the round-2 refusal. Add e2e cases with the step in progress: a removed row opens with writable false, and respond returns 409 with nothing written.
- ADVISORY (not gating): respond reads owner/`hasRoundTwo` outside the transaction (round-2 load race) — consider re-reading under `lockTimelineShared`; `assessment.service.ts:2897` (assessor header) also omits `reportingState` (outside T3); removed-states e2e uses 7003 which now has a round-2 row — use a result with no round 2; a distinct `readOnlyReason` (e.g. `superseded`) instead of `step_closed` is an open choice for T6.
- Implementer Not Done / Assumptions (verbatim summary): no dedicated round-2 `readOnlyReason`; header status without `reportingState` (now Reviewer issue 1); SP03 stands in for SP09 (catalog fake); respond's under-lock check does not re-read the owner.
- runtime events: none
- spawns: implementer 57 calls, 185122 tokens, ended partial; reviewer not reported by host, ended fail

**Budget tripwire (design § 12):** tasks 3/6 · LOC ~1047 (T1 ~288 + T2 ~348 + T3 ~417, specs and test fakes included) — **over the ~850 tripwire** · review rounds 4/8. Cause: test-world work not in the estimate (the e2e fakes had to learn round 2 / owner-by-latest; consumer spec literals), and T3 at ~417 vs ~110 estimated. Run stopped for Santi before attempt 2. "No mandate widens pre-approval … the exceptions (HALT, Pivot, budget tripwire, …) still stop."
- **Santi's decision (2026-11-30, tripwire gate):** raise the budget and continue. `design.md` § 12 re-baselined: ~1600 LOC / 14 rounds expected, tripwire ~1900 LOC or 17 rounds. Attempt 2 of T3 follows (effort high → xhigh).

**Attempt 2 — Reviewer PASS** (effort high → xhigh; same Implementer resumed with the FAIL report verbatim + Leader narrowing)
- Files changed: `server/src/assessment/assessment.store.ts` (read-only addition: `MembershipRecord.reportingState` — interface, select, mapping; nothing else), `sp-view/sp-view.service.ts` (header `statusOf` gets `reportingState`; `isRemovedInReporting`; `result()` `writable:false`, `readOnlyReason:'step_closed'` when removed), `sp-view/sp-response.service.ts` (409 `SP_STEP_CLOSED` for removed, right after the round-2 refusal), `test/support/in-memory-assessment.ts`, `test/sp-round-two-owner.e2e-spec.ts` (removed cases on result A without round 2, step in progress; control without state).
- Red: `expected 'returned_to_program' to be 'removed'` / `… 'removed_not_submitted'`. Falsifiers: drop header `reportingState` → 2 red; drop respond refusal → 2 red `expected 200 to be 409`; drop the removed term from `writable` → 2 red `expected true to be false`. Restored.
- Implementer verification: lint/build clean; unit 4472 passed / 6 failed (known Windows-only); e2e 47 files / 1403 passed.
- Evidence re-run (Leader inline): **VERIFIED** — same numbers.
- Reviewer (same reviewer, resumed): **PASS** — both issues closed; owner rule, admin path and named conformance checks unchanged; no regression.
- ADVISORY (not gating): the attempt-1 list test still sets a Reporting state on 7003 (which has a round-2 row) — move or delete; `isRemovedInReporting` checks only `reportingState !== null` (status rule also needs end reason `returned`; safe today per § 7.5); respond reads owner/state outside the transaction (round-2 load / check race); `assessment.service.ts:2897` (assessor result header, also the admin review view) omits `reportingState` — **no task owns it**, raised to Santi at this gate; `step_closed` now covers three causes — a distinct `readOnlyReason` is an open choice for T6.
- runtime events: none
- spawns: implementer (resumed) 9 calls, 198938 tokens cumulative, ended complete; reviewer (resumed) not reported by host, ended complete

**Final**
- Attempts: 2 (FAIL, PASS) · continuations: none · checkpoints: none.
- Requirements covered: LRL-R-3 (all clauses, e2e on fakes), LRL-R-6 SP part (list, header, read only, refusal).
- Decisions: admin respond skips the session-program compare but is judged by owner + round-2/removed refusals (§ 7.3); SP03 stands in for SP09 in the catalog fake.

**Running totals vs budget (re-baselined § 12):** tasks 3/6 · LOC ~1150 (T1 ~288 + T2 ~348 + T3 ~522) of ~1600 (tripwire ~1900) · review rounds 6/14 (tripwire 17). Within the new budget.
- **Gap recorded, not scheduled (T3 gate, 2026-11-30):** the admin/assessor result header (`server/src/assessment/assessment.service.ts:2897`) computes `statusOf` without `reportingState`, so a removed result opened from the worklist reads "Returned to program" in its header (the row reads "Removed"). No task owns it; LRL-R-6 names the row. Santi answered "continue" without choosing; the Leader took the no-new-scope default: left for Juanda as a follow-up, outside this spec's approved tasks.
- **Execute-time spec edit (Santi, 2026-11-30, "apruebo agregar T3b"):** the header gap above becomes task **T3b** in `tasks.md` (order note, summary table, task block before T4, Coverage row LRL-R-6). Reason: the follow-up owner (Juanda) has left the team, so a deferred note would have no owner; the fix is ~1 line + test and reuses T3's reviewed logic. Runs after T4. Budget: +~40 LOC, +1–2 review rounds, within the re-baselined § 12. Recommended to Santi: tell Yeck the branch is backend-heavy and needs a server reviewer before `staging-center`, and that the team table in `CLAUDE.md` needs updating (Leader does not edit it).
- **Team change (Santi, 2026-11-30):** Santi is now in charge of the backend (`server/`) after Juanda's departure. The server part of this branch has its owner; Yeck still approves `staging-center → staging`. The team table in root `CLAUDE.md` still lists Juanda as backend dev and Santi as business — to update in its own docs change, approved by Yeck (not part of this spec).

### T4: Reporting state check and load hook — PASS

| | |
|---|---|
| Date | 2026-11-30 |
| Requirements | LRL-R-5 (deleted/unsubmitted; Reporting down; comes back), LRL-NFR-3, DD-3, DD-5 |
| Skills / effort | `nestjs-expert` + `tdd` · medium |

**Attempt 1 — Reviewer PASS**
- Files changed: new `server/src/ingestion/reporting-state.check.ts`, `reporting-state.check.spec.ts`, `loads.store.reporting-state.spec.ts`, `server/test/ingestion-reporting-state.e2e-spec.ts`; `loads.store.ts` (port methods `findReportingCheckable` / `writeReportingStates`, `buildReportingCheckable`, `buildWriteReportingStates` — one CASE UPDATE per lot), `load-runner.ts` (optional `REPORTING_STATE_CHECK`, call for round 2, not lost, before `unitOfWork.end`, caught and logged), `ingestion.module.ts`, `test/support/in-memory-loads.ts`, `test/ingestion-loads.e2e-spec.ts` (details calls now `[5003]` then `[5004]`: the check asks about returned 5004).
- Red: greenfield — "Cannot find module './reporting-state.check.js'", "store.buildReportingCheckable is not a function".
- Falsifier 1 (every non-understood reason → `removed`): unit 2 red, e2e 1 red (row 6 `reportingCheckedAt` moves). Falsifier 2 (remove the runner's catch): e2e `expected 'failed' to be 'completed'`. Falsifier 3 (drop round-2-sibling guard): Implementer's mutation was invalid code; Reviewer traced that deleting the `notExists(...)` argument is valid TS and turns `loads.store.reporting-state.spec.ts:123-125` red — pin accepted.
- Implementer verification: lint/build clean; unit 4479 passed / 6 failed (known Windows-only); e2e three files 87 passed (full e2e not re-run by the Implementer).
- Evidence re-run (Leader inline): **VERIFIED** — lint/build clean; unit `6 failed | 4479 passed` (known 6); **full** e2e 48 files / 1405 passed.
- Reviewer: **PASS** — conformant to LRL-R-5, § 7.5, § 7.6 first bullet, DD-3, DD-5; check before `end` judged conformant (after all lots and the KP release, round 2, not lost, heartbeat on, error caught); `reporting_checked_at` moves only on an understood answer (§ 5); changed e2e expectation is a consequence, not a weakening; `assessment.service.ts` untouched.
- ADVISORY (not gating): **(risk) D-3 "comes back"** — when a `not_submitted` result is resubmitted and gets a round-2 membership, its round-1 membership keeps `reporting_state = 'not_submitted'` (nobody clears it; the write is guarded away from it); the SP list (keeps round-1 rows, § 7.3) and the assessor's round-1 row (D-7) would read `removed_not_submitted` for a result that came back; (resilience) the UPDATE lacks the round-2 `NOT EXISTS` (race once T5's sweeper runs beside a load); no `run.lost` check between lots; check before `end` delays completion by up to lots × feed timeout; rename `ingestion-loads.e2e-spec.ts:826` title; `vi`/`beforeEach` globals vs imports.
- runtime events: none
- spawns: implementer 57 calls, 192347 tokens, ended complete (re-sent its report 3×; tree unchanged); reviewer 9 calls, 54406 tokens, ended complete

**Leader adjudication:** the D-3 advisory is a spec gap, not a style note: LRL-R-5 *Comes back* says the result "enters round 2 as today … its single row shows the round-2 membership", and design § 5 / § 7.5 never say who clears the round-1 state once a round-2 membership exists. Raised to Santi as an amendment proposal at this gate.

**Budget tripwire (re-baselined § 12):** tasks 4/7 (T3b added) · LOC ~1984 (T1 ~288 + T2 ~348 + T3 ~522 + T4 ~834) — **over the ~1900 tripwire** · review rounds 7/14. Cause: test-world code (fakes, e2e worlds, SQL pins) is ~60–70 % of each task's lines; T4 ~834 vs ~150 estimated. Run stopped for Santi. "No mandate widens pre-approval … the exceptions (HALT, Pivot, budget tripwire, …) still stop."
- **Santi's decisions (2026-11-30, T4 gate):** (1) fix the D-3 gap in T4 — execute-time spec edit `design.md` § 7.5 gains "Comes back (D-3)": the check clears the state of a round-1 membership that now has a round-2 membership, and the per-lot write repeats the round-2 `NOT EXISTS` (the Reviewer's race advisory, adopted by the amendment, not by the advisory). Carried as a named conformance check into T4's re-review and the next task's Reviewer. (2) Budget re-baselined again in § 12: ~2600 LOC / 21 rounds expected, tripwire ~2900 LOC or 24 rounds. T4 continues as an amendment continuation (no FAIL; attempt unchanged), same Implementer, brief re-issued with the amended text.

**Amendment continuation (D-3, design § 7.5 amended) — Reviewer PASS**
- continuations: 1 (amendment: D-3 clear + write guard — spec change, not a FAIL; attempt unchanged)
- Files changed: `server/src/ingestion/loads.store.ts` (`clearReportingStatesOfResubmitted` / `buildClearReportingStates`; shared `returnedWithoutRoundTwo(...)` for the selection and the write; both UPDATEs as `where id in (select id from (<guarded select>) as eligible)` — MySQL 1093 workaround), `reporting-state.check.ts` (clear before the lots, own try/catch, `states_cleared` / `clear_failed` log), `reporting-state.check.spec.ts`, `loads.store.reporting-state.spec.ts`, `test/support/in-memory-loads.ts`, `test/ingestion-reporting-state.e2e-spec.ts` (row 4: `not_submitted` + round-2 sibling → NULL, check time unchanged).
- Falsifiers: drop the clear → 2 e2e red (`expected 'not_submitted' to be null`); drop the write's NOT EXISTS → pin red. Restored.
- Implementer verification: lint/build clean; unit 4482 passed / 6 failed (known); full e2e 48 / 1405 passed.
- Evidence re-run (Leader inline): **VERIFIED** — same numbers.
- Reviewer (resumed): **PASS** — each term of amended § 7.5 met and pinned; derived-table form semantically equivalent; no regression.
- ADVISORY (not gating): **named gap — MySQL 1093 / `derived_merge`**: whether MySQL materializes the `eligible` derived table is unverified (no test DB); if it raises 1093, every write lands in `lot_failed` / `clear_failed` silently while loads complete. Execute-time spec edit: `tasks.md` T6 Done (qatest HITL) now includes running a round-2 load or the check once and confirming no 1093 in the logs; fallback if it fails: `/*+ NO_MERGE(eligible) */` or `DISTINCT`/`LIMIT` inside the derived table. Also: `writeReportingStates` JSDoc should say "with no round-2 membership"; carried: `run.lost` between lots, stale e2e title at `ingestion-loads.e2e-spec.ts:826`, mixed `vi` globals.
- spawns: implementer (resumed) 23 calls, 225958 tokens cumulative, ended complete; reviewer (resumed) not reported by host, ended complete

**Final**
- Attempts: 1 (PASS) + 1 amendment continuation (PASS) · checkpoints: none.
- Requirements covered: LRL-R-5 (deleted/unsubmitted, Reporting down, comes back), LRL-NFR-3, DD-3, DD-5. Check-before-`end` trade-off recorded: a slow Reporting delays the load's end by up to lots × feed timeout, in exchange for keeping the lease.

**Running totals vs budget (§ 12, re-baselined twice):** tasks 4/7 · LOC ~2160 (T1 ~288 + T2 ~348 + T3 ~522 + T4 ~1010) of ~2600 (tripwire ~2900) · review rounds 9/21 (tripwire 24). Within budget.

### T3b: Result header reads the Reporting state — PASS

| | |
|---|---|
| Date | 2026-11-30 |
| Requirements | LRL-R-6 (row and opened result agree), design § 7.4 |
| Skills / effort | `nestjs-expert` + `tdd` · medium |

**Attempt 1 — Reviewer PASS**
- Files changed: `server/src/assessment/assessment.service.ts` (+2: header `statusOf` gets `reportingState: membership.reportingState`, `@akili-spec` tag), `server/src/assessment/assessment.service.spec.ts` (+29: `it.each` in the FR-8 view describe — `removed` → `removed`, `not_submitted` → `removed_not_submitted`, NULL → `returned_to_program`; single round-1 returned membership, no round 2). +31 LOC, no test-fake change.
- Red: tests first, service unchanged — `Tests 2 failed | 26 passed (28)`, `expected 'returned_to_program' to be 'removed_not_submitted'` (and `'removed'`); NULL case green.
- Falsifier (Leader re-run, non-author): line removed → `2 failed | 26 passed`, same two assertions; restored → `28 passed`. **VERIFIED.**
- Implementer verification: lint/build clean; unit `6 failed | 4485 passed | 6 skipped` (known 6 Windows-only); e2e 48 files / 1405 passed.
- Evidence re-run (Leader): **VERIFIED** — lint/build clean; unit `6 failed | 4485 passed | 6 skipped` (only the known `no-qa-tokens` ×5 and `ai-contract` ×1); e2e 48 files / 1405 passed.
- Reviewer: **PASS** — scope limited to the header, no write-path change; disqualifier met; header input now matches both SP-view `statusOf` calls (`sp-view.service.ts:271-275`, `:437-441`) and the worklist SQL path (`statusSqlCase` from the same `STATUS_RULES`); `statusOf(` has one call in `assessment.service.ts`, no missed call site. No advisory (diff < 50 LOC).
- runtime events: none
- spawns: implementer 29 calls, 90207 tokens, ended complete; reviewer 12 calls, 35254 tokens, ended complete

**Running totals vs budget (§ 12, re-baselined twice):** tasks 5/7 · LOC ~2190 (T1 ~288 + T2 ~348 + T3 ~522 + T3b ~31 + T4 ~1010) of ~2600 (tripwire ~2900) · review rounds 10/21 (tripwire 24). Within budget.

### T5: Sweeper and config — PASS

| | |
|---|---|
| Date | 2026-11-30 |
| Requirements | LRL-R-5 (timeline closed; never an open timeline with no round-2 load), LRL-NFR-3, D-4, D-6; design § 7.6, DD-4 |
| Skills / effort | `nestjs-expert` + `tdd` · medium |

**Attempt 1 — Reviewer PASS**
- Files changed: new `server/src/ingestion/reporting-state-sweeper.ts` (125, the `release-sweeper.ts` pattern: self-rescheduling `setTimeout`, ±20 % jitter, `unref`, shutdown clears and awaits the sweep in flight, `0` = off; logs error class only), `reporting-state-sweeper.spec.ts` (12 tests, fake timers only), `server/src/config/reporting-state.config.ts` (default 3600000); `loads.store.ts` (+48: `findReportingSweepTimelines` — active cycle AND (completed round-2 load OR `max(closes_at)` < Rome-now minute)), `ingestion.module.ts`, `env.validation.ts` (+ spec: `0` or 1000…86400000, integers), `vitest.config.e2e.ts` (`'0'`), `src/config/AGENTS.md`, `.env.example`, `docs/infrastructure.md`, `test/support/in-memory-loads.ts` (fake implements the new port method), `loads.store.reporting-state.spec.ts` (SQL pins + fake selection). 547 lines added, 1 deleted, specs included.
- Red: none written first (implementation before tests); red evidence from the falsifiers. Task said "predicted — greenfield artifact".
- Falsifier 1 (`setInterval`): `3 failed | 9 passed` — "never overlaps" `called 1 times, but got 6 times`, jitter and shutdown cases. Falsifier 2 (selection filter dropped in SQL and fake): `2 failed | 10 passed` — SQL pin `/and \(exists \(.*\) or \(select max/` and open-timeline case. Restored: `12 passed`.
- Implementer verification: lint/build clean; unit `6 failed | 4506 passed | 6 skipped` (known 6); e2e 48 files / 1405 passed.
- Evidence re-run (Leader): **VERIFIED** — lint/build clean; unit `6 failed | 4506 passed | 6 skipped` (only `no-qa-tokens` ×5, `ai-contract` ×1); e2e 48 / 1405 passed.
- Reviewer: **PASS** — named checks: (1) § 7.5 D-3: the sweeper calls only T4's `check()`, which clears resubmitted states first and keeps the per-lot round-2 `NOT EXISTS`; no direct write; (2) `phaseYear = cycles.year` equals `timeline_loads.phase_year` by construction (`loads.service.ts:322,392,466`); "closed" = `max(closes_at) < now` matches `timeline-view.ts:59,83`; no-steps timeline never closed (harmless, schema requires a step); (3) concurrency: § 7.6 asks only "never overlaps itself"; beside a load the check is idempotent and guarded; (4) out-of-scope edits are listed consumers or forced by the port; (5) logs never carry the error message.
- ADVISORY (not gating): shutdown waits for a whole timeline check (`stopped` checked between timelines) — up to lots × feed timeout, may exceed the host grace period; document the bound or pass a stop signal · no cross-instance lease: N instances sweep each timeline N times an hour (idempotent; Reporting load scales) · the real MySQL `closes_at` comparison is pinned by SQL string only — add to the qatest HITL · the overlap test alone does not prove the falsifier if the mutation goes through `sweepOnce` (the jitter test still goes red).
- runtime events: none
- spawns: implementer 38 calls, 141058 tokens, ended complete; reviewer 19 calls, 64404 tokens, ended complete

**Running totals vs budget (§ 12, re-baselined twice):** tasks 6/7 · LOC ~2740 (T1 ~288 + T2 ~348 + T3 ~522 + T3b ~31 + T4 ~1010 + T5 ~548) — over the ~2600 estimate, **under the ~2900 tripwire** · review rounds 11/21 (tripwire 24). T6 (client, est. ~200 LOC) would cross the tripwire at its estimate: flagged to Santi at this gate.
- **Santi's decisions (2026-11-30, T5 gate):** (1) raise the budget and continue — `design.md` § 12 re-baselined a third time: tripwire ~3300 LOC or 24 rounds, expected ~2950. (2) T6 (client) is implemented in this branch by the triad; Yeck reviews the client part before `staging-center` (front lead, `CLAUDE.md` § 2).

### T6: Client — labels, chips, filters, admin round switch — in progress

**Attempt 1 — Reviewer FAIL** (after the amendment continuation that adds `previousMembershipId` to the view; continuation did not consume an attempt)
- Evidence re-run (Leader): VERIFIED — server lint/build clean, unit `6 failed | 4507 passed` (known 6), e2e 1405 passed; client ng build complete, ng test 92 files / 1106 passed, ng lint 0 errors.
- Reviewer FAIL (verbatim summary): (1) round-1 admin view still exposes Withdraw and the clarification answer (`review-view.ts:205`, `:89-92`; admin role picker still shown on round 1; server accepts round-1 withdraw after the end, `assessment.service.ts:2339-2346`) — LRL-R-4; (2) removed results still expose Withdraw and the clarify form (`isRemoved` gates only `canAct`/`decide`, `review.mapper.ts:874,891`) — front-contract.md:32, LRL-R-6; (3) `selectRound` sets `viewingEarlier` before `reload()`, which swallows errors — label/content out of step, round-1 content can come back writable (`review-store.ts:809-818`, `:926-931`).
- Advisory: use `AccessControl.isAdmin()` instead of `role === 'ADMIN'`; design § 8 premise "server refuses writes on an ended membership" only partly true (round-1 withdraw accepted after end) — client is the only guard; unrelated comment edit in `assessment.models.ts:28`; read-only test too narrow.
- Next: attempt 2, effort bumped (medium → high).

**Attempt 2 — Reviewer FAIL**
- Fix: single `readOnly` computed (`viewingEarlier || isRemoved(view)`) in `review-store.ts` feeding `toReviewVm` writes, drawer `canWithdraw`/`canClarify`, `pendingAnswers`, role picker; `selectRound` commits only after the round's view lands (toast on failure); `AccessControl.isAdmin`; unrelated comment restored. Falsifiers: canWithdraw gate removed → 3 failed; `isRemoved` dropped from `readOnly` → 2 failed.
- Evidence re-run (Leader): VERIFIED — client ng build complete, ng test 92 files / 1111 passed, ng lint 0 errors; server unchanged this round.
- Reviewer FAIL: attempt-1 issues 1–3 closed. New: the AI chip's "Use as comment" is gated by `ReviewAiHook.readOnly` (`review-ai-hook.ts:40`, `view.writable || judge`), not the page `readOnly`; on round 1 (Admin) or a removed result it sends a `copied` usage event (`ai-suggestions-store.ts:110-116`) — LRL-R-4, LRL-R-6 / front-contract.md:32. Advisory: drawer `canDelete` (`review-view.ts:583`) not gated (unreachable today); `reload()` vs `selectRound(1)` race can set round-2 content under a Round 1 label (read only, safe); `shown` telemetry left as is.
- Next: attempt 3 (last), effort high → xhigh.

**Attempt 3 — Reviewer PASS** (code part of T6; the HITL on qatest is still open)
- Fix: `ReviewAiHook.readOnly` reads the page `readOnly` and `copy()` returns null when read only; every write method in `review-store.ts` (`validate`, `addComment`, `withdrawComment`, `answerClarification`, `finish`, `writeDecision`, `deleteComment`, `saveQuickComment`, `actAs`) refuses when `readOnly()`; drawer `canDelete` gated; `reload()` drops an answer whose round changed in flight. New `ai/review-ai-hook.readonly.spec.ts`; store write-guard tests in `review-round-switch.spec.ts`.
- Falsifiers (Implementer): AI hook page gate removed → `3 failed | 1113 passed`; `finish` guard removed → `1 failed | 1115 passed`; restored green.
- Evidence re-run (Leader): **VERIFIED** — client ng build complete, ng test 93 files / 1116 passed / 1 skipped, ng lint 0 errors (4 warnings in untouched files); server unchanged since attempt 1 (lint/build clean, unit known 6 only, e2e 1405).
- Reviewer: **PASS** — independent sweep of every `api.*` call in `review/**`: all assessment writes and AI events gated by `readOnly()`; normal writable flows unchanged (`readOnly` = `viewingEarlier || isRemoved`); guards return before busy flags (no stuck spinners); reload race fix correct in both orderings.
- ADVISORY (not gating): `selectRound` does not refuse while a round-2 write is in flight — a late `applySummary`/`patchComments` can patch round-2 data onto the round-1 view (display only); `ReviewAiHook.shown` telemetry still fires on read-only views; `lead.decide` repeats `!isRemoved`.
- Server finding for Santi (recorded, no task): round-1 withdraw is accepted by the server after the round ended (`assessment.service.ts:2339-2346`, "no status check for round 1 on purpose"; acting Admin skips the date window `:2310`). Design § 8's premise "the server refuses writes on an ended membership" is only partly true; for round 1 and removed results the client is the only guard.
- Files (T6 total): server `assessment.model.ts`, `assessment.service.ts`, `assessment.service.spec.ts`; client `core/api/assessment.models.ts`, `pages/sp/sp-format.ts` (+ `sp-format.removed.spec.ts`), `results/qa-status.ts`, `results-view.spec.ts`, `results.mapper.spec.ts`, `review/review-round-switch.ts` (new) + spec, `review-store.ts`, `review-view.{ts,html}`, `review-view.spec.ts`, `review.mapper.ts`, `review.api-fixture.ts`, `ai/review-ai-hook.ts` + specs. 549 lines added, 24 deleted.
- runtime events: none
- spawns: implementer (one worker across the amendment continuation and attempts 1–3) 94 calls in the last leg, 218949 tokens; reviewers 40 / 17 / ~20 calls, ended complete

**Budget tripwire (§ 12, third baseline):** tasks 6/7 code-complete · LOC ~3310 (… + T5 ~548 + T6 ~573) — **just over the ~3300 tripwire** · review rounds 14/21 (tripwire 24). Cause: T6 needed a server field (amendment) and two FAIL rounds on read-only gating. No code work remains — only the qatest HITL. Reported to Santi at this gate.

## Archive Reconciliation (2026-12-15)

Open tasks checked against git at archive time (`main` = `e27e415c`). The checkbox stays as it is: no HITL result was recorded. Santi accepted the archive on 2026-12-15.

| Task | Verdict | Evidence |
|---|---|---|
| T6 Client (code PASS, attempt 3) | HITL-ONLY: never recorded | Code in `main`: `4fda24a3`, merge `2caabc0c`. Owed: `0016` up/down/up, no MySQL 1093 in `lot_failed`, timeline-50 walk |
