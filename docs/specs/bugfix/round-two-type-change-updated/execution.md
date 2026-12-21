# Execution — Round-2 fields of a result that changed type

## Document Control

| Field | Value |
|-|-|
| Spec Path | `bugfix/round-two-type-change-updated` |
| Branch | `fix/round-two-type-change-updated` (from `origin/staging` `bfd7db15`) |
| Approval Mode | gated |
| Leader | Claude Code, opus (T1) |
| Implementer / Reviewer | `akili-implementer` wrapper (T2) / `akili-reviewer` wrapper (T3) |
| Started | 2026-12-21 |
| Persona check | `akili doctor --agents` (v2.47.0): no blocking drift; `leader.primary-instructions` and `implementer.reporting` CUSTOM-EDITED (maintainer's call) |

## Task Execution History

### T-4: The card never says "Not changed" when the value changed — PASS

- Date: 2026-12-21
- Run in parallel with T-1 (client vs server boundary, no shared file).
- Attempts: 1
- Effort: medium. Skills: angular-developer, tdd (as listed in the task).
- Attempt 1
  - Files changed: `client/src/app/pages/workspace/review/review.mapper.ts`, `review.accepted-unchanged.spec.ts`, `review-view.accepted-unchanged.spec.ts`, `review-view.spec.ts`, `review.mapper.spec.ts` (all under `client/src/app/pages/workspace/review/`).
  - Pre-change consumer grep (`grep -rn "Not changed since round 1\|acceptedUnchanged\|unchanged:" client/src --include=*.spec.ts`): results-list counters only in `lead-decision-card.spec.ts`, `lead-decision-cell.spec.ts`, `results-view.spec.ts`, `results.mapper.spec.ts` (unaffected); note pins in `review-view.spec.ts:1832,1835,1841`, `review.accepted-unchanged.spec.ts` (several lines), `review.mapper.spec.ts:1367,1560`. The pins of the old rule now give the accepted comment a `valueCopy` equal to the field's value, so `updated` stays the only variable (KZ-ingestion--timeline-sync-2).
  - Red run (new tests first, on the unchanged mapper; 16 tests, 1 failed):
    ```
    × value then Outcome (3), value now Output (4), updated false: no note and no alert
    AssertionError: expected true to be false // Object.is equality
    review.accepted-unchanged.spec.ts:104:41
      expect(f.leadThread[0].unchanged).toBe(false);
    ```
  - Falsifier 1 (value condition removed): `× value then Outcome (3), value now Output (4) …` — 1 failed | 15 passed.
  - Falsifier 2 (`JSON.stringify` equality): `× equal objects whose keys come in a different order: still says it`, `× undefined now against null then: still says it` — 2 failed | 14 passed.
  - Implementer verification: `cd client && npx ng build && npx ng test --watch=false` → build exit 0; 186 files, 3420 passed, 1 skipped.
  - Evidence re-run (Leader inline, non-author): same command under Node v26.13.1 → `ng build exit 0`; `Test Files 186 passed (186)`, `Tests 3420 passed | 1 skipped (3421)` → **VERIFIED**.
  - Reviewer: **PASS** (lens checklist, medium). The guard needs `updated === false` and raw value then = value now (key-sorted, `undefined` ≡ `null`); a cut copy keeps today's rule. All five task cases are present, and neither disqualifier applies. `t.valueCopy` is required by type and by the DB (`assessment.models.ts:335`, `assessment-comments.ts:70` `notNull`), so it cannot throw. `acceptedUnchangedOf` (`:733`), `threadOpen` (`:1047`, `:1249`) and the template (`review-lead-thread.html:58`) all follow `t.unchanged`.
  - runtime events: none
- ADVISORY (not gating):
  - READABILITY: the local `sameValue` shares its name with `sp-format.ts`'s `JSON.stringify` export; a different name (`sameRawValue`) would avoid a wrong import later.
  - RELIABILITY: `canonical` keeps a nested `undefined` as `key: null`, so `{a: undefined}` ≠ `{}`; values parsed from JSON never hold `undefined`, so this is not a defect today.
- Not Done / Assumptions (Implementer, verbatim summary): the new tests assert at the mapper (`leadThread[0].unchanged`, `acceptedUnchanged`), not on rendered text for the 3→4 case, because the template prints the mapper's `unchanged`; `review-view.spec.ts:1832` still pins the rendered note on equal values. Raw numeric values 3/4 are used in a text-type fixture (the rule compares raw values). `review.accepted-unchanged.spec.ts` line endings were normalized to CRLF. No owed item, no blocker → not a continuation.
- spawns: implementer 26 calls, 118197 tokens, ended complete; reviewer 9 calls, 50483 tokens, ended complete
- Requirements covered: FR-4 (Scenario: Server still says not updated; BUT equal value; AND IT MUST for a cut copy)
- Decisions: none beyond the design. No skill deviation.
- Issues: the default shell Node is v20, which `ng` refuses; run the client with `PATH="/c/Program Files/nodejs:$PATH"` (Node v26).
- Running totals vs budget (5 tasks · ~180/~320 LOC · 6 rounds): 1/5 tasks, LOC 19 prod / 52 test (`git diff --stat`), 1/6 review rounds — within budget.
- Final verification: VERIFIED + Reviewer PASS.

### T-1: Store the changed fields on a type change — PASS

- Date: 2026-12-21
- Run in parallel with T-4.
- Attempts: 1
- Effort: medium. Skills: nestjs-testing, tdd. Deviation: dropped `nestjs` (no new Nest wiring) and `systematic-debugging` (root cause already confirmed by P-1/P-5).
- Attempt 1
  - Files changed: `server/src/ingestion/load-rules.ts` (new exports `MAX_CHANGED_FIELDS`, `typeChangeDiff`, `typeChangeFields`), `load-runner.ts` (`compareWithPrevious` type-change branch, JSDoc), `load-rules.spec.ts`, `load-runner.spec.ts`, `server/src/ingestion/AGENTS.md` (the `load-rules.ts` row and the "Return and re-entry" changed-fields statement). Prettier wrote the four `.ts` files with LF; git normalizes on commit.
  - Consumers rewritten: the "KP returned as an output" spec now expects `['result_type_key','title']` with 1 `get`; the "output returned as a KP" spec now expects the marker plus the sorted `KP_AUTO` keys with 1 `get` (formerly `load-runner.spec.ts:1382`, `:1411`).
  - Red run (new tests against the pre-fix behaviour, marker only): 10 failed, 242 passed. The key line:
    ```
    AssertionError: expected [ 'result_type_key' ] to deeply equal [ 'result_type_key', …(2) ]
    ```
    on the 10336 test (expected `general.result_level`, `general.result_type`). `typeChangeFields` unit tests: same shape (`… to deeply equal [ 'result_type_key', 'b' ]`; `expected [ 'result_type_key' ] to have a length of 96 but got 1`). Missing-snapshot and overflow tests: `expected undefined to be defined` on the log line. Throw test: `expected 'completed' to be 'failed'` (a guard for N-3; the old code never read the snapshot).
  - Falsifier 1 (branch back to `membership.changedFields = ['result_type_key']`): 3 failed | 70 passed — 10336 test (`-"general.result_level"`, `-"general.result_type"` missing) and both rewritten KP specs.
  - Falsifier 2 (current-keys filter dropped): absent-key test `expected [ 'result_type_key', …(2) ] to deeply equal [ 'result_type_key', 'title' ]`; 10336 test red because `policy_change.policy_type` leaked into the list.
  - Implementer verification: `pnpm lint` (one pre-existing warning `schema.spec.ts:4052`), `pnpm build` exit 0, `vitest run src/ingestion` 25 files / 881 passed. Under Node 20, the full suite had 7 failures outside ingestion and `tsc --noEmit` had 55 errors; the implementer did not confirm a baseline.
  - Evidence re-run (Leader inline, non-author, Node v26.13.1): `pnpm lint` exit 0 (same single warning); `pnpm build` exit 0; `pnpm test --reporter=dot` → `Test Files 2 failed | 211 passed | 3 skipped`, `Tests 6 failed | 6867 passed`; `tsc --noEmit` 55 errors, the 3 in ingestion at `load-runner.early.spec.ts:183`, `load-runner.spec.ts:137`, `:169` (lines the diff does not touch; hunks start at 1357).
  - Baseline (temporary worktree at `dd43a2e3` without the T-1 changes, same node_modules, Node 26): the **same 6** failures — `src/ai-suggestions/ai-contract.spec.ts` (manifest sha) and `src/auth/no-qa-tokens.spec.ts` (5 source-tree scan tests), Windows checkout — and the **same 55** tsc errors. The implementer's 7th failure (`schema.spec.ts`, `node:sqlite`) is a Node 20 artifact and passes on Node 26. T-1 adds no failure and no type error → **VERIFIED**. Worktree removed.
  - Reviewer: **PASS** (lens checklist, medium). FR-1 both scenarios, NFR-2, NFR-3, DD-2/4/6, N-3 met. The cap keeps the marker plus 95 keys (96 entries) and collapses at 97, which matches the CHECK `JSON_LENGTH ≤ 96` (P-10); both sides are tested. A thrown get ends `STORE_UNAVAILABLE` through `store()` retries, the same as the same-type thrown path today (`load-runner.spec.ts:636-647`), so the lot still fails (N-3). The same-type branch is unchanged. No old rule wording survives in `server/src/ingestion`. Logs carry `resultCode` only, and the tests assert values are absent.
  - runtime events: none
- ADVISORY (not gating):
  - READABILITY: `typeChangeDiff` runs twice when detecting overflow (inside `typeChangeFields` and in the caller); a `{ fields, overflow }` return or a single length check would avoid it.
  - READABILITY: in `server/src/ingestion/AGENTS.md`, "it is stored, never returned by a route and never logged" now follows the log-lines sentence, so "it" is ambiguous.
  - RISK: a malformed (non-object) earlier snapshot logs under `type_change_previous_snapshot_missing`; a separate reason (ids only) would help PROD triage.
- Not Done / Assumptions (Implementer, verbatim summary): overflow = marker + keys > 96 entries (95 kept, 96 collapse). The caller detects overflow as `typeChangeFields(...).length === 1 && typeChangeDiff(...).length > 0`, so T-3 should use `typeChangeFields` only. The throw test expects `STORE_UNAVAILABLE`, not `INTERNAL`, because a plain `Error` from `get` is retried by `store()`. A KP→output type change with an empty diff and a present snapshot returns the marker alone without a log. The `.snap` file in `server/src/assessment/__snapshots__/` was touched by the full vitest run (line endings only) and is not part of the change; the Leader restored it. No owed item, no blocker → not a continuation.
- Forward pointer → T-3: build the backfill on `typeChangeFields` only; `typeChangeDiff` exists for the loader's overflow log.
- spawns: implementer 43 calls, 135148 tokens, ended complete; reviewer 10 calls, 46715 tokens, ended complete
- Requirements covered: FR-1 (The 10336 case + BUT absent keys + AND 96 cap + AND NOT fail load; Same type unchanged), NFR-2, NFR-3
- Decisions: `typeChangeDiff` and `MAX_CHANGED_FIELDS` exported beside `typeChangeFields` (a split of the design's rule, not a new surface; Reviewer agreed). Thrown get keeps `STORE_UNAVAILABLE` (today's outcome, N-3).
- Issues: the default shell Node is v20; run the server with `PATH="/c/Program Files/nodejs:$PATH"` (Node 26). Six server tests fail on this Windows checkout regardless of the change.
- Running totals vs budget (5 tasks · ~180/~320 LOC · 6 rounds): 2/5 tasks, LOC prod ~19+77 = ~96 / test ~52+190 = ~242, 2/6 review rounds — within budget.
- Final verification: VERIFIED + Reviewer PASS.

### T-2: Pin every round-2 reader on a type-changed membership — PASS

- Date: 2026-12-21
- Run in parallel with T-3 (T-2 adds one new spec file; T-3 owns `type-change-backfill.*`, `assessment.module.ts`, `assessment.module.spec.ts`, `server/test/support/without-title-backfill.ts`, `server/src/assessment/AGENTS.md`; no shared file).
- Attempts: 1
- Effort: medium. Skills: nestjs-testing, tdd (as listed).
- Attempt 1
  - Files changed: new `server/src/assessment/type-change-readers.spec.ts` (6 tests). No production change.
  - Fixture: the real `policy_change` catalog with `general.result_level` and `general.title` as assessed core fields; `CHANGED = ['result_type_key', LEVEL]` with `LEVEL = 'general.result_level'` used everywhere (no key mismatch); earlier snapshot `{general.result_level: 3}` labelled Outcome, read through the real `previousValuesOf`; round-1 green marks seeded for both fields.
  - Cases: (1) `updated: true` and `previous` `{value: 3, labels: {result_levels: {'3': 'Outcome'}}}` (`annotateForRound`); (2) listed round-1 green reads `carried: false, effectiveValidated: false`; (3) unlisted round-1 green reads `carried: true`; `effectiveOf` (private, called on the prototype with a stub store) returns false for the listed key and true for the unlisted one; (4) `leadAcceptedChangedSql` / `leadAcceptedUnchangedPendingSql` rendered with `toSQL()` contain `COALESCE(JSON_CONTAINS(changed_fields, JSON_QUOTE(field_key)), 0) = 1` / `= 0`.
  - Red run = falsifier (fixture `CHANGED = ['result_type_key']`, the pre-fix value):
    ```
    × Updated and Before/Now: general.result_level reads updated and carries previous 3 (Outcome)
    × No carried green on a changed field: green and uncommented in round 1, and listed, is not carried
    × a listed round-1 green is not carried; an unlisted one is
    AssertionError: expected false to be true // Object.is equality
    AssertionError: expected { key: 'general.result_level', …(16) } to match object { effectiveValidated: false, …(1) }
    AssertionError: expected true to be false // Object.is equality
    Tests  3 failed | 3 passed (6)
    ```
    The "not listed still carried" test and the two SQL text tests stay green on both lists by construction (an unlisted field is carried either way; the SQL text does not depend on the fixture). "Fail with the marker alone" in Done-when therefore holds for the three reader tests the Falsifier names; the wording gap is recorded here so T-5 does not read it as a coverage gap.
  - Implementer verification (Node 26): `pnpm lint` exit 0 (one existing warning), `pnpm build` OK, `pnpm test` 6 failed | 6873 passed (the known `ai-contract` + `no-qa-tokens` baseline; T-3's in-progress spec also failed at suite level at that moment), `tsc --noEmit` 55 errors = baseline, none in the new file.
  - Evidence re-run (Leader inline, non-author, Node v26.13.1): `npx vitest run src/assessment/type-change-readers.spec.ts` → `Tests 6 passed (6)`; falsifier re-executed by the Leader (line 47 → `['result_type_key']`) → `Tests 3 failed | 3 passed (6)` with the three assertion lines above; file restored. The full-suite re-run is taken jointly after T-3 lands (recorded in the T-3 entry) → **VERIFIED** for the task's own tests.
  - N-6 answer: **no**, a round-1 row with a previous cannot reach the "changed" SQL. `changed()` (`lead-pending.sql.ts:92-93`) is used only inside `countThread` paths (`:132` via `acceptedUnchangedInScope`, consumed at `:152`, `:184`; and `:166`); `countThread` (`:135-138`) wraps every count in `CASE WHEN entry_round = 2 [AND gate] … ELSE 0 END`, so a round-1 membership counts 0 whatever its `changed_fields`. Pinned on the rendered SQL by regex (text, not row behaviour).
  - Reviewer: **PASS** (checklist). Both disqualifiers clear; case 1 built through the real `previousValuesOf`; no production file in the status; N-6 citation verified; calling private `effectiveOf` with `this = null` accepted (its body, `assessment.service.ts:896-919`, never reads `this`; a future `this` read fails loudly).
  - runtime events: none
- ADVISORY (not gating):
  - RELIABILITY: the N-6 regex (`type-change-readers.spec.ts:191`) needs `AND` after `entry_round = 2`, so it covers only the two gated fragments; `leadDecidedSql` (`lead-pending.sql.ts:179-189`) reaches `changed(false)` with no gate (`= 2 THEN`). A regex accepting `AND|THEN` would pin every path.
  - RISK: the SQL tests check rendered text, not MySQL behaviour (no local DB); the real check is the T-5 qatest walk.
- Not Done / Assumptions (Implementer, verbatim summary): `effectiveOf` is private; the test casts the prototype method and calls it with `this = null`. The `no-qa-tokens` output was cut at the first failure, so all five there were not individually confirmed. No owed item, no blocker → not a continuation.
- spawns: implementer 14 calls, 102298 tokens, ended complete; reviewer ended complete
- Requirements covered: FR-2 (Updated and Before/Now; No carried green on a changed field + its BUT), NFR-1 (readers untouched)
- Decisions: tests placed in a new spec file to keep T-2 and T-3 file-disjoint.
- Running totals vs budget (5 tasks · ~180/~320 LOC · 6 rounds): 3/5 tasks, LOC prod ~96 / test ~242+195 = ~437 (test estimate exceeded; prod within), 3/6 review rounds — within the task and round budget; test LOC over the estimate (tests only, not a tripwire item).
- Final verification: VERIFIED + Reviewer PASS.

### T-3: Repair legacy rows on start — PASS

- Date: 2026-12-21
- Run in parallel with T-2 (file-disjoint).
- Attempts: 1
- Effort: medium. Skills: nestjs, nestjs-data, nestjs-testing, tdd (as listed).
- Attempt 1
  - Files changed: new `server/src/assessment/type-change-backfill.ts` (store port, `DrizzleTypeChangeBackfillStore` with `buildPage`/`buildWrite`, `TypeChangeBackfill` service) and `type-change-backfill.spec.ts` (12 tests); `assessment.module.ts` (store + service providers, add-only); `assessment.module.spec.ts` (2 assertions pinning the providers); `server/src/assessment/AGENTS.md` (one row); `server/test/support/without-title-backfill.ts` (add-only empty store + override, outside the listed scope — a consumer update so e2e apps do not start the backfill without a DB, as the other three backfills are already stubbed; Reviewer agreed).
  - Mechanics: the page self-joins `timeline_results` as `previous` on `previous_membership_id` (INNER; the FK at `schema/timeline-results.ts:169` and the never-deleted rule at `:114` make it equal to a LEFT join), filters `entry_round = 2`, `previous_membership_id IS NOT NULL`, `JSON_LENGTH(changed_fields) = 1`, `JSON_CONTAINS(changed_fields, '"result_type_key"')`, `id > ?`, order by id, limit 50. The write is `UPDATE … SET changed_fields = ? WHERE id = ? AND <same marker-only predicate>`. Snapshots read with `snapshotKeyOf` + `SnapshotStore.get`. Recompute uses `typeChangeFields` only. Logs: `type_change_backfill_failed {event, id}`; `type_change_backfill_done {event, scanned, repaired, still_marker, failed}`; a page-read error logs `{event, outcome:'failed', error:<class name>}` and never rejects.
  - Red run (tests before code, greenfield):
    ```
    FAIL  src/assessment/type-change-backfill.spec.ts
    Error: Cannot find module './type-change-backfill.js' imported from D:/PRMS/onecgiar_qa/server/src/assessment/type-change-backfill.spec.ts
    Test Files  1 failed (1)  Tests  no tests
    ```
  - Falsifier 1 (marker-only predicate dropped from the UPDATE): `FAIL … writes only while the row is still marker-only`, `FAIL … counts nothing as repaired when a load rewrote the row before the write` — `AssertionError: expected 1 to be +0` — 2 failed | 10 passed.
  - Falsifier 2 (null-snapshot guard disabled): both N-4 null tests and the end-log test fail — `TypeError: Cannot read properties of null (reading 'values')` — 3 failed | 9 passed. (A first draft whose guard was not falsifiable, because the compute threw inside the `try`, was restructured so only the reads sit in the `try`.)
  - Implementer verification (Node 26): lint exit 0 (1 existing warning), build OK, `pnpm test` 6 failed | 6885 passed (baseline), tsc 55 = baseline, `IMPORT OK`.
  - Evidence re-run (Leader inline, non-author, Node v26.13.1). A first re-run was invalid: another session had switched the shared working tree to `feat/lead-unsent-escalation-warning` after the T-2 commit, and the run showed 57 tsc errors (`typeChangeFields` missing — T-1 is not on that branch). After the tree was back on `fix/round-two-type-change-updated` with the T-3 files intact (the other branch took none of them): `pnpm lint` exit 0 (same warning); `pnpm build` exit 0; `pnpm test --reporter=dot` → `Test Files 2 failed | 213 passed | 3 skipped`, `Tests 6 failed | 6885 passed | 15 skipped | 1 todo` (the baseline six: `ai-contract` ×1, `no-qa-tokens` ×5); `type-change-backfill.spec.ts` 12 passed; `tsc --noEmit` 55 errors = baseline; boot import prints `IMPORT OK` (followed by the env-validation "Missing required environment variables" error, because this shell has no env) → **VERIFIED**.
  - Reviewer: **PASS** (full). FR-3, design § Backend 3/5, DD-3, N-4, NFR-2, NFR-3 met; no disqualifier (SQL tests read the real `buildPage`/`buildWrite` via `toSQL()`; log tests compare the exact key set). INNER join accepted (FK + never-deleted rows). `without-title-backfill.ts` accepted as a justified consumer update.
  - runtime events: none
- ADVISORY (not gating):
  - RELIABILITY: `type-change-backfill.ts:192` guards only a null snapshot; the loader also treats a non-object `values` as missing (`load-runner.ts:711-716`). `typeChangeFields` runs outside the `try`, so such a snapshot would abort the run (logged `done/failed`, nothing written, later rows skipped until the next start).
  - RESILIENCE: a throwing `setIfMarkerOnly` (`:203`) ends the run instead of counting one `failed` row — same as the lead-center pattern.
  - READABILITY (test): the order-by regex (`spec:142`) would also accept `previous`.`id`; `params).toContain(2)` (`spec:135`) is weak.
  - RISK: the still-marker test reaches marker-only via empty snapshots, not via a 96-entry overflow (covered in T-1's `load-rules.spec`).
- Not Done / Assumptions (Implementer, verbatim summary): the result object uses `still_marker` in snake_case so it spreads into the log. A row whose previous membership row is missing is never selected (INNER join) and not counted `failed`. No e2e run. No owed item, no blocker → not a continuation.
- spawns: implementer 30 calls, 111113 tokens, ended complete; reviewer ended complete
- Requirements covered: FR-3 (Repair; BUT load rewrote; AND failed read), NFR-1, NFR-2, NFR-3
- Decisions: `without-title-backfill.ts` added to scope as a consumer update.
- Issues: the shared working tree was switched by another session mid-run; the evidence was retaken on the right branch.
- Running totals vs budget (5 tasks · ~180/~320 LOC · 6 rounds): 4/5 tasks, LOC prod ~96+~230 = ~326 / test ~437+~340 = ~777, 4/6 review rounds. Production and test LOC both exceed the estimate (the estimate under-sized the copied backfill pattern); task and round counts within budget. Recorded, not a stop: every task stayed in its listed scope.
- Final verification: VERIFIED + Reviewer PASS.

### T-3 follow-up: a malformed snapshot counts the row failed — PASS

- Date: 2026-12-21
- Trigger: Santi asked to fix the T-3 Reviewer's RELIABILITY advisory before the branch goes to `dev`.
- Attempts: 1
- Files changed: `server/src/assessment/type-change-backfill.ts` (module-level `isPlainObject`, the loader's check at `load-runner.ts:711-716`; the N-4 guard now also rejects a previous or current snapshot whose `values` is not a plain object), `type-change-backfill.spec.ts` (fake `malformedFor` + 6 cases: array, string, null values on previous and on current; two rows each, row 1 stays marker-only, row 2 is repaired, warn `{event, id:1}`, done log `scanned 2, repaired 1, still_marker 0, failed 1`).
- Red run on the T-3 code: 6 failed | 12 passed. A string or null `values` threw `TypeError` and aborted the run (the next row was never repaired); an array `values` was written into the row as `['result_type_key', '0']`.
- Falsifier (both `isPlainObject` checks → `false`): 6 failed | 12 passed.
- Implementer verification (Node 26): lint 0 errors, build OK, spec 18/18, `pnpm test` 6 failed (baseline) | 6891 passed, tsc 55 = baseline.
- Evidence re-run (Leader inline, non-author, Node v26.13.1): spec `Tests 18 passed (18)`; falsifier re-executed → `Tests 6 failed | 12 passed (18)`, file restored; lint 0 errors; build exit 0; tsc 55 = baseline → **VERIFIED**.
- Reviewer: **PASS** (checklist). Guard sits before `typeChangeFields` (`:199-211`); logs carry `event` and `id` only; `scanned` counted before the guard, `afterId` advanced so paging continues; the tests assert the next row's real write, not a log line. The Reviewer had no shell and audited the working-tree files.
- ADVISORY (not gating): READABILITY — the doc comment on `TypeChangeBackfillResult.failed` (`:59`) still says "a read threw or a snapshot was missing"; it now also covers a malformed one.
- runtime events: none
- spawns: implementer 16 calls, 83599 tokens, ended complete; reviewer ended complete
- Running totals: 4/5 tasks, 5/6 review rounds.
- Final verification: VERIFIED + Reviewer PASS.

### T-5: HITL — walk 10336 on qatest — IN PROGRESS (checks 1, 2, 4 pass; check 3 owed)

- Date: 2026-12-21
- Deploy: the branch went to `dev` through the `-dev` copy (`dev` and `staging` diverged, 474 vs 254 commits): `fix/round-two-type-change-updated-dev` from `origin/dev`, the five commits cherry-picked, one conflict in `server/test/support/without-title-backfill.ts` (the KP override already on `dev`; both overrides kept, fixed in a follow-up commit `276dcb00` before any push). On the copy: server build 0, `pnpm test` 6 failed (baseline) | 6898 passed, tsc 55, `IMPORT OK`; client `ng build` 0, 3429 passed. Merged `--no-ff` into `dev` (`aa1ca0c2`); pipeline `qa-dev-cicd` run 50895334219 green; Jenkins redeployed.
- Walk (Leader in Chrome, Santi's qatest session, read-only view of a TPB-finished assessment):
  1. Bundle: before the redeploy qatest served `main-U6QJSJI2.js` (Last-Modified 18:07 UTC, the previous deploy) and 10336 still showed Result level without "Updated". After the redeploy it served `main-AGOY5FLK.js` (seen 20:55:40 UTC) → **pass**.
  2. `/results/10336?timeline=63&round=2`: Result level shows **Updated**, Before **Outcome** / Now **Output**; the escalated thread (assessor "This should be an output.", value when commented Outcome, program Accepted, escalated to TPB) carries no "Not changed since round 1" (0 matches on the page); Result type shows **Updated**, Before **Policy change** / Now **Other output** → **pass**. Screenshot: `screenshot-1797886568078-1.png` (Leader's local Chrome capture).
  3. Server log `type_change_backfill_done` counts (`repaired`, `still_marker`, `failed`; P-3 expects `still_marker` = 0) → **owed** (Santi or Cris on the TEST server).
  4. Evidence section: Approved, no Updated mark (carried green kept) → **pass**.
- Disqualifier check: the new bundle was confirmed (check 1); 10336 was not re-synced by hand — the "Updated" mark appeared only after the redeploy, so the start-up backfill (not a load) repaired it.
- Check 3 deferred (Santi, 21-dic): only Cris reads the TEST server log and she is on vacation until January. Santi chose to take the branch to `staging` now and ask Cris for the `type_change_backfill_done` counts in January. Basis: the walk shows the backfill ran and repaired 10336 (at least one row repaired); a `failed` or `still_marker` row is left unchanged and retried on the next start, so the open count cannot damage data. Owed: the log line from TEST (January, Cris).
- T-5 closed with check 3 owed → `[x]` per Santi's decision; the owed item is carried in this entry.
