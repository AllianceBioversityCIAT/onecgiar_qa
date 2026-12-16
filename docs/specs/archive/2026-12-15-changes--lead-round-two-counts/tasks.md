# Count the Lead's round-2 work by result state — Tasks

## Dependency graph

```
T-1 (roundTwoLead counters: store + service + fake + model + tests) → T-2 (front contract + full gates)
```

| Est. | Production LOC | Test LOC |
|---|---|---|
| T-1 | ~60 | ~200 |
| T-2 | 0 (docs) | 0 |
| **Total** | **~60** | **~200** |

## T-1: Add `counters.roundTwoLead` to the worklist

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** RTL-R-1 (Scenario: three outcomes — AND IT MUST count each membership at most once; Scenario: escalated stays escalated — BUT must NOT move to validated; Scenario: round-1 memberships / zeros), RTL-R-2 (Scenario: ended before the Lead finished; Scenario: Auto-validated; Scenario: ended after the Lead finished), RTL-R-3 (Scenario: filters and page; Scenario: other counters unchanged — BUT must NOT run more statements; Scenario: every response that carries counters), RTL-R-4 (OpenAPI part), RTL-NFR-1, RTL-NFR-2, RTL-NFR-3
- **Design refs:** design.md § 3, § 6, § 7, DD-1..DD-5; P-1..P-13
- **Scope:**
  - `server/src/assessment/worklist.store.ts`: in `buildCountQuery`, three selected aggregates `SUM(CASE WHEN <bucket> = … THEN 1 ELSE 0 END)` for validated / escalated / not_yet; bucket per DD-1 from `t.entryRound`, `t.status` (`= 'pending'`, never `<> 'auto_validated'`, P-13), `t.endedAt`, and the Lead row status by a correlated scalar sub-select of `result_assessments` (own alias) at `leadStepSql()`; literals via `sql.raw`, nothing bound in the select; **group-by unchanged** (DD-5). `WorklistStatusCount` gains optional `leadValidated?`, `leadEscalated?`, `leadNotYet?`; `countByStatus` maps them with `Number(...)`.
  - `server/src/assessment/worklist.service.ts`: `WorklistCounters.roundTwoLead: { validated; escalated; notYetAssessed }`; summed over all groups (absent = 0), independent of `tpbOnly` / `ppuOnly`; zeros in the no-active-role literal (`:350-358`).
  - `server/src/assessment/models/worklist.model.ts`: a nested `WorklistRoundTwoLeadModel` (three required numbers with descriptions) as `WorklistCountersModel.roundTwoLead`; description includes the "may add up to less" note (RTL-R-2) and the TPB/PPU-only note.
  - `server/test/support/in-memory-assessment.ts`: same bucket rule in TS from the membership's Lead-step assessment; group key unchanged; each group carries the three counts.
  - Key-only additions of `roundTwoLead` to the 6 exact-`counters` edit sites (P-6) and the typed fixture.
  - Not touched: `pending`, `finished`, `total`, `autoValidated`, `byStatus`, statuses, the page statement, `server/drizzle/**`, `client/**`.
- **Backend route:** lead `nestjs-data` · support `nestjs-feature`, `nestjs-testing` · test-first
- **Tests:**
  - Store SQL spec (new `server/src/assessment/worklist.store-round-two-lead.spec.ts`, style of `worklist.store-moved-early.spec.ts`): the count SQL contains the three `SUM(CASE` aggregates, reads the Lead row through `lead_assessors`, keeps `group by status_key, \`result_assessments\`.\`status\`` at the end, and with `hideAutoValidated: false` contains no `<> 'auto_validated'`; the mapper turns DECIMAL strings into numbers.
  - Service spec (`worklist.service.spec.ts`): sums across groups (absent = 0); TPB-only and PPU-only callers get the block; the no-active-role answer has zeros; filters do not change it.
  - e2e on the fake (`server/test/assessment-worklist.e2e-spec.ts` or a round-2 e2e such as `assessment-round-two-scope.e2e-spec.ts`): round-2 memberships with Lead rows `quality_assessed`, `escalated`, `pending`, none (open) → 1/1/2; then TPB and PPU finish the escalated one → still escalated 1; a round-2 one ended `released_qaed` with a pending Lead row → none; a round-2 `auto_validated` with no Lead row → none; round-1 rows → none; timeline with no round 2 → 0/0/0; `status=` / `programId` filters and `limit=1` → same block; existing counters values unchanged.
  - OpenAPI (`server/test/openapi.e2e-spec.ts`): `WorklistCountersModel.roundTwoLead` with three required numbers.
