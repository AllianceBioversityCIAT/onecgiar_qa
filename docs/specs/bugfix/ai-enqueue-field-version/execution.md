# AI jobs read the assessor's field config version (F-027) — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Branch | `fix/ai-enqueue-field-version` (worktree `D:\PRMS\onecgiar_qa-ai-enqueue`) |
| Approval Mode | gated |
| Leader | Claude Code, `opus` (T1) |
| Implementer / Reviewer | `akili-implementer` (`sonnet`, T2) / `akili-reviewer` (`opus`, T3) |
| Started | 2026-12-02 |

### Run notes (2026-12-02)

- **Persona drift** (`akili doctor --agents`, v2.47.0): `leader.md` (primary-instructions, test-harness), `reviewer.md` (audit-checklist), `tester.md` (context-alignment, prove-behavior) outdated; `implementer.md` current. Not fixed on this spec branch (shared-file write discipline); pending for `staging`: `akili doctor --agents --fix`. Also flagged: `AGENTS.md:171` lists the retired `nestjs-expert` skill.
- **Environment:** `pnpm` is not on PATH; run as `npx -y pnpm@10.6.5 <script>`. Server dependencies installed in the worktree with `--frozen-lockfile` (no lockfile change).
- **Baseline failures before any change** (Windows environment, unrelated to this spec): `src/auth/no-qa-tokens.spec.ts` ×5 (backslash path separators) and `src/ai-suggestions/ai-contract.spec.ts` "every copied file matches the manifest of the synced worker commit" ×1. Verification counts as green when exactly these 6 fail.
- `pnpm test -- <filter>` does not filter here; targeted runs use `npx vitest run <path>`.

## 2. Task Execution History

### T-1: Return each re-enqueue membership's pin in the one store statement — PASS

- **Date:** 2026-12-02
- **Attempts:** 1
- **Skills:** nestjs-data, nestjs-testing (task list, no deviation). Effort: medium.
- **Attempt 1**
  - Files changed: `server/src/ingestion/loads.store.ts` (`AiJobMembership` + `pinnedVersion` / `pinnedVersionId`; statement moved into `buildAiJobMemberships(loadId)`, called by `listAiJobMemberships`; left join to the lowest-`step_position` `result_assessments` row via a correlated `min()` subquery on alias `lowest_step`; left join to `field_config_versions` on (`timeline_results.cycle_id`, pinned number)), `server/test/support/in-memory-loads.ts` (both fields, null unless the test world sets them on the result row), `server/src/ingestion/loads.store.ai-jobs.spec.ts` (new, 5 tests).
  - Red run (observed, against the unchanged SQL after a pure builder extraction):
    ```
     ❯ src/ingestion/loads.store.ai-jobs.spec.ts (5 tests | 5 failed) 40ms
         × is one select, keeping the load, pending and not-ended filters
         × selects the pinned number and the version row id next to the old columns
         × joins the assessment row of the LOWEST step of that membership, not any row
         × joins the version row on the membership cycle AND the pinned number
         × keeps the order by result code
    AssertionError: expected [ 'select' ] to have a length of 2 but got 1
    Expected: "left join `result_assessments` on (`result_assessments`.`timeline_result_id` = `timeline_results`.`id` and `result_assessments`.`step_position` = (select min(`step_position`) from `result_assessments` `lowest_step` where `lowest_step`.`timeline_result_id` = `timeline_results`.`id`))"
    Received: "select `result_code`, `result_type_key`, `snapshot_sk` from `timeline_results` where (`timeline_results`.`load_id` = ? and `timeline_results`.`status` = ? and `timeline_results`.`ended_at` is null) order by `timeline_results`.`result_code` asc"
     Test Files  1 failed (1)   Tests  5 failed (5)
    ```
    (The order-by test's red was the Implementer's own `asc` mismatch, fixed before green.)
  - Implementer verification: target spec 5/5; `pnpm lint` clean; `pnpm build` exit 0; full suite `6 failed | 4522 passed | 6 skipped` (the 6 baseline failures only).
  - Falsifiers (post-change, restored after): lowest-step condition dropped → 2 red; `cycle_id` dropped from the version join → 1 red ("joins the version row on the membership cycle AND the pinned number").
  - Evidence re-run (Leader inline): `npx vitest run src/ingestion/loads.store.ai-jobs` 5/5, `pnpm lint` clean, `pnpm build` exit 0 → **VERIFIED**.
  - Reviewer: **PASS** — one statement kept (NFR-3); lowest-step correlated join implements the first-row rule (design § 7.6 / DD-3); version join on cycle and number yields number-without-id for a missing version (FR-1 store half); schema premises re-checked (`field_config_version` NOT NULL, `uq_result_assessments_membership_step`, `uq_field_config_versions_cycle_number`, `timeline_results.cycle_id`); scope limited to the three named files.
  - runtime events: none
- spawns: implementer 34 calls, 108176 tokens, ended complete; reviewer 10 calls, 43066 tokens, ended complete
- **ADVISORY (4R, non-gating):**
  - Readability: `buildAiJobMemberships` is public only as a test seam (not on the `LoadsStore` port); a one-line comment would say so.
  - Reliability: `min(\`step_position\`)` is emitted unqualified inside the subquery; MySQL resolves it to `lowest_step` (inner scope first), correct but implicit. The TEST re-enqueue check remains the real proof.
  - Resilience: the in-memory fake reads the pin through a cast on the `TimelineResult` row; a typo in fixture prop names silently falls back to null (the latest path).
  - Risk: correlated subquery per membership is covered by the `(timeline_result_id, step_position)` unique key.
- **Forward pointer → T-3:** e2e fixtures that set a pin must use exactly `pinnedVersion` / `pinnedVersionId` on the result row of `InMemoryLoadsStore` (cast-read; a typo reads as null).
- **Not Done / Assumptions (Implementer, verbatim):**
  - The SQL is never run against MySQL (accepted risk in the brief). A green says the shape is right, not that MySQL returns the right row. This is a shape check, so I'd not call the evidence inconclusive.
  - The join relies on `uq_result_assessments_membership_step` (membership plus step is unique), so at most one assessment row matches per membership and the row count stays at one per membership.
  - The first falsifier attempt used a string replace that missed (CRLF) or broke syntax. I redid both with regex replaces and restored the file each time; the results above are from the redo.
  - The in-memory fake reads the pin from optional extra properties on the result row (cast type). There are no assessment tables in that world, and `TimelineResult` itself is not changed.
  - `ai-enqueue.service.ts` was not touched.
  (Assumptions only, no owed item, no blocker — not a continuation.)
- **Requirements covered:** FR-1 (first-row rule; missing-pin store half), NFR-3 (one statement).
- **Decisions:** builder extraction (`buildAiJobMemberships`) to read the SQL through `toSQL()` — implementer's choice of how "lowest" is expressed (correlated subquery), allowed by design § 7.6.
- **Final verification:** green (baseline 6 only).
- **Budget running totals:** tasks 1/3 · LOC ≈105 (55 prod/fake + ≈50 spec) of ~250 · review rounds 1/4.
