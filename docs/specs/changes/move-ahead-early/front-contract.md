# Move results ahead to step 3 early — Front contract

For Yeck (front). Spec `changes/move-ahead-early` (MAE-R-9). Server only: one new read, one extended write, two read-side additions. Mockup: https://claude.ai/artifact/Bi67HUGzek6pWvjhXot3cr. Live shapes: Swagger UI (`/api/v1/docs`). Every ingestion route needs an **ADMIN** Bearer token and answers the standard envelope (`data` / `error`, `meta`). Base path `/api/v1`. `programId` is always the **CLARISA** id; `programCode` may be `null`.

## Review first

1. Call the matrix read when the step-2 card opens; show the strip and drawer from `cells[]`.
2. Start the move with `earlyCells` and a **fresh** `Idempotency-Key`; handle 409 `EARLY_CELLS_NOT_READY` by re-reading the matrix.
3. Show step 3 "Open early" from `earlyOpen` / the `early` load.

Wording change: a group is ready when its results are **resubmitted** (not "answered"). `waiting` is shown as "N not resubmitted".

## 1. `GET /timelines/:id/loads/early-readiness`

200 for every early-move state (unavailable states come back as `available: false` with a `reason`, never as an error). The usual 401/403, 404 (`TIMELINES_NOT_FOUND`) and Reporting-outage errors still apply (table below). Example (copied from `server/test/ingestion-early-readiness.e2e-spec.ts`, "December testing batch"):

```json
{"available":true,"target":{"round":2,"stepPosition":3,"stepName":"Step 3"},"cells":[{"programId":2,"programCode":"SP02","resultTypeKey":"policy_change","resubmitted":1,"carried":0,"waiting":1,"moved":0,"ready":false},{"programId":3,"programCode":"SP03","resultTypeKey":"policy_change","resubmitted":2,"carried":0,"waiting":0,"moved":0,"ready":true}],"totals":{"resubmitted":3,"carried":0,"waiting":1,"moved":0}}
```

| Field | Meaning |
|---|---|
| `available` | `true` when an early move may start now |
| `reason` | Only when not available: `STEP_NOT_PROGRAMS`, `ROUND_ONE_OPEN`, `NO_LEAD_STEP`, `WINDOW_CLOSED`, `CYCLE_CLOSED` |
| `roundOneOpen` | Count; only with `ROUND_ONE_OPEN` |
| `target` | `{ round, stepPosition, stepName }` of the Lead step; `null` with `NO_LEAD_STEP` |
| `cells[]` | One per program x result type: `programId`, `programCode`, `resultTypeKey`, `resubmitted`, `carried`, `waiting`, `moved`, `ready` |
| `totals` | The same four counts summed |

Errors of this read (there is no time-gate error):

| Status | Code | When | What to show |
|---|---|---|---|
| 404 | `TIMELINES_NOT_FOUND` | Unknown timeline | Catalog message; back to the timeline list |
| 409 | `LOADS_CATALOG_MISSING` | Reporting has no QA catalog for the cycle year | Catalog message; hide the move |
| 503 | `SERVICE_UNAVAILABLE` | Reporting is unreachable (the read lists Reporting) | "Readiness unavailable, retry"; keep the move disabled |
| 401 / 403 | auth codes | Not an ADMIN | Standard handling |

- `resubmitted` / `carried`: candidates the load would take now. `moved`: already moved early.
- `waiting`: any candidate the load would **not** take now. Common case: returned and **not resubmitted** yet (show "N not resubmitted"). It also counts a candidate skipped for another reason (for example active in another timeline), so do not claim every waiting result is awaiting the evaluator.
- `ready` = `waiting == 0` and `resubmitted + carried > 0`. A cell with only `moved` is **not** ready.
- **Groups are computed in the front (Q1):** a whole program or whole type is ready when every cell of the group that has a candidate is ready **and** at least one of its cells is `ready: true` (candidate = `resubmitted + carried + waiting > 0`). A group whose cells are all `moved` is not ready. The server returns no group fields.
- Hero count of the drawer: sum of `resubmitted + carried` over the chosen cells; target label from `target`.

## 2. `POST /timelines/:id/loads`

| Part | Rule |
|---|---|
| Header | `Idempotency-Key` required (as today) |
| Body `{}` or none | Today's load, unchanged |
| Body `earlyCells` | `[{ programId, resultTypeKey }]`: 1 to 200 distinct cells; `programId` positive integer; `resultTypeKey` 1 to 64 chars |
| Success | 202 `{ "id": 1, "status": "running" }` |

Request (from `ingestion-early-start.e2e-spec.ts`):

```json
{ "earlyCells": [ { "programId": 3, "resultTypeKey": "policy_change" } ] }
```

409 `EARLY_CELLS_NOT_READY` (the test asserts `error.code` and `error.cells`; `meta` omitted here):

```json
{ "success": false, "error": { "status": 409, "code": "EARLY_CELLS_NOT_READY", "message": "Some chosen groups are not ready to move: a result is still waiting, or the group has no results back. Review the groups and try again.", "cells": [ { "programId": 2, "resultTypeKey": "policy_change" } ] } }
```

### Errors

