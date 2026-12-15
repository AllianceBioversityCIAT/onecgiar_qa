# Count the Lead's round-2 work by result state — Execution Log

## HANDOVER (2026-12-15)

| Item | State |
|---|---|
| Code | Done: T-1, T-2 Reviewer PASS. Branch `feat/lead-round-two-counts` pushed (base `origin/staging` `fbd41d10`) |
| dev / qatest | Merged to dev (`76e0949b`); `qa-dev-cicd` green on that commit. **No migration** |
| qatest walk | **Passed 2026-12-15** except "escalated stays after TPB/PPU" (no TPB on timeline 58; see below). Check: `counters.roundTwoLead` present on any timeline (proves the MySQL statement runs — ONLY_FULL_GROUP_BY, DECIMAL sums); on timeline 58 a Lead finish moves a result from `notYetAssessed` to `validated` / `escalated`; an escalated one stays `escalated` after TPB/PPU act; filters do not change it. Results to be recorded below this table |
| Staging | **Not merged** — staging frozen until PR #23 (staging → main) is in main. Then, with Yeck's OK, **after QA-11**: `git merge --no-ff feat/lead-round-two-counts` into staging |
| Migration order on staging | This spec adds none. Order for the others: QA-11 **0024** → move-ahead-early step two **0025** → reopen-step-one **0026** |
| Conflicts | Same worklist files as QA-11 (`worklist.store.ts`, `worklist.service.ts`, `models/worklist.model.ts`, `test/support/in-memory-assessment.ts`, worklist/openapi e2e); both additive — resolve the trivial conflict when the second lands. dev already holds both with no text conflict |
| PROD | Its own release PR after staging (no external dependency) |
| Close-out | After staging: `/akili-archive changes/lead-round-two-counts` |
| Contacts | Coordination: `onecgiar-qa-a1` (Slack with Yeck). Front: Yeck (counts + pie, `front-contract.md`) |

### qatest walk results

**Partial, 2026-12-15 (~08:50 Bogotá)** — seen during the QA-11 read-only walk (timeline 57, round 1 only, dev `76e0949b`): every worklist response carried `counters.roundTwoLead` = `{ validated: 0, escalated: 0, notYetAssessed: 0 }` with status 200, next to the unchanged `pending` / `finished` / `total` / `autoValidated` / `byStatus`. So the new counters statement **runs on TEST MySQL** (the main SQL risk: ONLY_FULL_GROUP_BY, correlated sub-select, DECIMAL sums mapped to numbers).

