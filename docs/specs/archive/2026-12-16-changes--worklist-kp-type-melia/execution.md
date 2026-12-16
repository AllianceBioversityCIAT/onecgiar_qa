# KP type and MELIA on the worklist — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec | `changes/worklist-kp-type-melia` |
| Branch / worktree | `feat/worklist-kp-type-melia` · `D:\PRMS\onecgiar_qa-kp` |
| Approval Mode | gated |
| Leader | Claude Opus 5.5 (session of Santi) |
| Started | 2026-12-15 |
| Environment notes | `server/node_modules` installed with `pnpm install --frozen-lockfile` (worktree had none). Baseline at `8f6d7e92`: build green; lint 1 pre-existing warning (`schema.spec.ts` `require-array-sort-compare`, line 3779 then 3824 after T-2 added tests). Node v20.20.2: the existing `schema.spec.ts` test "committed migration 0019 … backfill" fails with `No such built-in module: node:sqlite` (needs Node ≥ 22); pre-existing, not caused by this spec |

## Task Execution History

### T-1: Add the KP reading rule — PASS

| Field | Value |
|---|---|
| Date | 2026-12-15 |
| Attempts | 1 |
| Parallel with | T-2 (independent files) |
| Skills | nestjs, nestjs-testing, tdd · effort medium |

**Attempt 1**
- Files changed: `server/src/ingestion/kp-classifier.ts` (exports `kpFieldsOf`, `KpFields`, `KP_TYPE_MAX` = 255, `KP_TYPE_KEY_MAX` = 64; reuses `KP_TYPE_KEY` and `isTrue`), `server/src/ingestion/kp-classifier.spec.ts` (describe `kpFieldsOf: KPM-R-1 reading rule`).
- Red run (observed): 22 failed before the function existed (missing export, the predicted greenfield artifact).
- Falsifier 1 (MELIA via `Boolean(value)`): 3 failed — MELIA `"true"`, `"yes"`, `2`: `expected true to be null`. Reverted.
- Falsifier 2 (drop the post-cut `_` strip): 1 failed — separator-cut row (`'a'.repeat(63) + ' b'`) received 63×`a` + `_`. Reverted.
- Implementer verification: `pnpm exec vitest run src/ingestion/kp-classifier.spec.ts` → 58/58; `pnpm build` clean; `pnpm lint` baseline warning only.
- Evidence re-run (Leader inline, after both workers reported): `vitest run kp-classifier.spec.ts schema.spec.ts` → 324 passed, 1 failed (the pre-existing `node:sqlite` test, environment); build clean; lint baseline only → **VERIFIED**.
- Reviewer verdict: **PASS** — every KPM-R-1 rule, DD-2/3/4 and both disqualifiers checked against the diff; `classifyResult` untouched.
- runtime events: provider-limit death (Reviewer, rate limit 429) ×1 → rung 3 (resume by message; context survived).
- spawns: implementer 18 calls, 117386 tokens, ended complete; reviewer 7 calls, 40198 tokens, ended complete (after the resume).

**ADVISORY (not gating)**
- READABILITY: the test "slugs the uncut type: leading punctuation never shifts the cut" proves the outer `_` trim, not uncut-vs-cut; a row like 250×`-` + `report` would prove it.
- RELIABILITY: non-KP returns the shared `NO_KP_FIELDS` object; harmless with the spread consumer, a future mutating caller would corrupt it (`Object.freeze` or a fresh literal).
- RISK (low): `toLowerCase()` maps `İ` to `i` + combining dot → key `i`; consistent with the glossary.

- Requirements covered: KPM-R-1 reading scenarios.
- Decisions: return field names `kpType` / `kpTypeKey` / `kpIsMelia` taken from design 7.2; MELIA `2` → null (rule "else null").
- Issues: none.
- Final verification: green (VERIFIED).
- Running totals vs budget (design 12: 7 tasks, ~850 LOC, 8 rounds): 1 task done, ~145 LOC, 1 review round.

### T-2: Add migration 0027 and the three columns — PASS

| Field | Value |
|---|---|
| Date | 2026-12-15 |
| Attempts | 1 |
| Parallel with | T-1 (independent files) |
| Skills | nestjs-data, nestjs-testing · effort medium |

