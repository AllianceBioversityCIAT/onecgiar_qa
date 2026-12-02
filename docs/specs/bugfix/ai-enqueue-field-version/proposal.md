# Proposal: AI jobs read the same field config version as the assessor (F-027)

> **Answer first:** the AI enqueue resolves the field config with `effectiveFor`, which only counts versions published **before** the timeline opened. Timeline 2 opened before any version of cycle 1 was published, so every result type resolved to "no version", the error was swallowed and load 1 sent **0 jobs**. Fix: the enqueue reads the version the assessor sees (pinned version if the result has an assessment, otherwise the cycle's latest, F-012) and logs why a type is skipped.

## Document Control

| Field | Value |
|---|---|
| Type | Bug |
| Deliverable | software |
| Spec Path | `bugfix/ai-enqueue-field-version` |
| Slug | `ai-enqueue-field-version` — derived from free-text argument |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-testing · Angular (`client/package.json`) → angular-developer (not touched). `stack-detection.md` not found in the repo: detection by manifest only |
| Source | Cris (infra), Slack DM to Yeck and Santi, 2026-12-02 — prod logs and prod DB reads; code verified by Santi's session the same day |
| Related specs | `assessment/ai-suggestions` (FR-1..FR-3, DD-1) · `bugfix/latest-config-for-unstarted` (F-012, its *Known limit* names this exact gap) · `admin-config/field-configuration` (S-13, `versionFor`) |
| Branch | `fix/ai-enqueue-field-version` from `origin/staging` (worktree `D:\PRMS\onecgiar_qa-ai-enqueue`) |
| Approval Mode | gated |
| Depends on | none |
| Parallel-safe | yes for code; touches the same file as `fix/ai-suggestions-stuck-pending` (Yeck, `cea9a53`, today on `dev` only) — different method, expect a trivial merge |

## Intent

Results in QA must get AI suggestions whenever the assessor can work them, whatever the order in which the Admin published the field config and opened the timeline.

## Problem / Current Behavior

- Load 1 (timeline 2, cycle 1) in prod queued no AI job: log `ai_enqueue route=lot loadId=1 outcome=failed memberships=28 jobs=0 sent=0 failed=0 skippedTypes=6` (and a second lot with `memberships=7 skippedTypes=2`). Source: Cris's prod log read, 2026-12-02 — `UNVERIFIED — confirm at source before relying on it` (owner: Cris).
- Timeline 2 step 1 opened 2026-12-01 17:10 Rome; the 8 `field_config_versions` of cycle 1 were published 17:16–17:39 Rome. Source: Cris's prod DB read — `UNVERIFIED — confirm at source before relying on it` (owner: Cris).
- The enqueue resolves fields per result type with `fieldConfig.effectiveFor(...)` (`server/src/ingestion/ai-enqueue.service.ts:262-276`).
- `effectiveFor` → `versionFor`: for a started timeline only versions whose Rome publish minute is before `opensAt` count; none counting → `'none'` (`server/src/admin-config/field-config/field-config-versions.ts:101-122`), and `effectiveFor` throws `FieldConfigNoVersionError` (`server/src/admin-config/field-config/field-config.service.ts:774-800`).
- `fieldsOf` catches every error and returns `null` with no log line (`ai-enqueue.service.ts:273-275`); `sendFor` counts the type in `skippedTypes` and builds no job for it (`ai-enqueue.service.ts:225-235`). With 0 jobs SQS is never called and no run counter is written (`ai-enqueue.service.ts:246-257`).
- The assessor is not affected: the view reads the pinned version of the result's assessment, or `currentFor` (cycle's latest) when nobody started (`server/src/assessment/assessment.service.ts:3157-3200`, F-012).
- Re-enqueue today does not help: `POST /timelines/:id/loads/:loadId/ai-jobs` (`server/src/ingestion/loads.controller.ts:245`) goes through the same `sendFor` → `fieldsOf` (`ai-enqueue.service.ts:174-196`) and would again send 0.

## Proposed Outcome

