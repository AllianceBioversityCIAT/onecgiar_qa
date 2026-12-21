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
