# Move results ahead to step 2 early — Front contract

For Yeck (front). Spec `changes/move-ahead-early-step-two` (MAS-R-9). Server only: two new routes, one history read, and additions to the SP, assessor, admin and step-3 reads. Live shapes: Swagger UI (`/api/v1/docs`). Every route below needs an **ADMIN** Bearer token and answers the standard envelope (`data` / `error`, `meta`), except where a section says otherwise. Base path `/api/v1`. `programId` is always the **CLARISA** id; `programCode` may be `null`.

This is step 1 → step 2 (assessors → programs). The step 2 → 3 move is `changes/move-ahead-early` (`front-contract.md` there); this spec only widens it (section 5).

## Review first

1. Call the readiness read when the step-1 card opens; show the strip and drawer from `cells[]`.
2. Before the move, show the **irreversible warning** (section 4). Then send the move with `earlyCells` and a **fresh** `Idempotency-Key`.
3. On 409 `EARLY_CELLS_NOT_READY`, re-read the readiness and refresh the drawer. If the 409 came after a retry with the **same** key, read the history first (section 3, "Same key after a crash").
4. Add `inStepTwo?: true` to the step-3 readiness cell type in `client/src/app/core/api/loads.models.ts` (section 5).

## 1. `GET /timelines/:id/step-two-moves/readiness`

200 for every state (an unavailable move comes back as `available: false` with a `reason`, never as a time error). The usual 401/403 and 404 (`TIMELINES_NOT_FOUND`) still apply. Example (copied from `server/test/assessment-step-two-readiness.e2e-spec.ts`, "the admin reads the matrix: the envelope, the cells and a move that is possible"):

```json
{"available":true,"target":{"round":1,"stepPosition":2,"stepName":"Programs"},"cells":[{"programId":3,"programCode":"SP03","resultTypeKey":"knowledge_product","assessed":1,"notAssessed":1,"wouldNotFinish":0,"moved":0,"ready":false}],"totals":{"assessed":1,"notAssessed":1,"wouldNotFinish":0,"moved":0}}
```

Step 1 not in progress (same file, "not in step 1: 200 with the matrix, `available` false and the reason, never a time error"; the test asserts only these fields, the rest of the body keeps the shape above):

```json
{"available":false,"reason":"STEP_NOT_ASSESSORS","cells":[{"programId":3,"assessed":1,"ready":true}]}
```

| Field | Meaning |
|---|---|
| `available` | `true` when a move to step 2 may start now |
| `reason` | Only when not available: `STEP_NOT_ASSESSORS` (step 1 not in progress), `NO_PROGRAMS_STEP`, `WINDOW_CLOSED`, `CYCLE_CLOSED` |
| `target` | `{ round: 1, stepPosition, stepName }` of the programs step; `null` with `NO_PROGRAMS_STEP` |
| `cells[]` | One per program x result type: `programId`, `programCode`, `resultTypeKey`, `assessed`, `notAssessed`, `wouldNotFinish`, `moved`, `ready` |
| `totals` | The same four counts summed |

**The counts are disjoint** (design § 6.1, amended 2026-12-14):

- `assessed`, `wouldNotFinish` and `notAssessed` **sum to the cell's open candidates**. Never add `wouldNotFinish` on top of `assessed`.
- `assessed`: every assessor who wrote on the result gave Finish, nothing changed after it, and the step-1 close would end it. `wouldNotFinish`: Assessed, but the close would mark it *not finished* (unreviewed fields, no live comment); reported apart. `notAssessed`: the rest.
- `moved` counts **separately**: results an earlier move already took to step 2. They are not candidates.
- `ready` = `notAssessed == 0 && wouldNotFinish == 0 && assessed > 0`. A cell with only `moved` is **not** ready.
- **Groups are computed in the front:** a whole program or whole type is ready when every cell of the group that has a candidate (`assessed + wouldNotFinish + notAssessed > 0`) is ready **and** at least one of its cells is `ready: true`. A group whose cells are all `moved` is not ready. The server returns no group fields.
- Hero count of the drawer: sum of `assessed` over the chosen cells, derived from section 6.1 of the design: a ready cell's candidates are all `assessed`. Target label from `target`. Readiness can change before the move, so the real number moved is `counts.returned + counts.qualityAssessed` in the move response (section 2).

