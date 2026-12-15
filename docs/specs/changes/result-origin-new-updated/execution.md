# Show whether each result is new or an update — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/result-origin-new-updated` |
| Branch | `feat/result-origin-new-updated` (worktree `D:\PRMS\onecgiar_qa-origin`), base `origin/staging` `35ac639d` |
| Approval Mode | gated — Santi asked in-session to run `/akili-execute` through to the push (2026-12-14) and answered "1" (continue) at the start |
| Leader | Claude Opus 5.5 (T1) · Implementer `akili-implementer` · Reviewer `akili-reviewer` |
| Budget (design.md § 10) | 4 tasks · ~120 prod LOC + ~300 test LOC · 4–5 review rounds; tripwire > 6 tasks, ~600 LOC, 7 rounds |

## Task Execution History

### T-1: Read `is_replicated` from the feed list item — PASS (2026-12-14)

- **Attempts:** 1
- **Attempt 1:** files changed: `server/src/ingestion/results-feed.port.ts`, `server/src/ingestion/reporting-results-feed.client.ts`, `server/src/ingestion/reporting-results-feed.client.spec.ts`
  - Red (before code): `AssertionError: expected [ undefined, undefined, …(4) ] to deeply equal [ true, false, null, null, null, null ]`
  - Falsifier: `Boolean(v)` → `expected [ true, false, false, false, …(2) ] …` red; `v ?? null` → `expected [ true, false, null, null, 'true', 1 ] …` red; both reverted
  - Implementer verification: spec 71/71; `npx vitest run src/ingestion` 742 passed / 6 skipped; `npm run build` green
  - Evidence re-run (Leader inline): `npx vitest run src/ingestion/reporting-results-feed.client.spec.ts` → 71 passed; `npm run build` → green — **VERIFIED**
  - Reviewer: **PASS** — `boolOrNull` keeps only JSON booleans; six-item test goes through the real parse and pins the other fields; "absent" case is real (fixture has no `is_replicated`)
  - runtime events: none
- **Review intensity:** not skipped — override (b) exported symbol `FeedListItem`
- spawns: implementer not reported by host (23 tool calls, ~100k tokens, ended complete); reviewer not reported by host (ended complete)
- **Requirements covered:** ROU-R-1 (both scenarios, BUT and AND IT MUST clauses), ROU-NFR-1 (parse side)
- **Decisions made:** the existing contract-example `toEqual` test (`reporting-results-feed.client.spec.ts:97`) gained `isReplicated: null` — key-only addition forced by ROU-R-1 (absent → `null`); Reviewer judged it compliant with ROU-NFR-2. Execute-time spec edit: `tasks.md` T-1 *Done when* amended from "no existing ingestion test edited" to "no existing ingestion assertion changed beyond key-only additions the spec forces" (meaning of no requirement changed).
- **Issues encountered:** `server/node_modules` was missing in the worktree; the Implementer ran `pnpm install --frozen-lockfile` (no tracked file changed). Lint and e2e not run here (T-4 runs full suites).
- **Running totals vs budget:** tasks 1/4 · LOC ~10 prod + ~45 test · review rounds 1 — within budget

### T-2: Store the flag on each membership a load creates (migration 0024) — PASS (2026-12-14)

