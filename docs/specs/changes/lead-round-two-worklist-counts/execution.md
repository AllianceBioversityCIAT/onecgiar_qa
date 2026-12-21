# Lead round-2 count of core comments to decide — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-round-two-worklist-counts` |
| Approval Mode | gated |
| Branch / worktree | `feat/lead-round-two-worklist-counts`, `D:\PRMS\onecgiar_qa-lrc` |
| Started | 2026-12-20, base `bd711b47` |
| Leader | Claude (T1); Implementer wrapper `akili-implementer` (sonnet, T2); Reviewer wrapper `akili-reviewer` (opus, T3) |
| Persona drift (`akili doctor --agents`, 2026-12-20) | leader `test-harness`, reviewer `audit-checklist`, tester `context-alignment` / `prove-behavior` OUTDATED (matched 2.30.0); implementer current. Not fixed on a spec branch (shared-file discipline) — reported to Santi; fix with `akili doctor --agents --fix` on the apply-capable branch |
| Parallelism | T-1 (server) and T-5 (new client files) run concurrently — disjoint files, no shared build output |

## Task Execution History

### T-5: Card and cell components — PASS

- **Date:** 2026-12-20
- **Attempts:** 1
- **Attempt 1**
  - files changed: `client/src/app/pages/workspace/results/lead-decision-card.ts`, `lead-decision-card.spec.ts`, `lead-decision-cell.ts`, `lead-decision-cell.spec.ts` (all new)
  - Implementer verification: `cd client && npx ng build && npx ng test --watch=false` — build exit 0 (pre-existing budget warning `qa-tokens.css` 4.28 kB / 4.00 kB, not from this task); 183 files, 3270 passed, 1 skipped (11 new tests)
  - first red (greenfield): `✘ [ERROR] Could not resolve "./lead-decision-card"` (and `"./lead-decision-cell"`) — setup red, behavioral proof is the falsifiers
  - falsifier 1 (progress from `pending/total`): `AssertionError: expected '39' to be '61'`; `AssertionError: expected '0' to be '100'` (2/6 red), reverted
  - falsifier 2 (chip without count text): `AssertionError: expected '' to be '2 disagreed'`; `AssertionError: expected '' to be '1 disagreed'`, reverted
  - hex grep `#[0-9A-Fa-f]{6}` over the four files: 0
  - evidence re-run (Leader inline, non-author): same command — build exit 0, 183 files / 3270 passed / 1 skipped; hex grep 0 → **VERIFIED**
  - Reviewer verdict: **PASS** — "T-5 meets LWC-R-5 (card copy, All done, States-loading), LWC-R-6 (all four chip states + round-1 empty, text + color), LWC-R-7 touch-target part (min-h-11 < 640px) and LWC-NFR-5 token part." Issues: none.
  - runtime events: none
- **spawns:** implementer 34 calls, 149568 tokens, ended complete; reviewer not reported by host, ended complete
- **ADVISORY (4R, not gating):**
  - Readability: the plain-text branch (count 0) drops the ⚠️ icon from "accepted, value unchanged"; consider keeping it (aria-hidden, `--text-3`) — settle against the mockup in T-6.
  - Reliability: `LeadDecisionCell.round` defaults to `2`; an unbound `round` on a round-1 row would show "Nothing left". A default of `1` or a required input fails safe — T-6 must bind `round`.
  - Reliability: exported `LeadDecisionCardInput` is unused by the component (four scalar inputs); use it in T-6 wiring or drop it.
  - Readability: the `<h2>` wraps number + phrase ("9 comments still need your decision"); differs from the ring's static title — note for T-6 heading order.
  - Risk: low (new leaf components, no callers yet).
- **Requirements covered:** LWC-R-5 (component part), LWC-R-6 (component part), LWC-R-7 (touch targets in component), LWC-NFR-5 (tokens, English)
- **Decisions made:**
  - Skills: `spartan` dropped by Leader (no spartan primitive needed for two presentational components); angular-developer, tailwind-design-system, impeccable-bridge kept.
  - A link whose own count is 0 renders as plain text (not only when total pending is 0) — follows LWC-R-5 "no empty filter"; Reviewer accepted.
  - Big number uses `--fs-26` (no `--fs-24` token exists).
- **Issues encountered:**
  - Mockup https://claude.ai/artifact/6sogigWu21k2wG4jwhRUV5 returns "artifact not found" for the Implementer and the Leader. Components built from LWC-R-5/R-6/R-7 + design § 8. The impeccable critique vs *Main*/*Phone* was therefore code-reading only (P1 none; P2: AA of `--warning` on `--st-editing-bg` and `--st-indigo-fg` unmeasured, heading wrap at 390 px, card frame/order guessed; P3: bar color, link copy). Mockup comparison owed by T-6 — Santi asked for a working link.
  - Worktree had no `client/node_modules`; the Implementer created a git-ignored junction to `D:\PRMS\onecgiar_qa\client\node_modules` and ran `ng` with Node 26 (`C:\Program Files\nodejs`) first on PATH (default Node 20 is rejected by `ng`).
- **Final verification:** VERIFIED (re-run above)
- **Running totals vs budget:** tasks 1/7; LOC ≈ 300 inserted (front, incl. tests) of ~750 prod + ~850 tests; review rounds 1 (budget 1 for this task)

### T-1: SQL builders for the pending kinds — PASS (attempt 2; parked `[~]` once at a usage limit, resumed the same day)

- **Date:** 2026-12-20
- **Attempt 1 (uncommitted in the working tree)**
  - files changed: NEW `server/src/assessment/lead-pending.sql.ts`, NEW `server/src/assessment/worklist.store-lead-pending.spec.ts`; M `worklist.store.ts`, `worklist.service.ts`, `worklist.store.spec.ts` (no-bare-`changed_fields` pin exempts `JSON_CONTAINS(`), `worklist.store-round-two-lead.spec.ts` (`SUM(CASE` count 3 → 3+4)
  - Implementer verification: lint pass (pre-existing warning `schema.spec.ts:4052`); build pass; worklist specs 9 files 228/228; 22 new pins green; full `pnpm test` 7 failed (Windows path issues, untouched files); `tsc -p tsconfig.json` 56 pre-existing errors in spec/test files, none in touched files; boot `IMPORT OK`
  - first red: `AssertionError: column leadDisagreed is selected: expected -1 to be greater than -1` (20 failed / 3 passed)
  - falsifiers (each red, reverted): raw `assessment_comments.state` → `× classifies a comment by the program state ...` (`expected 'CASE WHEN ...' to contain '`sp_comment_responses`.`kind`'`); drop `not_finished` → `× disagreed: actionable = assessed AND (core OR the previous membership ended not_finished)`; add `ended_at IS NULL` → `× in_progress: ... no ended_at`, `× upcoming: ...`
  - evidence re-run (Leader inline): lint pass; build pass; full `pnpm test` 6 failed / 6807 passed — the same 6 (`no-qa-tokens.spec.ts` ×5, `ai-contract.spec.ts` ×1) also fail in `D:\PRMS\onecgiar_qa` at `8d615a50` without T-1 changes → pre-existing on Windows; worklist specs 228/228 → **VERIFIED**. Boot import not re-run by the Leader.
  - Reviewer: **not yet spawned** — diff (733 lines) at the session scratchpad `t1.diff`; regenerate with `git diff` + the two new files on resume.
