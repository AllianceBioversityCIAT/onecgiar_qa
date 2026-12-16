# SP view: center filter and program comments export — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/sp-view-filters-export` |
| Branch / worktree | `feat/sp-view-filters-export` · `D:\PRMS\onecgiar_qa-sp` |
| Approval Mode | gated |
| Leader | Opus (this session) · Implementer `akili-implementer` · Reviewer `akili-reviewer` (Step 8E wrappers) |
| Started | 2026-12-15 |
| Budget (design § 12) | 6 tasks · ~470 prod LOC · ~540 test LOC · 7 review rounds |

## Task Execution History

### T-1 — Migration 0028 and the lead center at load · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Commit | `54f5a029` |
| Requirements | SVF-R-4 (New load, incl. the label cut; No lead center), SVF-NFR-3, SVF-NFR-5 |
| Files changed | `server/src/database/drizzle/schema/timeline-results.ts`, `server/drizzle/0028_sp_lead_center.sql`, `server/drizzle/meta/0028_snapshot.json`, `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0028_sp_lead_center.down.sql`, `server/src/ingestion/load-rules.ts`, `load-runner.ts`, `loads.unit-of-work.ts`, `loads.store.ts`, `server/test/support/in-memory-loads.ts`; specs `load-rules.spec.ts`, `load-runner.spec.ts`, `loads.unit-of-work.spec.ts`, `schema.spec.ts` |
| Journal | 0028 `when` = 1797350142272. `origin/dev` max re-read by the Implementer = 1797332916103 (`0025_move_ahead_early_step_two`). Re-read it again before the dev merge (0027 is coming) |
| Red run | `leadCenterOf` stubbed to null → 9 red at the assertion, e.g. `expected { leadCenterId: null, …(1) } to deeply equal { leadCenterId: 'CENTER-02', …(1) }` |
| Falsifiers | (1) read `contributors.centers` → 9 red, the same assertion on the `'CENTER-02'` row. (2) drop `leadCenterReadAt` → 2 red, `expected null to be an instance of ClockDate` (incl. the "no lead center" row). Both reverted |
| Implementer verification | lint exit 0 (1 pre-existing warning `schema.spec.ts:3844`) · build 0 · unit 5505 passed / 7 failed · e2e 1673 passed / 0 failed. The 7 unit failures are pre-existing or environmental: `ai-contract.spec.ts` 1, `no-qa-tokens.spec.ts` 5 (Windows paths), both failing with the change stashed; the `schema.spec.ts` 0019 backfill fails with `No such built-in module: node:sqlite` (Node 20 here) |
| Evidence re-run (Leader inline) | VERIFIED. `pnpm build` exit 0. The 4 touched spec files: 706 passed, 1 failed (the same `node:sqlite` 0019 test) |
| Reviewer | `akili-reviewer`, lens checklist: **PASS**. The existing spec edits only extend expectations; the spread reaches the insert; no `client/` or `ai-enqueue` change |
| Spawns | Implementer: 57 calls, 178,278 tokens, ended complete · Reviewer: not reported by host |
| ADVISORY | RELIABILITY: design § 7.1 said a >32-character code is "counted in the load log"; the code does not log it. RISK: re-read dev's journal before the merge. READABILITY: 3 formatting-only hunks in specs; the 32 limit counts UTF-16 units (CLARISA codes are ASCII) |
| Decisions | Execute-time spec edit: `design.md` § 7.1, the ">32 counted in the load log" clause removed (CLARISA `center_id` is varchar(15), so the case is defensive only). It does not change SVF-R-4. It is carried as a named conformance check into T-2's Reviewer brief |
| Running totals | Tasks 1/6 · prod LOC ~90 (budget 470) · review rounds 1/7 |

