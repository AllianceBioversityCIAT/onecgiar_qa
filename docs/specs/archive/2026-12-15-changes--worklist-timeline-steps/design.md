# Every step's dates on each worklist timeline (F-096) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/worklist-timeline-steps` |
| Depth | Lite |
| Verified at | `origin/staging` `7b944a3a` |
| Stack / skills | NestJS (`server/package.json`) → nestjs-feature (lead), nestjs-testing (support) per `backend-routing.md`; no front work |
| Architecturally significant | no (one additive response field, no new module, query, or data flow) |

## 2. Executive Summary

`WorklistService.timelines` already holds each offered timeline's steps (ordered, named) and the Rome minute. For each timeline it calls `viewTimeline` once, the admin step-state rule. Then it maps every step to `{ position, name, audience, opensAt, closesAt, status }` under a new key, `steps`. One new OpenAPI model describes it. No store, SQL, guard, or migration changes.

## 3. Architecture Overview

| Layer | Change | Req |
|---|---|---|
| Store (`worklist.store.ts`) | none: `WorklistTimeline.steps` already ordered with `name` (P-2) | NFR-1 |
| Service (`worklist.service.ts`) | `WorklistTimelineOption.steps`; built in the existing `offered.map` from `timeline.steps` + one `viewTimeline` per timeline, with the `hasLoad` and `now` already in `timing` | FR-1, FR-2 |
| Model (`models/worklist.model.ts`) | new `WorklistTimelineStepModel` (6 fields, `audience` and `status` as enums); `steps` required on `WorklistTimelineModel` | FR-3 |
| Fake (`test/support/in-memory-assessment.ts`) | none: it already sorts steps and carries names (P-3) | — |
| Front | none (Yeck, by `front-contract.md`) | FR-3 |

## 4. Extended Directory Structure

No new files in `server/src`. New: `docs/specs/changes/worklist-timeline-steps/front-contract.md`.

## 5. Data Model

No change.

## 6. API Design

`GET /worklist/timelines`: each `timelines[]` item gains `steps: WorklistTimelineStep[]`, always present. Position order. Key order on the item: `id, name, kind, roles, step, roleSteps, steps`, then optional `earlyOpen` (it stays the last key). Same guard, status codes and envelope.

## 7. Backend Module Design

- **State source (DD-1):** `viewTimeline({ steps, assignedRoles: [], now, hasLoad }).stepStates[position]`, the same call `roleStepState` and `audienceStepState` make (P-4). It is computed once per timeline, not once per step.
- **Caller independence (DD-2):** built only from `timeline` and `timing`, never from `access`, `admin` or reviewer rows.
- **Field set (DD-3):** exactly the six fields. `TimelineViewStep` carries no person data; `name` and `audience` are step config (P-1).

## 8. Frontend / UX

n/a (backend only). Contract in `front-contract.md` (T-2).

## 9. Shared Contracts

`WorklistTimelineStepModel` is local to `assessment`. It does not reuse `TimelineStepModel` (admin), because that model carries deprecated `opensOn`/`closesOn`, `round` and `requiresLoad`, which are not part of this contract.

## 10. Design Decisions

