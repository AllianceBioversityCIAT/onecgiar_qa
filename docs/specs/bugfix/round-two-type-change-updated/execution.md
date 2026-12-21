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
