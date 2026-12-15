# Show whether each result is new or an update — Execution Log

## HANDOVER (2026-12-15)

| Item | State |
|---|---|
| Code | Done: T-1..T-4 Reviewer PASS. Branch `feat/result-origin-new-updated` pushed (caught up with `origin/staging` `fbd41d10`) |
| dev / qatest | Merged to dev (`e4b9d5b3`, docs follow-up `9654c2d7`); `qa-dev-cicd` green; migration **0024** ran on TEST with that deploy |
| Reporting dependency | `is_replicated` live on **prtest** (reporting-tool-dev-cicd green 2026-12-15 02:28Z); **PROD pending** — rides the next Reporting staging→master release |
| qatest walk | **Passed 2026-12-15** (read-only walk + fresh-load true path, see below). Check: rows carry `isReplicated` (old rows `null`); `origin=new` / `updated` / both answer 200 and never return `null` rows; a fresh load stores `true`/`false` (e.g. result 8674 as "Updated result"); Yeck's pill and Origin filter show. Results to be recorded below this table |
| Staging | **Not merged** — staging frozen until PR #23 (staging → main) is in main. Then, with Yeck's OK: `git merge --no-ff feat/result-origin-new-updated` into staging. Re-check first that `0024` is still free on `origin/staging` |
| Migration order on staging | QA-11 **0024** → move-ahead-early step two **0025** → reopen-step-one **0026** (coordination session, 2026-12-14). Whoever lands a higher number first renumbers |
| Conflicts | QA-03 (`changes/lead-round-two-counts`, no migration) touches the same worklist files (`worklist.store.ts`, `worklist.service.ts`, `models/worklist.model.ts`, `test/support/in-memory-assessment.ts`, worklist/openapi e2e); both additive — the second to staging resolves a trivial conflict. dev already holds both with no text conflict (`76e0949b`) |
| PROD | Its **own** release PR after QA-11 is in staging **and** Reporting's `is_replicated` is in Reporting PROD (else PROD shows the Origin filter with every row `null`). P-10 closed: pill "New result / Updated result" stands |
| Close-out | After staging: `/akili-archive changes/result-origin-new-updated` |
| Contacts | Coordination: `onecgiar-qa-a1` (Slack with Yeck). Front: Yeck (`feat/results-new-updated`) |

### qatest walk results

**Read-only walk, 2026-12-15 (~08:50 Bogotá)** — Leader in Santi's Chrome, signed in as the QA Admin on `https://qatest.ciat.cgiar.org/results`, timeline **57** ("AI flow validation 2026-12-10", 122 results), dev deploy `76e0949b`. No load triggered, nothing written. Responses read by hooking the page's own worklist requests (GET only); filters set through the front's Origin menu.

| Check (front-contract §1–2) | Result |
|---|---|
| Origin filter shown in the front (shown only when rows carry `isReplicated`) | ✅ "Origin" menu present with "New result" / "Updated result" |
| Every row carries the `isReplicated` key | ✅ all rows of every response (`Object.hasOwn`) |
| No `origin` | ✅ 200; first page 25 rows, all `null` (loaded before 0024 / before prtest had the field); `counters.total` 122 |
| `origin=new` | ✅ 200; 4 rows (10206–10209), all `false`; URL `?origin=new`; `counters.total` unchanged (122) |
| `origin=new,updated` (both) | ✅ 200; the same 4 rows — no `true` row exists yet, and the 118 `null` rows are excluded |
| `origin=updated` | ✅ 200; 0 rows ("No results match your filters") |
| `null` rows never match a filter | ✅ (both, new, updated above) |
| Pill in the front | ✅ "New result" pill under 10206–10209; no pill on `null` rows. "Updated result" pill not seen — no `true` row yet |
| Counters ignore `origin` | ✅ `total` 122 in every response |

**Fresh-load `true` path — PASSED, 2026-12-15** (reported by `onecgiar-qa-a1`, dev build `76e0949b` / `0770aa27`): Reporting forced `is_replicated = 1` on result 8674 in prtest and the group was resubmitted; then an **early move** of cell SP03 × Capacity sharing in timeline 58 (7 results) created the round-2 memberships. Results list of timeline 58 with `origin=new,updated`: 8674 R2 "Updated result: Updated from an earlier report"; 9126, 9127, 9410, 9413, 10113, 10215 R2 "New result: First time reported". Counters line unchanged in behaviour ("15 pending · 11 finished · 27 in this timeline"). So a load stores `true` / `false` on the new membership and the front shows both pills. Not observed by this session directly (relayed result).

Also on timeline 58: `origin=updated` returns only 8674 (relayed by `onecgiar-qa-a1`).

**QA-11 qatest walk: complete.** The 4 `false` rows of timeline 57 already showed the load path writes the column on TEST.