| Status | Code | When | What to show |
|---|---|---|---|
| 400 | `VALIDATION_FAILED` | Shape: empty list, > 200 cells, duplicate cell, bad `programId`, empty or > 64 `resultTypeKey`, missing `Idempotency-Key`. `error.fields[].field` names it (`earlyCells`, `earlyCells[0].programId`, `Idempotency-Key`) | A bug in the front; no user message beyond a generic one |
| 409 | `EARLY_CELLS_NOT_READY` | A cell outside the timeline scope, with no candidate, or with a waiting result. `error.cells` lists them in request order, with no per-cell reason | Catalog message, then **re-read the matrix** and refresh the drawer. The message may not say "outside the scope"; the re-read shows the truth |
| 409 | `EARLY_STEP_NOT_PROGRAMS` | The step in force is not `programs`, or not in progress (step 3 already in force: use a normal load) | Catalog message; hide the move |
| 409 | `EARLY_NO_LEAD_STEP` | The timeline has no `lead_assessors` step | Catalog message; hide the move |
| 409 | `LOAD_ROUND_ONE_OPEN` | Step 1 is still closing some results | Catalog message; retry in a minute |
| 409 | `LOADS_WINDOW_CLOSED`, `CYCLES_CLOSED` | Loading window or cycle closed | Catalog message |
| 409 | `LOADS_ALREADY_RUNNING` | Another load of the cycle is running | Catalog message; retry later |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Same key still processing | Retry later with the **same** key |
| 400 | `MALFORMED_JSON` | The body is not valid JSON | A bug in the front; generic message |
| 404 | `TIMELINES_NOT_FOUND` | The timeline does not exist | Catalog message; go back to the timeline list |
| 409 | `LOADS_CATALOG_MISSING` | Reporting has no QA catalog for the cycle year | Catalog message; retry will not help until Reporting is fixed |
| 503 | `SERVICE_UNAVAILABLE` | Reporting is unreachable; nothing was written | Catalog message; retry later (same key is safe) |
| 422 | `IDEMPOTENCY_KEY_REUSED` | Key already used for a different request or body | Start again with a new key |

- **Refusal order:** time gate (cycle, window, `EARLY_STEP_NOT_PROGRAMS`, `EARLY_NO_LEAD_STEP`, `LOAD_ROUND_ONE_OPEN`) first, then readiness (`EARLY_CELLS_NOT_READY`), then the running-load lock. With not-ready cells **and** a running load the answer is `EARLY_CELLS_NOT_READY`.
- **Idempotency:** the body is part of the fingerprint; a stored refusal replays for the same key. After a **4xx refusal**, send a **new** `Idempotency-Key` for the next attempt. A 5xx (including 503) is not stored, so retrying with the **same** key is safe after it, and after a network failure or `IDEMPOTENCY_IN_PROGRESS`.
- **Replayed refusals are thin:** a response with `Idempotency-Replayed: true` carries only `error.code` (and `error.fields`). `error.cells` (`EARLY_CELLS_NOT_READY`) and `error.count` (`LOAD_ROUND_ONE_OPEN`) may be **missing**: never rely on them there; re-read the matrix as the source of truth.

## 3. Load history: `GET /timelines/:id/loads` (and `/:loadId`)

An early load carries `early.cells`; a normal load has exactly its 10 usual keys in the list and **no `early` key** (the `/:loadId` detail also carries `summary`). Example (from `loads.service.early-list.spec.ts`):

```json
{"id":2,"status":"completed","total":9,"processed":9,"startedAt":"2026-12-02T09:30:00.000Z","finishedAt":"2026-12-02T09:31:00.000Z","startedBy":{"id":9,"nickname":null},"failureReason":null,"round":2,"stepPosition":3,"early":{"cells":[{"programId":3,"resultTypeKey":"policy_change"},{"programId":9,"resultTypeKey":"innovation_development"}]}}
```

The early load's `summary.returnedNotResubmitted` is **timeline-wide**, not the move's. Read the move's own outcome from `total`, `loaded`, `skipped`.

## 4. Lead and TPB views (worklist)

| Where | Field | Rule |
|---|---|---|
| `GET /worklist/timelines`, each option | `earlyOpen: true` | Present only when the timeline holds results moved early; the key is **absent** otherwise. Per timeline, not per caller role. Use it to explain "open early" while the role step reads `upcoming` |
| `GET /timelines/:timelineId/worklist`, page | `writable` | `true` for a Lead or TPB while their step is `upcoming` and the timeline has a moved result. A **UI hint, not authorization** |
| Same page, each row | `readOnlyReason` | `null` on a moved row while the step is `upcoming` (`'step_closed'` after step 3 closes); `'step_upcoming'` on an unmoved one. Gate each control by the row |

Writes: the Lead and the TPB may write on moved results before their step opens (TPB: Q3 = yes in the design, pending Santi / MG confirmation). The Lead may withdraw on a moved result while step 3 is `upcoming`, never after step 3 closes. The normal round-2 withdraw while step 3 is in progress still applies.

## Mockup mapping

| Mockup element | Source |
|---|---|
| Ready strip on the step-2 card ("N groups ready") | `early-readiness` cells, groups computed in the front (not ready when all its cells are `moved`). N counts ready program x type groups, so a result counts once; whole programs and result types are secondary text (Santi, 14-dic) |
| Drawer rows (program, type, program x type) | `cells[]` |
| "N to answer" | Becomes "N not resubmitted" (`waiting`): on the strip "N not resubmitted in this timeline" (timeline total), in the drawer per group. Results carried from round 1 count as resubmitted (Santi, 14-dic) |
| Hero count and target | Sum of chosen cells' `resubmitted + carried`; `target` |
| Confirmation and move | `POST loads` with `earlyCells` and a fresh `Idempotency-Key` |
| Step 3 "Open early" | Timeline option `earlyOpen`, or an `early` load in `GET loads` |

## Out of scope

Moving step 1 to step 2 early (Knowledge Products); per-cell refusal reasons; server-side groups.