- **spawns:** implementer 72 calls, 223610 tokens, ended complete
- **Decisions made:** DD-12 fallback taken — expressions repeated, no derived table (derived table would materialize every round-2 row per page request, no keyset pushdown); EXPLAIN gate on qatest (T-7) stays owed. Builders take a `LeadPendingContext {stepState, leadStep, leadRowStatus}` built by the store (avoids a circular import). Thread read as `assessment_id IN (SELECT lp_prev.id …)` (no double count). `tdd` skill added by Leader.
- **Issues / to confirm on qatest:** `JSON_QUOTE` as `JSON_CONTAINS` candidate; correlated subquery inside `SUM(...)` under `ONLY_FULL_GROUP_BY`; EXPLAIN. Statement-count recording-fake test deferred to T-2 (its NFR-1 case). Implementer ran `pnpm install --frozen-lockfile` in `server/`.
- **Resume:** spawn the Reviewer (full review, Review field `full`) on the T-1 diff; on PASS → flip `[x]`, commit only the six T-1 files.
- **Attempt 1 Reviewer** (resumed 2026-12-20): runtime events: reviewer stall (no progress 600 s) ×1 → rung 1 (retry once). Verdict **FAIL** (test-only): SQL semantics confirmed correct on every focus point (thread, version route, per-kind fields, unchanged test, decisions possible = `writeDecision`, decided/total RA-1, no double count, literal safety, round gating, scope). Issue 1 — three conditions pinned by presence only: (a) field-config route — `COALESCE(latest, pinned)` swap or `lp_vlead` matched on the previous membership would stay green (design § 2 "Field facts", § 2.1 row 26); (b) `NOT` before `fieldApproved` in accepted unchanged pending not pinned (§ 2 table); (c) `leadFinished` inside `leadTotal` not pinned (§ 2 "Counted in total", RA-1). Remediation: pin the full `COALESCE((pinned … timeline_results.id …), MAX …)` composition in order; pin `NOT EXISTS (select 1 from assessment_field_validations lp_val`; pin `<> 'pending'` inside `countColumn('leadTotal', …)`; run each red with its mutation, revert. ADVISORY: DD-12 fallback accepted — record as deviation, EXPLAIN gate on T-7 must cover the counters statement (four SUMs, decided/total re-run in-scope subqueries); thread `IN (SELECT lp_prev.id …)` equals the page's `prevA` join only while a round-1 membership holds one assessment (true today, `assessment.store.ts:885-888`) — undocumented assumption; `leadPendingSumSql` unused until T-3 (fine).
- **Attempt 2:** Implementer respawned with the Reviewer report verbatim, effort high → xhigh.
  - files changed: `worklist.store-lead-pending.spec.ts` (22 → 26 `it`s: full `FIELD_CONFIG_ROUTE` composition on all 7 columns + `not.toContain` on `previous_membership_id`; `AND NOT <FIELD_APPROVED>` exactly once in accepted unchanged pending; `OR <FIELD_APPROVED>` un-negated in decided/total; `LEAD_FINISHED` exactly 2× in `leadDecided` and `leadTotal` under `in_progress` and `closed`); `lead-pending.sql.ts` one comment in `thread()` (prevA assumption, `assessment.store.ts:885-889`). No production change.
  - mutations (each red, reverted byte-identical): a1 `COALESCE(latest, pinned)` → spec.ts:211 `expected 'CASE WHEN …' to contain '`lp_fcv`.`number` = COALESCE((SELECT …'`; a2 `lp_vlead` on `previousMembershipId` → same line; b drop `NOT` → spec.ts:282 `to contain 'AND NOT EXISTS (SELECT 1 FROM `assess…'`; b2 negate approval in decided → spec.ts:289; c drop `leadFinished` from `leadTotal` → spec.ts:349 `leadTotal, in_progress: expected +0 to be 2`; c-partial → `expected 1 to be 2`
  - Implementer verification: lint exit 0; build exit 0; `pnpm test` 6811 passed / 6 failed (known pre-existing Windows failures); consumers 111 green; `tsc -p tsconfig.json` 55 errors, none in touched production files (`worklist.store-round-two-lead.spec.ts(19,13) TS2554` unchanged from HEAD)
  - Not Done / Assumptions (verbatim, assumptions only — no owed item, no continuation): "The expected fragments are written out in the spec as literal text, the same convention as the other pins in that file. A deliberate rewording of the SQL needs a matching edit to the constants." · "The (a), (b) and (c) pins would catch any mutation that changes the pinned text, but they cannot show the SQL is correct against a real MySQL. That check stays with the qatest walk, since the org forbids a local database."
  - evidence re-run (Leader inline): lint pass; build OK; `pnpm test` 6811 passed / 6 failed (same pre-existing `no-qa-tokens` ×5, `ai-contract` ×1); boot `IMPORT OK` (env-validation error after, expected) → **VERIFIED**. Test-run EOL churn on `__snapshots__/assessment-open-round-one.regression.spec.ts.snap` restored (content identical).
  - Reviewer verdict: **PASS** — "The attempt-1 FAIL is closed. Nothing changed on the production side … The production SQL judgement from attempt 1 still stands." Issues: none.
  - runtime events: none