**Attempt 1**
- Files changed: `server/src/database/drizzle/schema/timeline-results.ts` (`utf8mb4_bin` custom type like `resultTitle`; `kpType` varchar(255), `kpTypeKey` varchar(64), `kpIsMelia` boolean, last, nullable, no default), `server/drizzle/0027_worklist_kp.sql` (generated as `0024_ambiguous_speed_demon`, renamed per DD-8), `server/drizzle/meta/0027_snapshot.json` (`prevId` → 0023 snapshot), `server/drizzle/meta/_journal.json` (idx 27, tag `0027_worklist_kp`, `when` 1797346790678 = generation time), `server/drizzle/rollback/0027_worklist_kp.down.sql` (house format of 0023, LOSSY, drops the three columns), `server/src/database/drizzle/schema/schema.spec.ts` (column map, last-journal → 0027, SQL-file count 23 → 24, a SQL-text test and a schema-side test: nullable, no default, collation).
- SQL: ``ALTER TABLE `timeline_results` ADD `kp_type` varchar(255) COLLATE utf8mb4_bin;`` · ``ADD `kp_type_key` varchar(64) COLLATE utf8mb4_bin;`` · ``ADD `kp_is_melia` boolean;``
- **P-16** (`git show origin/dev:server/drizzle/meta/_journal.json`): idx 23 `0023_move_ahead_early` 1797251569792 · idx 24 `0024_result_origin` 1797288017046 · idx 25 `0025_move_ahead_early_step_two` 1797332916103 (max). 0027 `when` 1797346790678 > dev max by 13,874,575 ms → holds as of 2026-12-15. Re-check at the merge to dev and to staging (design 13); 0026 (reopen) must take a later `when`.
- Red run 1: `timeline_results schema … > has exactly these columns and types` FAIL with `+ "kp_is_melia": "boolean"`, `+ "kp_type": "varchar(255) COLLATE utf8mb4_bin"`, `+ "kp_type_key": "varchar(64) COLLATE utf8mb4_bin"` (columns declared, map not updated).
- Red run 2: `puts the last journal entry (0027) at the greatest when …` FAIL `Expected: "0023_move_ahead_early"` `Received: "0027_worklist_kp"`.
- Falsifier 1 (`kp_type` without collation): `declares kp_type, kp_type_key and kp_is_melia nullable with no default and the binary collation on the schema` FAIL `Expected: "varchar(255) COLLATE utf8mb4_bin"` `Received: "varchar(255)"`. Reverted.
- Falsifier 2 (`kp_is_melia` `.default(false)`): same test FAIL on `hasDefault` true (the SQL-text test cannot see it: the SQL is committed text, hence the schema-side assertion). Reverted.
- Implementer verification: `schema.spec.ts` 266 passed, 1 failed (pre-existing `node:sqlite`, Node v20); build clean; lint baseline only. The Implementer briefly bumped an unrelated `toHaveLength(23)` (`assessmentAuditActions`), saw it red and reverted it.
- Evidence re-run (Leader inline): 324 passed / 1 failed (same `node:sqlite` test) over T-1 + T-2 specs; build clean; lint baseline only; SQL text read → **VERIFIED**.
- Reviewer verdict: **PASS** — SQL equals schema; nullable, no default, collations; snapshot consistent, no leftover `0024` name; journal entry correct; rollback in house format.
- runtime events: provider-limit death (Implementer, rate limit 429) ×1 → tree probed (partial edits present: journal, schema, spec, three new files), rung 3 (resume by message; context survived).
- spawns: implementer 3 calls after resume (+ pre-death calls not reported), 129140 tokens, ended complete (after died → resumed); reviewer not reported by host, ended complete.

**ADVISORY (not gating)**
- RISK: P-16 holds only as of today; re-read the `origin/dev` journal, re-chain `prevId` and bump `when` at the merges (design 13); tell the coordinator when the branch is pushed.
- RISK (low): three trailing nullable ADDs should run INSTANT on MySQL 8; the rollback is lossy by design.
- READABILITY: `0027_snapshot.json` has no trailing newline (as drizzle-kit wrote it); leave as generated.

- Requirements covered: KPM-NFR-3; KPM-R-1 existing rows null; KPM-R-6 case-exact collation.
- Decisions: none beyond DD-8 (rename).
- Issues: pre-existing `node:sqlite` test failure on Node v20 (environment).
- Final verification: green except the pre-existing environment failure (VERIFIED).
- Running totals vs budget (7 tasks, ~850 LOC, 8 rounds): 2 tasks done, ~370 LOC (excl. generated snapshot), 2 review rounds.

### T-3: Write the KP fields at load — PASS

| Field | Value |
|---|---|
| Date | 2026-12-15 |
| Attempts | 1 |
| Parallel with | T-4 (independent files) |
| Skills | nestjs-data, nestjs-testing · effort medium |

**Attempt 1**
- Files changed: `server/src/ingestion/load-runner.ts` (spreads `...kpFieldsOf(result.resultTypeKey, result.values)` into the membership literal after `movedEarlyAt`), `server/src/ingestion/loads.unit-of-work.ts` (`LotMembership` optional `kpType`/`kpTypeKey`/`kpIsMelia`), `server/src/ingestion/loads.store.ts` (`NewMembershipValues` same), `server/test/support/in-memory-loads.ts` (keeps the three, `?? null`), `server/src/ingestion/load-runner.spec.ts` (KP, non-KP with KP keys, round-2 re-submission), `server/src/ingestion/load-runner.early.spec.ts` (early move: KP 5001 and non-KP 5002), `server/src/ingestion/loads.unit-of-work.spec.ts` (two column-list regexes T-2 had turned red, extended; stub-MySQL test: the three values are the last INSERT params), `server/test/ingestion-loads.e2e-spec.ts` (real load over HTTP: KPs `['Book','book',false]`, others null).
- Red run: none before the code (the spread was written first); Falsifier 1 stands in.
- Falsifier 1 (remove the spread): 3 FAIL — runner KP, round-2 KP, early KP: `expected [ null, null, null ] to deeply equal [ 'Journal Article', …(2) ]` (null, not undefined: the in-memory store maps absent → null). Reverted.
- Falsifier 2 (hard-code the KP type key): non-KP test FAIL `expected [ 'Journal Article', …(2) ] to deeply equal [ null, null, null ]`. Reverted.
- Implementer verification: `vitest run src/ingestion` 768 passed / 6 skipped / 0 failed; build clean; lint baseline only; full e2e 57 files / 1674 passed. Consumers `ingestion-early-start.e2e-spec.ts` pins no payload — unchanged, green.
- Evidence re-run (Leader inline, after T-3 and T-4 reported): `vitest run src/ingestion src/assessment/kp-backfill.spec.ts src/assessment/assessment.module.spec.ts` 787 passed / 6 skipped; build clean; lint baseline only; `pnpm test:e2e` exit 0, 57 files / 1674 passed → **VERIFIED**.
- Reviewer verdict: **PASS** — one literal covers round 1, round 2 and early; non-KP null; snapshot, hash and classify untouched; assertions read what `insertMembership` received (in-memory store and stub-MySQL params); e2e seeds no membership.
- spawns: implementer 43 calls, 147540 tokens, ended complete; reviewer not reported by host, ended complete.