1. A lot or a re-enqueue builds jobs from the **same version the assessor sees** for each membership.
2. A type skipped for a configuration reason leaves a reason in the `ai_enqueue` log line (ids, counts and reason codes only, NFR-2).
3. After deploy, re-enqueuing load 1 sends the jobs and MG's results start showing suggestions.

## Scope

- `server/src/ingestion/ai-enqueue.service.ts` — version resolution in `fieldsOf` / `sendFor`, tally keyed by the resolved version, skip reasons in the log.
- `server/src/ingestion/loads.store.ts` — `listAiJobMemberships` also returns the membership's pinned version (when an assessment row exists).
- `server/test/support/in-memory-loads.ts` — same port change.
- Tests: `server/src/ingestion/ai-enqueue.service.spec.ts` (regression: timeline opened before every version → jobs > 0), a SQL-shape suite for `listAiJobMemberships`, `server/test/ingestion-ai-jobs.e2e-spec.ts` and its fake `server/test/support/fake-ai-jobs.ts`.

## Non-Goals

- The worker (Lambda), SQS, DynamoDB, AWS config, env vars.
- DB schema or migrations.
- `versionFor` / `effectiveFor` themselves (S-13 still governs other readers).
- Assessment validations, comments, statuses or the version pinned on MG's assessments.
- The read side "Suggestion in progress" forever — that is Yeck's `fix/ai-suggestions-stuck-pending`.
- The AI job message contract (`AiJobMessage` keeps `fieldKey` + `promptVersion`, no version field).

## Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| MG and every assessor in timeline 2 | Start seeing AI suggestions after the re-enqueue (warn MG first) |
| QA Admin | No change in flow; the publish-after-open order stops breaking the AI |
| Infra (Cris) | Runs nothing new; a clearer `ai_enqueue` line for diagnosis |
| `assessment/ai-suggestions` | FR-1 wording changes: "eligible fields of the version the assessor reads" instead of the timeline's effective version |

## Visual Reference

- Source: None
- Location: —
- Notes: backend-only change; the Review page already shows suggestions when they exist.

## Bug Diagnosis