- **spawns:** implementer (att. 1) 72 calls, 223610 tokens, ended complete; reviewer (att. 1) died — stalled 600 s; reviewer (att. 1 retry) 14 calls, 77627 tokens, ended fail; implementer (att. 2) 28 calls, 131272 tokens, ended complete; reviewer (att. 2) 8 calls, 59202 tokens, ended complete
- **ADVISORY (final, not gating):** design § 7 says the service builds `total = disagreedPending + acceptedUnchangedPending + decided`, but T-1 also ships `SUM(leadTotalSql)` — equal by set algebra, but it repeats the thread/field subqueries a fourth time in the counters statement.
- **Forward pointer → T-2:** use one source for `leadComments.total` (drop the SQL `leadTotal` column and compute in the service per design § 7, or keep the SQL column and record why); EXPLAIN in T-7 must cover the counters statement (four SUMs).
- **Deviation recorded:** DD-12 fallback (repeated expressions, no derived table) — accepted by both reviews; EXPLAIN gate on T-7 stays.
- **Requirements covered:** LWC-R-1 (SQL part), LWC-R-2 (SQL part), LWC-NFR-1 (no new statement), LWC-NFR-2
- **Final verification:** VERIFIED; PASS on attempt 2
- **Status:** PASS
- **Running totals vs budget:** tasks 2/7; LOC ≈ 300 (T-5) + 687 (T-1, server incl. tests) ≈ 987 of ~1600 (750 prod + 850 tests); review rounds T-1 2 (budget 2 for SQL tasks), T-5 1 — within budget

### T-2: Service mapping, counters block, contract, parity world, statement count — PASS

- **Date:** 2026-12-20
- **Attempts:** 1
- **Attempt 1**
  - files changed: `server/src/assessment/worklist.service.ts`, `worklist.store.ts` (record types + string→number mapping in `findPage`/`countByStatus`), `models/worklist.model.ts` (`WorklistLeadPendingModel`, `WorklistLeadCommentsModel`), `lead-pending.sql.ts` (`leadTotalSql` removed), `server/test/support/in-memory-assessment.ts` (counting twin `leadCounts`, fake only); tests `worklist.service.spec.ts`, `worklist.store-lead-pending.spec.ts`, `worklist.store-round-two-lead.spec.ts`, `comments-export/comments-export.{rows,service}.spec.ts`, `server/test/{openapi,assessment-worklist,assessment-round-two-scope,regression-without-step-two-move}.e2e-spec.ts` — 14 files, +1100/-42
  - Implementer verification: lint pass (pre-existing `schema.spec.ts:4052` warning); build pass; boot `IMPORT OK`; unit 6845 passed / 6 failed (pre-existing Windows: `no-qa-tokens` ×5, `ai-contract` ×1) / 1 todo; `tsc -p tsconfig.json` 55 (baseline, none in production files); e2e 68 files 1926/1926
  - first red (mapping neutralised; production already existed, so not greenfield): 20 failed, row 1 `AssertionError: expected { disagreed: +0, …(2) } to deeply equal { disagreed: 1, …(2) }`
  - NFR-1: baseline "statements at 30 rows: 4"; new case 4 at 30 and at 1,000 rows, pinned `toBe(4)` (existing `<= 8` bound could not see a constant +1)
  - falsifier 1 (decided = in scope AND not pending): 5 red — row 18 `- "decided": 0 / + "decided": 2`, `- "total": 0 / + "total": 2`; row 20 `decided 1 → 2`; rows 21, 22, 29; reverted
  - falsifier 2 (second `countByStatus`): `AssertionError: expected 5 to be 4` (plus KPM-NFR-1 and two `toHaveLength(1)` pins); reverted
  - copied table check: `29 rows, 0 missing` — row 27 `it.todo`, accepted gap (the fake has no field catalog; the page drops a field absent from the catalog while the SQL counts it)
  - pins changed (leadTotal decision): `worklist.store-lead-pending.spec.ts` — `leadTotal` out of `COUNT_COLUMNS`, three `leadTotal` assertions removed, `LEAD_FINISHED` still 2× in `leadDecided` (in_progress, closed), new findPage string→number case; `worklist.store-round-two-lead.spec.ts` — `SUM(CASE` 3+4 → 3+3, DECIMAL-string case covers the 3 new sums
  - evidence re-run (Leader inline): lint pass; build OK; `IMPORT OK`; unit 6845 / 6 failed (same pre-existing); e2e 68 files 1926/1926 → **VERIFIED**
  - Reviewer verdict: **PASS** — "T-2 does what design § 2 / § 2.1 / § 6 / § 7 and LWC-R-1, R-2, R-8, NFR-1, NFR-3 ask … The 29 headings line up one to one with the table." Fake twin judged term-by-term equal to design § 2. Scope deviations (store mapping, twin in the shared fake world, pin/fixture updates) judged acceptable.
  - runtime events: none
- **spawns:** implementer 126 calls, 285931 tokens, ended complete; reviewer 11 calls, 86123 tokens, ended complete
- **Not Done / Assumptions (verbatim, assumptions only):** "The parity cases prove the service against the fake twin, not the SQL. SQL-to-twin equality is proven only by the T-1 pins and the T-7 qatest walk; the T-7 EXPLAIN gate (including the three-SUM counters statement) is still owed." · "I did not edit server/src/assessment/AGENTS.md (shared-file discipline); its counters table does not yet mention leadComments." · "Fake twin: it reads `withdrawnAt` only, like the SQL. A Lead row pins version id `fieldConfigVersionId ?? fieldConfigVersion ?? 1`, so the test world sets versionItems[1]."
- **ADVISORY (not gating):** design wording "four SUM columns" / "Service maps numbers" stale (fixed — see decisions); the service's `?? 0` never fires on the Drizzle path (`Number(undefined)` = NaN passes `??`) — pin `null → 0` in the store mapping or drop the dead `??`; the twin's version pick differs in route from the SQL — T-7 should walk a result with a pinned version; counters case uses two round-2 memberships on one round-1 parent (not real-data shaped); `server/src/assessment/AGENTS.md` counters table owed — schedule with R-9 docs (T-7) or archive sync.
- **Forward pointers:** T-7 — EXPLAIN covers the three-SUM counters statement; walk includes a result with a pinned field-config version. Archive — `server/src/assessment/AGENTS.md` counters table gains `leadComments`.
- **Requirements covered:** LWC-R-1 (row block), LWC-R-2, LWC-R-8 (fake parity 28/29 + row 27 gap), LWC-R-9 (Swagger for row block and counters), LWC-NFR-1, LWC-NFR-3
- **Decisions made:** `leadComments.total` computed in the service, SQL `leadTotal` removed (T-1 forward pointer, design § 7). Execute-time spec edit (factual correction, same commit): `design.md` § 1 and § 7 — "four totals as summed columns" / "four new SUM columns" → three SUM columns + total in the service; "Service maps numbers" → the store maps numbers. Meaning of LWC-R-2 unchanged. `tasks.md` T-1 Scope ("four `SUM` columns") left as the historical work order of a closed task. Carry to the next Reviewer brief as a named conformance check.
- **Final verification:** VERIFIED
- **Running totals vs budget:** tasks 3/7; LOC ≈ 300 (T-5) + 687 (T-1) + 1100 (T-2) ≈ **2087 inserted vs ~1600 budget (750 prod + 850 tests) — BUDGET TRIPWIRE FIRED** (+~490, +31 %) with 4 tasks left; review rounds T-1 2, T-2 1, T-5 1 (within). Cause: T-2's 28 parity cases + twin + e2e pin updates (~1100 vs the ~850 tests budget for the whole spec). Stopped for Santi's decision.
- **Tripwire decision:** Santi, 2026-12-20 — "Raise to ~3,200, continue" (budget recorded in `design.md` § 10 Budget). Continue with T-3.

