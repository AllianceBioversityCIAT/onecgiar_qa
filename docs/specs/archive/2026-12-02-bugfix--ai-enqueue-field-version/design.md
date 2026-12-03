# AI jobs read the assessor's field config version (F-027) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Requirements | `requirements.md` (FR-1..FR-3, NFR-1..NFR-3), approved by Santi 2026-12-02, amended after judgment-day round 1 |
| Depth | Lite (Bug Mode) |
| Status | Approved — judgment-day APPROVED (round 2), Santi 2026-12-02 |
| Base commit | `0043749` (`origin/staging`) |
| Backend route | nestjs, nestjs-testing (stack: NestJS `server/package.json`); `backend-routing.md` not read — Lite, no new module or contract |
| Last updated | 2026-12-02 |

## 2. Executive Summary

The enqueue stops asking "which version did this timeline keep" (`effectiveFor`, S-13) and asks the review screen's question instead: "what version does the reviewer of this membership see".
- **With an assessment row:** the first row's pinned version. The screen's F-005 live overlay never changes which fields are Assessed (P-14), so the overlay is not needed for eligibility.
- **With none:** the cycle's latest version (`currentFor`).
- **A pin with no version row:** skipped with a reason, as the screen answers 409 there.

The lot route always takes the "none" branch, because its memberships were inserted in that same lot. Only the re-enqueue reads pins, and it gets them from the single statement it already runs. Skipped resolutions are counted by reason in the existing log line. No schema, API, contract or worker change.

## 3. Architecture Overview

Unchanged containers. Inside `server/src/ingestion/`:

```mermaid
flowchart LR
  R[load-runner: recorded lot] -->|inserted memberships, no pin| E[AiEnqueueService.sendFor]
  C[POST .../ai-jobs] --> Q[requeue] -->|listAiJobMemberships + pin| E
  E --> V{pin?}
  V -->|no row| CF[FieldConfigEffective.currentFor]
  V -->|row, version id| VI[FieldConfigEffective.versionItems]
  V -->|row, no version id| S[skip: pinned_version_missing]
  CF --> EF[eligibleFields]
  VI --> EF
  EF --> P[AiJobsPublisher.send]
```

Legend: boxes are existing methods; only `sendFor`'s resolution step and the store row shape change.

## 4. Extended Directory Structure

```text
server/src/ingestion/
  ai-enqueue.service.ts          (changed: resolution, tally cache entry, skip reasons)
  ai-enqueue.service.spec.ts     (changed: regression + pin + missing pin + reasons across lots)
  loads.store.ts                 (changed: AiJobMembership pin fields, one statement)
  loads.store.ai-jobs.spec.ts    (new: SQL-shape test of listAiJobMemberships)
  AGENTS.md                      (changed: its ai_enqueue line, :58, gains skipReasons)
server/test/
  support/in-memory-loads.ts     (changed: pin fields, null unless the world sets one)
  support/fake-ai-jobs.ts        (changed: FakeFieldConfigEffective can make effectiveFor say "no version" while currentFor answers; versionItems answers per version)
  ingestion-ai-jobs.e2e-spec.ts  (changed: late-publication re-enqueue case)
```

## 5. Data Model

No change. Read only:
- `result_assessments`: one row per (membership, step) (`uq_result_assessments_membership_step`), pinned version stored as a **number**.
- `field_config_versions`: unique (`cycle_id`, `number`). The pinned number maps to a version id through the membership's cycle; a number with no row maps to none.

## 6. API Design

| Method | Path | Change |
|---|---|---|
| POST | `/api/v1/timelines/:timelineId/loads/:loadId/ai-jobs` | None in shape (`{expected, sent, failed}`); `expected` now counts the jobs FR-1 computes |
| GET | same path | None |

## 7. Backend Module Design

1. **Resolution (FR-1).** Each membership maps to a resolution key:
   - No assessment row → `latest:<type>`: `currentFor(cycleId, timelineId, type)` → `eligibleFields(items)`.
   - Row with a version id → `pinned:<type>:<versionId>`: `versionItems(versionId, type)` → `eligibleFields(items)`. This gives the same Assessed set as the read route's `configOf`: there `withLiveVisibility` keeps every item that is Assessed on either side as pinned, and only moves Hidden ↔ View only (P-14).
   - Row whose pinned number has no version row → `missing:<type>:<number>`, skipped with `pinned_version_missing` and no read. This matches the read route's 409 (`assessment.service.ts:3169-3171`).
