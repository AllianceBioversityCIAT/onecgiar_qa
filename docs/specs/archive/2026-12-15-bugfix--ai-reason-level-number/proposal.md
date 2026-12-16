# Proposal — IRL / IUL reason check reads the level number (ITSM-1833)

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Slug | `ai-reason-level-number` — derived from free-text argument (ITSM-1833 brief) |
| Type | Bug |
| Deliverable | software |
| Stack (detected) | Angular 22 (`client/package.json`) → angular-developer, tailwind-design-system · NestJS (`server/package.json`) → nestjs, nestjs-testing |
| Approval Mode | gated |
| Requirement source | ITSM-1833 brief pasted by Santi, 2026-12-06 (Jira ticket not fetched) · PRMS contract `onecgiar_pr/onecgiar-pr-server/docs/qa-catalog.en.md` rows v1.36 and v1.40 |
| Depends on | `bugfix/ai-reason-reported-level` (hotfix, on `staging` and `dev`, not on `main`) · PRMS catalog 2026.40 deployed |
| Parallel-safe | no — touches the same reason check as the hotfix |
| Author | Santi, 2026-12-06 |
| Status | Approved — Santi, 2026-12-06 ("apruebo"); recommended approach: Option A |

## Intent

Reviewers get the "reported level is 2+ above the AI" reason dialog only when it is true. The QA app compares the AI level with the real level number that PRMS now sends, never with the CLARISA row id.

## Problem / Current Behavior

| # | Behavior today | Evidence |
|---|---|---|
| 1 | PRMS stores the CLARISA row id in `innovation_dev.readiness_level` (PROD: id 18 = level 7). | `qa-catalog.en.md` v1.40 row; brief (PROD read, 2026-12-06) |
| 2 | The review page puts the raw snapshot value in `field.value`. | `server/src/assessment/assessment-view.ts:261` |
| 3 | On `main` (PROD) and on `feat/results-assessed-by` (cited at its HEAD `9459374`), the reason check reads that id as the level: `levelOf(field.value)`. Id 18 minus AI level 7 is at least 2, so the app asks for a reason. | `client/src/app/pages/workspace/review/ai/review-ai-hook.ts:128`, `ai-reason.ts:20,33-37` |
| 4 | The server refuses the reason when `validatedLevel !== item.reportedValue`, and the DTO accepts only levels 0–9. | `server/src/assessment/ai-suggestions-rules.ts:331`; `server/src/assessment/dto/ai-suggestion-event.body.ts:92-96` (cited by the hotfix spec) |
| 5 | `reportedValue` is written by the external AI worker. The job carries only `snapKey` + `fieldKey`, so the worker reads the value from the snapshot. Whether it stores the id, the level or a string is not known. | `server/src/ingestion/ai-enqueue.service.ts:300-307`; worker value: `UNVERIFIED — confirm at source before relying on it` (owner: QA app team / AI worker) |
| 6 | On `staging` / `dev` the hotfix `reportedLevelOf` returns null for any field that has labels, so IRL / IUL never ask for a reason (no false flag, but no real check either). | `origin/staging:client/src/app/pages/workspace/review/ai/ai-reason.ts` (`reportedLevelOf`), commits `deada1e`, `5def33d`; G-2 passed on qatest 2026-12-04 |
| 7 | The FR-11 `shown` usage records `reportedLevel` from the worker's `reportedValue`; it reads null when that value is an id above 9. | `server/src/assessment/ai-suggestions.service.ts:173, 293-300` |
| 8 | No QA app code reads a `*_level_number` key. | `git grep "_level_number"` over all remote branches, `client/src` + `server/src`: no hits |

## Proposed Outcome

- For IRL and IUL, the reported level comes from the PRMS level number: `innovation_dev.readiness_level_number` and `innovation_use.use_level.innovation_use_level_number`.
- A result whose real level is less than 2 above the AI level asks for no reason and can be finished.
- A result whose real level is 2+ above the AI level asks for the reason again, and the server stores it.
- No level number (catalog < 2026.40, an older snapshot, or no level stored) → no comparison and no dialog, the same as the hotfix.