### T-3: Filter and sort by pending — PASS

- **Date:** 2026-12-20
- **Attempts:** 1
- **Attempt 1**
  - files changed: `server/src/assessment/dto/worklist.query.ts`, `worklist.controller.ts` (pass-through + operation description), `worklist.service.ts`, `worklist.store.ts`; tests `worklist.service.spec.ts`, `worklist.store-lead-pending.spec.ts`, `worklist.store-moved-early.spec.ts`, `worklist.store-moved-step-two.spec.ts`, `worklist.store-origin.spec.ts`, `worklist.store.spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/openapi.e2e-spec.ts`, `server/test/support/in-memory-assessment.ts` (TS twin of filter and sort) — 13 files, +383/-2
  - Implementer verification: lint pass; build OK; `IMPORT OK`; unit 6857 passed / 6 failed (pre-existing Windows); `tsc` 55 (baseline); e2e 68 files 1935/1935
  - first red: fixture error, not product — `expected [ 8634, 10332, 2, 8634, 10214, …(2) ] to deeply equal [ 8634, 10332, 2, 10214 ]` (previous round-1 memberships sharing codes; ended `timeline_closed`); code under test was greenfield
  - 400 before the DTO change: removing `@IsIn(LEAD_PENDING_FILTERS, { each: true })` → three e2e cases `AssertionError: expected 200 to be 400`; restored
  - falsifiers (each red, reverted): (1) store `none` without `entry_round = 2` → pins `none: a ROUND-2 row (entry_round = 2) whose two pending counts add to 0` and `several kinds are one OR group` red; (2) fake `r.round === 2` → `true` → `expected [ 2, 10214 ] to deeply equal [ 10214 ]`; (3) `leadPending` out of `NUMERIC_SORT_KEYS` → `keyset page after a tie` fails with `InvalidListQueryError`
  - evidence re-run (Leader inline): lint pass; build OK; `IMPORT OK`; unit 6857 / 6 failed (same pre-existing); e2e 68 files 1935/1935 → **VERIFIED**
  - Reviewer verdict: **PASS** (override (b), full conformance) — "The diff matches LWC-R-3, LWC-R-4, LWC-R-9 and design § 6, § 7 and DD-12. I found no FAIL issues." Named check design § 1/§ 7 as amended 2026-12-20: conforms (three SUM columns, total in the service).
  - runtime events: none
- **spawns:** implementer 67 calls, 188775 tokens, ended complete; reviewer not reported by host, ended complete
- **Not Done / Assumptions (verbatim, assumptions only):** "I touched `worklist.controller.ts` to pass `leadPending` through and extend the operation description. The param itself is declared on the DTO." · "`test/support/in-memory-assessment.ts` got a TS twin of the filter and sort so the service spec can check them. … that the real SQL matches is shown only by the store SQL pins." · "The SQL itself runs only on the qatest walk (T-7), since there is no local DB." · "The Lead default sort (descending) from LWC-R-4 is client work and is not in this task."
- **ADVISORY (not gating):** e2e sort rows are all 0 pending — proves tie paging, not order (order proven on the fake only; check on MySQL in T-7); store keyset pin covers `asc` only (`> ?`), no `desc` pin; with `sort=leadPending` + all three filter kinds the correlated subqueries run in SELECT, WHERE, ORDER BY and keyset — NFR-4 rests on the T-7 EXPLAIN gate.
- **Forward pointers → T-7:** EXPLAIN on a page with `sort=leadPending` and the filter on (plus the counters statement); walk checks the sort order on real data.
- **Requirements covered:** LWC-R-3 (server), LWC-R-4 (server sort), LWC-R-9 (Swagger param and sort value)
- **Decisions made:** filter and keyset repeat the builder expressions (DD-12 fallback; select aliases are unusable in WHERE).
- **Final verification:** VERIFIED
- **Running totals vs budget:** tasks 4/7; LOC ≈ 2087 + 383 = **2470** of ~3200 (raised); review rounds T-1 2, T-2 1, T-3 1, T-5 1 — within

### T-4: Front contract, store, filter memory, default sort — PASS

- **Date:** 2026-12-20 · approval: Santi "continua hasta que termines la spec" (routine gates pre-approved from T-4 on; exceptions still stop)
- **Attempts:** 1
- **Attempt 1**
  - files changed: `client/src/app/core/api/assessment.models.ts`, `pages/workspace/results/results-store.ts`, `results-view.ts`, `results.mapper.ts`, `results-table.ts` (type-only, compile-forced: `SortKey` + `'leadPending'`, `ResultRowVm.leadPending`), specs `results-view.spec.ts` (+9 cases), `results.mapper.spec.ts` (+1); `results-filters-memory.ts` untouched (ResultsFilters already travels through it)
  - Implementer verification: `npx ng build` OK (pre-existing budget warnings); `npx ng test --watch=false` 183 files, 3280 passed / 1 skipped
  - first red: none — tests written after the code; falsifiers stand in
  - falsifier 1 (no role check in `showLeadDecisions`): `× an Assessor keeps the default order, whatever the server sent` — `AssertionError: expected [ …(2) ] to have a length of 1 but got 2`; reverted
  - falsifier 2 (missing block → zeros): `× LWC-R-6: the row carries the Lead block as sent; a missing block (older server) is null, never zeros` — `AssertionError: expected { disagreed: +0, …(2) } to be null`; reverted. The view-level "older server" case passed under both falsifiers (not covered by them)
  - evidence re-run (Leader inline): build OK; 183 files, 3280 passed / 1 skipped → **VERIFIED**
  - Reviewer verdict: **PASS** (override (b), full conformance) — "`showLeadDecisions` matches design.md § 8 I-3 term by term … NFR-3 … No default sort is applied without `leadComments`." "Cycles back to default" judged within LWC-R-4 wording (the GIVEN is "no sort in the address or memory").
  - runtime events: none