### Observed Symptom
In prod, results in QA show no AI suggestion (Review page stays on "Suggestion in progress" until Yeck's fix turns it into unavailable). The AI infra is healthy: queue configured (`AI_JOBS_QUEUE_URL` set, no `ai_jobs_disabled` on start), Lambda, SQS and DynamoDB active (Cris).

### Reproduction Steps
1. Cycle with **no** published field config version; create a timeline and let step 1 open (Rome time).
2. Publish a field config version that marks at least one AI-production field as Assessed.
3. Run a load for the timeline (or `POST /timelines/:id/loads/:loadId/ai-jobs`).
4. Expected: one job per pending membership × eligible field. Actual: `jobs=0`, `skippedTypes=<types in the lot>`, `outcome=failed`, no SQS call.

Deterministic in a unit test with a fake clock and a fake `FieldConfigEffective` (to be written red first in `/akili-specify` Bug Mode).

### Root Cause (confirmed)
`AiEnqueueService.fieldsOf` uses `effectiveFor`, which applies S-13 (a started timeline keeps the latest version published before it opened). With no such version it throws `FieldConfigNoVersionError`; `fieldsOf` swallows it into `null`, so every type is skipped. The assessment module stopped using that rule for unstarted results in F-012 (`currentFor`) and uses the pinned version for started ones — the enqueue was left on the old rule. F-012's own proposal records it as a *Known limit* (`docs/specs/bugfix/latest-config-for-unstarted/proposal.md`, last section).

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all --since=30.days -- server/src/ingestion/ai-enqueue.service.ts server/src/ingestion/loads.store.ts` + `git branch -a --list '*ai*' '*enqueue*'` | Not fixed. Only related hit: `cea9a53` (Yeck, `fix/ai-suggestions-stuck-pending`, on `dev`) changes `status()` and the read side, not `fieldsOf` |
| **Live path?** | Lot: load runner → `enqueueLot` (`ai-enqueue.service.ts:119`) → `sendFor` (`:217`) → `fieldsOf` (`:262`) → `effectiveFor` (`field-config.service.ts:774`) → `versionFor` started branch (`field-config-versions.ts:110-122`) → `'none'` → throw → `catch` → `null`. Re-enqueue: `loads.controller.ts:245` → `requeue` (`:174`) → same `sendFor`. Prod log `route=lot … skippedTypes=6` matches | On the path — cause confirmed (prod timestamps per Cris, UNVERIFIED by this session) |
| **Siblings on the same state** | `grep effectiveFor server/src` (non-spec): only `ai-enqueue.service.ts:267`. Assessment view/first write use `currentFor` (`assessment.service.ts:3193`) or the pinned version (`:3157-3186`) | No other reader on the old rule |
| **Downstream consumers** | `LoadsStore.listAiJobMemberships` (`loads.store.ts:236`, impl `:641`), in-memory store (`server/test/support/in-memory-loads.ts:265`), `ai-enqueue.service.spec.ts:54`, `ingestion-ai-jobs.e2e-spec.ts:100-145`; worker reads `AiJobMessage` (unchanged) | All in scope; worker untouched |

Data integrity: none — nothing was written wrong, only nothing was sent. Security: none.

### Fix Strategy
Logic change → `/akili-specify` (Lite) in **Bug Mode**, regression test red before the fix.

## Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Pinned version, else latest** (Cris's proposal) | Per membership: assessment's pinned version (`versionItems`) if a row exists, otherwise `currentFor`. Tally keyed by (type, version) | Exactly what the assessor sees; a future v9 never misaligns suggestions with MG's work | Store query joins the assessment row; tally changes shape |
| B. Latest only | Replace `effectiveFor` with `currentFor` per type | One-line fix, no store change | A result MG already started on v7 could get suggestions for a field that is Assessed only in v9 (or miss one) |
| C. Fallback | Try `effectiveFor`, on `NoVersion` fall back to `currentFor` | Smallest diff | Keeps two rules; still disagrees with the assessor after a later publication |

## Recommended Approach

**A**, with the reason-coded log. On the lot route memberships are new (no assessment row), so it reduces to `currentFor` — one read per type as today. Only re-enqueue meets pinned versions, read with `versionItems` (one statement per distinct version). It is the smallest change that keeps AI and assessor on one rule.

## Risks, Dependencies, And Open Questions

- **Which assessment pins the version?** Settled in design DD-3 / P-11: the membership's lowest-step row (round 1: the assessors-step row, the only one it holds; round 2: its first reviewer's row, later steps may differ — accepted risk).
- **Suggestion on a field MG already validated** — Cris asks how it shows. Confirm with Yeck/front before the re-enqueue; not a code change here.
- **Merge with Yeck's `fix/ai-suggestions-stuck-pending`** — same file, different methods. Whoever merges second resolves.
- **Prod facts** (timestamps, log lines) come from Cris; this session did not read prod. They match the code path exactly.
- **Operational, after deploy:** warn MG, then `POST /timelines/2/loads/1/ai-jobs`. Re-enqueue is idempotent on the worker side (it skips what it stored).
- **KZ-auth--user-management--core-2** (Active Lesson): size the test budget from the defect-class gates — here the existing unit suite and e2e, plus one SQL-shape suite for the store statement (its gate has no other check).

## Success Criteria

1. Unit: timeline opened before every published version → `jobs > 0`, `skippedTypes = 0`.
2. Unit: membership with a pinned version → fields from that version, not from the latest.
3. Unit: a type with no version at all → skipped, log line carries `skipReasons` with `no_version=<n>` (and `type_not_in_timeline` / `timeline_not_found` / `pinned_version_missing` / `error` when those apply).
4. E2E `ingestion-ai-jobs`: re-enqueue after a late publication sends the expected jobs.
5. Prod, after deploy and re-enqueue of load 1: `ai_enqueue route=requeue … jobs>0 outcome=ok`, and MG sees suggestions.

## Next Step

```text
/akili-specify bugfix/ai-enqueue-field-version
```

Bug Mode (Lite): regression test red before the fix, green after.
