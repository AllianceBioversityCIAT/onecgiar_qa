# AI jobs read the assessor's field config version (F-027) — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Type | Bug |
| Deliverable | software |
| AI Agent | no — the enqueue is deterministic code; the model lives in the worker, untouched |
| Depth | Lite (Bug Mode) |
| Status | Approved (Santi, 2026-12-02); amended after judgment-day round 1 (J-1..J-8) |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-02); Cris's prod diagnosis, Slack 2026-12-02 |
| Amends | `assessment/ai-suggestions#FR-1` (which configuration decides the eligible fields at enqueue) |
| Last updated | 2026-12-02 |

## 2. Executive Summary

When a timeline opened before the cycle's field config was published, the AI enqueue found "no version", skipped every result type without saying why, and sent 0 jobs (load 1 in prod). The enqueue SHALL decide eligible fields with the same version the review screen uses, so suggestions exist wherever the assessor can work, and SHALL log the reason for every resolution it skips.

## 3. Glossary

| Term | Meaning |
|---|---|
| Pinned version | The field config version an assessment row stored when the first reviewer wrote (`result_assessments.field_config_version`, a number) |
| Latest version | The cycle's highest published field config version (F-012 rule for results nobody started) |
| Live overlay | F-005: Hidden / View only moves of the latest version laid over a pinned version. It never adds or removes an Assessed field (`server/src/admin-config/field-config/live-visibility.ts:35-40`), so it does not change eligibility |
| Eligible field | A field in the AI production contract whose visibility is Assessed in the version that applies (`ai-suggestions#FR-1`) |
| Resolution | One configuration read the enqueue makes: per result type for unstarted memberships, per (result type, pinned version) for started ones |
| Lot route / re-enqueue route | Jobs sent after each recorded lot of a load / by `POST /timelines/:id/loads/:loadId/ai-jobs` |

## 4. System Context & Scope