- **spawns:** implementer 25 calls, 144231 tokens, ended complete; reviewer not reported by host, ended complete
- **Not Done / Assumptions (verbatim, assumptions only):** "`leadPending` is sent whenever the filter is non-empty, with no server-support gate like `origin`. … a shared link with `?leadPending=` against an older server would get a 400." · "`SORT_KEYS` now accepts `?sort=leadPending:…` for any role. The server answers with zeros, which is harmless." · "The default sort costs one extra request. It needs the first answer to know the role and counters." · "A Lead who cycles the sort back to "default" gets the default again on the next return. Memory stores `null` and cannot tell it apart from "never chose"."
- **ADVISORY (not gating):** explicit "Default order" choice is not remembered across re-entry without a matching place — if Santi reads "chose another order" to include the default, add a `sortChosen` sentinel (open question Q-7 below); no server-support gate on the filter (older-server shared link → 400; front and server ship together); `ResultRowVm.leadPending` repeats `WorklistLeadPendingCounts` inline; no explicit TPB/PPU default-sort case (Assessor covers the branch).
- **Open question Q-7 (for Santi at T-7):** should a Lead who explicitly picks "Default order" keep it on re-entry, instead of getting "most pending first" again?
- **Visibility signal for T-6:** `showLeadDecisions` (protected computed in `ResultsView`); filter members `leadPending`, `setLeadPending()`, `leadPendingOptions`, exported `LEAD_PENDING_OPTIONS`.
- **Requirements covered:** LWC-R-3 (front sends), LWC-R-4 (default sort), LWC-NFR-3
- **Final verification:** VERIFIED
- **Running totals vs budget:** tasks 5/7; LOC ≈ 2470 + ~200 = **~2670** of ~3200; review rounds within

### T-6: Wire card, column, filter and phone layout into Results — PASS

- **Date:** 2026-12-20
- **Mockup:** the "artifact not found" at T-5 was a read-mode issue (a Design artifact is read by file path); `project/Main.dc.html` and `project/Phone.dc.html` read and given to the Implementer, plus Santi's rendered screenshot. Santi, 2026-12-20: none of the annotation bits ship ("NEW" badges, "Options of the new filter:" row, "New · by comment, core fields only" eyebrow, "· Show" suffix).
- **Attempt 1**
  - files changed: `client/src/app/pages/workspace/results/{lead-decision-card.ts, lead-decision-cell.ts, results-table.ts, results-view.html, results-view.spec.ts, results-view.ts}` — +291/-61
  - Implementer verification: build OK (pre-existing budget warnings); tests 183 files, 3293 passed / 1 skipped; red vs HEAD view files 8 failed / 139 passed; falsifier 1 (no role check) 4 red; falsifier 2 (`min-w-[600px]` at 390) `mainScroll [633,390] … noHScroll false`; rendered 1280/390 light+dark via throwaway harness (deleted), Manrope loaded, contrast amber 4.51/6.23, indigo 8.06/5.62
  - evidence re-run (Leader inline): build OK; 183 files 3293 passed / 1 skipped; hex grep 0 → VERIFIED (rendered numbers not re-run)
  - Reviewer verdict: **FAIL** — (1) round-1 rows render no lead `td` when the column is on → body rows have one cell fewer than the header; screen readers announce status under "Needs your decision" (client/CLAUDE.md Accessibility, WCAG 1.3.1; LWC-R-6 "empty on a round-1 row"). Remediation: always render the lead `td` when `leadColumn()`; empty on rows without a round-2 block; spec asserts td count = th count. (2) `COLUMNS_LEAD` drops the sortable Result type header and the card-mode "Sort by" picker is hidden ≥896 px in lead mode → Lead/Admin lose Result type sort at desktop, unlisted/unapproved (KZ-changes--round-one-finish-all-fields-2). Remediation (a) keep the picker visible at every width in lead mode + spec, or (b) Santi's OK.
  - ADVISORY: card `loading` unbound — acceptable (page skeleton covers ring and card); `SORT_OPTIONS.slice(0, 11)` magic index; `CELL.*.replace(...)` fragile; `max-sm:[&_button]:h-11` reaches into `qa-multi-select`, uneven filter row on phone; popover option rows 34 px (shared `ui/**`, known gap vs LWC-R-7); 640–895 sort via picker only — acceptable (secondary-column pattern); T-5 restyles acceptable; amber contrast 4.51 has no margin.
  - runtime events: none
- **Attempt 2:** Leader chose remediation (a) for issue 2 (restores existing reachability, no new scope, no approval needed); Implementer respawned with the Reviewer report verbatim, effort high → xhigh.
- **Attempt 2** (effort xhigh)
  - files changed: `results-table.ts`, `results-view.spec.ts` (others carry attempt 1 unchanged). Issue 1: lead `td` always rendered when `leadColumn()`, empty on rows without a round-2 block. Issue 2: "Sort by" picker visible at every width in lead mode (Result type sort reachable), select capped `@min-[640px]:max-w-72`; `SORT_OPTIONS_LEAD` by value (advisory done).
  - mutations (red, reverted): lead `td` only on round-2 rows → `expected [ <td …(1)><a …(2)></a></td>, …(5) ] to have a length of 7 but got 6`; picker hidden ≥896 in lead mode → `expected 'flex flex-wrap items-center gap-x-3 g…' not to match /\bhidden\b/`
  - Not Done (verbatim, owed item): "Same column-shift problem at 640 to 895 px, left unchanged. The header there has 5 visible `th`. A round-2 row has 6 visible `td` …"
  - **continuations: 1** (640–895 px column shift). Leader decision: apply the existing "Answered by SP" secondary-column pattern — lead `td` `hidden` below 896 px; the same `qa-lead-decision-cell` merged into the title `td` (`lead-decision-merged`, `@min-[896px]:hidden`), round bound; round-1 nothing merged. Mutation (lead td visible at 640–895) → `expected … to have a length of 5 but got 6`; reverted. Geometry (throwaway harness, deleted): width 1248 → 7 th / 7,7,7 td; 700 → 5 / 5,5,5; 358 cards, no horizontal scroll from row content (pre-existing "Default order" picker button overflows 4 px with or without the column).
  - Removed/moved controls (KZ-changes--round-one-finish-all-fields-2), lead layout only: Result type text → title meta line; KP type/MELIA pill → line under it; Round pill → Status cell (Round never sortable); Result type sort → "Sort by" picker at every width; picker also gains "Needs your decision (most first / fewest first)".
  - evidence re-run (Leader inline): `npx ng build` OK; `npx ng test --watch=false` 183 files, 3298 passed / 1 skipped; hex grep 0 → **VERIFIED**
  - Reviewer verdict: **PASS** — "Both attempt-1 FAIL items are fixed at every width, and nothing that passed in attempt 1 has regressed." Header/body cell counts match at ≥896 (7/7), 640–895 (5/5), cards (chips in every round-2 card).
  - runtime events: none
