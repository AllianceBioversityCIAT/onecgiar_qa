# Every step's dates on each worklist timeline (F-096) — Front contract

For Yeck (front, `feat/overview-timeline-dates`). Spec `changes/worklist-timeline-steps` (FR-1..FR-3). It is a server change only: one key is added to each timeline of an existing route. Live shapes: Swagger UI (`/api/v1/docs`, `WorklistTimelineStepModel`). Base path `/api/v1`, with the usual Bearer token and envelope.

## Review first

1. `steps` is **always present** on every timeline from this deploy on, and is `[]` when a timeline has no steps. Your "absent → show my own step only" fallback stays valid for older servers.
2. The field is **`status`** (not `state`), with values `closed` | `in_progress` | `upcoming`, which equal your `StepState`.
3. `steps` is **the same for every caller** who sees the timeline. It is not the caller's own step: keep `step` and `roleSteps` for that.

## 1. Shape — `GET /worklist/timelines` → `data.timelines[].steps`

```json
"steps": [
  { "position": 1, "name": "QA Platform open for assessors", "audience": "assessors",
    "opensAt": "2026-03-01T00:00", "closesAt": "2026-03-31T23:59", "status": "closed" },
  { "position": 2, "name": "Programs review", "audience": "programs",
    "opensAt": "2026-04-01T00:00", "closesAt": "2026-04-15T23:59", "status": "in_progress" }
]
```

| Field | Type | Meaning |
|---|---|---|
| `position` | number | The step's number in that timeline, 1-based. The list comes in `position` order |
| `name` | string | The step name the Admin set |
| `audience` | `assessors` \| `programs` \| `lead_assessors` \| `tpb` \| `ppu` | Who works the step (your `StepAudience`). Each audience appears at most once; a timeline can have fewer than five steps |
| `opensAt` / `closesAt` | string | Rome wall-clock minute, `YYYY-MM-DDTHH:mm`, no offset (`timeZone` is `Europe/Rome`). Open from :00 of `opensAt` to :59 of `closesAt` |
| `status` | `closed` \| `in_progress` \| `upcoming` | The timeline's date state at the server clock (below) |

The keys are exactly these six. There is no person data: no assignees, counts, names or emails.

## 2. `status` rule

The rule is the same as the Admin timeline view (`GET /cycles/:id/timelines`, `steps[].state`) for the same timeline and minute:

| Case | `status` |
|---|---|
| `closesAt` is past | `closed` |
| `opensAt` ≤ now ≤ `closesAt` | `in_progress` |
| `opensAt` is ahead | `upcoming` |
| **On hold:** step 1's opening minute has passed and the timeline has **no load** yet | **every step `upcoming`**, whatever its dates |

## 3. Things to know

- **Moved ahead early (`earlyOpen: true`):** `status` is the timeline's date state, not a per-result one. On a timeline with results moved ahead to step 3, the Lead/TPB step can read `upcoming` while those moved results are already writable. The writable state lives on each row (`readOnlyReason`), not here.
- **Key order** on the timeline: `id, name, kind, roles, step, roleSteps, steps`, then `earlyOpen` only when true.
- No new query parameter, no new route, no change to `step`, `roleSteps`, `defaultTimelineId` or `timeZone`.

## 4. Deploy

The change is additive. Your branch (`feat/overview-timeline-dates`, already on dev) reads `steps` when present, so the two can deploy in any order.