### T-2 — Backfill the lead center of results loaded before 0028 · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 2) |
| Commits | `535905ab` (feature) · `e96387da` (attempt-2 fix) |
| Requirements | SVF-R-5 (Backfill; second start; no overwrite; no block or fail), SVF-NFR-4 |
| Files changed | `server/src/assessment/lead-center-backfill.ts` (new), `lead-center-backfill.spec.ts` (new), `assessment.module.ts`, `assessment.module.spec.ts`, `server/test/support/without-title-backfill.ts`, `server/test/AGENTS.md` |
| Red run | Stub `run()` returning zero counts → 6 failed / 4 passed, e.g. `expected { scanned: +0, filled: +0, …(2) } to deeply equal { scanned: 4, filled: 1, …(2) }`. The `toSQL()` and page-throws tests passed on the stub, as expected |
| Falsifiers | (1) `get(resultCode, row.snapshotSk)` without `snapshotKeyOf` → 3 red, `filled: +0` instead of 1. (2) update without `AND lead_center_read_at IS NULL` → 2 red, `expected 'IITA' to be 'WON'` plus the `toSQL()` assertion. (3) a thrown read marks the row read → 1 red, `expected <date> to be null`. All reverted |
| Implementer verification | Attempt 1: lint 0 (1 pre-existing warning), build 0, unit 5516 passed / 7 known failures (ai-contract 1, no-qa-tokens 5, schema 0019 `node:sqlite` 1), e2e 1673 passed (covers the 17 `withoutTitleBackfill` callers). Attempt 2: lint 0, build 0, touched specs 14 passed, e2e 1673 passed |
| Evidence re-run (Leader inline) | Attempt 1: VERIFIED, build exit 0, the 2 touched specs 14 passed. Attempt 2: VERIFIED, `lead-center-backfill.spec.ts` 10 passed, and the old event name is gone |
| Reviewer attempt 1 | **FAIL**, one issue: the completion log event was `assessment_lead_center_backfill`, but design § 7.5 names it `lead_center_backfill`. Named conformance check § 7.1 (as amended at T-1): passed, because the backfill reuses `leadCenterOf` and logs no code. The "load won" case counted as `empty` was accepted (title-backfill precedent) |
| Reviewer attempt 2 | **PASS**. The issue is resolved, the 3 advisories are applied (a single error line on update failure, JSDoc order, `test/AGENTS.md`), no regression |
| ADVISORY | RELIABILITY: `toContain('lead_center_backfill')` would also match `_read_failed`; pin `"event":"lead_center_backfill"` exactly if the test is edited again. RESILIENCE: watch the `failed` count on qatest after deploy, because failed rows are re-read on every start |
| Spawns | Implementer: 32 + 3 calls, 122,000 tokens · Reviewer: 16 calls, 53,152 tokens (+ re-review) |
| Decisions | Estimate overrun: ~170 code lines (~220 with wiring and comments) against ~120. The overrun comes from the title-backfill template plus the `failed` path; there is no scope creep |
| Running totals | Tasks 2/6 · prod LOC ~310 (budget 470) · review rounds 3/7 |