Errors of this read (there is no time-gate error, and no Reporting read, so no 503 here):

| Status | Code | When | What to show |
|---|---|---|---|
| 404 | `TIMELINES_NOT_FOUND` | Unknown timeline | Catalog message; back to the timeline list |
| 400 | `VALIDATION_FAILED` | `:id` is not a positive integer | A bug in the front |
| 401 / 403 | `AUTH_PERMISSION_DENIED` and the auth codes | Not an ADMIN | Standard handling; nothing is read |

## 2. `POST /timelines/:id/step-two-moves`

| Part | Rule |
|---|---|
| Header | `Idempotency-Key` **required** |
| Body `earlyCells` | `[{ programId, resultTypeKey }]`: 1 to 200 distinct cells; `programId` positive integer; `resultTypeKey` 1 to 64 chars. Unknown keys are refused |
| Success | **200** (not 202: the move is synchronous, one transaction) `{ id, counts: { returned, qualityAssessed }, cells }` |

Request (from `server/test/assessment-step-two-move.e2e-spec.ts`, "the admin moves the SP1 cell: 200, the counts, the move id; the other cells are untouched"; `body(SP1)` with `SP1 = 1`, `TYPE = 'policy_change'`):

```json
{"earlyCells":[{"programId":1,"resultTypeKey":"policy_change"}]}
```

Response (same test; the test asserts `res.body.data` equal to this):

```json
{"id":1,"counts":{"returned":1,"qualityAssessed":1},"cells":[{"programId":1,"resultTypeKey":"policy_change"}]}
```

`returned` results have a live comment and go to the program; `qualityAssessed` results had nothing to fix. Both end round 1 now, are released to Reporting and are marked as moved.

409 `EARLY_CELLS_NOT_READY` (same file, "409 EARLY_CELLS_NOT_READY with error.cells for a cell that is not ready; the ready cell chosen with it is NOT moved"; the test asserts `error.code` and `error.cells`, `meta` omitted here; `message` is the catalog text of `EARLY_CELLS_NOT_READY`):

```json
{"success":false,"error":{"status":409,"code":"EARLY_CELLS_NOT_READY","message":"Some chosen groups are not ready to move: a result is still waiting, or the group has no results back. Review the groups and try again.","cells":[{"programId":2,"resultTypeKey":"policy_change"}]}}
```

The move is **all or nothing**: if any chosen cell is refused, nothing is written for any cell (the ready cell chosen with it is not moved).

400 missing header (same file, "no Idempotency-Key: 400 naming the header, nothing runs"; the test asserts `field` and `code` of the entry):

```json
{"success":false,"error":{"status":400,"code":"VALIDATION_FAILED","fields":[{"field":"Idempotency-Key","code":"REQUIRED"}]}}
```

### Errors

| Status | Code | When | What to show |
|---|---|---|---|
| 400 | `VALIDATION_FAILED` | Shape: missing or empty list, null list, > 200 cells, duplicate cell, bad `programId`, empty or > 64 `resultTypeKey`, an unknown key, missing `Idempotency-Key`. `error.fields[].field` names it (`earlyCells`, `earlyCells[0].programId`, `earlyCells[0].resultTypeKey`, `Idempotency-Key`) | A bug in the front; generic message |
| 409 | `EARLY_CELLS_NOT_READY` | A cell is not ready, has no candidate, is outside the timeline scope, or **stopped being ready** under the lock. `error.cells` lists them in request order, with no per-cell reason | Catalog message, then **re-read the readiness** and refresh the drawer |
| 409 | `EARLY_STEP_NOT_ASSESSORS` | Step 1 is not in progress | Catalog message; hide the move |
| 409 | `EARLY_NO_PROGRAMS_STEP` | The timeline has no programs step | Catalog message; hide the move |
| 409 | `LOADS_WINDOW_CLOSED`, `CYCLES_CLOSED` | Loading window or cycle closed | Catalog message |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Same key still processing | Retry later with the **same** key |
| 400 | `MALFORMED_JSON` | The body is not valid JSON | A bug in the front; generic message |
| 404 | `TIMELINES_NOT_FOUND` | The timeline does not exist | Catalog message; back to the timeline list |
| 422 | `IDEMPOTENCY_KEY_REUSED` | Key already used for a different request or body | Start again with a new key |
| 5xx | `INTERNAL_ERROR` | Server failure | Generic message; see the rules below |
| 401 / 403 | `AUTH_PERMISSION_DENIED` and the auth codes | Not an ADMIN | Standard handling |

