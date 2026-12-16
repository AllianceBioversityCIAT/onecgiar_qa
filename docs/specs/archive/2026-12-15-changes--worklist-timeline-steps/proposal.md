# Proposal: every step's dates on each worklist timeline (F-096)

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/worklist-timeline-steps` |
| Slug | `worklist-timeline-steps` — derived from the free-text argument |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs, nestjs-testing · Angular (`client/package.json`) → angular-developer (front is Yeck's, not in scope) |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-15 ("si apruebo sigamos con el specify") |
| Source | Yeck, Slack 15-Dec 14:27, relayed by the coordination session `onecgiar-qa-a1` (source questions answered by the brief: Slack request, no Jira ticket, no mockup) |
| Owner | Santi (back). Front: Yeck (informative timeline for all roles) |
| Branch | `feat/worklist-timeline-steps` from `origin/staging` `7b944a3a`, worktree `D:\PRMS\onecgiar_qa-f096` |
| Depends on | none |
| Parallel-safe | yes for migrations (none). Shares `worklist.service.ts`, `models/worklist.model.ts`, `test/assessment-worklist.e2e-spec.ts` with other worklist branches → trivial additive conflict at most |

## 1. Intent

Yeck is building an informative timeline that shows the dates of **all** steps (all roles) to any reviewer. Give the front those dates in the call it already makes.

## 2. Problem / Current Behavior

| Today | Citation |
|---|---|
| `GET /worklist/timelines` returns per timeline only `step` (the caller's step in force) and `roleSteps` (one entry per reviewer role of the caller) | `server/src/assessment/worklist.service.ts:273-327` (`stepOf`, `roleSteps`, `option`) |
| An Admin with no reviewer role gets `roleSteps: []` | `worklist.service.ts:297-306`; `models/worklist.model.ts` `roleSteps` description |
| The full step list (`GET /cycles/:id/timelines`) is Admin-only | `UNVERIFIED — confirm at source before relying on it` (relayed by `onecgiar-qa-a1`) |
| The service already holds every step of each offered timeline (`timeline.steps`: position, name, audience, opensAt, closesAt) and computes states with `viewTimeline` | `worklist.service.ts:274-281`; `role-steps.ts` `roleStepState` → `viewTimeline` |
| Step states: `closed` / `in_progress` / `upcoming`, Rome `YYYY-MM-DDTHH:mm`; on hold (step 1 opened, no load) every step is `upcoming` | `admin-config/timelines/timeline-view.ts:9,78-88` |

## 3. Proposed Outcome

Each item of `timelines[]` carries a new key `steps`: every step of that timeline, in position order, with its dates and its state. The value is the same for every caller who can see the timeline. Nothing else changes.

```json
"steps": [
  { "position": 1, "name": "QA Platform open for assessors", "audience": "assessors",
    "opensAt": "2026-03-01T00:00", "closesAt": "2026-03-31T23:59", "status": "in_progress" }
]
```

## 4. Scope

- `WorklistTimelineOption.steps` in the service, built from `timeline.steps` + ONE `viewTimeline` call per timeline (no new statement, no new I/O).
- OpenAPI: `WorklistTimelineStepModel` + `steps` on `WorklistTimelineModel`.
- Tests: service spec, worklist e2e (the exact `toEqual` at `test/assessment-worklist.e2e-spec.ts:108` gains `steps`), openapi e2e.
- `front-contract.md` for Yeck.

## 5. Non-Goals

- No people data (no assignees, counts, names).
- No change to `step`, `roleSteps`, `defaultTimelineId`, the timeline list, or who can see a timeline.
- No per-membership "moved early" state: `steps[].status` is the timeline's date state (the `earlyOpen` flag already says a timeline has moved memberships).
- No front work, no migration, no admin route change.

## 6. Affected Users, Systems, And Specs

| Affected | How |
|---|---|
| Every caller of `/worklist/timelines` (all reviewer roles, Admin) | One more key per timeline |
| Front (`client/src/app/core/api/assessment.models.ts` and readers of `roleSteps`) | Optional field; existing code ignores it |
| Specs | `assessment/step-1-assessment` (worklist contract), `admin-config/timeline-step-times` (state rule reused) |

## 7. Visual Reference

- Source: None
- Notes: backend-only; Yeck owns the timeline UI.

## 8. Requirement Delta Preview

### ADDED Requirements

- Each worklist timeline returns `steps`: all of its steps, ordered by `position`, each with `position`, `name`, `audience`, `opensAt`, `closesAt`, `status`.
- `status` (named so at Yeck's request) uses the admin timeline rule (`viewTimeline`): its value is the same as `TimelineStepModel.state` for the same timeline and minute, including the hold (every step `upcoming`).
- A timeline with no steps returns `steps: []` (the key is never omitted).

### MODIFIED Requirements

- none (additive).

### REMOVED Requirements

- none.

## 9. Approach Options

| Option | What | Trade-off |
|---|---|---|
| **A. `steps` on `/worklist/timelines` (recommended)** | Map `timeline.steps` + one `viewTimeline` per timeline | Smallest; data already in memory; one call for the front |
| B. Open `GET /cycles/:id/timelines` to reviewers | Change guard of an admin route | Exposes assignment counts and readiness (people-related); wider auth change |
| C. New route `GET /worklist/timelines/:id/steps` | Separate read | Extra round trip and guard for data already returned |

## 10. Recommended Approach

**A.** Field names follow the two shapes the front already reads (`WorklistStepModel` and `TimelineStepModel`). That means `position` rather than `order`, plus `audience`, so the front can match a step to a role. The state field is `status`, as Yeck asked (15-Dec); its values are the ones `state` uses elsewhere.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Proposed answer |
|---|---|---|
| Q1 | Names: request said `order` / `status`; existing models use `position` / `state` | **Decided by Yeck** (Slack, relayed by `onecgiar-qa-a1`, 15-Dec): `position`, `audience` and **`status`** (not `state`), key always present. His front `feat/overview-timeline-dates` reads `status` (`client/src/app/core/api/assessment.models.ts`, `WorklistTimelineStep.status`) |
| Q2 | Include `audience`? | Yes: it is the step's role key, not people data, and lets the front label "Assessors / Programs / Lead / TPB / PPU" |
| R1 | Exact-shape tests pin the timeline object (`assessment-worklist.e2e-spec.ts:108` `toEqual`) | List them as consumers at specify time (recurrence of KZ-ingestion--timeline-sync-2) |
| R2 | Other open worklist branches touch the same files | Additive; resolve the trivial conflict when the second one lands |

## 12. Success Criteria

- Every timeline in `/worklist/timelines` carries `steps` with every step, ordered, with Rome minutes and states equal to the admin view's.
- Existing keys and values unchanged; the unit, e2e and OpenAPI suites are green.
- `front-contract.md` lets Yeck build the timeline without reading the server.

## 13. Next Step

```text
/akili-specify changes/worklist-timeline-steps
```

Lite depth: one build task (service + model + tests) and one contract-and-gates task.
