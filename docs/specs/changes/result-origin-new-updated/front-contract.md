# New vs updated results — Front contract

For Yeck (front, `feat/results-new-updated`). Spec `changes/result-origin-new-updated` (ROU-R-3, ROU-R-4, ROU-R-6). Server only: one row field and one query filter on the existing worklist route. Live shapes: Swagger UI (`/api/v1/docs`). Base path `/api/v1`; the usual Bearer token and envelope.

## Review first

1. Every worklist row now carries the key `isReplicated` — **always present**, also when the value is `null`. Your "server knows origin" check (`Object.hasOwn(row, 'isReplicated')`) holds from this deploy on.
2. `origin` is accepted in the **same deploy** (ROU-R-6): no build of this branch sends the key without the filter.
3. `isReplicated` is **not** the existing `updated` flag (see § 3).
4. **Open before PROD:** the pill wording depends on design.md P-10 (what Reporting's `is_replicated` means for every result type). Do not ship the pill to PROD until Santi closes P-10 with the Reporting twin; dev/qatest is fine.

## 1. Row field — `GET /timelines/:timelineId/worklist` → `data.rows[].isReplicated`

| Value | Meaning | Your pill |
|---|---|---|
| `true` | Reporting copied the result from an earlier phase | "Updated result" |
| `false` | First reported this phase | "New result" |
| `null` | Unknown: loaded before this change (December batch, no back-fill), or loaded while Reporting did not send the field yet | No pill |

The value is read once, when the result is loaded, and never changes for that membership (like the snapshot).

## 2. Query filter — `origin`

| Request | Rows returned |
|---|---|
| no `origin` | Every row, exactly as before (unknown rows included) |
| `origin=new` | `isReplicated: false` only |
| `origin=updated` | `isReplicated: true` only |
| `origin=new,updated` (or repeated `origin=new&origin=updated`) | `true` and `false`; **not** the `null` rows |
| `origin=new,new` | Same as `origin=new` (duplicates collapse) |
| `origin=old`, `origin=` (empty), more than 50 values | 400 `VALIDATION_FAILED` |

- Combines with `status`, `programId`, `resultTypeKey`, `q` with AND; sorting and `meta.page.nextCursor` work as for any filter.
- The **counters ignore** `origin`, like every other filter.
- Leave `origin` out when the user picks nothing (an empty value is a 400, same as `status=`).
- The **comments export** (`GET /timelines/:timelineId/comments.xlsx`, `server/src/assessment/comments-export/comments-export.controller.ts:64`) does **not** take `origin` (out of scope); do not forward it there. Your `CommentsExportQuery` already has no `origin` field (`client/src/app/core/api/assessment.models.ts:199-206` on `feat/results-new-updated`).

## 3. Not the `updated` flag

| Field | Meaning |
|---|---|
| `updated` (existing, unchanged) | A round-2 re-entry whose fields changed since round 1 |
| `isReplicated` (new) | The result was copied from an earlier **reporting phase** (an update of last year's result) |

A row can be both, either or neither. Keep the two labels distinct.

## 4. Dependency and rollout

- Reporting sends `is_replicated` in `GET /api/qa/results` from its twin change (`onecgiar_pr`, `feat/qa-results-is-replicated`). Results loaded before that reaches the environment read `null`.
- Database: migration `0024_result_origin` adds `timeline_results.is_replicated` (nullable, no default); the qatest pipeline runs it on the dev deploy.
- Meaning of `is_replicated` for every result type: relayed from the Reporting twin, **not yet read at source** (design.md P-10, `UNVERIFIED`): `true` only when `result.is_replicated = 1`, set by the phase-copy for any type. Open until Santi closes P-10 (see "Review first" #4).