- **In scope:** version resolution and skip logging in the AI enqueue (both routes); the store read that lists the re-enqueue memberships.
- **Out of scope:** the worker, SQS, DynamoDB, AWS, env vars; DB schema; `versionFor` / `effectiveFor` (S-13 stays for its other readers); the AI read route and its "pending forever" (Yeck's `fix/ai-suggestions-stuck-pending`); assessment writes, statuses, pinned versions; the job message contract.
- **Current behavior:**
  - The enqueue resolves each result type with `effectiveFor` (`server/src/ingestion/ai-enqueue.service.ts:262-276`), which for a started timeline counts only versions published before it opened (`server/src/admin-config/field-config/field-config-versions.ts:101-122`) and throws `FieldConfigNoVersionError` when none counts (`server/src/admin-config/field-config/field-config.service.ts:774-800`).
  - The error is swallowed into "skip this type" with no reason in the log (`ai-enqueue.service.ts:273-275`, `:225-235`); the log line only counts `skippedTypes` (`ai-enqueue.service.ts:129-144`).
  - The review screen and the AI read route resolve the configuration as: the caller's current-step assessment row's pinned version with the live overlay, else the cycle's latest (`server/src/assessment/assessment.service.ts:3157-3193`; AI read: `server/src/assessment/ai-suggestions.service.ts:69-82` via `resolveForAi`, `assessment.service.ts:3105-3119`).
  - Load 1 / timeline 2 in prod: `jobs=0 skippedTypes=6`; step 1 opened 17:10 Rome, versions published 17:16–17:39 Rome — `UNVERIFIED — confirm at source before relying on it` (owner: Cris, prod read).

## 5. Stakeholders / Personas

| Role | What they need from this spec |
|---|---|
| Assessor / Lead Assessor (MG) | Suggestions on the fields they assess, consistent with what the screen shows |
| QA Admin | Publishing the config after opening a timeline does not silently disable the AI; a re-enqueue that works |
| Infra (Cris) / devs | A log line that says why a configuration got no jobs |

## 6. Functional Requirements

### FR-1: Eligible fields follow the version the reviewer sees

The enqueue SHALL compute each membership's eligible fields from the pinned version of the membership's **first** assessment row (lowest step position), when such a row exists; otherwise from the cycle's latest version.

#### Scenario: Timeline opened before every version (regression — the prod case)
- GIVEN a cycle whose only published versions were published after the timeline's step 1 opened
- AND the latest version marks at least one AI-production field Assessed for the result type
- WHEN a lot of `pending` memberships of that type is recorded, or the load is re-enqueued
- THEN one job is sent per (pending membership, eligible field)
- AND the log line reports `skippedTypes=0` and `outcome=ok`
- BUT it must NOT resolve to "no version" because of the timeline's opening time

#### Scenario: A result already started keeps its pinned version
- GIVEN a pending membership with an assessment row pinned to version N
- AND a later version N+1 that makes a further AI-production field Assessed
- WHEN the load is re-enqueued
- THEN the jobs for that membership cover the fields Assessed in N, not N+1's extra field
- AND a membership of the same type with no assessment row gets the fields of N+1
- AND IT MUST give the same eligible fields as the AI read route for a round-1 membership, and for a round-2 membership as read by its first reviewer (accepted divergence: a later round-2 step whose own row pins another version — see the defect table)

#### Scenario: Pinned version with no version row
- GIVEN a pending membership whose assessment row pins a version number the cycle has no row for
- WHEN the load is re-enqueued
- THEN that membership gets no job, and the line counts its resolution (one per (type, missing number), however many memberships share it) under `pinned_version_missing`
- BUT it must NOT fall back to the latest version (the read route answers 409 for the same membership)

### FR-2: A skipped resolution says why

When a resolution yields no jobs because its configuration cannot be read, the `ai_enqueue` log line SHALL carry, in `skipReasons`, a count per reason code: `no_version` (the cycle has no published version), `type_not_in_timeline`, `timeline_not_found`, `pinned_version_missing`, `error` (anything else). Counts are per resolution (per result type on the lot route; per result type or (result type, pinned version) on re-enqueue), on every lot of the load that meets it, and they add up to `skippedTypes`.

#### Scenario: Cycle with no version at all
- GIVEN a cycle with no published field config version
- WHEN a lot is recorded, and then a second lot of the same load
- THEN no job is sent, the lots and the load complete, and each lot's line carries `skippedTypes=<n>` and `skipReasons` with `no_version=<n>`
- BUT it must NOT include result codes, field values or error messages (ids, counts and reason codes only)
- AND IT MUST NOT fail the lot or the load (`ai-suggestions` NFR-1 unchanged)

### FR-3: Re-enqueue recovers a load that sent nothing

`POST /api/v1/timelines/:timelineId/loads/:loadId/ai-jobs` SHALL send the jobs FR-1 computes for the load's current pending memberships and answer `{expected, sent, failed}` with `expected > 0` whenever any membership has an eligible field.

#### Scenario: Recovering load 1
- GIVEN a load whose lots sent 0 jobs because of the defect, and the fix deployed
- WHEN the Admin re-enqueues it
- THEN `expected` equals the sum of eligible fields over its pending memberships
- AND re-enqueuing again sends the same keys (the worker skips stored items)
- BUT it must NOT change any membership, assessment, validation or comment

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure | Ref |
|---|---|---|---|---|
| NFR-1 | Resilience | Any configuration or store error during enqueue | Lot and load complete; one log line per lot | `ai-suggestions` NFR-1 |
| NFR-2 | Privacy of logs | Every `ai_enqueue` line | Ids, counts, reason codes only | `ai-suggestions` NFR-2 |
| NFR-3 | Cost | Configuration reads | Lot route: one `currentFor` (5 statements) per result type per load — the same as today's one `effectiveFor`. Re-enqueue: one store statement for the memberships and their pins, one `currentFor` per result type with unstarted memberships, one `versionItems` (1 statement) per distinct (result type, pinned version) | design § 7 |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Wrong version chosen (timeline rule kept, pin ignored, missing pin falls back) | Unit: `ai-enqueue.service.spec.ts` with a fake clock and fake `FieldConfigEffective` (`cd server && pnpm test`) | — |
| Silent or unlabelled skip, also on a later lot | Unit: assertion on each lot's logged line | — |
| Store statement returns the wrong pinned row (step, join, unmatched number) | Unit SQL-shape test of `listAiJobMemberships` + e2e through the in-memory store (`pnpm test:e2e`) | The SQL is not run against MySQL in CI: accepted risk, checked on TEST with the re-enqueue route before prod |
| Type error in the changed port / tally | `pnpm build` and `pnpm lint` | — |
| Round-2 later step (TPB/PPU) pinned to another version than the first round-2 row | none | Accepted risk: the enqueue follows the first reviewer; the read route follows each caller's step (judgment J-2). Only after a publication between two round-2 steps |
| Prod outcome (jobs reach SQS, MG sees suggestions) | Manual, after deploy: re-enqueue load 1, read the `ai_enqueue` line and the run status route | Human check (Santi / Cris); MG warned first |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Eligible fields follow the version the reviewer sees | Opened before every version; pinned kept; pinned version missing | T-1, T-2 |
| FR-2 | A skipped resolution says why | No version at all | T-2 |
| FR-3 | Re-enqueue recovers a load | Recovering load 1 | T-2, T-3 |
| NFR-1..3 | Resilience, log privacy, cost | — | T-1, T-2 |
