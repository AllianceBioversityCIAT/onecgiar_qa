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