- **spawns:** implementer (att. 1) 126 calls, 327955 tokens, ended complete; reviewer (att. 1) 19 calls, 83112 tokens, ended fail; implementer (att. 2) 64 calls, 170270 tokens, ended partial; implementer (att. 2 continuation) 33 calls, 126247 tokens, ended complete; reviewer (att. 2) not reported by host, ended complete
- **ADVISORY (final, not gating):** geometry specs are class-string checks — qatest walk should look at 390, 700 and 1248 px with mixed round-1/round-2 rows; `CELL_LEAD` built with `String.replace` on `CELL` (silent no-op risk); `lead` and `leadEmpty` hold the same class string; pre-existing "Default order" button overflows 4 px at 358 (kaizen/follow-up note); picker repeats header sorts in lead mode at ≥640 — check how it reads to a Lead on the walk. Card `loading` input unbound — accepted (page skeleton covers ring and card). Popover option rows 34 px (shared `ui/**`) — known gap vs LWC-R-7. Amber contrast 4.51 in light — AA with no margin.
- **Forward pointers → T-7:** walk at 390, 700 and 1248 px with a mixed round-1/round-2 timeline; check the sort picker duplication reads well to a Lead.
- **Requirements covered:** LWC-R-5, LWC-R-6, LWC-R-7, LWC-NFR-5
- **Status:** PASS (attempt 2, 1 continuation)
- **Final verification:** VERIFIED
- **Running totals vs budget:** tasks 6/7; LOC ≈ 2670 + 399 = **~3070** of ~3200; review rounds T-6 2 (budget 1 for non-SQL tasks — +1, within the raised LOC budget; noted)

### T-7 (HITL): qatest deploy, parity walk, docs — in progress