**Timeline 58 walk — PASSED, 2026-12-15** (reported by `onecgiar-qa-a1`: admin acting as Lead, read from the app's own worklist responses; relayed, not observed by this session):

| Moment | `roundTwoLead` | `byStatus` (relevant) |
|---|---|---|
| Before | `{ validated: 0, escalated: 1 (10214), notYetAssessed: 15 }` | pending 15 · quality_assessed 5 · pending_tpb_review 1 |
| Action | 9410 (round 2, SP03 × Capacity sharing, not finished in R1 → scope all, 22 fields): "Approve all (22)" → "Validate and finish" → "Quality Assessed on 15 Dec" | — |
| After | `{ validated: 1, escalated: 1, notYetAssessed: 14 }` | pending 14 · quality_assessed 6 |
| With `origin=new` | Identical counters (filters do not change them) | — |

Non-zero buckets, a Lead finish moving one result from `notYetAssessed` to `validated`, an existing escalated one counted, and filters ignored: all confirmed on TEST MySQL.

**Not walkable on TEST yet:** "escalated stays after TPB/PPU act" (timeline 58 has no TPB assigned). Covered by the e2e on the fake (T-1) and the SQL spec pinning the `lead_assessors` read; re-check on the first timeline with a TPB.

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-round-two-counts` |
| Branch | `feat/lead-round-two-counts` (worktree `D:\PRMS\onecgiar_qa-qa03`), base `origin/staging` `fbd41d10` |
| Approval Mode | gated — Santi approved tasks and the start of `/akili-execute` on 2026-12-15 ("1") |
| Leader | Claude Opus 5.5 (T1) · Implementer `akili-implementer` · Reviewer `akili-reviewer` |
| Budget (design.md § 10) | 2 tasks · ~60 prod + ~200 test LOC · 2–3 review rounds; tripwire > 3 tasks, ~400 LOC, 5 rounds |
| Constraint | Push the branch only; no merge to dev or staging (staging frozen until PR #23 is in main; `onecgiar-qa-a1` coordinates) |

## Task Execution History

### T-1: Add `counters.roundTwoLead` to the worklist — PASS (2026-12-15)

- **Attempts:** 1
- **Attempt 1:** files changed: `server/src/assessment/{worklist.store.ts,worklist.service.ts,models/worklist.model.ts,AGENTS.md}`, new `server/src/assessment/worklist.store-round-two-lead.spec.ts`, `server/test/support/in-memory-assessment.ts`, `server/src/assessment/worklist.service.spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/assessment-round-two-scope.e2e-spec.ts` (key-only `:498`), `server/src/assessment/comments-export/comments-export.service.spec.ts` (key-only), `server/test/openapi.e2e-spec.ts`
  - Red: store spec `expected … to contain '\`lead_row\`.\`timeline_result_id\`'`; service `expected undefined to deeply equal { validated: 2, escalated: 4, …(1) }`; e2e `expected { validated: +0, escalated: +0, …(1) } to deeply equal { validated: 1, escalated: 1, …(1) }`. OpenAPI test written after the model (greenfield presence check, not seen red — accepted by the Reviewer)
  - Falsifiers (each red, reverted): (a) fake reads the current step → `escalated: 0` vs 1; (b) ended check dropped → fake `notYetAssessed: 1` vs 0 and SQL spec misses `` `ended_at` IS NULL ``; (c) `<> 'auto_validated'` → `worklist.store.spec.ts:179` red; (d) bucket in group-by → `:323` red; (e) `Number()` dropped → `"2"` vs 2
  - Implementer verification: full unit 5489 passed / 8 failed (7 environmental + one `qa-status.spec.ts:628` 5 s timeout under parallel load, passes alone 61/61); assessment + test 1812 passed; e2e 73/73; build clean; lint 0 errors
  - Evidence re-run (Leader inline): full `npx vitest run` → 5490 passed / 7 failed (the 7 environmental, pre-existing on staging `fbd41d10`); e2e worklist + round-two-scope + openapi → 73/73; build exit 0; no change under `server/drizzle` or `client` — **VERIFIED**
  - Reviewer (full, data/risk lenses): **PASS** — DD-1 buckets right in SQL and fake for every state; Lead row via `lead_assessors`, never the current step; group-by unchanged and nothing new bound; existing sums untouched; TPB/PPU-only and no-active-role covered; e2e cases separate every bucket; `assessment-round-two-scope.e2e-spec.ts:498` value `{0,1,0}` and `worklist.service.spec.ts:1447` `{0,1,1}` correct for their data
  - runtime events: none
- **Review intensity:** not skipped — overrides (b) response shape, shared statement
- spawns: implementer not reported by host (60 calls, ~182k tokens, ended complete); reviewer not reported by host (ended complete)
- **ADVISORY (4R, not gating):** RISK — the Lead-row sub-select appears four times per row; confirm on qatest (timeline 58) that the statement runs under ONLY_FULL_GROUP_BY and SUM returns a DECIMAL string; READABILITY — not_yet could read the sub-select once via `COALESCE(…,'') NOT IN (…)`; READABILITY — formatter reflow of `stepInForce` at `worklist.service.ts:236` (whitespace only); RELIABILITY — a `returned` Lead row maps to not_yet (impossible in round 2, per DD-1); READABILITY — repeat "status pending" in `front-contract.md`
- **Requirements covered:** RTL-R-1, RTL-R-2, RTL-R-3 (all scenarios and clauses), RTL-R-4 (OpenAPI), RTL-NFR-1..3
- **Decisions made:** `src/assessment/AGENTS.md` gained a `counters.roundTwoLead` row (docs, listed in Consumers)
- **Running totals vs budget:** tasks 1/2 · LOC ~70 prod + ~330 test · review rounds 1 — test LOC above the ~200 estimate; total ~400, at the tripwire line, not over

### T-2: Front contract note and full gates — gate evidence (written before the verdict)

- **Attempt 1:** files changed: `docs/specs/changes/lead-round-two-counts/front-contract.md` (new; written by the Leader — docs — audited by an independent Reviewer)
- **Full gates on HEAD (`8abc9ddf`):** `npm run test:e2e` → `Test Files 57 passed (57)`, `Tests 1680 passed (1680)`; `npx vitest run` → `Tests 7 failed | 5490 passed | 9 skipped (5511)` (T-1 re-run, same tree); `npm run build` → exit 0; `npm run lint` → one pre-existing warning (`schema.spec.ts:3779`)
- **Pre-existing failures:** the same 7 tests by name were shown failing on a pristine `origin/staging` `fbd41d10` worktree (`Tests 7 failed | 314 passed (321)`), recorded in `docs/specs/changes/result-origin-new-updated/execution.md` (T-4 entry, same base commit as this branch): `no-qa-tokens.spec.ts` ×5 (Windows `config\x` paths), `ai-contract.spec.ts` ×1 (manifest), `schema.spec.ts` 0019 backfill (`node:sqlite`)
- **Name cross-check:** note uses `roundTwoLead`, `validated`, `escalated`, `notYetAssessed`, `WorklistRoundTwoLeadModel` = `server/src/assessment/models/worklist.model.ts:192,215,268,272`
- **This branch's 7 failures by name** (from the T-1 re-run on `8abc9ddf`): `no-qa-tokens.spec.ts` › scans the real source tree · signs no token in server/src · reads secrets only in their config file · reads CLARISA_API_KEY only in config/catalogs.config.ts · reads SP_ACCESS_API_KEY only in config/sp-access.config.ts; `ai-contract.spec.ts` › every copied file matches the manifest of the synced worker commit; `schema.spec.ts` › committed migration 0019 … backfill, run as written over seeded rows
- **Reviewer (checklist): PASS** — names, buckets, rules and zeros in the note match the T-1 code; disqualifier satisfied by the staging proof on the same base commit
- **T-2 final: PASS (2026-12-15)** · Review intensity: not skipped — override (a) the note is an obligation the front executes · spawns: reviewer not reported by host (ended complete) · runtime events: none
- **Requirements covered:** RTL-R-4 (front contract note), RTL-NFR-2 (full suites)

## Summary

| Task | Result | Attempts | Commit |
|---|---|---|---|
| T-1 `counters.roundTwoLead` | PASS | 1 | `8abc9ddf` |
| T-2 front contract + full gates | PASS | 1 | T-2 commit |

- **Budget:** 2/2 tasks · ~70 prod + ~330 test LOC (~400, at the tripwire line, not over; test LOC above estimate) · 2 Reviewer verdicts (≤ 5).
- **Left for qatest (no local DB):** walk timeline 58 after its step-3 load (2026-12-15 18:00 Bogotá): the counters statement runs on MySQL (ONLY_FULL_GROUP_BY, DECIMAL sums), a Lead finish moves a result from notYetAssessed to validated/escalated, escalated stays after TPB/PPU.
- **Not merged:** branch pushed only; dev and staging merges are coordinated by `onecgiar-qa-a1` (staging frozen until PR #23 is in main).
