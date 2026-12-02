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

### T-2: Resolve fields by the reviewer's version and log skip reasons (regression) — PASS

- **Date:** 2026-12-02
- **Attempts:** 1
- **Skills:** nestjs-feature, nestjs-testing, tdd (task list, no deviation). Effort: **high** (deviation from the `medium` default — reason: the version choice and the tally cache across lots are easy to get subtly wrong, per the task's own Review note). Model: T2 `sonnet`, no escalation.
- **Attempt 1**
  - Files changed: `server/src/ingestion/ai-enqueue.service.ts` (resolution keys `latest:<type>` → `currentFor`, `pinned:<type>:<versionId>` → `versionItems`, `missing:<type>:<number>` → skip with no read; `AiTally.fieldsByType` → `AiTally.resolutions: Map<string, {fields} | {reason}>`; `reasonOf` maps errors to `no_version` / `type_not_in_timeline` / `timeline_not_found` / `error`; `skipReasons` (`reason=count`, comma-joined, omitted when nothing skipped) on the lot and requeue lines; optional `Pinnable` fields on `sendFor`, `AiLotMembership` unchanged; `effectiveFor` no longer called), `server/src/ingestion/ai-enqueue.service.spec.ts` (spec-local `DisagreeingFieldConfig` fake; pin fields on `member()` and the `listAiJobMemberships` mock; tests 1–5 + an error→reason mapping test). `load-runner.ts` unchanged (only `new AiTally()`).
  - Red run (test 1 written first, unchanged service):
    ```
    FAIL ... > regression: a timeline opened before every version still gets its jobs (lot and requeue)
    AssertionError: expected [] to have a length of 6 but got +0
    - Expected
    + Received
    - 6
    + 0
     ❯ src/ingestion/ai-enqueue.service.spec.ts:326:28
        326|     expect(publisher.sent).toHaveLength(6);
    ```
  - Implementer verification: target spec 17/17; `pnpm lint` clean; `pnpm build` ok; full unit `6 failed | 4528 passed | 6 skipped` (baseline 6 only); `pnpm test:e2e` 48 files / 1406 tests passed (no e2e file edited).
  - Falsifiers (post-change, restored, file identical to backup after): (1) resolution via `effectiveFor` → 5 red, test 1 `expected [] to have a length of 6 but got +0`; (2) pinned via `currentFor` → test 2 red `expected [ '1001:general.gender_tag', …(5) ] to deeply equal [ …(4) ]` + read-count test red; (3) missing id falls back to latest → test 3 red `expected { expected: 4, sent: 4, failed: +0 } to deeply equal { expected: +0, sent: +0, failed: +0 }`; (4) skipped entry not re-counted on a later lot (counting-condition mutation instead of a literal `null` cache — same defect class, accepted by the Reviewer) → test 4 red on the second lot's line.
  - `grep -rn effectiveFor server/src/ingestion/ --include=*.ts` excluding specs: no matches.
  - Evidence re-run (Leader inline): `npx vitest run src/ingestion/ai-enqueue` 17/17, `pnpm lint` clean, `pnpm build` exit 0, `effectiveFor` grep empty → **VERIFIED**.
  - Reviewer: **PASS** — resolution keys and reads match design § 7.1 and the read route's `configOf` (`assessment.service.ts:3164-3171`, 409 ↔ `pinned_version_missing`, no fallback); DD-4 cache re-counts skipped entries on every lot and `skippedTypes` equals the sum of reason counts (FR-2); requeue goes through the same `sendFor` (FR-3); errors stay caught (NFR-1); log carries codes and counts only (NFR-2); read counts asserted (NFR-3); disqualifiers not triggered.
  - runtime events: none
- spawns: implementer 39 calls, 132859 tokens, ended complete; reviewer 11 calls, 57913 tokens, ended complete
- **ADVISORY (4R, non-gating):**
  - Reliability: no unit case for `FieldConfigTypeNotInTimelineError` → `type_not_in_timeline`; the mapping test covers only `timeline_not_found` and `error`. (The Implementer's report said "one per error→reason mapping": inaccurate.)
  - Reliability: test 1's requeue half asserts count and `expected: 6`, not the job keys nor the absence of `skipReasons` (test 2 does assert requeue keys).
  - Readability: the spec's `build()` casts any fake to `FakeFieldConfigEffective`, hiding the real type.
  - Resilience: a pinned version with no items for the type gives `{ fields: [] }` — no jobs and no skip count (matches the read route and the old behavior); worth knowing when reading the `ai_enqueue` line.
- **Assumptions (Implementer, verbatim):**
  - `skippedTypes` counts distinct resolution keys skipped in that lot. The reason counts add up to it.
  - `skipReasons` is a comma-joined string, `reason=count`.
  - The lot route reads no pins, because the lot memberships carry none (DD-2). The pin fields are an optional `Pinnable` type on `sendFor`, so `AiLotMembership` is unchanged.
  - I ran prettier `--write` on the two files because `--check` flagged them. `git diff --stat` shows 421 insertions and 26 deletions across the two files, and git prints an LF-to-CRLF warning on both. Please eyeball the line endings.
  - `server/src/ingestion/AGENTS.md:58` was not updated, as stated (T-3).
  (Leader checked: both files stay LF as in `HEAD`; the diff is identical with `--ignore-cr-at-eol`, so no whole-file reformat. Assumptions only — not a continuation.)
- **Requirements covered:** FR-1 (all scenarios), FR-2, FR-3 (service half), NFR-1, NFR-2, NFR-3.
- **Final verification:** green (baseline 6 only); e2e green.
- **Budget running totals:** tasks 2/3 · LOC ≈555 (T-1 ≈105 + T-2 ≈450: ≈135 production, ≈312 spec) against ~250 · review rounds 2/4. **Budget tripwire fired** — see below.

## Budget Tripwire: after T-2 (2026-12-02)

- **Budget (design § 10):** 3 tasks · ~250 LOC (≈80 production, ≈170 tests/fakes/docs) · 4 review rounds.
- **Actual after 2 of 3 tasks:** ≈555 LOC (≈190 production incl. the in-memory fake, ≈360 tests) · 2 review rounds, both first-attempt PASS.
- **Cause:** test volume — T-2 alone added ≈312 spec lines (6 tests with a spec-local disagreeing fake and per-lot log assertions); production is ≈2× its estimate (the resolution/tally rewrite in `ai-enqueue.service.ts` is ≈135 lines changed). Review rounds are on budget.
- **Status:** run stopped for the user's decision before T-3 (never auto-approved).