- **Attempts:** 2
- **Attempt 1:** files changed: `server/src/database/drizzle/schema/timeline-results.ts`, `server/drizzle/0024_result_origin.sql`, `server/drizzle/meta/0024_snapshot.json`, `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0024_result_origin.down.sql`, `server/src/ingestion/{load-runner.ts,loads.store.ts,loads.unit-of-work.ts,loads.unit-of-work.spec.ts}`, `server/test/support/in-memory-loads.ts`, `server/test/ingestion-loads.e2e-spec.ts`, `server/test/ingestion-early-start.e2e-spec.ts`
  - P-4 settle (Leader, before spawn): `git ls-tree --name-only origin/staging server/drizzle/ | grep 0024` → empty at `35ac639d`
  - DD-5 check: drizzle-kit numbered it 0024 directly; SQL exactly ``ALTER TABLE `timeline_results` ADD `is_replicated` boolean;``; journal idx 24, when 1797288017046 > 1797251569792; snapshot `prevId` = 0023 `id` (`1dd7a548-…`)
  - Red: `expected [ [ 1001, undefined ], …(2) ] to deeply equal [ [ 1001, true ], …(2) ]` (round 1); round 2 and early likewise (early's first run was a setup error — fixture fixed, then the behavioural red)
  - Falsifiers: (a) runner line removed → 3 e2e red (`[ [ 1003, null ], [ 1004, null ] ]` vs `true/false`); (b) fake insert line removed → same 3 red (`undefined`); both reverted
  - Implementer verification: e2e 93 passed; `src/ingestion` 742 passed; build green
  - Evidence re-run (Leader inline): same commands VERIFIED, but `npx vitest run src/database` → 4 failed: `schema.spec.ts` migration count (`expected … length of 23 but got 24`), column map (`{…29}` vs `{…28}`), last journal entry (`expected '0024_result_origin' to be '0023_move_ahead_early'`), plus environmental `No such built-in module: node:sqlite` → **MISMATCH → implicit FAIL** (missed consumer suite)
  - runtime events: none
- **Attempt 2** (effort xhigh): files changed: `server/src/database/drizzle/schema/schema.spec.ts` (count 24, `is_replicated: 'boolean'` in the column map, last entry `0024_result_origin` keeping max-`when` and above-0019 checks, new 0024 block reading the real SQL and down script)
  - Falsifier: column removed from the spec map → `{…29}` vs `{…28}` red; reverted
  - Evidence re-run (Leader inline): `src/database` 1 failed (the environmental `node:sqlite` only); full `npx vitest run` 7 failed / 5483 passed — all 7 environmental and outside the diff (`no-qa-tokens.spec.ts` Windows `config\x` paths ×5, `ai-contract.spec.ts` manifest, `node:sqlite`); e2e 93 passed; build green; lint one pre-existing warning — **VERIFIED**
  - Reviewer (full, migration/data lenses): **PASS** — one shared literal for all load kinds, null stays null, no UPDATE path, snapshot/hash untouched, migration additive without default, down script safe; fixture edits key-only or inside new tests
  - runtime events: none
- **Review intensity:** not skipped — overrides (b) stored field, (e) rework, (f) data surface
- spawns: implementer#1 not reported by host (51 tool calls, ~159k tokens, ended fail via re-run MISMATCH); implementer#2 not reported by host (18 calls, ~92k tokens, ended complete); reviewer not reported by host (ended complete)
- **ADVISORY (4R, not gating):** RELIABILITY — `loads.unit-of-work.spec.ts` positional `params.slice(-3)`/`at(-1)` checks rely on drizzle writing `default` for an undefined `isReplicated`; RISK — MySQL `tinyint(1)` false-vs-NULL round-trip only checked on qatest (accepted, NFR gate table); READABILITY — early test's `snapshotHash` override could become a helper
- **Requirements covered:** ROU-R-2 (all scenarios and clauses), ROU-NFR-1, NFR-3, NFR-4; NFR-2 for the ingestion and database suites
- **Decisions made:** key-only forced edits accepted under the T-1 amended reading: `loads.unit-of-work.spec.ts` INSERT column regexes gained `is_replicated`; `schema.spec.ts` count/column/last-entry updated (not weakened). Round-2 e2e makes 1004 re-submitted so two round-2 memberships exist.
- **Issues encountered:** the T-2 *Consumers* field missed `schema.spec.ts` (pins migration count, column set and last journal tag) — cost one attempt. Seven environmental unit failures on this Windows worktree (paths, `node:sqlite`, AI manifest) exist outside the diff.
- **Running totals vs budget:** tasks 2/4 · LOC ~35 prod + ~150 test (+ generated migration) · review rounds 2 (+1 implicit FAIL) — within budget

### T-3: Return `isReplicated` on the worklist row and filter by `origin` (one commit) — PASS (2026-12-14)

- **Attempts:** 2
- **Attempt 1:** files changed: `server/src/assessment/{dto/worklist.query.ts,models/worklist.model.ts,worklist.controller.ts,worklist.service.ts,worklist.store.ts}`, `server/test/support/in-memory-assessment.ts`, new `server/src/assessment/worklist.store-origin.spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/openapi.e2e-spec.ts`, fixture key/`origins: []` additions in `worklist.service.spec.ts`, `worklist.store.spec.ts`, `worklist.store-moved-early.spec.ts`, `comments-export/comments-export.{rows,service}.spec.ts`
  - Red: `expected [ undefined, undefined, …(3) ] to deeply equal [ true, false, null, null, false ]`; `origin=new` → `expected 400 to be 200`; OpenAPI `expected undefined to match object { type: 'boolean', nullable: true }`; SQL spec 10/12 red. (`origin=old`/empty/51 were 400 before too — `UNKNOWN_FIELD`; falsifier 3 shows they bite once the param exists.)
  - Falsifiers (each red, reverted): COALESCE-for-new → SQL spec red (fake cannot mirror SQL); `Number(x)===1` → `expected false to be null`; `@IsIn` removed → `expected 200 to be 400` ×3; key omitted on null → `Object.hasOwn` + exact-key red; length-based both → SQL spec red
  - runtime events: provider-limit death ×1 → rung 1 tree probe (13 files + new spec found) → rung 3 resume-by-message (context survived)
  - Evidence re-run (Leader inline): full `npx vitest run` 5495 passed / 7 failed (the known environmental 7); worklist + openapi e2e 67/67; build exit 0; lint 1 pre-existing warning — **VERIFIED**
  - Reviewer: **FAIL** — (1) "combines with another filter by AND" was vacuous: `programId=2` alone already returned `[105]` (ROU-R-4 "combines … with AND", T-3 Disqualifier); (2) `originWhere` was inserted between the LIKE JSDoc and `escapeLike` (reviewer.md Stability & Integrity)
- **Attempt 2** (effort xhigh): files changed: `server/src/assessment/worklist.store.ts` (JSDoc order), `server/test/assessment-worklist.e2e-spec.ts` (seed 106 true/programId 2 and 107 null/programId 2; block counts updated inside the new describe only)
  - Falsifier: fake skips origin when `programIds` set → `expected [ 105, 106, 107 ] to deeply equal [ 105 ]`; reverted
  - Evidence re-run (Leader inline): `src/assessment` 1814 passed; worklist + openapi e2e 67/67; build exit 0 — **VERIFIED**
  - Reviewer: **PASS** — both issues fixed; no assertion outside the new describe changed (only key-only `isReplicated: null` and `'origin'` additions)
  - runtime events: none
- **Review intensity:** not skipped — overrides (b) response shape/query contract, (e) rework
- spawns: implementer#1 not reported by host (11 calls after resume, ~188k tokens, ended died → resumed → complete); implementer#2 not reported by host (23 calls, ~82k tokens, ended complete); reviewer not reported by host (two verdicts, ended complete)
- **ADVISORY (4R, not gating):** RISK — ROU-R-6 holds only as one commit (done: this commit); RISK — comments export does not take `origin` (recorded in `front-contract.md`; front's `CommentsExportQuery` has no `origin`); RELIABILITY — SQL semantics of `origin` proven only by the SQL-text spec → add new/updated/both to the qatest walk; READABILITY — `('new'|'updated')` union repeated in DTO, service and store
- **Requirements covered:** ROU-R-3, ROU-R-4 (all scenarios and clauses), ROU-R-5 (OpenAPI), ROU-R-6 (single commit), ROU-NFR-2 for the assessment suites
- **Decisions made:** `comments-export` spec fixtures gained `isReplicated: null` (they build a full `WorklistRow`; key-only); mapper returns `null` for null/undefined else `Boolean(x)`
- **Issues encountered:** a provider rate limit killed the first Implementer mid-task (recovered by resume). Pre-existing prettier issue in `worklist.service.ts:82` left untouched.
- **Running totals vs budget:** tasks 3/4 · LOC ~110 prod + ~430 test (incl. generated-free count; test LOC above the ~300 estimate, total ~540 under the ~600 tripwire) · review rounds 4 (+1 implicit FAIL) — within the 7-round tripwire