## Scope

- Server: read the level number from the snapshot for the two AI level fields; expose it on the review field; use it in `checkAboveAi` and the `shown` usage record instead of the worker's `reportedValue`.
- Client: the reason check reads the server's level number, not `field.value`.
- Regression tests: PROD cases 31823 (id 18 / level 7), 4622 (id 17 / level 6), 31602 (id 13 / level 2), plus the IUL offset (id = level + 1).

## Non-Goals

- PRMS changes (done on their side).
- Writing to PRMS data, or re-opening 4622 / 31602 / 31823 from this repo.
- Changing the AI worker or its vendored view contract (`server/src/ai-suggestions/contract/manifest.json`).
- IPSR step 3: the QA app has no AI level field and no level comparison there (`AI_LEVEL_FIELDS` = IRL + IUL only, `server/src/ai-suggestions/ai-config.ts:10-13`). Its visibility rules already use the level numbers through the catalog (2026.36).
- The reason dialog's design.

## Affected Users, Systems, And Specs

| Who / what | How |
|---|---|
| Assessors, Lead Assessors | Get the reason dialog only when it is true |
| Admin (FR-11 counts) | `shown` records the true reported level |
| `assessment-view.ts`, `ai-suggestions-rules.ts`, `ai-suggestions.service.ts` | Server reads the number |
| `review-ai-hook.ts`, `ai-reason.ts`, `assessment.models.ts` | Client reads the number |
| `bugfix/ai-reason-reported-level` | This spec replaces its hotfix rule (labels → null) |
| `assessment/ai-suggestions` | FR-8 / FR-10 / FR-11 read the level number |
| `docs/ideas.md` 2026-12-04 entry | Closed by this spec without the AI worker change |

## Visual Reference

- Source: None
- Location: —
- Notes: no UI change; the existing reason dialog is reused.

## Bug Diagnosis

### Observed Symptom

The reviewer validates IRL on an Innovation Development result. The app asks why the reported level is 2+ above the AI level when it is not. The server refuses the reason, the flag stays, and the result cannot be finished cleanly. PROD: 4622 was sent back; 31602 is still in QA (brief, 2026-12-06).

### Reproduction Steps

1. Environment: PROD or any build without the hotfix (`main`, `feat/results-assessed-by`).
2. Open result 31823 (IRL value 18 = level 7) with an available AI suggestion of level 7.
3. Click Approve on IRL. Expected: validated, no dialog. Actual: reason dialog (18 − 7 ≥ 2); the reason POST is refused.

### Root Cause (confirmed)

