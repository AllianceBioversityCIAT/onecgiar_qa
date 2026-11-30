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