**ADVISORY (not gating)**
- RELIABILITY: the early-move test uses `!` on `moved.find(...)`; a `toBeDefined()` guard would give a clearer failure.
- RISK: P-12 (real Reporting sends `knowledge_product.type` / `is_melia`) is still UNVERIFIED; settled on the qatest walk (timeline 58 KPs) after the dev deploy.
- Note: `tsc --noEmit -p tsconfig.json` shows many pre-existing spec-fixture type errors (older columns such as `roundOneUnfinishedAt`); vitest and `nest build` do not type-check specs. Not caused by this spec.

- Requirements covered: KPM-R-1 every load kind, Not a KP, Fixed at load; KPM-NFR-1.
- Decisions: none.
- Issues: none.
- Final verification: green (VERIFIED).
- Running totals vs budget (7 tasks, ~850 LOC, 8 rounds): 3 tasks done, ~690 LOC, 3 review rounds.

### T-4: Backfill old KP memberships — PASS (attempt 2)

**Attempt 1 — Reviewer FAIL**
- Files changed: `server/src/assessment/kp-backfill.ts` (new), `server/src/assessment/kp-backfill.spec.ts` (new, 16 tests), `server/src/assessment/assessment.module.ts`, `server/src/assessment/assessment.module.spec.ts`.
- Implementer verification: 19/19 pass; build clean; lint baseline only. Red (file moved away): both specs `Cannot find module './kp-backfill.js'`. Falsifier A (drop KP predicate from UPDATE): runner non-KP test + SQL update test FAIL. Falsifier B (drop `kp_type IS NULL`): two SQL tests FAIL. Falsifier C (log `error.message`): log test FAIL. All reverted.
- Evidence re-run (Leader inline): 787 passed (ingestion + backfill + module); build clean; lint baseline; full e2e 57 / 1674 passed, with 406 `[KpBackfill] assessment_kp_backfill failed` ERROR lines (no DB in e2e) → VERIFIED.
- Reviewer verdict: **FAIL** (verbatim issue):
  1. **Discovered Issue:** When a page or snapshot read fails, the log is `{ event, outcome: 'failed', error: <class name> }`. It has no `scanned`/`filled`/`missing`. Those counts live in a local `result` inside `run()`, and they are lost when it throws (`kp-backfill.ts`, `runLogged` catch block). Rows already written before the failure are never reported. No test asserts counts on the failure line. The success-log test covers the happy path only.
     **Violated Rule:** `requirements.md` KPM-R-2, Scenario "Shutdown and errors": "WHEN a page or a snapshot read fails → the run ends, logged with counts and the error's class name only". Design §7.3 says only "on error only the class name". That is narrower than the requirement, and the requirement wins. The title-backfill exemplar has the same gap, so mirroring it does not cover this.
     **Remediation Suggestion:** Keep the in-progress counts where the catch can see them (instance field reset at the start of `run()`, or catch inside `run()` and rethrow a wrapper carrying the counts). Then log `{ event: 'assessment_kp_backfill', outcome: 'failed', scanned, filled, missing, error: <class name> }`. Extend the failure-log test: fail on a later page or on a snapshot `get` after some rows are filled (e.g. throw on resultCode 1055), assert `"scanned":55` and `"filled":54`. Keep the asserts that `secret-host`, `ECONNREFUSED` and `Journal Article` are absent. Falsifier: drop the counts from the error log → that test red.
- ADVISORY (attempt 1): e2e log noise breaks the hazard documented in `server/test/AGENTS.md:62` (builders wrap the backfill so it never reaches a DB) — follow-up outside T-4 scope, raised to the user; no runner fixture with only `kp_type` set; one failing snapshot `get` stalls the run every boot (as specified); `readable` narrowing readability.
- spawns: implementer 28 calls, 142325 tokens, ended complete; reviewer 10 calls, 56447 tokens, ended complete.
- Next: attempt 2, effort bumped medium → high, same Implementer context resumed with the FAIL report verbatim (override e: rework → Reviewer owed).