The client treats the snapshot value of a CLARISA list field as the level: `levelOf(field.value)` (`review-ai-hook.ts:128`). That value is the row id (`qa-catalog.en.md` v1.36, v1.40), not the level, and ids differ by environment. The server's check compares with the worker's `reportedValue`, whose meaning nobody in this repo controls (Problem row 5).

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all --oneline -i --grep="ITSM-1833\|level_number\|level number\|readiness"` → `deada1e`, `5def33d` (`bugfix/ai-reason-reported-level`); `git branch -r --contains 5def33d` → `origin/dev`, `origin/staging`, `origin/fix/review-ai-reason-level`; `git merge-base --is-ancestor 5def33d origin/main` → NOT_IN_MAIN | **Partly.** The false flag is stopped by the hotfix on `staging`, not yet on PROD. It removes the check for IRL / IUL instead of fixing it. This spec is the planned follow-up (`docs/ideas.md`, 2026-12-04). |
| **Live path?** | `GET …/assessment` → `buildAssessmentView` (`assessment-view.ts:261`, `value = values[key]`) → `ReviewAiHook.reasonAsk` (`review-ai-hook.ts:128`) → `needsReason` (`ai-reason.ts:20`) → `recordReason` → server `checkAboveAi` (`ai-suggestions-rules.ts:331`) | On the path |
| **Siblings on the same state** | IUL `innovation_use.use_level.innovation_use_level` (same check, id = level + 1); FR-11 `shown` usage `reportedLevel` (`ai-suggestions.service.ts:173`); IPSR step 3 levels | IUL and FR-11 in scope. IPSR: n/a, no level comparison in the app |
| **Downstream consumers** | `ai-reason.spec.ts`, `review-ai-hook.spec.ts`, `ai-suggestions-rules.spec.ts`, `server/test/ai-suggestions.e2e-spec.ts`, `server/test/support/fake-ai-jobs.ts`, `ai-usage.store.ts:158` (FR-11 counts), admin AI usage view | Tests updated; FR-11 counts improve. No other app reads the field. |

- Data: the FR-11 `shown` rows already stored hold null or a wrong `reportedLevel` for IRL / IUL. This spec does not rewrite them; decide in specify whether to flag them in the admin view.
- Security: none. The level is still read on the server, never trusted from the client.

### Fix Strategy

Logic change on both sides → `/akili-specify` (Lite) in Bug Mode, with regression tests (red before, green after).

## Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Server reads the number from the snapshot** (recommended) | Map each AI level field to its `_number` key. `assessment-view` adds `reportedLevel` to IRL / IUL. `checkAboveAi` and the `shown` record use the snapshot number instead of `item.reportedValue`. Client reads `field.reportedLevel`. | One source of truth, under our control; no worker change; the server never trusts the client; works if the config hides the `_number` field | Touches server and client; the server needs the snapshot in the event path (one extra read) |
| B. Client only | Client reads `values['…_level_number']` from the view | Smallest diff | The `_number` field can be dropped from the view when the config hides it; the server still compares with the worker's unknown `reportedValue`, so it may still refuse |
| C. Ask the AI worker to store the level | Worker writes the level number as `reportedValue` | Fixes FR-11 at the source | Outside this repo, no date; depends on the vendored contract |

## Recommended Approach

**Option A.** It is the smallest change that is right on both checks, and it does not wait for the AI worker. While the number is missing, the reported level reads null, so there is no dialog (the hotfix behavior). That keeps the app safe before PRMS 2026.40 reaches TEST and PROD.

## Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R-1 | **PROD still runs the false flag.** The hotfix is on `staging` only. Moving `staging` → `main` needs Yeck's OK; it should not wait for this spec. | Yeck / Santi |
| R-2 | PRMS 2026.40 is not deployed (`performance-refactor`, commit `326b2afe3`). Until then IRL gives null, so no dialog. IUL (2026.36) works as soon as this ships. | PRMS release |
| R-3 | A snapshot loaded before 2026.40 has no `readiness_level_number`. It needs a new load to get the number. | Admin |
| R-4 | What the worker stores as `reportedValue`: `UNVERIFIED — confirm at source before relying on it`. Option A no longer depends on it, but FR-11 history does. | QA app team |
| R-5 | Stored flags or reasons for 31823 / 4622 / 31602: re-check them in the app after the fix. Re-opening 4622 is a PRMS action, not this repo. | Santi |
| Q-1 | Is the `_number` field set to Hidden in the field configuration? Option A works either way; specify confirms it. | Specify |
| Q-2 | Jira ITSM-1833: do you want it read through the Atlassian MCP to check for extra acceptance criteria? | Santi |

## Success Criteria

- 31823 (level 7, AI 7) and 4622 (level 6) validate IRL with no dialog and can be finished.
- A result with level 7 and AI 4 asks for the reason, and the server stores it (no `reported_level_mismatch`).
- IUL follows the same rules with its own number (id = level + 1 does not matter).
- Without a level number: no dialog, no refusal.
- `cd client && npx ng build`, client and server unit tests, and the AI e2e suite all pass.

## Next Step

```text
/akili-specify bugfix/ai-reason-level-number
```

Bug Mode (Lite): regression tests for the three PROD cases and the IUL offset. Work on a new branch from `staging` (for example `fix/ai-reason-level-number`), because the hotfix is already there.
