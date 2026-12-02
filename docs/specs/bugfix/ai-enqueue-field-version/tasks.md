# AI jobs read the assessor's field config version (F-027) — Tasks

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Depth | Lite (Bug Mode) |
| Branch | `fix/ai-enqueue-field-version` (worktree `D:\PRMS\onecgiar_qa-ai-enqueue`) |
| Budget | 3 tasks · ~250 LOC · 4 review rounds (design § 10) |
| Verification base | `cd server && pnpm lint && pnpm build && pnpm test` (+ `pnpm test:e2e` where named) |

## Dependency graph

T-1 → T-2 → T-3

## T-1: Return each re-enqueue membership's pin in the one store statement

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (Scenario: A result already started keeps its pinned version — the *first row* rule; Scenario: Pinned version with no version row — the store half: number without id), NFR-3 (re-enqueue: one store statement)
- **Design refs:** design § 5, § 7.6, § 9, DD-3; P-7, P-8, P-11
- **Scope:**
  - `server/src/ingestion/loads.store.ts`: `AiJobMembership` gains `pinnedVersion: number | null` and `pinnedVersionId: number | null`. `listAiJobMemberships` stays ONE statement: the lowest-`step_position` assessment row of each membership, left-joined to `field_config_versions` on (membership's cycle, number).
  - `server/test/support/in-memory-loads.ts`: same fields, null unless the test world sets them on the result.
  - New `server/src/ingestion/loads.store.ai-jobs.spec.ts`: SQL-shape test in the style of `loads.store.reporting-state.spec.ts`.
  - Not touched: the schema, `ai-enqueue.service.ts`, the assessment module.
  - Backend route: nestjs-data (persistence) · stack nestjs · test-first: no.
- **Tests:** the SQL-shape spec asserts:
  - one statement;
  - the filters `load_id`, `status = 'pending'`, `ended_at IS NULL` are kept;
  - the assessment join takes the lowest step of that membership (not the caller's step, not any row);
  - the version join keys on the cycle and the pinned number;
  - the two new columns are selected.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test -- loads.store`
- **Falsifier:** drop the lowest-step condition from the join (any assessment row) → the "lowest step" assertion goes red. Join `field_config_versions` on number only, without the cycle → the cycle-key assertion goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1): against the current statement, the new spec fails on the missing assessment join and columns. Quote the red verbatim in `execution.md` before changing the statement.
- **Disqualifier:** a test that asserts only that some SQL string contains `result_assessments`. It must pin the lowest-step rule and the cycle key, or a wrong join passes. The SQL is never run against MySQL here (accepted risk, requirements defect table): a green says the shape is right, not that MySQL returns the right row.
- **Consumers:** `loads.store.ts:121,236,641`; `server/test/support/in-memory-loads.ts:265`; `server/src/ingestion/ai-enqueue.service.spec.ts:54` (its mock returns the old shape; T-2 updates it); `ai-enqueue.service.ts:178` (reads it in T-2).
- **Review:** checklist — one statement and its shape test, no behavior yet.
- **Done when:** the spec is green after an observed red; `pnpm build` is green; the in-memory store returns both fields.
- **Skills:** nestjs-data, nestjs-testing

## T-2: Resolve fields by the reviewer's version and log skip reasons (regression)

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:**
  - FR-1, every scenario and clause: *Opened before every version* (THEN jobs, AND `skippedTypes=0`/`outcome=ok`, BUT not "no version" because of the opening time); *Pinned kept* (THEN N's fields, AND unstarted gets N+1, AND IT MUST match the read route for round 1 and round-2 first reviewer); *Pinned version with no version row* (THEN no job and counted per resolution, BUT no fallback).
  - FR-2, every clause (two lots, `skipReasons` adds up to `skippedTypes`, BUT no codes/values/messages, AND IT MUST not fail the lot or load).
  - FR-3 (re-enqueue goes through the same resolution).
  - NFR-1, NFR-2, NFR-3 (read counts).
- **Design refs:** design § 7.1–7.5, DD-1, DD-2, DD-4, DD-5; P-1..P-5, P-9, P-14
- **Scope:**
  - `server/src/ingestion/ai-enqueue.service.ts`:
    - resolution keys `latest:<type>` → `currentFor`, `pinned:<type>:<id>` → `versionItems`, `missing:<type>:<number>` → skip without a read;
    - the `AiTally` cache entry holds fields or a reason;
    - errors are mapped to reasons;
    - `skipReasons` is added to both log lines.
  - `effectiveFor` is no longer called from ingestion.
  - `server/src/ingestion/ai-enqueue.service.spec.ts`: regression and cases below; its `listAiJobMemberships` mock gains the pin fields.
  - Not touched: `field-config*`, `versionFor`, `load-runner.ts` beyond what the `AiTally` type change forces, the job message.
  - Backend route: nestjs-feature (service logic), nestjs-testing · stack nestjs · test-first: yes.
- **Tests (unit):**
  1. **Regression:** the fake `FieldConfigEffective.effectiveFor` throws `FieldConfigNoVersionError` (timeline opened before every version), while `currentFor` answers a version with 2 eligible fields; lot of 3 pending memberships → 6 jobs, line `skippedTypes:0`, `outcome:'ok'`. Same through `requeue`.
  2. Pinned N vs latest N+1 → the pinned membership gets N's fields, the unstarted one N+1's.
  3. `pinnedVersion` set, `pinnedVersionId` null, two memberships → no job for them, no read; `skipReasons` `pinned_version_missing=1`.
  4. Cycle with no version: `currentFor` throws `FieldConfigNoVersionError`; two lots of one load → both lines carry `no_version=<n>`; no line contains a result code or message; `enqueueLot` resolves.
  5. Read counts: `currentFor` called once per type per load across two lots; `versionItems` once per distinct (type, pin); `effectiveFor` never.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test`
- **Falsifier:**
  - Revert `fieldsOf` to `effectiveFor` → test 1 goes red (0 jobs).
  - Resolve pinned memberships with `currentFor` → test 2 red (gets N+1's extra field).
  - Fall back to latest on a missing id → test 3 red.
  - Cache `null` without the reason → test 4 red on the second lot's line.
- **Red run:** test 1 is the regression. Write it first, run it on the unchanged service, and quote the red verbatim in `execution.md` (predicted: expected 6 jobs, got 0 — greenfield test, observed in T-2). A red from setup or a mock throw unrelated to `effectiveFor` is not the red.
- **Disqualifier:** a fake whose `effectiveFor` and `currentFor` return the same thing (the bug cannot show). Assertions on the publisher mock call count alone, without the job keys. A log assertion that only checks `skippedTypes` without `skipReasons`.
- **Consumers:** `load-runner.ts:26,126,220` (`AiTally`); `ai-enqueue.service.spec.ts`; `server/test/ingestion-ai-jobs.e2e-spec.ts` (log/route, run in T-3); `server/src/ingestion/AGENTS.md:58` (updated in T-3).
- **Review:** full — the core of the fix; version choice and the cache across lots are easy to get subtly wrong.
- **Done when:** red observed and quoted for test 1; tests 1–5 green; each falsifier executed against the post-change code and observed red; lint and build green; no `effectiveFor` call left in `server/src/ingestion/`.
- **Skills:** nestjs-feature, nestjs-testing, tdd

## T-3: Prove the re-enqueue route recovers a load, document the line, plan the prod recovery

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-2
- **Requirements:** FR-3 (Scenario: Recovering load 1 — THEN `expected` = sum, AND same keys on repeat, BUT no membership/assessment change); FR-1 regression through HTTP; P-12 settling check.
- **Design refs:** design § 4, § 6; P-10, P-12
- **Scope:**
  - `server/test/support/fake-ai-jobs.ts`: `FakeFieldConfigEffective` can make `effectiveFor` answer "no version" while `currentFor` answers; `versionItems` answers per version id.
  - `server/test/ingestion-ai-jobs.e2e-spec.ts`: a late-publication case.
  - `server/src/ingestion/AGENTS.md:58`: the `ai_enqueue` line gains `skipReasons`.
  - Post-deploy runbook note in `execution.md`.
  - Backend route: nestjs-testing · stack nestjs · test-first: yes.
- **Tests (e2e):**
  - A load with pending memberships where `effectiveFor` says "no version" → `POST .../ai-jobs` answers `expected > 0`, `sent == expected`.
  - A second POST sends the same job keys.
  - The membership statuses and assessment rows read before and after are equal.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test && pnpm test:e2e`
- **Falsifier:** with the fake changed and the service temporarily reverted to `effectiveFor` (or run on T-1's tree), the new e2e case goes red with `expected: 0`.
- **Red run:** predicted — greenfield artifact (observed in T-3). Quote it in `execution.md`.
- **Disqualifier:**
  - A fake left answering `currentFor` with `effectiveFor`: the case is green before and after the fix (P-10).
  - Comparing only `expected` without the job keys on the repeat.
- **Manual (after deploy, Santi/Cris), not a gate for merge:**
  1. Warn MG.
  2. `POST /api/v1/timelines/2/loads/1/ai-jobs`.
  3. Read the `ai_enqueue route=requeue` line (`jobs>0`, `outcome=ok`) and `GET` the run status.
  4. Confirm P-12 (timestamps) from prod and record the result in `execution.md`.
- **Consumers:** `ingestion-ai-jobs.e2e-spec.ts`; `server/test/support/ingestion-app.ts:302,368` (wires the fake).
- **Review:** checklist — test, fake and doc only.
- **Done when:**
  - the red was observed and quoted;
  - e2e is green;
  - the existing e2e cases are still green;
  - `AGENTS.md` matches the shipped line;
  - the runbook is written.
- **Skills:** nestjs-testing

## Coverage (scenario and clause)

| Requirement clause | Task |
|---|---|
| FR-1 opened-before THEN / AND / BUT | T-2 (unit 1), T-3 (e2e) |
| FR-1 pinned kept THEN / AND / AND IT MUST | T-1 (first-row SQL), T-2 (unit 2) |
| FR-1 missing pin THEN / BUT | T-1 (number without id), T-2 (unit 3) |
| FR-2 THEN / BUT / AND IT MUST | T-2 (unit 4) |
| FR-3 THEN / AND / BUT | T-3 (e2e) |
| NFR-1, NFR-2 | T-2 (unit 4) |
| NFR-3 | T-1 (one statement), T-2 (unit 5) |
| Prod outcome, P-12 | T-3 manual |