| ID | Decision | Rejected | Why |
|---|---|---|---|
| DD-1 | State from `viewTimeline` (the timeline rule, hold included) | Per-role `roleStepState` for each step | The programs step has no reviewer row, and FR-1 asks for parity with the admin view |
| DD-2 | Same list for every caller | Filter by caller roles | Yeck's timeline is for all roles; `roleSteps` already covers the caller's own steps |
| DD-3 | Names `position`, `audience`, `status` (Yeck, 15-Dec, relayed by `onecgiar-qa-a1`); `status` values = `TimelineStepState` | `order`; `state` | `position` matches the existing models; `status` is what Yeck's front (`feat/overview-timeline-dates`, `WorklistTimelineStep.status`) already reads on dev |
| DD-4 | `steps` placed before the optional `earlyOpen` | Last key | Keeps `earlyOpen` the trailing optional key (move-ahead-early DD-8's "absent, not false" stays intact) |

Reversion challenge (Step 2.3): n/a, nothing is removed or inverted.

### Budget (Step 2.4)

| Tasks | Prod LOC | Test LOC | Review rounds |
|---|---|---|---|
| 2 | ~35 | ~150 (incl. key-only edits of 3 pins) | 2–3 (tripwire: > 3 tasks, ~350 LOC, 5 rounds) |

Matches Lite.

## 11. Premise Ledger

Count: 9 verified · 0 `UNVERIFIED` (P-7..P-9 added after Judgment Day, 15-Dec).
Triggers: `consumer` fired (response shape changes); `live-path` and `shared-state` none apply, because the request names no user action and changes no shared state, only an additive read.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | A worklist timeline step carries position, audience, opensAt, closesAt and name, and no person data | location | `server/src/assessment/worklist.store.ts:79-81` (`WorklistStep extends TimelineViewStep { name }`); `admin-config/timelines/timeline-view.ts:11-16` | `7b944a3a` | DD-3 field set (High) | — |
| P-2 | The store returns steps ordered by position | data-env | `worklist.store.ts:89` ("Steps ordered by position"), `:493` `.orderBy(asc(timelines.id), asc(timelineSteps.position))` | `7b944a3a` | T-1 adds a sort (Low) | — |
| P-3 | The in-memory fake also sorts steps | data-env | `server/test/support/in-memory-assessment.ts:565` `steps: [...t.steps].sort((a, b) => a.position - b.position)` | `7b944a3a` | the order test must seed out of order and assert the service output (Low) | — |
| P-4 | `viewTimeline` gives per-position states with the hold rule; role helpers call it with `assignedRoles: []` | location | `timeline-view.ts:71-88`; `assessment/role-steps.ts` `roleStepState` and `audienceStepState` (`viewTimeline({ steps, assignedRoles: [], now, hasLoad })`) | `7b944a3a` | DD-1 (High) | — |
| P-5 | `timelines()` already has `timing` (steps, now, hasLoad) per timeline, with no extra I/O | location | `worklist.service.ts:271-278` | `7b944a3a` | NFR-1 (High) | — |
| P-6 | Readers that pin the timeline item's exact shape: `test/assessment-worklist.e2e-spec.ts:108` (`toEqual` of `data`), `src/assessment/worklist-moved-early.service.spec.ts:181` (`Object.keys(plain)` list) and `:189` (`toEqual(moved)`); others use `toMatchObject` / field reads; the front type is optional-tolerant | consumer | `grep -rln "\.timelines(\|/worklist/timelines" server/src server/test --include=*.ts` → 10 files; each read for `toEqual`/`Object.keys` on a timeline item: hits only at the three lines above; `grep -rn "WorklistTimelineModel\|WorklistTimelineOption" server client --include=*.ts` → model, service, `assessment-worklist.e2e-spec.ts:728` (reads `roles.description` only) | `7b944a3a` | T-1 Consumers (Low) | — |
| P-7 | The server's step `status` and `audience` values equal the front's types: `TimelineStepState` = `closed`/`in_progress`/`upcoming`; `StepAudience` = `assessors`, `programs`, `lead_assessors`, `tpb`, `ppu` | consumer | `server/src/admin-config/timelines/timeline-view.ts:9`; `default-steps.ts:2-3`; front `origin/feat/overview-timeline-dates`: `client/src/app/core/api/assessment.models.ts` (`WorklistTimelineStep.status: StepState`), `cycles.models.ts:33` (`STEP_AUDIENCES`), re-run by both judges | `7b944a3a` | OpenAPI enums and the T-2 note (High) | — |
| P-8 | `viewTimeline` with no steps returns no states and no hold, so mapping an empty list gives `[]` | location | `timeline-view.ts:74-88` (`first === undefined` → `onHold` false) | `7b944a3a` | FR-1 "no steps" scenario (Low) | — |
| P-9 | The full step list route is Admin-only | other | `admin-config/timelines/timelines.controller.ts:81` (class `@RequirePermission(Permission.ADMIN_ACCESS)`), `:159` (`@Get('cycles/:id/timelines')`) | `7b944a3a` | Proposal option B (Low) | — |

**Order:** the service does not re-sort. P-2 (store SQL) and P-3 (fake) are the guarantee. A test that seeds steps out of order cannot catch a missing service sort, because the fake sorts first (Judgment B-1). T-1 asserts the output order, and P-2 covers the order defect class.

Kaizen: P-6 is the pin sweep that KZ-ingestion--timeline-sync-2 and its recurrences (QA-11, QA-03, today) ask for.