- **Verification:** `cd server && npx vitest run && npx vitest run --config ./vitest.config.e2e.ts test/assessment-worklist.e2e-spec.ts test/assessment-round-two-scope.e2e-spec.ts test/openapi.e2e-spec.ts && npm run build && npm run lint`. Known environmental unit failures on this Windows worktree (shown pre-existing on staging `fbd41d10` in `changes/result-origin-new-updated` execution.md): `no-qa-tokens.spec.ts` ×5, `ai-contract.spec.ts` ×1, `schema.spec.ts` 0019 backfill (`node:sqlite`).
- **Falsifier:** (a) read the current-step status (`a.status`) instead of the Lead row → after TPB/PPU finish, escalated drops to 0 → e2e red; (b) drop the `ended_at IS NULL` condition → the released round-2 row counts as not_yet → e2e red; (c) write the Auto-validated rule as `status <> 'auto_validated'` → `worklist.store.spec.ts:179` red; (d) add the bucket to the group-by → `worklist.store.spec.ts:323` red; (e) drop `Number()` on a SUM → service/mapper spec red on a string.
- **Red run:** predicted — greenfield artifact (observed in T-1): before the change `counters` has no `roundTwoLead` → `expected undefined to …`; quote the actual line.
- **Disqualifier:** an e2e that only seeds round-1 rows or only `pending` Lead rows (buckets coincide); a fake that reads the current step (it would pass while SQL is wrong in the other direction — the SQL spec must pin the `lead_assessors` read); editing any existing behaviour assertion (only key additions).
- **Consumers:** `server/src/assessment/worklist.service.spec.ts:296,536-541,1437`; `server/test/assessment-round-two-scope.e2e-spec.ts:498`; `server/test/assessment-worklist.e2e-spec.ts:187`; `server/src/assessment/comments-export/comments-export.service.spec.ts:49`; `server/src/assessment/worklist.store.spec.ts:175-179,323`; `scope-tpb.spec.ts`, `scope-ppu.spec.ts` (`countByStatus` stubs); `src/assessment/AGENTS.md` (counters row, docs); front (Yeck, not yet built).
- **Review:** full — response shape and a shared statement many counters read.
- **Done when:** all listed cases green; red observed and quoted; each falsifier executed and reverted; build green; no behaviour assertion edited; no file under `server/drizzle/` changed; page still four statements.
- **Skills:** nestjs-data, nestjs-feature, nestjs-testing, tdd

## T-2: Front contract note and full gates

- **Status:** [x]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** RTL-R-4 (front contract note), RTL-NFR-2 (full suites)
- **Design refs:** design.md § 6, § 8
- **Scope:** `docs/specs/changes/lead-round-two-counts/front-contract.md` for Yeck: `counters.roundTwoLead` shape and meanings, same scope as `total`, filters ignored, sum may be less than round-2 total (ended `released_qaed` / Auto-validated without a Lead finish), TPB/PPU-only callers see only escalated, escalated stays escalated after TPB/PPU. Cross-check names against the OpenAPI.
- **Backend route:** none — docs and gate run
- **Tests:** none new.
- **Verification:** `cd server && npm run lint && npm run build && npx vitest run && npm run test:e2e`; note names equal OpenAPI names.
- **Falsifier:** a note naming `round_two_lead` or `notYet` → the name cross-check fails.
- **Red run:** n/a (no test gate)
- **Disqualifier:** a failing suite called pre-existing without showing it fails on `origin/staging` too.
- **Consumers:** none (no shared symbol changed)
- **Review:** checklist — docs plus gate evidence.
- **Done when:** note written; full suites green except the documented environmental failures; branch ready to push.
- **Skills:** cognitive-doc-design, nestjs-testing

## Coverage (scenario / clause → task)

| Clause | Task |
|---|---|
| R-1 three outcomes; at most once; escalated stays (BUT not validated); round 1 none; zeros | T-1 |
| R-2 ended before Lead finish → none; Auto-validated → none; ended after finish keeps bucket; contract note | T-1 (behaviour, OpenAPI note) · T-2 (front note) |
| R-3 filters/page ignored; other counters unchanged; BUT no extra statement; every response (zeros) | T-1 |
| R-4 OpenAPI · front contract | T-1 · T-2 |
| NFR-1 four statements · NFR-2 no regression · NFR-3 no migration | T-1 (targeted) · T-2 (full suites) |