There is no 503 on this route: it never calls Reporting.

- **Refusal order:** time gate (cycle, window, `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`) first, then readiness (`EARLY_CELLS_NOT_READY`).
- **Idempotency:** the body is part of the fingerprint. The same key and body after a **200** returns the first answer with the header `Idempotency-Replayed: true` and moves nothing again (test "the same key and the same body return the first answer and move nothing again"). A stored **4xx refusal** replays for the same key too (test "a refusal is remembered for its key"): after a 4xx refusal, send a **new** `Idempotency-Key` for the next attempt. A new key for a cell already moved is a new move and answers 409 `EARLY_CELLS_NOT_READY` (the cell has nothing left). A 5xx is not stored, so retrying with the **same** key is safe after it, after a network failure and after `IDEMPOTENCY_IN_PROGRESS`.
- **Replayed refusals are thin:** a response with `Idempotency-Replayed: true` carries only `error.code` (and `error.fields`). `error.cells` may be **missing**: never rely on it there; re-read the readiness as the source of truth.
- **Same key after a crash (accepted residual, design § 6.2, amended 2026-12-14):** if the server dies between commit and the key's completion, or the handler outlives its 120 s lease, a retry with the **same** key re-runs, finds nothing left to move and answers 409 `EARLY_CELLS_NOT_READY` instead of the first 200. Nothing runs twice. So a 409 `EARLY_CELLS_NOT_READY` after a retry with the same key may mean **"already moved"**: re-read `GET /timelines/:id/step-two-moves` (section 3) and, if a move lists the chosen cells, show it as done.

## 3. `GET /timelines/:id/step-two-moves` (history)

The timeline's moves, newest first. Example (same move file, "MAS-R-7: the history lists the move with who, when, the cells and the counts, newest first"; the test uses the seeded admin "Ada" and a fixed clock; `movedBy.id` is the admin's user id in that run):

```json
[{"id":1,"movedAt":"2026-11-05T10:00:00.000Z","movedBy":{"id":1,"nickname":"Ada"},"cells":[{"programId":1,"resultTypeKey":"policy_change"}],"counts":{"returned":1,"qualityAssessed":1}}]
```

Moves to step 2 are separate from loads and from moves to step 3 (`GET /timelines/:id/loads`).

## 4. The irreversible warning

Show this text before the admin confirms, with N = the hero count (sum of `assessed` over the chosen cells; after the move, `counts.returned + counts.qualityAssessed` is the real number):

> These N results close for the assessors and are sent to the program. This cannot be undone.

There is no undo route. Results not chosen stay in step 1 and are never affected; the step-1 close ends them on its date and skips the moved ones.

## 5. Step 3 follows (chain, MAS-R-6)

A cell moved to step 2 can later move to step 3 with the existing `POST /timelines/:id/loads` + `earlyCells`, **while step 1 is in progress or before step 2 opens** (the by-move window below). One step at a time: a cell never moved to step 2 is refused (`EARLY_STEP_NOT_PROGRAMS`).

On `GET /timelines/:id/loads/early-readiness`, a cell gets `inStepTwo: true` **only when**:

- at least one round-1 result of the cell was moved to step 2, **and** every round-1 result of the cell that is under assessment (auto-validated and not-in-QA excluded) was moved, **and**
- the timeline is in the **by-move window**: step 1 in progress, or step 2 upcoming.

A cell that mixes moved results with results ended by the step-1 close is **not** `inStepTwo`: it waits for step 2 to open by date.

Otherwise the key is **absent** (never `false`). Add `inStepTwo?: true` to the cell type in `client/src/app/core/api/loads.models.ts` (it has no `inStepTwo` yet).