2. **Lot route (DD-2).** `enqueueLot` receives memberships the lot just inserted. A new membership row (round 1 or a round-2 entry) has no assessment row, so all resolve by `latest:<type>`: one `currentFor` per type per load, the same cost as today's one `effectiveFor` (NFR-3).
3. **Re-enqueue.** `listAiJobMemberships` returns the pin per membership. The rest goes through the same `sendFor`.
4. **Tally (DD-4).** `AiTally.fieldsByType` becomes a cache keyed by resolution key, whose entry is either the eligible fields or the skip **reason**. A later lot that hits a skipped entry counts its reason again, so every lot's line is complete (FR-2). `jobsByCode` and `expected` are unchanged. `AiTally` is still built by `load-runner.ts` per load (`:126`, `:220`).
5. **Skip reasons (FR-2).** The resolver maps the caught error to a reason: `FieldConfigNoVersionError` → `no_version`, `FieldConfigTypeNotInTimelineError` → `type_not_in_timeline`, `TimelineNotFoundError` → `timeline_not_found`, else `error`. `pinned_version_missing` comes from the store row, not from an error. `sendFor` returns counts per reason. The lot and requeue log lines add `skipReasons` (e.g. `no_version=6`), omitted when nothing was skipped.
   - `skippedTypes` keeps its name for log continuity (Cris's queries) and counts skipped resolutions: one per type on the lot route, and per type or (type, pin) on re-enqueue. The reason counts add up to it.
   - Never a message, never a result code (NFR-2). Errors stay caught (NFR-1).
6. **Store statement (DD-3).** Still **one** statement. It returns the pending, non-ended memberships of the load, left-joined to the assessment row of that membership with the **lowest** `step_position`, and that row's number left-joined to `field_config_versions` on (membership's cycle, number).
   - Pin fields: `pinnedVersion` (number or null: is there a row) and `pinnedVersionId` (id or null: does the version exist).
   - How "lowest" is expressed (correlated subquery or anti-join) is the implementer's choice, locked by the SQL-shape test.

## 8. Frontend / UX Component Architecture

n/a — backend only. The Review page already renders suggestions that exist.

## 9. Shared Contracts or Package Extensions

- `AiJobMembership` (`loads.store.ts`) gains `pinnedVersion: number | null` and `pinnedVersionId: number | null`. It is internal to `server/`; the consumers are listed in P-8.
- `AiJobMessage`, `production.json` and the JSON schemas are unchanged.

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | Resolve by "what the reviewer sees": first row's pinned version, else `currentFor`; a pin with no version row is skipped | (a) `currentFor` only: a started result would get jobs for fields its screen does not show, and miss fields it does. (b) `effectiveFor` with fallback on "no version": two rules, still wrong after any later publication. (c) Apply the live overlay too: costs 2 statements per type and never changes the Assessed set (P-14, judgment J-1) | AI and screen share one rule; the enqueue no longer reads S-13 | FR-1, FR-3 |
| DD-2 | The lot route reads no pins | Reading pins on the lot route too: one statement more per lot, always null | Lot cost unchanged | FR-1, NFR-3 |
| DD-3 | Pin comes from the membership's lowest-step row, in the existing statement | Mirror the read route's "caller's current step": the enqueue has no caller, and round 2 reads the highest existing step (P-15), which changes as reviewers advance | Round 1: the assessors-step row, the only one a round-1 membership holds (P-11). Round 2: the first round-2 reviewer's row; a later round-2 step with another pin may differ (accepted, requirements defect table) | FR-1 |
| DD-4 | One tally cache keyed by resolution key; the entry holds fields or a reason | A second map for reasons beside `fieldsByType` | One cache, read once per load, every lot logs its reasons | FR-2, NFR-3 |
| DD-5 | Reasons as one `skipReasons` field on the existing line | One line per skipped resolution: more lines, same data | Same line count as today (NFR-1) | FR-2, NFR-2 |
| DD-6 | `effectiveFor` and `versionFor` untouched | Changing S-13 itself | The publish preview and its "keep" list keep their meaning | Scope |

**Reversion challenge (Step 2.3).** DD-1 removes S-13 from the AI enqueue. *What does removing it break?* S-13 kept the AI aligned with a timeline's frozen version. The review screen dropped that rule for unstarted results in F-012 and reads the pinned version for started ones, so the frozen version no longer matches what anyone sees. Keeping it is what causes the misalignment. The other reader of `versionFor` is the publish preview (`field-config-versions.ts:151`, via `field-config.service.ts:789`), and DD-6 leaves it untouched. No breakage found. The `ai-suggestions#FR-1` text "(`effectiveFor` …, or the version its assessment pinned)" is updated at archive.

**Budget (Step 2.4 — tripwire).** 3 tasks · ~250 LOC (≈80 production, ≈170 tests/fakes/docs) · 4 review rounds total (T-1 1, T-2 2, T-3 1). Lite holds.

## 11. Premise Ledger