- **Date:** 2026-12-20 · Santi: "CUANDO TERMINES SUBES A DEV y apenas termine de reiniciar pruebas"
- **Deploy to dev (memory: dev merge via -dev copy):** work branch pushed (`origin/feat/lead-round-two-worklist-counts` at 3d8ee644); `feat/lead-round-two-worklist-counts-dev` from `origin/dev` with the 16 branch commits cherry-picked (6335ef01..3d8ee644). The T-3 commit conflicted in two test files (`worklist.store.spec.ts`, `openapi.e2e-spec.ts`); a scripted resolution failed (no Python on the host) and the cherry-pick was continued with the markers still in place — caught before any push and fixed in a separate commit on the -dev copy (`🔧 fix(results): resolve the cherry-pick conflict …`: keep `leadPending` in the filters fixture and the Lead pending OpenAPI case, drop a staging-only KP case the conflict pulled in). Checks on the -dev copy: server lint pass, build OK, `IMPORT OK`, unit 6858 passed / 6 failed (pre-existing Windows), e2e 68 files 1934/1934; client build OK, 186 files 3412 passed / 1 skipped. Merged `--no-ff` into `dev` (b17d1439) and pushed; GitHub run 50717627073 (qa-dev-cicd) queued. Served bundle before: `main-RFRHUZNN.js` (KZ-quick--remove-stale-clarification-labels-1 check pending).
- **Served bundle check (checklist 1):** qatest now serves `main-FBLMKOU3.js` (was `main-RFRHUZNN.js`); CI run 50717627073 success → walk is on the new build.
- **Walk so far (Leader in Santi's Chrome; Santi signed in himself — no credentials handled):**
  - As Admin (`admin@prms.pr`), timeline 55 "Round-1 second assessment test": card, column, filter shown; default sort applied (`sort=leadPending:desc` written to the URL); 0 comments in scope (card "0 of 0 decided").
  - As Admin, card per timeline: 50 → 0 pending, 5/5; 52 → 0, 1/1; 57 → 0, 0/0; 58 → 0, 7/7; 60 → 1 pending, 0/1; 62 → 0, 0/0; 51/53/54/56/59 → no card (no round-2 rows in scope).
  - Checklist 2 (hand count), partial: timeline 60 result 10332 — chip "1 disagreed"; opened as Admin acting Lead: 1 Round 1 comment on core field Evidence, "The program did not respond", page says "1 to decide" → **1 = 1, equal** (Q-5: `open` counts as disagreed). No TEST result with an accepted-unchanged or accepted-changed-only comment found on any round-2 timeline → the 3-result set is not available; test data owed.
  - Checklist 5 (Admin = Lead numbers): signed in as the Lead test account (Assessor MC): timeline 50 → 0 pending, 5/5 (Admin 5/5); timeline 58 → 0 pending, 7/7 (Admin 7/7) → **equal**. Timeline 58 (step closed) shows "Nothing left" on rows with 1–13 comments and total 7 — consistent with RA-1 (untouched comments on a closed step leave the total).
  - Blocker for checklist 3–4 as the real Lead: the Lead test account is not a member of timeline 60 (its picker lists 50, 51, 52, 56, 58 only); Santi asked to assign it first — the Assessors page shows a cycle-level Lead role (all result types, all programs) with no per-timeline control, so the timeline membership is set elsewhere (timeline setup). Owed: assign the Lead to timeline 60 (Admin), then Agree on the 10332 comment (do not Finish).
- **EXPLAIN statements (checklist 7):** generated from the shipped builders with `.toSQL()` and parameters inlined (timeline 60; page with `sort=leadPending desc` and `leadPending=disagreed,accepted_unchanged,none`; counters) — saved for Santi at the session scratchpad `explain-lead-pending.sql` (68,980 bytes); temporary generator spec deleted, tree clean. Santi runs them read-only.
- **Q-7 (relayed by Santi's coordinator session, 2026-12-20):** "a Lead who explicitly picks "Default order" keeps it on re-entry (do not reapply "most pending first")". Code change needed (T-4 behavior): store an explicit "sort chosen" marker in Results filter memory and skip the Lead default when set; size ≈ 20–30 LOC + 2 spec cases in `results-view.{ts,spec.ts}` / `results-filters-memory.ts`. Amends LWC-R-4 wording ("a Lead who chose another order" includes Default order). Waiting for Santi's direct OK before changing code.
- **TEST setup (Santi: "haz la configuración que se necesita", 2026-12-20):** as Admin, Cycle → "Round-1 Finish all fields walk" (timeline 60) → People → Lead assessors: added the Lead test account (Assessor MC). Lead assessors now 3. Membership is per timeline in the timeline's People panel, not on the Assessors page.
- **Walk as the real Lead (timeline 60, after the assignment):**
  - Checklist 5 (Admin = Lead): Lead sees card 1 pending, "0 of 1 decided", "1 the program disagreed", row 10332 chip "1 disagreed" — same as Admin → **equal**.
  - Checklist 4 (filter): `leadPending=none` → "0 of 1 match", card unchanged (1 / 0 of 1, "Filters do not change these numbers"); `leadPending=disagreed` → 10332 listed, card unchanged → **counters ignore filters; filter OK**. Default sort `leadPending:desc` written to the URL for the Lead.
  - Checklist 3 (decision lowers the count): **not done**. On 10332 the only undecided core item is this comment, so *Agree with the program* opens as **"Agree and finish"** ("Every core field will be approved, so the review finishes as Quality Assessed and becomes read only. This cannot be undone."). Cancelled without saving (page still "1 to decide"). Needs Santi's choice: finish 10332 on TEST, or create a result with ≥ 2 pending comments first.
- **Checklist 3 (Santi, "vamos con la 1"):** as the Lead, *Agree with the program* → **Agree and finish** on the 10332 Evidence comment (TEST; 10332 is now Quality Assessed on TEST, irreversible, accepted by Santi). Reload Results: card **0** pending, **"1 of 1 decided"**, "0 the program disagreed"; row 10332 "Nothing left"; "0 pending · 1 finished". Before: 1 pending, "0 of 1 decided" → **the decision lowered pending by 1 and raised decided by 1; total unchanged at 1 after Finish (S-1, RA-1)**. Filter `leadPending=none` now lists 10332, card unchanged.
- **Still open in T-7:** checklist 2 for accepted-unchanged and accepted-changed-only (no TEST data — Santi to create via Report emerging result, W1/W2); checklist 6 (row-27 case, not found on the timelines walked); checklist 7 (EXPLAIN — Santi, read-only, file handed over); checklist 8 (390 / 700 / 1248 px on the real page — owed); `docs/qa-context.md` line (LWC-R-9); Q-7 (awaiting Santi's direct OK); HITL merge gate + Yeck's OK for staging.
- **Checklist 7 substitute (Santi cannot run EXPLAIN now, 2026-12-20):** page-load timing measured in the browser on qatest timeline 58 (largest walked: 27 results, 16 round-2) as the Lead: first worklist request (`limit=25`, default sort) 132 ms; second request (`sort=leadPending:desc`, the Lead default) 113 ms, both including counters. No visible regression. EXPLAIN (index use) not run — owed or to be waived by Santi by name at the merge gate; qatest data is small, so the timing does not prove production-size cost.
- **Checklist 7 — EXPLAIN (Santi ran it read-only on the TEST QA database `qadb`, 2026-12-20; CSVs shared in chat):**
  - Page statement (timeline 60, `sort=leadPending desc`, filter all three kinds): every new subquery uses an index — `lp_prev` ref `uq_result_assessments_membership_step`; `assessment_comments` ref `idx_assessment_comments_assessment_field` (≈3 rows); `lp_dec` eq_ref `uq_comment_decisions_comment_role` (Using index); `lp_val`, `lp_item` eq_ref PRIMARY; `lp_fcv` eq_ref `uq_field_config_versions_cycle_number`; `lp_fcv_max` ref same index (26 rows, Using index); `lp_vlead` / `lead_row` / `lead_step` eq_ref; `sp_comment_responses` ref `idx_sp_comment_responses_comment` (1 row, filesort — existing `programStateSql`). The only full scans (`type ALL`, `assessment_comments`, 126 rows, joined to `chain_a`) are select ids 6–7: the existing Comments / Answered by SP chain subqueries, not this spec. Main table: ref on `uq_timeline_results_timeline_code_round` + filesort (sort by the computed sum).
  - Counters statement: same picture — all lead subqueries indexed, `Using temporary` on the group-by (as before).
  - DD-12 cost: the lead expressions appear ≈ 11 times in the page plan (select, three filter kinds, order by) — each is a handful of indexed lookups per row. With the timing (113–132 ms) → **NFR-4 met on TEST; no index missing.** Follow-up (not this spec): the pre-existing full scan of `assessment_comments` in the chain Comments subqueries.
- **Checklist 8 (widths), partial:** as the Lead on qatest timeline 58 (25 rows loaded, mixed round 1 / round 2), desktop window (2504 px): visible headers Code, Title, Comments, Answered by SP, Needs your decision, Status, Actions (7); **every row 7 visible cells**; 10 round-1 rows show an empty lead cell; no horizontal scroll; Manrope loaded. 390 / 700 px **not measured on qatest**: Chrome refused the window resize (stayed 2576 px) and the app cannot be framed (an iframe has no readable document — framing blocked), so no emulation route from the extension. Probe recorded; owed to Santi on a phone or Chrome DevTools device mode (390 px: card above the list, chips under each title, no sideways scroll, card links ≥ 44 px). T-6 harness geometry (358 / 700 / 1248) stands as pre-deploy evidence.
- **Docs (LWC-R-9):** `docs/qa-context.md` § QA flow step 3 gains the "Comments still to decide (Results page)" rule (source: Santi, 2026-12-20, checked on qatest the same day).
- **Q-7 approved by Santi ("SI DALE", 2026-12-20):** LWC-R-4 BUT clause amended in `requirements.md` ("Default order" chosen explicitly counts as a choice and is kept on re-entry); new task **T-8** added to `tasks.md` (owner-approved after the tasks gate); Implementer running.
- **Checklist 8, phone (Santi switched Chrome to a phone viewport, 2026-12-20):** qatest timeline 58 as the Lead at 393 px: document `scrollWidth 393 = clientWidth 393` (**no horizontal scroll**); no element of `main` past the right edge; Manrope loaded; Lead card top 564 px, table top 1106 px (**card above the list**); 25 rows, 15 round-2 rows, **15 visible merged chip blocks under the titles** (one per round-2 card). Card links not measurable here (0 pending → plain text); ≥ 44 px stands on the T-6 harness. 700 px not measured on qatest (T-6 harness only).

### T-8: Keep an explicit "Default order" choice (Q-7) — PASS

- **Date:** 2026-12-20 · approval: Santi "SI DALE" (Q-7 sizing accepted); LWC-R-4 BUT clause amended in `requirements.md` the same day
- **Attempts:** 1
- **Attempt 1**
  - files changed: `client/src/app/pages/workspace/results/results-filters-memory.ts` (`sortChosen = false`), `results-view.ts` (`sortBy()` / `setSort()` set it; `defaultLeadSort()` returns early when set), `results-view.spec.ts` (+2 cases)
  - marker life: set on any viewer pick (header, picker incl. Default order); cleared only in `claim()` (another user takes the memory); `apply()`, `syncUrl()` and the default's own `pushSort()` never set it
  - red run = falsifier (marker already coded): check removed → `× a Lead who picked "Default order" keeps it when coming back with no order in the URL` — `AssertionError: expected true to be false`; 1 failed / 153 passed; reverted
  - Implementer verification: build OK; 183 files, 3300 passed / 1 skipped
  - evidence re-run (Leader inline): build OK; 183 files, 3300 passed / 1 skipped → **VERIFIED**
  - Reviewer verdict: **PASS** — "The T-8 diff … does what LWC-R-4's amended BUT line asks … ISSUES: none." Named check LWC-R-4 as amended 2026-12-20: conforms.
  - runtime events: none
- **spawns:** implementer 38 calls, 108036 tokens, ended complete; reviewer not reported by host, ended complete
- **Not Done / Assumptions (verbatim, assumptions only):** "Returning from a result normally restores `place`. `apply()` skips the default whenever `place` is set (`!place && !sort`), so the bug only showed when `place` was empty. The test sets `memory.place = null` to model that." · "a URL with filters but no sort, after a prior pick, also skips the default. I read that as intended, since the viewer chose."
- **ADVISORY:** the picked-Default test reaches `place == null` by hand, not through a real navigation; a one-line note on how long `sortChosen` lives (until another user claims the memory) would help maintainers.
- **Requirements covered:** LWC-R-4 (amended BUT clause)
- **Final verification:** VERIFIED
- **Running totals vs budget:** tasks 7/8 coded (T-8 added by the owner); LOC ≈ 3070 + ~95 + docs ≈ **~3200** of ~3200 raised — at the line, not over; review rounds within
- **T-8 on qatest (2026-12-20):** `feat/lead-round-two-worklist-counts-dev` + T-8 and docs commits merged into `dev` (0dab87f8); client build + 186 files 3414 passed / 1 skipped on the -dev copy; served bundle `main-FBLMKOU3.js` → `main-LBY27AE7.js`. As the Lead on timeline 58: picker "Sort by: Needs your decision (most first)" (Lead default) → picked **Default order** (URL sort dropped) → Overview → back to Results by the sidebar: picker **"Sort by: Default order"**, no sort in the URL → **Q-7 behaves as amended**.
- **T-7 status:** `[~]` — owed: checklist 2 for accepted-unchanged and accepted-changed-only (no TEST data; Santi to create via Report emerging result, W1/W2); checklist 6 (row-27 case not found on the timelines walked — record "not found"); checklist 8 at 700 px on qatest (harness only); HITL merge gate (Santi's validation in his coordinator session, or a named waiver of the owed checks) and Yeck's OK for `staging`.
- **Checklist 2, accepted-unchanged case (walked 2026-12-21, 05:10–05:45 Rome, by Santi's coordinator session `onecgiar-qa-62` as Admin in Santi's browser; relayed to this session and recorded as reported — not re-observed here):**
  - Setup: test result 10349 ("[Sample] Lead count walk…", SP04, Other output, W1/W2) created and submitted on prtest; new batch "Lead count walk SP04" (timeline 62, SP04 only, Other output only); People: Test Assessor, Lead = the Lead test account; step dates shortened via Edit timeline (step 1 05:10–05:17, step 2 05:18–05:35, step 3 05:36–23 Dec).
  - Round 1 (acting Assessor): comment A on Result level (core), comment B on Result type (core); other 12 fields approved; Finish. Step 2 (Reporting QA view): A Accept, value not changed; B Disagree with a reason; 10349 unsubmitted and resubmitted unchanged. Step 3: brought into round 2 via the bring-in drawer card A (1 loaded).
  - Results, Admin, timeline 62: card "2 comments still need your decision", "0 of 2 decided", "1 the program disagreed", "⚠ 1 accepted, value unchanged"; row 10349 chips "1 disagreed" + "⚠ 1 accepted, unchanged"; default sort `leadPending:desc`.
  - Opened 10349 round 2 (acting Lead): Result level ⚠ Accepted, "Not changed since round 1", options Escalate to TPB / Not implemented; Result type "1 to decide" → **2 = 1 + 1, equal**.
  - Decision: *Not implemented* on comment A with a reason; result **not** finished. Reload: "1 comment still need your decision", "1 of 2 decided", disagreed 1, ⚠ 0, row chip "1 disagreed" only → **decision lowered pending by 1 and ⚠ to 0** (LWC-R-1 "Not implemented … lowers it the same way").
  - Not covered on qatest: **accepted-changed-only** — Other output's only core fields are Result level and Result type, which the program cannot change in Reporting without changing the result's nature; that case stays covered by the fake-world parity cases (design § 2.1 rows 10–11) only.
  - Miro R2-4 / R2-5 set to Done (coordinator session). 10349 and timeline 62 left untouched for later checks (not finished).
- **T-7 owed after this:** accepted-changed-only on real data (or a named waiver by Santi); 700 px on qatest (optional); HITL merge gate (Santi) and Yeck's OK for `staging`.