Bonus (QA-03, same responses): `counters.roundTwoLead` present (`0/0/0` on this round-1 timeline) — the new counters statement runs on TEST MySQL.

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

### T-4: Front contract note and full gates — gate evidence (written before the verdict)

- **Attempt 1:** files changed: `docs/specs/changes/result-origin-new-updated/front-contract.md` (new; written by the Leader — docs, not production code — and audited by an independent Reviewer)
- **Full gates on HEAD (T-3 commit):**
  - `cd server && npm run test:e2e` → `Test Files 57 passed (57)`, `Tests 1692 passed (1692)`
  - `cd server && npx vitest run` → `Tests 7 failed | 5495 passed | 9 skipped (5511)`
  - `npm run build` → exit 0 · `npm run lint` → one pre-existing warning (`schema.spec.ts:3816 require-array-sort-compare`)
- **Pre-existing failures shown on staging (T-4 disqualifier):** temporary detached worktree at `origin/staging` `fbd41d10` (no change of this spec; `node_modules` via junction, removed after), command `npx vitest run src/auth/no-qa-tokens.spec.ts src/ai-suggestions/ai-contract.spec.ts src/database/drizzle/schema/schema.spec.ts` → `Tests 7 failed | 314 passed (321)`, the same 7 by name:
  1. `no-qa-tokens.spec.ts > … the tree > scans the real source tree (a wrong path could pass vacuously)`
  2. `no-qa-tokens.spec.ts > … the tree > signs no token in server/src`
  3. `no-qa-tokens.spec.ts > … reads secrets only in their config file: COGNITO_CLIENT_SECRET (auth), DYNAMODB_SECRET_ACCESS_KEY (dynamodb), COGNITO_ADMIN_SECRET_ACCESS_KEY (cognito-admin)`
  4. `no-qa-tokens.spec.ts > … reads CLARISA_API_KEY only in config/catalogs.config.ts …`
  5. `no-qa-tokens.spec.ts > … reads SP_ACCESS_API_KEY only in config/sp-access.config.ts …`
  6. `ai-contract.spec.ts > AI worker contract copy (T-2, NFR-4) > every copied file matches the manifest of the synced worker commit`
  7. `schema.spec.ts > committed migration 0019 … > backfill, run as written over seeded rows > …` (`No such built-in module: node:sqlite`)
- **Name cross-check vs front (`origin/feat/results-new-updated`):** `isReplicated` in `assessment.models.ts`, `results-store.ts`, `results-view.html`; `assessment.models.ts:111` `export type WorklistOrigin = 'new' | 'updated';`; `CommentsExportQuery` (`:199-206`) has no `origin` — matches the OpenAPI names
- **Reviewer (attempt 1): FAIL** — (1) note said P-10 "confirmed" and omitted "open before PROD" (T-4 Scope; design.md P-10); (2) staging proof not yet recorded here. Fix: § "Review first" #4 and § 4 now say relayed/not read at source, do not ship the pill to PROD until P-10 closes; this entry records the proof.
- **Attempt 2:** files changed: `front-contract.md` ("Review first" #4, § 4 P-10 wording); evidence above recorded — **Reviewer: PASS** (re-check of § "Review first", § 4 and this entry)
- **T-4 final: PASS (2026-12-14)** · Review intensity: not skipped — override (a) the note is an obligation the front executes, (e) rework · spawns: reviewer not reported by host (two verdicts, ended complete) · runtime events: none
- **Requirements covered:** ROU-R-5 (front contract note), ROU-R-6 (deploy rule stated), ROU-NFR-2 (full suites, failures shown pre-existing on staging)

## Summary

| Task | Result | Attempts | Commit |
|---|---|---|---|
| T-1 feed parse | PASS | 1 | `89d84495` |
| T-2 column + load (0024) | PASS | 2 | `77ae503d` |
| T-3 worklist row + `origin` (one commit) | PASS | 2 | T-3 commit |
| T-4 front contract + full gates | PASS | 2 | T-4 commit |

- **Budget:** 4/4 tasks · ~110 prod LOC + ~430 test LOC (+ generated migration snapshot) · 7 Reviewer verdicts (+1 implicit FAIL) against the 7-round tripwire — at the limit, not over; test LOC above estimate (consumer fixtures and the extra AND-case rows).
- **Left for qatest (no local DB):** migration 0024 runs on the dev deploy; walk `origin=new` / `updated` / both and check a fresh load stores `true`/`false` (Reporting `is_replicated` is live on prtest). Old memberships read `null` (no back-fill, Q1).
- **Open:** P-10 (label wording before PROD) — Santi with the Reporting twin.
- **Not pushed to dev/staging:** branch pushed only; dev merge needs Yeck's OK. Branch is behind `origin/staging` (`fbd41d10`, 69 commits, no migration ≥ 0024 there).
