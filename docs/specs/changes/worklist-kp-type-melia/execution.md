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
