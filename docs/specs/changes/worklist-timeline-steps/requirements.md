# Every step's dates on each worklist timeline (F-096) — Requirements

## 1. Document Control

| Spec path | Status | Source | Last updated |
|---|---|---|---|
| docs/specs/changes/worklist-timeline-steps | Draft | F-096, Yeck (Slack 15-Dec 14:27) via `onecgiar-qa-a1` | 2026-12-15 |

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite |
| Approval Mode | gated (proposal approved by Santi, 2026-12-15) |

## 2. Executive Summary

`GET /worklist/timelines` adds a `steps` list to each timeline, with every step of that timeline, its dates and its state. Yeck's front can then draw an informative timeline for every role without the Admin-only route. The change is additive and read-only: no people data, no migration, and no change to existing keys.

## 3. Glossary

| Term | Meaning |
|---|---|
| Step | One of a timeline's steps (5 by default): `position`, `name`, `audience` (`assessors`, `programs`, `lead_assessors`, `tpb`, `ppu`), `opensAt`, `closesAt` |
| Rome minute | `YYYY-MM-DDTHH:mm`, wall clock in `Europe/Rome`, no offset |
| Step state | `closed` / `in_progress` / `upcoming`, computed on read from the dates and the server minute; on hold (step 1 opened, no load) every step is `upcoming` |

## 4. System Context & Scope

| Today | Citation |
|---|---|
| Each `/worklist/timelines` item carries `id`, `name`, `kind`, `roles`, `step`, `roleSteps`, optional `earlyOpen`; only the caller's own role steps | `server/src/assessment/worklist.service.ts:57-76,308-328` |
| The timeline read already loads every step, ordered by position, with its name | `worklist.store.ts:79-90` (`WorklistStep`, "Steps ordered by position"), `:493` (`asc(timelineSteps.position)`) |
| The admin timeline view states each step with `closed` / `in_progress` / `upcoming` and the hold rule | `admin-config/timelines/timeline-view.ts:9,78-88`; `models/timeline.model.ts:90-98` |

In scope: one new key per timeline item, its OpenAPI model, its tests, a front contract note. Out of scope: front, admin routes, who sees which timeline, `step`/`roleSteps`, per-membership early state.

## 5. Stakeholders / Personas

| Role | Scope | Need |
|---|---|---|
| Any reviewer (Assessor, Lead, TPB, PPU) and Admin | Callers of `/worklist/timelines` | See when every step opens and closes, not only their own |
| Yeck (front) | Timeline UI | A stable, documented shape |

## 6. Functional Requirements

### FR-1: Every step on each worklist timeline

Each timeline in `GET /worklist/timelines` SHALL carry `steps`: every step of that timeline, ordered by `position`, each with exactly `position`, `name`, `audience`, `opensAt`, `closesAt`, `status`.

#### Scenario: A timeline with five steps

- GIVEN a timeline with five steps, the server minute inside step 1, and a load
- WHEN any caller who sees it calls `GET /worklist/timelines`
- THEN its item has `steps` with five entries, positions 1..5 in order, each with the step's stored name, audience and Rome-minute dates
- AND step 1 reads `in_progress`, a step whose `closesAt` is past reads `closed`, and a later step reads `upcoming`
- AND IT MUST give the same `status` value as the admin timeline view (`TimelineStepModel.state`) for the same timeline and minute, the hold included (step 1 opened, no load → every step `upcoming`)
- BUT it must NOT carry any person data (no assignee, count, name or email of a person)

#### Scenario: Same steps for every caller

- GIVEN an Assessor, a Lead and an Admin with no reviewer role who all see the same timeline
- WHEN each calls `GET /worklist/timelines`
- THEN the three `steps` lists are equal
- BUT it must NOT depend on the caller's roles (unlike `step` / `roleSteps`)

#### Scenario: A timeline with no steps

- GIVEN a timeline the caller sees that has no steps
- WHEN the caller calls `GET /worklist/timelines`
- THEN its item has `steps: []`
- AND IT MUST keep the key (never omitted)

### FR-2: Nothing else changes

The existing response SHALL stay as it is.

#### Scenario: Existing keys unchanged

- GIVEN any caller and any set of timelines
- WHEN the caller calls `GET /worklist/timelines`
- THEN `timelines` (which and in what order), `id`, `name`, `kind`, `roles`, `step`, `roleSteps`, `earlyOpen`, `defaultTimelineId` and `timeZone` equal today's values
- BUT it must NOT add a database statement to the request

### FR-3: Document the contract

The OpenAPI document SHALL describe `steps` (array of a step model with the six fields, `status` enum `closed`/`in_progress`/`upcoming`), and `front-contract.md` SHALL tell the front the shape, the state rule (hold included), that it is the same for every caller, and that it is not the caller's own step.

#### Scenario: OpenAPI

- GIVEN the generated OpenAPI document
- WHEN the worklist timeline schema is read
- THEN it has a required `steps` array whose item has `position`, `name`, `audience`, `opensAt`, `closesAt`, `status` (enum of the three states)

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Performance | A caller lists timelines | Same number of DB statements as today; one in-memory state computation per timeline | none (adds no query) |
| NFR-2 | Compatibility | An existing front build reads the response | Additive key only; every existing assertion holds except exact-shape pins that gain `steps` | — |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Wrong state (role rule instead of timeline rule, hold missed) | service spec with an on-hold timeline + a mid-timeline minute, compared against `viewTimeline` | — |
| Wrong order / missing step | service spec and e2e assert every step, in position order | The store SQL guarantees the order (`worklist.store.ts:493`). The fake also sorts, so a missing service sort cannot be caught by a test (accepted, design P-2) |
| Key omitted or caller-dependent | service spec `Object.hasOwn` (T-1 f) + equality across callers (service d, e2e) | — |
| Shape drift vs OpenAPI | openapi e2e | — |
| Type error not seen by vitest | `npm run build` | — |
| Exact-shape pins broken | full unit + e2e suites | — |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Every step on each worklist timeline | five steps; same for every caller; no steps | T-1 |
| FR-2 | Nothing else changes | existing keys unchanged | T-1 |
| FR-3 | Document the contract | OpenAPI | T-1 (OpenAPI), T-2 (front note) |
| NFR-1 | No new statement | — | T-1 |
| NFR-2 | Compatibility | — | T-1, T-2 |