In the by-move window the step-3 drawer reads `available` as: at least one cell is `ready` **and** `inStepTwo`, and the timeline has a Lead step. Cells without `inStepTwo` show as not movable yet. The start still refuses with `LOAD_ROUND_ONE_OPEN` **per cell** if a round-1 result of a chosen cell is still open. Once step 3 is in force, readiness answers as today and no cell carries `inStepTwo`.

Example (copied from `server/test/ingestion-early-chain.e2e-spec.ts`, "the readiness GET reads inStepTwo on the moved cell only, and is available"; the test asserts these fields of the SP03 cell, the other cell has no `inStepTwo` key):

```json
{"programId":3,"ready":true,"resubmitted":2,"inStepTwo":true}
```

Start (same file, "KPs chained: the moved cell is accepted in step 1 as round 2 on the Lead step, although another cell has an open round-1 result"):

```json
{"earlyCells":[{"programId":3,"resultTypeKey":"policy_change"}]}
```

answers 202:

```json
{"id":1,"status":"running"}
```

## 6. What the program, the assessors and the admin see

**`movedToStepTwo`.** The result detail of the SP, the assessor and the admin carries `movedToStepTwo: { at, moveId }` **only when the result is stamped** (moved to step 2). For any other result the key is **absent**. Example (copied from `server/test/sp-moved-step-two.e2e-spec.ts`, "SP detail of a moved result: its comment is visible, it is writable, and it names the move"; `at` is the seeded move time, `moveId` the id the move answered):

```json
{"movedToStepTwo":{"at":"2026-11-05T10:00:00.000Z","moveId":1}}
```

The same test file asserts the assessor and admin details return the equal value ("MAS-NFR-3 the assessment detail of the assessor and of the admin names the move; an unmoved result has no such key").

**SP step strip.** For a moved result the SP `step` strip keeps showing the **timeline's** dates (step 2 `upcoming`) while the result is already answerable (`writable: true`, `readOnlyReason: null`). An unmoved result in the same state reads `writable: false` with `readOnlyReason: "step_not_open"`. Explain the early window from `movedToStepTwo`, not from the strip. After step 2 closes by date, both read `step_closed` and a response is refused with 409 `SP_STEP_CLOSED`; the comments stay visible and `movedToStepTwo` stays.

**QA stage.** A moved result that ended returned reads **Returned to program** (existing status value) in every QA stage reader from the move, instead of Assessed.

**Clarification (MAS-R-4, amended 2026-12-14).** Programs can no longer send a new `request_clarification` (LRM-R-5). Stored requests on moved results stay answerable by the assessor while step 2 is upcoming or in progress (`POST /assessment-comments/:id/clarification-answer`). After step 2 closes the answer is refused with 409 `ASSESSMENT_STEP_CLOSED`.

**Assessor writes on a moved result are refused** (MAS-R-3) while step 1 is still in progress. Disable these controls on a row that carries `movedToStepTwo`:

| Write | Answer |
|---|---|
| Add a comment, validate a field, give Finish, delete a round-1 comment | 409 `ASSESSMENT_FINISHED` |
| Withdraw a round-1 comment | 409 `ASSESSMENT_STEP_CLOSED` |

Results not moved stay writable for their assessors until step 1 closes by date.

## Mockup mapping

| UI element | Source |
|---|---|
| Ready strip on the step-1 card ("N groups ready") | Readiness `cells`, groups computed in the front (not ready when all its cells are `moved`) |
| Drawer rows (program, type, program x type) | `cells[]`; show `notAssessed` as "N not assessed" and `wouldNotFinish` as its own count |
| Hero count and target | Sum of the chosen cells' `assessed`; `target` |
| Confirmation | The warning of section 4 |
| Move | `POST step-two-moves` with `earlyCells` and a fresh `Idempotency-Key` |
| "Moved early" mark on a result | `movedToStepTwo` |
| Step 3 chained drawer | Step-3 readiness with `inStepTwo` (section 5) |

## Out of scope

Undoing a move; moving step 1 straight to step 3; per-cell refusal reasons; server-side groups.