**Attempt 2 — Reviewer PASS** (effort high)
- Files changed: `server/src/assessment/kp-backfill.ts` (private `progress` field set to `run()`'s `result` as its first statement; failure log `{ event: 'assessment_kp_backfill', outcome: 'failed', scanned, filled, missing, error: <class name> }`), `server/src/assessment/kp-backfill.spec.ts` (test: snapshot read of resultCode 1055 throws → `"scanned":55`, `"filled":54`, `"missing":0`, `ProbeFailure`, `updatesApplied` 54; `secret-host`, `ECONNREFUSED`, `Journal Article` absent). Module files unchanged since attempt 1.
- Falsifier D (drop `...this.progress` from the catch): FAIL `expected '[{"event":"assessment_kp_backfill","o…' to contain '"scanned":55'`. Reverted. Falsifiers A, B, C re-run: still red, reverted.
- Implementer verification: 20/20; build clean; lint baseline only.
- Evidence re-run (Leader inline): `vitest run kp-backfill.spec.ts assessment.module.spec.ts` 20/20; build clean; lint baseline only → **VERIFIED**.
- Reviewer verdict: **PASS** — counts reset per run, no type or message reaches either log line, success path, query, guard, bootstrap and shutdown unchanged.
- spawns: implementer 3 calls, 149168 tokens (cumulative), ended complete; reviewer not reported by host, ended complete.

**ADVISORY (not gating)**
- RISK/RELIABILITY: e2e suites boot `KpBackfill` with no database (406 ERROR lines, all green), against the hazard in `server/test/AGENTS.md:62`. Outside T-4's scope; raised to the user at this gate.
- RELIABILITY: no runner fixture with only `kp_type` set (falsifier B is caught by the SQL tests only).
- READABILITY: a one-line comment at `this.progress = result` would make the shared object visible.

- Requirements covered: KPM-R-2 all scenarios; KPM-NFR-4.
- Decisions: requirement over design 7.3 on the failure log (counts included), per the Reviewer; design 7.3's "on error only the class name" reads as "no message", not "no counts" — no spec edit needed.
- Issues: the title-backfill exemplar has the same missing-counts gap (not touched).
- Final verification: green (VERIFIED).
- Running totals vs budget (7 tasks, ~850 LOC ≈ 300 prod + 550 tests, 8 rounds): 4 tasks done, 1,098 LOC added in `server/` since `8f6d7e92` (325 production, 773 tests; generated snapshot excluded), 5 review rounds. **Budget tripwire: LOC 1,098 > ~850 with 3 tasks left (T-5, T-6 are M). Production is on plan (325 vs ≈ 300); the overrun is tests (773 vs ≈ 550). Stopped for the user.**

## Gate after T-3 / T-4 — Budget tripwire (2026-12-15)
- Tripwire: 1,098 LOC (325 production, 773 tests) against ~850 after 4 of 7 tasks. Stopped for the user (never auto-approved).
- Decision (Santi, 2026-12-15): continue with a new budget of ~1,800 LOC and 12 review rounds; recorded in `design.md` §12 and the `tasks.md` header.
- Decision (Santi, 2026-12-15): the e2e noise (406 `[KpBackfill]` ERROR lines, no failure) is fixed in T-7: `test/support/without-title-backfill.ts` also swaps `KP_BACKFILL_STORE` for an empty store, and the `server/test/AGENTS.md` row names both backfills. T-7 scope and verification amended in `tasks.md`.

### T-5: Worklist store: select, filter and list KP types — PASS

| Field | Value |
|---|---|
| Date | 2026-12-15 |
| Attempts | 1 |
| Skills | nestjs-data, nestjs-testing · effort medium |

**Attempt 1**
- Files changed: `server/src/assessment/worklist.store.ts` (required `WorklistFilters.kpTypeKeys` / `meliaOnly`; `filterWhere` adds `kp_type_key IN (…)` and `kp_is_melia = true`; page selects `kpType`, `kpTypeKey`, `kpIsMelia`, `kpGroup`; optional `WorklistRecord` fields; `WorklistKpTypeCount { typeKey, type, count }` raw grouped rows; `WorklistStore.kpTypes(scope)`; `buildKpTypesQuery(scope)` = same left join as `buildCountQuery`, `scopeWhere` + `kp_type_key IS NOT NULL`, group by key and type), `server/src/assessment/worklist.service.ts` (Leader narrowing: only `kpTypeKeys: []`, `meliaOnly: false` to compile; T-6 wires the real values), `server/test/support/in-memory-assessment.ts` (parity: filters, fields, case-exact `kpTypes` over `listed(scope)`), `server/src/assessment/worklist.store.spec.ts` (inline filters + 5 SQL tests), `server/src/assessment/worklist.store-moved-early.spec.ts` (inline filters). `scope-ppu.spec.ts` / `scope-tpb.spec.ts` carry no inline `WorklistFilters`: unchanged, green.
- Red run (new spec vs HEAD store): 4 failed / 38 passed — IN filter, MELIA equality, page selects the four columns, kp-types over the scope predicate grouped.
- Falsifier 1 (`or(inArray, isNull)`): FAIL `expected ' where ((…' not to contain 'kp_type_key` is null'`. Falsifier 2 (no `scopeWhere`): FAIL `expected '' to be '(`timeline_results`.`timeline_id` = ?…'` (scope slice equals the counters'). Falsifier 3 (group by key only): FAIL on the anchored `group by … kp_type_key, … kp_type$` regex. All reverted.
- Implementer verification: 4 store suites 82 passed; + `comments-export` 110 passed; `src/assessment` 1824 passed / 3 skipped; build clean; lint baseline only.
- Evidence re-run (Leader inline): `vitest run src/assessment` 85 files / 1824 passed / 3 skipped; build clean; lint baseline only → **VERIFIED**.
- Reviewer verdict: **PASS** — NULL-safe filters, AND composition, paging untouched, scope join and predicate identical to the counters, case-exact parity, statement count +1 within KPM-NFR-2; dropping a (key, null type) row is acceptable (T-1 never produces it).
- spawns: implementer 25 calls, 148657 tokens, ended complete; reviewer not reported by host, ended complete.

**ADVISORY (not gating)**
- RELIABILITY: `isNotNull(t.kpType)` in the kp-types WHERE would make the SQL say what the TS filter does (optional; T-1 guarantees it).
- READABILITY: `WorklistKpTypeCount` import out of alphabetical order in `in-memory-assessment.ts`.
- RISK: `expect(params).toContain(true)` in the MELIA test adds little; the `kp_is_melia = ?` text assertion is the proof.

- Requirements covered: KPM-R-4 / KPM-R-5 SQL, KPM-R-6 scope and case-exact grouping, KPM-NFR-2.
- Decisions: Leader narrowing on `worklist.service.ts` (compile only); in-memory parity tested in T-6 per `tasks.md`.
- Issues: none.
- Final verification: green (VERIFIED).
- Running totals vs budget (7 tasks, ~1,800 LOC, 12 rounds): 5 tasks done, 1288 LOC in `server/` since `8f6d7e92` (snapshot excluded), 6 review rounds.

### T-6: Worklist service and HTTP: `kp`, `kpType`, `melia`, `kpTypes` — PASS

| Field | Value |
|---|---|
| Date | 2026-12-15 |
| Attempts | 1 |
| Skills | nestjs-feature, nestjs-testing · effort medium |

**Attempt 1**
- Files changed: `server/src/assessment/worklist.service.ts` (`WorklistQuery.kpTypeKeys` / `melia`; `WorklistKp`, `WorklistRow.kp`, `WorklistOptions.kpTypes`; private `scopeFor(user, timeline, access, statuses, hasLoad)`; `list` keeps `withLoad`, passes `[...new Set(…)]` and `melia === true`; `options` uses `hasLoad: true`, no `withLoad`, no role → `kpTypes: []`; `kpTypeOptions()` label = most frequent spelling, tie by code unit, sort `localeCompare` en/base then key; `toRow` `kp` only when `resultTypeKey === KP_TYPE_KEY`), `server/src/assessment/dto/worklist.query.ts` (`kpType`, `melia` per design 7.6), `server/src/assessment/worklist.controller.ts` (mapping + descriptions), `server/src/assessment/models/worklist.model.ts` (`WorklistKpModel`, `WorklistKpTypeOptionModel`, `WorklistRowModel.kp`, `WorklistOptionsModel.kpTypes`), `server/src/assessment/worklist.service.spec.ts`, `server/test/assessment-worklist.e2e-spec.ts` (400 cases on the `kpType` / `melia` field only, TOO_LONG at 65 vs 200 at 64, `kp` on rows, filters, `kpTypes`; OpenAPI query-name list).
- Red run: not pure greenfield (implementation written first). Observed reds in the touched assertions: service FR-6 column keys `+ "kp"`; e2e row `toEqual` `+ "kp": null`.
- Falsifier 1 (`kp` for every row): FAIL `expected { type: null, typeKey: null, …(2) } to be null`. Falsifier 2 (`IsIn(['true','false'])`): `melia=false` e2e FAIL `expected 200 to be 400`. Falsifier 3 (`withLoad` in options): FAIL `expected 3 to be 2`. Falsifier 4 (`localeCompare` tie-break): tie row FAIL. All reverted.
- Implementer verification: `src/assessment` 1837 passed / 3 skipped; build ok; lint baseline only; e2e `assessment-worklist` + `openapi` 63 passed (+ `comments-export` 79). Note: `pnpm test:e2e -- <files>` ignores the file arguments; the Implementer ran `vitest --config ./vitest.config.e2e.ts <files>`.
- Evidence re-run (Leader inline): `vitest run src/assessment` 85 files / 1837 passed / 3 skipped; build clean; lint baseline only; full `pnpm test:e2e` exit 0, 57 files / 1686 passed → **VERIFIED**.
- Reviewer verdict: **PASS** — `kp` always present, null for non-KP; other row fields unchanged; `scopeFor` a faithful move; options 2 statements; label and sort per KPM-R-6; DTO per 7.6 with field-specific 400s; OpenAPI models; front reads unchanged; `comments-export` unaffected; constant import of `KP_TYPE_KEY` acceptable (same kind as existing imports).
- spawns: implementer 90 calls (over the 60-call checkpoint bound; reported complete instead of a checkpoint), 180628 tokens, ended complete; reviewer not reported by host, ended complete.

**ADVISORY (not gating)**
- RISK: a one-line comment in `scopeFor` that options and page may disagree on `hasLoad` when a timeline has no load (result still correct by P-14).
- READABILITY: `KP_TYPE_KEY` import placement; unrelated prettier reformat of `stepInForce`.
- RELIABILITY: type `WorklistKp.group` as the group union so the compiler enforces the OpenAPI enum.
- RELIABILITY: out-of-scope exclusion and no-role `[]` are proven in unit tests only; spot-check a scoped assessor's `kpTypes` on the qatest walk.

- Requirements covered: KPM-R-3, KPM-R-4 (validation + behavior), KPM-R-5, KPM-R-6, KPM-R-7 (OpenAPI), KPM-NFR-1, KPM-NFR-2.
- Decisions: `server/src/assessment/AGENTS.md` statement-count line left to T-7 (its scope).
- Issues: Implementer passed the 60-call bound without a checkpoint (persona bound); no harm to the result.
- Final verification: green (VERIFIED).
- Running totals vs budget (7 tasks, ~1,800 LOC, 12 rounds): 6 tasks done, 1887 LOC in `server/` since `8f6d7e92` (snapshot excluded), 7 review rounds.

## Gate after T-6 — Budget tripwire (2026-12-15)
- Tripwire: 1,887 LOC in `server/` against ~1,800 after 6 of 7 tasks. Stopped for the user (never auto-approved).
- Decision (Santi, 2026-12-15): continue to T-7 with ~2,050 LOC and 13 review rounds; recorded in `design.md` §12 and the `tasks.md` header.

### T-7: Contract note and docs — PASS (attempt 2)

**Attempt 1 — Reviewer FAIL**
- Files changed: `server/test/support/without-title-backfill.ts` (`emptyKpBackfillStore`; `withoutTitleBackfill` also overrides `KP_BACKFILL_STORE`; names unchanged), `server/test/AGENTS.md`, `server/src/assessment/AGENTS.md` (options 2 statements; `kp-backfill.ts` row; helper line), `docs/qa-context.md` (two dated KP items; A1 and P-12 under *Open questions*), `docs/ideas.md` (enforce two assessors for MELIA, 🔴), new `docs/specs/changes/worklist-kp-type-melia/front-contract.md`.
- Falsifier (helper): e2e `KpBackfill` lines before 418, after 0. Grep table: every name in the note hits the model, DTO or service.
- Implementer verification: e2e exit 0, 57 files / 1686 passed; build exit 0; lint baseline only.
- Evidence re-run (Leader inline): `pnpm test:e2e` exit 0, 57 / 1686, `KpBackfill` lines 0; build clean; lint baseline only → VERIFIED.
- Reviewer verdict: **FAIL** (verbatim issue):
  1. **Discovered Issue:** The worklist example in `front-contract.md` shows `"resultType": { "key": "KP", "label": "Knowledge product" }`. The shipped KP result type key is `knowledge_product` (`KP_TYPE_KEY`, server/src/ingestion/kp-classifier.ts:44), and the row's `kp` is built only when `resultTypeKey === KP_TYPE_KEY` (worklist.service.ts:684). Yeck could copy `"KP"` into the front, for example to decide which rows are KPs, and that check would never match. "Illustrative values" is fine for ids and counts, not for a fixed constant the contract depends on.
     **Violated Rule:** tasks.md T-7 Disqualifier: "a note written from the design instead of the shipped code". Also the note's own promise ("Written from the shipped server code") and requirements.md KPM-R-7.
     **Remediation Suggestion:** Change the example to `"resultType": { "key": "knowledge_product", "label": "Knowledge product" }`. Optionally add one line saying that `kp` is non-null exactly when `resultType.key === 'knowledge_product'`.
- ADVISORY (attempt 1): mark the options example "(trimmed to the new part)"; "no ASCII letters or digits" is more precise; the helper name `withoutTitleBackfill` now covers both backfills (rename later).
- spawns: implementer 17 calls, 116919 tokens, ended complete; reviewer not reported by host, ended complete.
- Next: attempt 2, effort medium → high, same Implementer context resumed with the FAIL report verbatim.

**Attempt 2 — Reviewer PASS** (effort high)
- Files changed: `docs/specs/changes/worklist-kp-type-melia/front-contract.md` only (example `"resultType": { "key": "knowledge_product", … }`; line "`kp` is non-null exactly when `resultType.key === 'knowledge_product'`"; advisories applied: "no ASCII letters or digits", options example "(trimmed to the new part)"; every fixed constant re-scanned against the code).
- Evidence re-run (Leader inline): `grep -c '"KP"'` → 0, `grep -c knowledge_product` → 3; `/api/v1` prefix confirmed (`server/AGENTS.md`, `configure-app.spec.ts`); attempt-1 e2e / build / lint still apply (no code changed) → **VERIFIED**.
- Reviewer verdict: **PASS** — the issue is fixed, no new false claim, every attempt-1 check still holds.
- spawns: implementer 4 calls, 122378 tokens (cumulative), ended complete; reviewer not reported by host, ended complete.

**ADVISORY (not gating)**
- RELIABILITY: `withoutTitleBackfill` now covers both backfills; a later rename (e.g. `withoutBootstrapBackfills`) would make it self-describing.

- Requirements covered: KPM-R-7 (front contract note), design 7.5 (AGENTS counts), Santi's amendment (e2e backfill override).
- Decisions: none beyond the amendment.
- Issues: the T-7 commit `ffaf1377` went in with `[x]` before this attempt-2 record (a shell quoting error dropped the append); the record is restored in the next commit. The Reviewer PASS happened before `ffaf1377`.
- Final verification: green (VERIFIED).
- Running totals vs budget (7 tasks, ~2,050 LOC, 13 rounds): 7 tasks done, 2,026 LOC (server 1,911 + docs), 9 review rounds.

## Summary

| Field | Value |
|---|---|
| Result | 7 / 7 tasks PASS |
| Review rounds | 9 (two FAILs: T-4 failure log without counts; T-7 example with `"KP"`) |
| LOC | 2,026 (server 1,911, generated snapshot excluded) · budget re-set twice by Santi (~850 → ~1,800 → ~2,050); the overrun is tests |
| Final gates | `src/assessment` 1837 passed; `src/ingestion` green; full e2e 57 files / 1686 passed, 0 `[KpBackfill]` lines; build clean; lint baseline only (pre-existing `schema.spec.ts:3824`); pre-existing `node:sqlite` test fails on Node v20 (environment) |
| Runtime events | 2 provider-limit deaths (T-1 Reviewer, T-2 Implementer), both recovered at rung 3 (resume) |

**Owed before / at the merge (not tasks of this spec)**
- P-16 / design 13: re-read the `origin/dev` journal, re-chain `prevId` and bump 0027's `when` at the merges; 0026 (reopen) goes after 0027. Tell the coordinator when the branch is pushed.
- P-12: qatest walk on timeline 58's KPs after the dev deploy — real Reporting sends `knowledge_product.type` / `is_melia`; the backfill fills old KPs; spot-check a scoped assessor's `kpTypes`; case-exact label grouping on real MySQL.
- Front: hand `front-contract.md` to Yeck.

## Merge of `origin/staging` (7b944a3a) before dev — 2026-12-15
- Why: design 13 — QA-11 (migration `0024_result_origin`, worklist origin filter) and QA-03 (round-2 Lead counters) reached staging; 0027 must chain on top of 0024 before the merge to dev.
- Conflicts: 15 files / 32 hunks, all additive on both sides; resolved keeping both (filters `kpTypeKeys` / `meliaOnly` + `origins` in one `and(...)`; row `kp` + `isReplicated`; DTO `kpType` / `melia` + `origin`; both sides' specs and e2e blocks). Fallout fix: `worklist.store-origin.spec.ts` criteria gained `kpTypeKeys` / `meliaOnly`.
- Migration: 0027 regenerated with `pnpm db:generate` on top of 0024 — exactly the same three ADD statements (byte-identical); journal idx 27 `0027_worklist_kp`, `when` 1797346790678 → **1797360541627**; snapshot `prevId` = 0024 snapshot id (f4fe4bf9-…); second `db:generate` → "No schema changes". The old `when` was never applied on TEST: the branch was never pushed and `origin/dev`'s journal has no 0027.
- Evidence re-run (Leader inline): build clean; lint baseline only (`schema.spec.ts:3861`); `vitest run src` 5569 passed / 7 failed — 1 pre-existing `node:sqlite` (Node v20) + 6 environment failures on Windows in `ai-contract.spec.ts` (CRLF hash) and `no-qa-tokens.spec.ts` (backslash paths), files unchanged by this merge and this spec; full e2e 57 files / 1712 passed, 0 `[KpBackfill]` lines → **VERIFIED**.
- Reviewer verdict: **PASS** — both sides intact in all 16 files; AND composition; in-memory parity; migration chain and monotonic `when`.
- runtime events: provider-limit death (Implementer) ×1 → rung 3; provider-limit death (Reviewer) ×1 → rung 3.
- ADVISORY: no single test combines `kpType` / `melia` with `origin`; schema.spec expected-shape key order differs from the column order (cosmetic).
- Next: dev is locked by the coordinator (`onecgiar-qa-a1`) until SP view's `0028_sp_lead_center` lands; then re-read `origin/dev`'s journal and bump 0027's `when` above its max before the merge to dev.

## Merge to dev — 2026-12-15 (`origin/dev` 6db08974)
- Done in a temporary worktree from `origin/dev` bfd02f31 (dev lock lifted by the coordinator `onecgiar-qa-a1` after `0028_sp_lead_center`); dev moved twice during the merge (move-ahead-early-step-two 7a62800b, QA-21 7df80dd8), both merged in; final push `7df80dd8..6db08974`.
- Journal on dev: every applied entry kept byte-identical (… 0025 1797332916103, 0028 1797350142272), then `0027_worklist_kp` 1797360541627 last → TEST runs only 0027 (three nullable ADDs).
- Conflicts (8 files) resolved keeping both sides: lead center backfill + KP backfill (module, e2e helper emptying title + lead center + KP stores, `server/test/AGENTS.md`), 0025/0028 columns then 0027's, INSERT column-order regexes, dev's `clarificationWindowEarly` moved into `scopeFor` (the options' `kpTypes` scope now matches the page). Glue: `worklist.store-moved-step-two.spec.ts` filters, `regression-without-step-two-move.e2e-spec.ts` row keys + `kp`, `in-memory-loads.ts` step-two + KP fields. Snapshot chain rebuilt for drizzle-kit (0025 → 0027 → 0028; dev's 0028 snapshot gained the KP columns; metadata only), `db:generate` → no changes; seven schema.spec tests (0003–0009) compare sorted tags.
- Evidence (Leader inline, on the final tree): build ok; lint baseline only; `vitest run src` 6192 passed / 8 failed, all environment on Windows/Node 20 (`ai-contract` CRLF, `no-qa-tokens` ×5 backslash paths, schema.spec `node:sqlite` and dev's 0025 rollback test on a CRLF file); e2e 65 files / 1879 passed, 0 backfill ERROR lines → VERIFIED. Reviewer: **PASS**.
- runtime events: none in this merge.
- **Staging-order risk (Reviewer advisory, carry to the staging merge):** 0027's `when` is above 0025 and 0028. If 0027 reaches PROD before them, PROD skips them. At the staging merge, re-chain 0027 after staging's last migration with `when` = now, keeping staging's journal; 0028 / 0026 must take later `when`s if they land after.
- Next: qatest walk after the deploy (P-12 and the KPM-R-3..6 checks), then the staging merge with Yeck's OK.

## qatest walk — 2026-12-16 (after the dev deploy; 0027 applied on TEST)
- Context: qatest returned 503 from ~21:40Z; root cause a circular import in QA-21 (fixed in 3594263a, dev 8fcb96ec), not this spec (coordinator `onecgiar-qa-a1`). Walk run after health 200.
- How: Claude in Chrome on Santi's admin session, API read with the page's own token (never shown), timeline 57 (and options of 55, 56, 58, 59).
- **P-12 verified:** real Reporting values arrive — timeline 57's six KPs (8793 SP01, 9792 SP02, 10164/10166/10167/10168 SP09) read `kp: { type: "Journal Article", typeKey: "journal_article", isMelia: false, group: "review" }`. They were loaded before 0027, so the **backfill filled them on TEST** (KPM-R-2).
- KPM-R-3: `kp` present on all 100 rows of the first page; 0 non-KP rows with a non-null `kp`.
- KPM-R-4: `kpType=journal_article` → 6 rows, all `journal_article`; `kpType=working_paper` → 200 with 0 rows; `kpType=journal_article&programId=449` (SP09) → 4 rows, all SP09 (AND). `kpType=` and a 65-char key → 400 `VALIDATION_FAILED` on `kpType`.
- KPM-R-5: `melia=true` → 200, 0 rows (no MELIA KP on TEST timelines 55–59 today; the positive case rests on the unit and e2e tests); `melia=false` / `melia=1` → 400 on `melia`; counters with `melia=true` equal the unfiltered counters.
- KPM-R-6: options → `kpTypes: [{ key: "journal_article", label: "Journal Article" }]` next to `programs`, `resultTypes`, `statuses` (and dev's `assessors`); timeline 58 also offers "Journal Article", timelines without KPs offer `[]`.
- Not checked here: the front display (Yeck's part, `front-contract.md`); a scoped assessor's `kpTypes` (admin session only).
- Result: **PASS** on the API. Next: staging merge (Santi confirmed, Yeck's OK relayed by the coordinator).

## Merge to staging — 2026-12-16 (`origin/staging` 4f11a56b)
- Approval: Santi confirmed in this session (Yeck's OK relayed by the coordinator `onecgiar-qa-a1`).
- Built in a temporary worktree in three steps because staging moved during the merge: staging e7a3d001 + KP (0092642e: step-two conflicts, 0027 regenerated by `db:generate` on top of staging's 0025 → `when` **1797387167073**, prevId = 0025 snapshot), + F-095 assessor filter 99a2e32c (60436685: `scopeFor` the only scope helper, options build `kpTypes` and `assessors` from one scope → options 4 statements, `server/src/assessment/AGENTS.md` updated), + F-096 timeline steps ea6c1e1e (4f11a56b, auto-merged). Pushed `ea6c1e1e..4f11a56b`.
- Journal on staging: every staging entry byte-identical, `0027_worklist_kp` last; `when` strictly increasing.
- Evidence (Leader inline on 4f11a56b): build clean; lint baseline only; `import('./dist/app.module.js')` → import ok; `vitest run src` 5905 passed / 8 failed (environment only); e2e 62 files / 1848 passed, 0 `KpBackfill` lines → VERIFIED. Reviewer: **PASS**.
- **Carry forward:** 0027 has two `when`s — dev/TEST 1797360541627, staging/PROD 1797387167073. Any migration reaching staging after this (SP view 0028, reopen 0026/0022) must take a `when` above 1797387167073 or PROD skips it; if staging is merged into dev, keep dev's TEST-applied 0027 row. Coordinator told.
- ADVISORY: JSDoc on `WorklistService.options` still names the removed load check (should name the `kpTypes` read).
- Next: staging → main (PROD) PR is opened by Santi or Cris and merged by Cris; hand `front-contract.md` to Yeck.
