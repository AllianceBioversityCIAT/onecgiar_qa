# Timeline comments export (.xlsx) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/comments-export` |
| Status | **Delivered** outside the AKILI flow (corrected at archive, 2026-12-15): server `c6706f67` (xlsx export), client `56c416c3` (Export comments with a real download), fix `c741425c` (Programs step found by audience) — all on `main` (`e27e415c`) |
| Depth | Lite |
| Source | Findings log F-061 (MG looked for the export; it did not exist), Jira P2-3914 (export by step, agreed as .xlsx on 2026-11-11) |
| Last updated | 2026-12-10 |

## 2. Summary

An Admin downloads every QA comment of one timeline as an Excel file from Cycle → timeline menu → **Export comments**. The file has one row per comment, with what happened after it (program response, clarification answer, Lead / TPB / PPU decisions), and one row for each result that has no matching comment, so it lists the same results Results shows with the same filters.

## 3. Contract

`GET /api/v1/timelines/{timelineId}/comments.xlsx` — Bearer access token, `ADMIN_ACCESS` (route guard and service).

Query, all optional (anything else is 400 `VALIDATION_FAILED`):

| Param | Meaning |
|---|---|
| `status` | csv of QA statuses (the worklist's validator) |
| `programId` | csv of CLARISA program ids (the worklist's validator) |
| `resultTypeKey` | csv of result type keys (the worklist's validator) |
| `step` | 1..5: comments made in that step. **2 = the step-1 comments the program saw** (`visible_to_program_at` set) — *decision for Santi* |
| `includeDeleted` | `true` adds withdrawn and deleted comments, marked in *Comment state* (`false` by default) — *decision for Santi: withdrawn treated as deleted* |

200: `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="qa-comments-timeline-<id>-<YYYY-MM-DD>.xlsx"` (Rome day), `Cache-Control: no-store`. One sheet `Comments`, header bold, frozen and filtered.

Columns: Result code · Title · Timeline · Round · Science program code · Science program · Result type · QA status · Assessed by · Section · Field · Field validation (Green / Grey / —) · Step (`<pos> · <name>`) · Comment · Comment by · As Admin · Comment date (Rome) · Comment state · Program response · Program response text · Responded by · Responded at · Clarification answer · Lead assessor decision · Lead assessor comment · TPB decision · TPB comment · PPU.

Errors (JSON envelope, always before the first byte): 400 `VALIDATION_FAILED`, 401 `AUTH_TOKEN_INVALID` / `AUTH_USER_NOT_ADMITTED`, 403 `AUTH_PERMISSION_DENIED`, 404 `TIMELINES_NOT_FOUND` (not in the active cycle), 503 `SERVICE_UNAVAILABLE` (Reporting catalog). A year with no Reporting catalog keeps the field keys as labels. A failure after the file started cuts the connection: the zip has no central directory, so it never opens as a complete file.

## 4. Design

- `server/src/assessment/comments-export/`: controller (`@Res()`, as `sp-csv`), service, store (port + Drizzle), pure rows, streamed writer. No migration; worklist files untouched.
- The service walks `WorklistService.list` page by page (100, `sort=code`) — the scope, the QA status and *Assessed by* are exactly the worklist's — and runs ONE comments statement per page (latest response as a scalar `MAX(id)`, the clarification answer joined by `response_id` to that response, three decision joins by role, field validation). No email column is selected.
- `.xlsx` via **exceljs 4.4.0** `stream.xlsx.WorkbookWriter` (new dependency): rows are committed as they are read. Cells are plain text or numbers, never formula objects.
- Client: the timeline menu item is enabled for API timelines; the drawer reads its filter options from `GET …/worklist/options`, downloads through `AssessmentApi.commentsExport` (blob, 120 s timeout, silent errors) and saves the file under the server's name.

## 5. Out of scope (v1)

- The field value and one row per field without comments (needs the DynamoDB snapshot per result).
- The field picker (its ids are the mock's) and the result-count estimate.
- An export button in Results, and the per-step button in the progress drawer.
- Roles other than Admin (open question in `docs/qa-context.md`).