Count: 13 verified · 1 `UNVERIFIED` (High 0, Low 1) — 14 active rows; P-6 withdrawn.
Blast-radius triggers: `live-path` (lot route and re-enqueue route), `shared-state` (`AiTally` shared across a load's lots), `consumer` (`AiJobMembership` shape, `ai_enqueue` log line) — all fired, rows P-3, P-4, P-8, P-9.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The enqueue resolves fields with `effectiveFor` and swallows its errors into a skip | location | `server/src/ingestion/ai-enqueue.service.ts:262-276`, `:225-235` | 0043749 | No defect here; spec unnecessary — High | — |
| P-2 | The review screen / AI read route resolve config as current-step pin (+ live overlay), else `currentFor`; a pin with no version id is 409 | location | `server/src/assessment/assessment.service.ts:3157-3186` (`configOf`, 409 at `:3169-3171`), `:3188-3193` (`effectiveConfig` → `currentFor`); AI read `server/src/assessment/ai-suggestions.service.ts:69-82` → `resolveForAi` `assessment.service.ts:3105-3119` | 0043749 | DD-1's target rule changes — High | — |
| P-3 | The lot route only passes memberships inserted in that lot | live-path | `server/src/ingestion/load-runner.ts:510-519` (`recorded.insertedCodes` filter) → `enqueueLot` `ai-enqueue.service.ts:119` → `sendFor` call `:128` | 0043749 | DD-2 wrong: the lot route would need pins — Low | — |
| P-4 | Re-enqueue path: route → `requeue` → `listAiJobMemberships` → `sendFor` | live-path | `server/src/ingestion/loads.controller.ts:245-247` → `ai-enqueue.service.ts:174-178` → `sendFor` call `:180` | 0043749 | Fix would not reach the recovery route — High | — |
| P-5 | The port already has `currentFor` and `versionItems` | existence | `server/src/admin-config/field-config/field-config.module.ts:51-72` | 0043749 | T-1 must extend the port — Low | — |
| P-6 | (withdrawn after J-1: the overlay is no longer used) | other | — | — | — | — |
| P-7 | One assessment row per (membership, step); pin stored as number; versions unique per (cycle, number) | data-env | `server/src/database/drizzle/schema/result-assessments.ts:71-74`; `field-config-versions.ts:24,37` | 0043749 | DD-3 join returns several rows / no id — High | — |
| P-8 | Readers of `AiJobMembership` / `listAiJobMemberships` | consumer | `grep -rn "AiJobMembership\b\|listAiJobMemberships" server/src server/test --include=*.ts` → `loads.store.ts:121,236,641`, `ai-enqueue.service.ts:178`, `ai-enqueue.service.spec.ts:54`, `test/support/in-memory-loads.ts:265` | 0043749 | A missed reader breaks build — Low | — |
| P-9 | Readers of `AiTally` and of the `ai_enqueue` line | consumer / shared-state | `grep -rn "AiTally\|fieldsByType" server/src server/test` → `ai-enqueue.service.ts`, `load-runner.ts:26,126,220`, `ai-enqueue.service.spec.ts`; `grep -rln "ai_enqueue\|skippedTypes" server/src server/test` → `ai-enqueue.service.ts`, `ai-enqueue.service.spec.ts`, `test/ingestion-ai-jobs.e2e-spec.ts`, `server/src/ingestion/AGENTS.md` (`:58`) | 0043749 | DD-4/DD-5 break an unseen reader — Low | — |
| P-10 | The e2e fake answers `currentFor` with `effectiveFor`, and `versionItems` with `[]`, so today's e2e cannot show the bug or a pin | existence | `server/test/support/fake-ai-jobs.ts:109-121` | 0043749 | T-3 regression needs no fake change — Low | — |
| P-11 | A round-1 membership holds only the assessors-step row, so its lowest-step row is the one the assessor's screen reads | other | `server/src/assessment/role-steps.ts:37-79` (`ROLE_STEPS`: round 1 writes only the assessors step); `scope.ts:211` (`row.round === facts.round`); first write at the role's own step `assessment.service.ts:966-977` — re-derived by judges A and B | 0043749 | DD-3 picks a different row for round 1 — High | — |
| P-12 | Prod: timeline 2 opened 17:10 Rome; cycle 1 versions 17:16–17:39 Rome; load 1 `jobs=0 skippedTypes=6` | data-env | `UNVERIFIED — confirm at source before relying on it` (Cris, user-stated, Slack 2026-12-02) | — | Low: code defect stands regardless (P-1, regression test); only the recovery plan changes | T-3 manual post-deploy check (Santi/Cris) |
| P-13 | Yeck's `cea9a53` touches the same file in another method; not on staging | existence | `git branch -a --contains cea9a53` → `origin/dev`, `origin/fix/ai-suggestions-stuck-pending`; its diff touches `status()` (`ai-enqueue.service.ts:154-165`) and also `ai-suggestions.service.ts` and `docs/specs/assessment/ai-suggestions/` | 0043749 | Real conflict with this fix at merge — Low | — |
| P-14 | The live overlay never adds or removes an Assessed field | existence | `server/src/admin-config/field-config/live-visibility.ts:35-40` (`live` false when either side is Assessed → kept item pushed); `live-visibility.spec.ts:74,88` | 0043749 | DD-1 must apply the overlay (2 statements per type) — Low | — |
| P-15 | The read route reads the caller's current step row: round 1 the assessors step, round 2 the highest existing step among 3–5 | location | `server/src/assessment/role-steps.ts:210-222` (`currentStepPosition`); `worklist.store.ts:225-232` (`currentStepSql`); `assessment.store.ts:645-651` | 0043749 | The accepted round-2 divergence is wider or narrower — Low | — |