### T-3 — Center filter and options on the SP list · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Commit | `2d11f422` |
| Requirements | SVF-R-1, R-2, R-3, R-6, SVF-NFR-1 |
| Files changed | `server/src/assessment/sp-view/dto/sp-view.query.ts`, `models/sp-view.model.ts`, `sp-view.controller.ts`, `sp-view.service.ts`, `sp-view.store.ts`; specs `sp-view.service.spec.ts`, `sp-view.store.spec.ts`, `test/sp-view.e2e-spec.ts`; fakes `test/support/in-memory-sp.ts`, `test/support/in-memory-assessment.ts` |
| Red run (pre-change code) | e2e `?center=CENTER-02, CENTER-05,` gave `Error: expected 200 "OK", got 400 "Bad Request"` (`test/sp-view.e2e-spec.ts:240`). The service spec failed on `AssertionError: expected undefined to deeply equal [ { key: 'CENTER-05', …(1) }, …(2) ]` (`options.centers` undefined) and on `expected [ 1, 2, 3, 4 ] to deeply equal [ 2 ]`. The store spec failed on `expected 'select …' to contain 'left join \`timeline_results\` \`latest_…'` |
| Falsifiers | F1 (CASE on `latest_round.id IS NOT NULL`): the store spec went red on `to contain 'CASE WHEN \`latest_round\`.\`lead_center…'`. F2 (`startsWith`): `expected [ 1, 2, 3 ] to deeply equal []`. F3 (`toLowerCase`): `expected [ 1, 3 ] to deeply equal []`. F4 (no trim): the e2e gave `expected [ 5001 ] to deeply equal [ 5001, 7003 ]`. F5 (`centers` always present): `expected true to be false`. All reverted |
| Implementer verification | lint 0 (1 pre-existing warning), build 0, unit 5523 passed with 7 known failures, e2e 1676 passed, `worklist.service.spec.ts` 74/74 |
| Evidence re-run (Leader inline) | VERIFIED: build exit 0, `src/assessment/sp-view` 69 passed, `test/sp-view.e2e-spec.ts` 21 passed |
| Reviewer | `akili-reviewer`, full: **PASS** on every must-check point (CASE on `lead_center_read_at`; `latest_round` alias, unique per P-12; one statement; exact case-sensitive match; options; JS-3; 400s; P-7 front contract; Disqualifier; the fake store's CASE). The `FakeMembership` fields were judged necessary and the LOC overrun justified (the `results()` body moved into `listed()`, as § 7.3 asks) |
| ADVISORY | The fake `resolvedCenter` has no round-2 e2e case. `sql.match(/^select/gi)` pins nothing, and `entry_round = 2` is not asserted as a param. The e2e 400 cases do not assert `VALIDATION_FAILED`. The options sort has no tie-break on equal labels. `listed()` has no declared return type (carried into T-4: declare it there). The "first non-null label" rule has no test |
| Spawns | Implementer: 54 calls, 135,817 tokens · Reviewer: 22 calls, 75,179 tokens |
| Running totals | Tasks 3/6 · prod LOC ~430 (budget 470) · review rounds 4/7. Projection: T-4 ~150 + T-5 ~50 gives ~630, about 34% over. Budget tripwire raised to Santi |

**Budget decision, 2026-12-15:** Santi raised the production LOC budget from ~470 to ~650 at the T-3 gate. The scope is unchanged. Recorded in `design.md` § 12.

### T-4 — SP export core (statement, rows, service) · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Commit | `844d4b03` |
| Requirements | SVF-R-7, R-8, R-10, SVF-NFR-2, NFR-4 |
| Files changed | New: `sp-view/sp-export.rows.ts`, `sp-export.rows.spec.ts`, `sp-export.service.ts`, `sp-export.service.spec.ts`. Changed: `sp-view.store.ts`, `sp-view.store.spec.ts`, `sp-view.service.ts` (the exported `SpListed` type, from the T-3 advisory), `comments-export.service.ts` (`export` on `fieldLabels` only), `assessment.module.ts`, `test/support/in-memory-sp.ts` |
| Red run | Store, with the builder stubbed: `expected [ '\`id\`' ] to deeply equal [ '\`assessment_comments\`.\`id\`', …(10) ]`. Rows, stubbed: 8/8 red, e.g. `expected [] to deeply equal [ 'Result code', 'Title', …(12) ]`. Service, stubbed: 6/6 red, e.g. `expected [] to deeply equal [ 200, 200, 50 ]` |
| Falsifiers | F1 (a cell reads `authorNickname`): `expected '[[4512,…' not to contain 'ASSESSOR-MARK'`. F1b (`users.nickname` selected in the store): 2 red. F2 (stored state used): `expected 'Escalated' to be 'Disagreed'`. F3 (answer joined by comment id): the store spec went red on the `response_id` join. F4 (`row.membershipId`): `TS2339`, a compile red. All reverted |
| Implementer verification | lint 0, build 0, unit 5542 passed with 7 known failures, e2e 1676 passed (incl. `comments-export.e2e-spec.ts`, unchanged; SVF-R-10) |
| Evidence re-run (Leader inline) | VERIFIED: build exit 0; `sp-view` + `comments-export` specs 116 passed; e2e `comments-export` + `sp-view` 37 passed |
| Reviewer | `akili-reviewer`, full: **PASS**. Privacy: no `users` join and no author column; the fixture is typed as `CommentExportRecord`, so every admin field must be present, with the marker in all assessor fields. State is program-side. The answer is joined on the latest response id. The JD-6 skip, paging, the 14 header columns, plain values, the admin export and the § 7.5 log all conform. The `catalogOf` copy was the right choice under the scope rule |
| Spec correction | tasks.md T-4 said "exactly the 10" columns. Design § 7.4 lists 11 (6 + 4 + the answer body). The Reviewer confirmed this, and tasks.md is corrected. T-6's qatest walk gains the clarification → answer → disagree export check, because the JD-7 behaviour test runs only on the fake |
| ADVISORY | The orphaned "Who owns a result" JSDoc at `sp-view.store.ts:151-155`. `[...get, record]` copies an array per record (`sp-export.service.ts:104-110`). The `ms` in the log excludes `listed()` and the catalog read, and is logged only on a full drain |
| Spawns | Implementer: 52 calls, 164,733 tokens · Reviewer: 25 calls, 62,653 tokens |
| Running totals | Tasks 4/6 · prod LOC ~750 (budget 650) · review rounds 5/7. Projection with T-5 (~50): ~800, about 23% over the raised budget. Budget tripwire raised to Santi again |

**Budget decision, 2026-12-15:** Santi raised the production LOC budget from ~650 to ~820 at the T-4 gate. The scope is unchanged.

### T-5 — SP export route · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 2) |
| Commits | `93e3c166` (feature) · `a7709b46` (attempt-2 fix) · `6251f852` (regex escape after the provider-limit cut) |
| Requirements | SVF-R-7 (scope 404, admin 400), SVF-R-9, SVF-R-10 |
| Files changed | `server/src/assessment/sp-view/sp-view.controller.ts`, `server/test/sp-export.e2e-spec.ts` (new), `server/test/openapi.e2e-spec.ts` |
| Red run | Pre-route: `AssertionError: expected 404 to be 200` (`sp-export.e2e-spec.ts:46`); the cut-connection case `promise resolved "Response{ … status: 404 …}" instead of rejecting` |
| Falsifiers | F1 (headers before `prepare()`): `expected 'application/vnd.openxmlformats-office…' to match /application\/json/`. F2 (`destroy()` removed): the cut-connection test timed out (5000 ms), not a closed 200. The Reviewer accepted this, because that mutant hangs; tracing `response.end()` by reading also fails at `rejects.toThrow()`. Both reverted |
| Implementer verification | Attempt 1: lint 0, build 0, unit 5542 passed with the 7 known failures, e2e 1679 passed. Attempt 2: lint 0, build 0, sp-export + openapi e2e 21 passed |
| Evidence re-run (Leader inline) | Attempt 1: build 0, sp-export + openapi e2e 21 passed. Attempt 2: the first re-run found `pnpm lint` at exit 1 (`/application/json/` unescaped at `:80`, left by the cut-off worker). After `6251f852`: lint 0, build 0, e2e green |
| Reviewer attempt 1 | **FAIL**, one minor issue: no test for a non-admin session sending another program's `programId` (SVF-R-7 Scope). Checks 1–9 passed (`prepare` before headers, destroy on a late error, the failure log only, the DTO reused, OpenAPI with the privacy rule, the ExcelJS parse, name and no-store, admin unchanged, no creep) |
| Reviewer attempt 2 | **PASS**. The issue is fixed (`?programId=2` → 404 JSON `SP_NOT_FOUND`); the advisories are applied (openapi comment, Logger `SpViewController`, `nickname2`, full `SP_EXPORT_HEADER`); no regression |
| Runtime events | Implementer provider-limit death during attempt 2. The tree probe found `a7709b46` committed with a broken regex and the tree clean. Recovered at rung 3 (resume by message once the limit reset) |
| ADVISORY | The failure log records `programId: null` for non-admin sessions (kept as is). Matching the success line would need `prepare()` to return the resolved id |
| Spawns | Implementer: 18 + 7 calls (+ the cut run), 145,821 tokens · Reviewer: 15 calls, 50,377 tokens (+ re-review) |
| Running totals | Tasks 5/6 · prod LOC ~815 (budget 820) · review rounds 7/7 |

### T-6 — Contract, QA context, push and hand-off · IN PROGRESS · 2026-12-15

| Field | Value |
|---|---|
| Status | `[~]`: everything is done except the qatest walk, which waits for a1's dev merge and deploy |
| Commit | `c0dc3315` (front contract + `docs/qa-context.md` line) |
| Journal re-check | `git show origin/dev:server/drizzle/meta/_journal.json` after `git fetch` (2026-12-15): the max is still `0025_move_ahead_early_step_two` (1797332916103), and dev has no 0026/0027. 0028 (1797350142272) is the latest, so no bump was needed |
| Push | `feat/sp-view-filters-export` pushed to origin at `c0dc3315`. No merge |
| Hand-off | SendMessage to `onecgiar-qa-a1`: the branch, what it adds, the migration `when` and the ordering rule, the gate, and a request to merge to dev |
| Contract check | The error codes in `front-contract.md` were verified at source: admin without `programId` → `SpProgramRequiredError` = 400 `VALIDATION_FAILED` (`sp-view.errors.ts:77-81`) |
| Review | `checklist`, docs only. The Reviewer runs after the walk is recorded (review rounds are already 7/7, so this one is logged as an overrun) |
| Pending | The qatest walk: real `options.centers`, one center filter, the xlsx opened with no assessor column, the backfill log counts, and the clarification → answer → disagree export with an empty answer cell |

### T-6: qatest walk · 2026-12-15

| Field | Value |
|---|---|
| Setup | Santi's Chrome on prtest (Quality Assurance, entity SP06), embedded SP view `qatest.ciat.cgiar.org/sp`, dev `8fcb96ec` |
| Incident before the walk | QA TEST answered 503 after dev `7df80dd8`: the import cycle of spec 2 (`changes/sp-changed-in-reporting`, fixed in `3594263a`). Spec 1 was not involved |
| `options.centers` (P-5 final check) | **Pass.** "AI flow validation 2026-12-10": the Center filter lists AfricaRice, CIAT (Alliance), IFPRI and IWMI with CLARISA labels, sorted by label. So the lead center came from real snapshots, and the backfill ran |
| Filter one center | **Pass.** IWMI → 1 result (10189). The overview stays at 10 results ("Filters do not change these numbers") |
| No result | **Pass.** Timelines with no SP06 results show no Center filter (the key is left out) |
| Program xlsx | **Not walked.** The front has no timeline-wide export button yet (only the per-result CSV). The server route is covered by `test/sp-export.e2e-spec.ts`, which parses the file with ExcelJS: 14 columns, no assessor or email |
| Backfill log counts | Not read (no access to the TEST logs). The real centers in the options are indirect evidence |
| Outcome | Walk PASS for the list. The xlsx waits for the front button. Approved for staging by Santi (2026-12-15) |
