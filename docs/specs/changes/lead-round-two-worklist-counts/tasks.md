# Lead round-2 count of core comments to decide — Tasks

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-round-two-worklist-counts` |
| Requirements / Design | `requirements.md`, `design.md` (JUDGMENT: APPROVED, `judgment.md`) |
| Branch / worktree | `feat/lead-round-two-worklist-counts`, `D:\PRMS\onecgiar_qa-lrc` |
| Flow | branch → `-dev` copy (cherry-pick onto `origin/dev`) → qatest walk (T-7) → `staging` with Yeck's OK (HITL merge gate: T-7) |
| Not touched (whole spec) | `client/src/app/pages/workspace/review/**`, `client/src/app/pages/workspace/cycle/**` (another session), `round-two-lead-summary.ts`, decision routes, `server/src/assessment/round-two-rules.ts` |
| Test limits | No local DB (org rule): store specs pin SQL **text** (`.toSQL()`); the counting **semantics** run in the service spec's in-memory fake world and, on real MySQL, only in the T-7 qatest walk |

## Dependency graph

```
T-1 → T-2 → T-3 ─┐
          T-4 ───┼→ T-6 → T-7
          T-5 ───┘
```
T-4 needs T-2's contract (types); T-5 is independent (pure components). T-1..T-3 are serial (same files: `worklist.store.ts`, `worklist.service.ts`).

---

## T-1: SQL builders for the pending kinds, in the page and counters statements
- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** LWC-R-1 (all scenarios and BUT/AND IT MUST: per comment; non-actionable, withdrawn, deleted, decided not counted; accepted changed; decision lowers; Q-1 approved; Ended review incl. BUT not decided on closed/upcoming), LWC-R-2 (totals; AND IT MUST total = sum), LWC-NFR-1 (no new statement), LWC-NFR-2
- **Design refs:** design § 2 (counting rule, decisions possible, total), § 5, § 7, DD-1..DD-8, DD-11, DD-12; P-1..P-9, P-12..P-14
- **Scope:** NEW `server/src/assessment/lead-pending.sql.ts` (builders, literals only); `worklist.store.ts`: export `leadRowStatusSql`, three columns in `buildPageQuery`, four `SUM` columns in `buildCountQuery`, `leadStepState` in `WorklistScope`; `worklist.service.ts`: compute `audienceStepState('lead_assessors', timing)` in the scope (no statement). Derived table if Drizzle allows (DD-12), else repeated expressions. Not touched: `worklist-cursor.ts`, `worklist.controller.ts`, `dto/**` (T-3), `program-side-state.sql.ts` (reused as is; never alias `assessment_comments`, RA-3).
  - Backend route: none — project conventions (`backend-routing.md` not read) · nestjs-data
- **Tests:** NEW `server/src/assessment/worklist.store-lead-pending.spec.ts` — SQL-text pins, one `it` per design § 2 condition: thread on `prevA` by `previous_membership_id` with no timeline filter; `withdrawn_at`/`deleted_at` IS NULL; `programStateSql` used (not raw `state`) for both kinds; actionable = assessed AND (core OR previous `end_reason = 'not_finished'`); accepted unchanged = core + `JSON_CONTAINS` negated with NULL = unchanged; `comment_decisions.role_code = 'LEAD_ASSESSOR'`; Lead validation `validated = 1`; "decisions possible" uses the step literal (in_progress / upcoming + `moved_early_at`), `status = 'pending'`, Lead row absent or `pending`, and **no** `ended_at`; null step literal renders "not possible"; Lead row reached via `lead_assessors` audience; counters group-by unchanged.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && npx tsc --noEmit -p tsconfig.json`; boot order: `node -e "import('./dist/app.module.js')…"` (new import between files, KZ-changes--sp-changed-in-reporting-1)
- **Falsifier:** replace `programStateSql()` with raw `assessment_comments.state` in the disagreed builder → the "program state" pin goes red; drop the `end_reason = 'not_finished'` branch → the scope-`all` pin goes red; add `ended_at IS NULL` → the "no ended_at" pin goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1): each new pin red before its builder exists (`buildPageQuery(...).toSQL().sql` lacks the clause). Quote the first red verbatim in `execution.md`.
- **Disqualifier:** a pin that matches a substring present in the SQL **before** the change (e.g. `withdrawn_at` already in other subqueries) — every pin must anchor on the new alias/column name; report the baseline grep of each pinned token on the pre-change SQL.
- **Consumers:** `worklist.store.spec.ts`, `worklist.store-round-two-lead.spec.ts` (group-by and SQL text pins — must stay green), `worklist.store-moved-early.spec.ts`, `worklist.store-moved-step-two.spec.ts`, `worklist.store-origin.spec.ts` (page SQL text); `git grep -n "leadRowStatusSql"` → `worklist.store.ts` only (export is additive).
- **Review:** full — the SQL is the whole parity promise; SQL-text pins cannot run it.
- **Done when:** builders and columns exist; all pins green and their falsifiers observed red; existing store specs green; boot import OK.
- **Skills:** nestjs-data, nestjs-testing, nestjs

## T-2: Service mapping, counters block, contract, parity world, statement count
- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** LWC-R-1 (row block per row; round-1 rows zero), LWC-R-2 (Progress scenario with filter on; No round 2 → zeros; AND IT MUST total = sum), LWC-R-8 (parity rows 1-29), LWC-R-9 (Swagger for row block and counters), LWC-NFR-1, LWC-NFR-3
- **Design refs:** design § 2.1 (29 rows), § 6, § 7, § 9; DD-1, DD-9
- **Scope:** `worklist.service.ts` (map `leadPending` per row, sum `leadComments` across groups, strings → numbers); `models/worklist.model.ts` (OpenAPI: `leadPending`, `leadComments`); the in-memory fake world of `worklist.service.spec.ts` gains the counting twin of design § 2 (fake only). Not touched: `dto/**`, sort/filter (T-3).
  - Backend route: none — project conventions · nestjs-feature
- **Tests:** `worklist.service.spec.ts`: one case per parity row 1-26 and 28-29 that the fake can express (row 27 is SQL/catalog-only: recorded as accepted gap), counters ignore a filter, total = sum, round-1 zero, no-round-2 zeros; extend the NFR-1 case at `worklist.service.spec.ts:926` ("fixed number of statements, the same at 30 and at 1,000 rows") so the new numbers are read with the same count; `server/test/openapi.e2e-spec.ts` updated for the two blocks.
- **Verification:** server command (T-1) + `cd server && pnpm test:e2e --reporter=dot`
- **Falsifier:** in the fake, count decided as "in scope AND not pending" (the pre-judgment rule) → parity rows 18 and 20 go red (total includes untouched comments on upcoming/closed steps); make the service issue a second counters read → the NFR-1 case goes red (statements differ from baseline).
- **Red run:** predicted — greenfield artifact (observed in T-2) for the new parity cases; NFR-1 baseline: run the existing case green first and quote its statement count.
- **Disqualifier:** parity cases that only exercise the fake twin prove the twin, not the SQL — record that the SQL ↔ twin equality is proven only by T-1 pins + T-7 walk. **Copied table check:** a row-by-row diff of design § 2.1 against the spec's case names, reported as `29 rows, 0 missing` (row 27 listed as accepted gap with its reason) — KZ-changes--round-one-finish-all-fields-1.
- **Consumers:** `git grep -n "roundTwoLead" -- server` → `worklist.model.ts`, `worklist.service{,.spec}.ts`, `comments-export.service.spec.ts`, `server/test/assessment-round-two-scope.e2e-spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/openapi.e2e-spec.ts` (counters shape pins — update where they deep-equal `counters`).
- **Review:** full — parity and the no-new-statement promise live here.
- **Done when:** blocks in every response; parity cases green with falsifiers observed red; `29 rows, 0 missing`; NFR-1 case green with the same statement count; e2e green.
- **Skills:** nestjs-feature, nestjs-testing, nestjs

## T-3: Filter and sort by pending
- **Status:** [x]
- **Size:** S
- **Depends on:** T-2
- **Requirements:** LWC-R-3 (Filter scenario incl. BUT not a round-1 row under "Nothing left"; OR within, AND with others; Unknown value → 400), LWC-R-4 (server sort, tie by code ascending, keyset paging), LWC-R-9 (Swagger for param and sort value)
- **Design refs:** design § 6, § 7; DD-12
- **Scope:** `dto/worklist.query.ts` (`leadPending` CSV values `disagreed|accepted_unchanged|none`; sort value `leadPending` with existing `dir`); `worklist.store.ts` (`filterWhere`, `sortExpression`, `WORKLIST_SORT_KEYS`, `NUMERIC_SORT_KEYS`); `worklist.service.ts` (parse). Not touched: `worklist-cursor.ts` (imports the keys).
  - Backend route: none — project conventions · nestjs-feature
- **Tests:** store SQL-text pins for the filter (`OR` of kinds, `entry_round = 2` on `none`) and sort; service spec: filter combos on the fake world (10332/8634/10214 fixture of LWC-R-3), keyset second page continues after a tie; controller/DTO 400 on unknown value (e2e).
- **Verification:** server command + `pnpm test:e2e --reporter=dot`
- **Falsifier:** drop `entry_round = 2` from `none` → a round-1 fixture row appears under *Nothing left to decide* (red); omit `leadPending` from `NUMERIC_SORT_KEYS` → cursor value is a string and the second-page case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3); 400 case: observe the unknown value accepted (200) before the DTO change.
- **Disqualifier:** a filter test whose fixture has no round-1 row cannot see the `entry_round` defect — the fixture must hold one.
- **Consumers:** `git grep -ln "WORKLIST_SORT_KEYS\|'answered'" -- server/src` → `dto/worklist.query.ts`, `worklist-cursor.ts`, `worklist.store{,.spec}.ts`, `worklist.service.spec.ts` (sort-key list pins).
- **Review:** checklist — follows the existing filter/sort pattern.
- **Done when:** filter and sort work in spec and e2e; falsifiers observed red; Swagger lists both.
- **Skills:** nestjs-feature, nestjs-testing

## T-4: Front contract, store, filter memory, default sort
- **Status:** [x]
- **Size:** S
- **Depends on:** T-2 (contract), T-3 (param names)
- **Requirements:** LWC-R-3 (front sends the filter), LWC-R-4 (default `leadPending` desc for Lead/Admin with round 2 and no sort in URL or memory; BUT not for Assessor/TPB/PPU nor a Lead who chose another order), LWC-NFR-3 (missing keys = no card, no column)
- **Design refs:** design § 8 (visibility signal), § 9; DD-9
- **Scope:** `client/src/app/core/api/assessment.models.ts`; `pages/workspace/results/results-store.ts`, `results-filters-memory.ts`, `results.mapper.ts`, `results-view.ts` (filter state + default sort only; no template). Not touched: `review/**`, `cycle/**`, `round-two-lead-summary.ts`.
  - Design route: n/a — no visual change in this task
- **Tests:** `results-view.spec.ts` (default sort per role; URL/memory sort wins; filter in the request), `results.mapper.spec.ts` (row block mapping, missing block → null).
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** apply the default sort without checking the role → the Assessor default-sort case goes red; treat a missing block as zeros → the "older server" case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** a default-sort test that sets the sort in memory first cannot see the default — the fixture must start empty.
- **Consumers:** `git grep -n "roundTwoLead" -- client` → `assessment.models.ts`, `results-view.{ts,html,spec.ts}`, `round-two-lead-summary{,.spec}.ts`, `review.mapper.ts`, `review-view.accepted-unchanged.spec.ts` (type additive; review files untouched); `git grep -ln "'answered'" -- client/src` → `results-table.ts`, `results-view{,.spec}.ts`, `assessment.models.ts`, `request-safety.interceptor.spec.ts`, `ui/badge/qa-badge.ts`, `ui/ui-gallery.ts`, `ui/ui-kit.spec.ts`, `pages/sp/sp-comment-thread.ts` (sort-key union — compile gate).
- **Review:** checklist — state plumbing.
- **Done when:** build + tests green; falsifiers observed red.
- **Skills:** angular-developer

## T-5: Card and cell components
- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** LWC-R-5 (Card, All done, States; links emit filter value), LWC-R-6 (chips, "Nothing left", "Nothing to decide · check the changes", empty on round 1; AND IT MUST text plus color, AA), LWC-NFR-5
- **Design refs:** design § 8, DD-10; mockup https://claude.ai/artifact/6sogigWu21k2wG4jwhRUV5
- **Scope:** NEW `pages/workspace/results/lead-decision-card.ts` (+ `.spec.ts`), NEW `lead-decision-cell.ts` (+ `.spec.ts`). Tokens only (`--st-indigo-*`, `--st-editing-bg` + `--warning`, `--st-approved-*`, `--text-3`); ⚠️ icon as `review-accepted-unchanged.ts` (copied markup, file not imported or edited).
  - Design route: impeccable-bridge · page mode product UI · platform web · evidence: impeccable critique against *Main* and *Phone* artboards recorded in `execution.md`
- **Tests:** card: 5/4/14/23 → "9", "14 of 23 decided", `aria-valuenow` 61, link click emits `disagreed`; 0 pending → links not buttons; skeleton input. Cell: each of the four outputs + round-1 empty.
- **Verification:** client command
- **Falsifier:** render the progress from `pending/total` instead of `decided/total` → the "14 of 23" / 61 case goes red; color-only chip (no count text) → text assertion red.
- **Red run:** predicted — greenfield artifact (observed in T-5).
- **Disqualifier:** jsdom cannot measure contrast or layout — AA and spacing are proven only by the T-6 impeccable review, not by these specs.
- **Consumers:** none (new files).
- **Review:** checklist — presentational components.
- **Done when:** specs green with falsifiers observed red; no hex in the files (`grep -n "#[0-9A-Fa-f]\{6\}"` → 0).
- **Skills:** angular-developer, tailwind-design-system, spartan, impeccable-bridge

## T-6: Wire card, column, filter and phone layout into Results
- **Status:** [x]
- **Size:** M
- **Depends on:** T-4, T-5
- **Requirements:** LWC-R-5 (placement beside the ring; Hidden scenario for Assessor/TPB/PPU/Program, no round 2, older server), LWC-R-6 (column + sortable header), LWC-R-7 (phone: card above list, chips in each card, filter reachable, 44 px targets, no horizontal scroll at 390 px), LWC-NFR-5
- **Design refs:** design § 8; mockup artboards *Main*, *Phone*
- **Scope:** `results-view.html`, `results-view.ts` (card placement, `qa-multi-select` "Needs your decision"), `results-table.ts` (column, phone row). Not touched: `round-two-lead-summary.ts`, `review/**`, `cycle/**`, `client/src/app/{spartan,ui,theme}/**`.
  - Design route: impeccable-bridge · page mode product UI · platform web · evidence: impeccable review of the running page vs mockup at desktop (1280) and 390 px, both themes, recorded in `execution.md`
- **Tests:** `results-view.spec.ts`: card/column shown for Lead and Admin, hidden for Assessor, TPB, PPU, missing block, no round 2; card link sets the filter; header click sorts `leadPending`.
- **Verification:** client command + rendered check: `npm start -- --port 4300`, measure at 1280 and 390 px (document `scrollWidth <= clientWidth`, chip/card bounding rects inside their container, touch targets ≥ 44 px), production fonts loaded.
- **Falsifier:** remove the role check → Assessor case red; set the column `min-width` so the table exceeds 390 px without its scroll box → the `scrollWidth` check fails.
- **Red run:** predicted — greenfield artifact (observed in T-6).
- **Disqualifier:** a layout check run with fallback fonts or at one width only is not evidence (rendered-measurement checklist: two widths, fonts loaded, geometry not classes).
- **Consumers:** `results-view.spec.ts`, `results-table.ts` header/column list pins (`git grep -n "key: 'answered'" -- client` → `results-table.ts`).
- **Review:** full — visible surface, role gating, responsive.
- **Done when:** specs green; impeccable review with no P1/P2 left at both widths; measurements recorded.
- **Skills:** angular-developer, tailwind-design-system, spartan, impeccable-bridge

## T-8: Keep an explicit "Default order" choice (Q-7)
- **Status:** [x]
- **Size:** S
- **Depends on:** T-4, T-6
- **Requirements:** LWC-R-4 BUT clause as amended 2026-12-20 (Q-7, Santi: a Lead who explicitly picks "Default order" keeps it on re-entry)
- **Design refs:** design § 8 (default sort); T-4 entry in `execution.md` (memory stores `null` for both "chose default" and "never chose")
- **Scope:** `client/src/app/pages/workspace/results/results-filters-memory.ts` (an explicit "sort chosen" marker), `results-view.ts` (set it when the viewer picks any order, Default included; `defaultLeadSort()` skips when it is set), `results-view.spec.ts`. Not touched: server, `results-table.ts` template, `review/**`, `cycle/**`.
- **Tests:** a Lead picks "Default order", leaves and comes back with no URL sort → no `leadPending` default; a Lead who never chose still gets it; an Assessor unchanged.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** ignore the marker in `defaultLeadSort()` → the "picked Default order" case goes red.
- **Red run:** predicted — the new case red before the marker exists.
- **Disqualifier:** a case that sets the sort in the URL cannot see the memory path — the return must carry no sort in the URL.
- **Consumers:** `results-view.spec.ts` default-sort cases (T-4) stay green.
- **Review:** checklist — state plumbing.
- **Done when:** build + tests green; falsifier observed red.
- **Skills:** angular-developer
- **Origin:** Santi approved 2026-12-20 ("SI DALE") after the sizing (~20–30 LOC + 2 cases); added after the tasks gate by the owner.

## T-7 (HITL): qatest deploy, parity walk, docs
- **Status:** [ ]
- **Size:** S
- **Depends on:** T-1..T-6
- **Requirements:** LWC-R-8 (qatest walk scenario), LWC-R-1 (Decision lowers the count — on real data), LWC-R-9 (`docs/qa-context.md`), LWC-NFR-4 (EXPLAIN, no visible regression)
- **Design refs:** design § 2.1 (rows 27-29 deviations), DD-12
- **Scope:** `<branch>-dev` copy cherry-picked onto `origin/dev`, merge to `dev` (memory: dev merge via -dev copy); qatest walk; `docs/qa-context.md` § QA flow step 3 one line (source: Santi, walk date).
- **Checklist:**
  1. Before walking, check the served `main-*.js` changed (KZ-quick--remove-stale-clarification-labels-1).
  2. As a Lead on a round-2 timeline: pick 3 results (disagreed, accepted unchanged, accepted changed only); open each; count by hand; compare with chips. Record `3/3 equal` or the mismatch.
  3. Choose *Agree with the program* on one pending comment; reload Results → card −1, X +1. **Do not finish** the result if it must stay for later checks (Finish ends the Lead review).
  4. Filter each value; sort by the column; confirm counters do not change with filters.
  5. As Admin (no acting role): same numbers as the Lead.
  6. Look for a row-27 case (field in config, absent from the page); record found / not found.
  7. EXPLAIN of the page statement (Santi, read-only, via the usual DB client) shows index use on `assessment_comments` and `comment_decisions`; page load time vs before recorded.
  8. Phone 390 px on a real device or devtools: no horizontal scroll.
- **HITL access & impact:** Santi's own qatest login (no credentials in chat); step 3 leaves one Agree decision on TEST data (acceptable, TEST).
- **Verification:** the checklist results in `execution.md`.
- **Falsifier:** a hand count that differs from the chips on any result → not done; reopen T-1/T-2.
- **Red run:** n/a (no test gate).
- **Disqualifier:** a walk on a stale bundle, or on results with no comments in the two kinds, proves nothing.
- **Consumers:** none (no shared symbol changed).
- **Review:** checklist — HITL record.
- **Done when:** checklist recorded; HITL merge gate cleared (or waived by Santi by name with the owed checks listed); Yeck's OK for `staging`.
- **Skills:** none (manual)

---

## Coverage (scenario and clause → task)

| Requirement clause | Task |
|---|---|
| R-1 Mixed result; BUT non-actionable/withdrawn/deleted/decided; AND IT MUST per comment | T-1 (SQL), T-2 (semantics) |
| R-1 Accepted, field changed | T-1, T-2 |
| R-1 Decision lowers the count | T-2 (fake), T-7 (real) |
| R-1 Approved accepted-unchanged (Q-1) | T-1, T-2 |
| R-1 Ended review; AND when finished stays decided; BUT not decided on closed/upcoming | T-1, T-2 (rows 17-22) |
| R-2 Progress; AND IT MUST total = sum; No round 2 | T-2 |
| R-3 Filter; BUT no round-1 under Nothing left; Unknown value 400 | T-3 (server), T-4 (front sends) |
| R-4 Default order; BUT not other roles / chosen order | T-3 (sort), T-4 (default) |
| R-5 Card; All done; Hidden (BUT); States | T-5 (component), T-6 (placement, hidden) |
| R-6 Column; AND IT MUST text + color, AA | T-5, T-6 (AA via impeccable) |
| R-7 Phone | T-6, T-7 |
| R-8 Parity (29 rows; qatest walk) | T-2 (`29 rows, 0 missing`), T-7 |
| R-9 Swagger / qa-context | T-2, T-3 (Swagger), T-7 (qa-context) |
| NFR-1 statements | T-1, T-2 |
| NFR-2 one rule | T-1 |
| NFR-3 additive | T-2, T-4 |
| NFR-4 latency / EXPLAIN | T-7 |
| NFR-5 copy, AA, tokens | T-5, T-6 |

**Estimate:** ~750 LOC production + ~850 LOC tests (design budget). **PR strategy:** one branch, two review blocks — server (T-1..T-3) and front (T-4..T-6); the staging merge is one `--no-ff` merge after T-7.
