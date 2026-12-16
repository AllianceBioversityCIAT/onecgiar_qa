# SP view: center filter and program comments export (front contract)

This contract is for Yeck (front). It covers the server side of spec `changes/sp-view-filters-export` (QA-24): one new query param on the SP list and one new download route.
- Live shapes are in Swagger UI (`/api/v1/docs`).
- The base path is `/api/v1`.
- Every route takes the SP session header, as every `/sp` route already does.
- Errors use the standard envelope (`error.code`).

## Review first

1. **Center filter.** Show the Center filter only when `options.centers` is present. `SP_EXTRA_FILTERS` already works this way: a filter appears only when `options` carries its key. Send the selected codes as `center`.
2. **"My results", "Submitted by" and "Edited by" are still closed.** The server keeps rejecting `mine`, `submittedBy` and `editedBy` with 400, and `options` never carries `mine`, `submitters` or `editors`. They need Reporting data and are deferred to the `sp-people-filters` spec. Keep them hidden.
3. **Export button.** Download the file with `fetch` and the session header, then save the blob. A plain `<a href>` cannot send the header.

## 1. `GET /sp/timelines/:timelineId/results` (changed)

| Part | Contract |
|---|---|
| `center` (new query param) | A list of CLARISA center codes, e.g. `CENTER-02`. Send it comma-separated (`?center=CENTER-02,CENTER-05`) or repeated. The server trims each value and drops empty ones. Matching is **exact and case-sensitive**: `center-02` and `CENTER-0` match nothing. At most 50 values of at most 32 characters each; more gives 400 `VALIDATION_FAILED` |
| Meaning | A result matches when its **lead center** is one of the codes. For a result in round 2, the server uses the latest load's lead center |
| Other filters | `center` combines with `status` and `resultTypeKey` (AND) |
| `options.centers` (new) | `Array<{ key: string; label: string }>`: the distinct lead centers of every result the program can list, sorted by label. When a center has no name, `label` is the code. The list is the same with or without the `center` filter. **The key is left out** when no listed result has a lead center |
| Unknown center | 200 with empty `data`, not an error |

**Transient after the deploy.** The lead center of results loaded before this release is filled in at server start, in the background. Until that pass reaches a result, the result has no center: it is missing from `options.centers` and from the filtered list. A round-2 result whose newest load has not been read yet uses its round-1 center.

## 2. `GET /sp/timelines/:timelineId/comments.xlsx` (new)

It returns every comment of the program's results on the timeline, **over every round** (round 1 and round 2), in one Excel file. Each comment shows the **role** that wrote it, never the person: no reviewer name, nickname or email. *(Updated 2026-12-16, Santi: round-2 comments and the Lead / TPB decisions are now included; before, the file had round 1 only and no decisions.)*

| Part | Contract |
|---|---|
| Query | The same as the list: `programId` (admin only), `status`, `resultTypeKey`, `center`. The file covers exactly the results the list shows for the same filters |
| 200 | `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="sp-qa-comments-<program code>-timeline-<id>-<YYYY-MM-DD>.xlsx"`, `Cache-Control: no-store`. Any character in the code outside `[A-Za-z0-9-]` becomes `-` |
| Sheet `Comments` | 20 columns, in this order: `Result code`, `Title`, `Result type`, `QA status`, `Round`, `Role`, `Section`, `Field`, `Comment`, `Comment date`, `Comment state`, `Program response`, `Program response text`, `Responded by`, `Responded at`, `Clarification answer`, `Lead assessor decision`, `Lead assessor comment`, `TPB decision`, `TPB comment` |
| `Role` | The audience of the step the comment was written in: `Assessor`, `Lead assessor`, `TPB`, `PPU`; `QA Admin` when an admin wrote it acting as the role |
| Rows | One row per live comment (not withdrawn, not deleted; an assessors comment only once visible to the program), ordered by round, then step, then the field's position, then by date. A listed result with no visible comment still gets one row, with the comment columns empty. Before the programs' step starts, every result gets that one empty row |
| `Comment state` | As the program sees it (the same state as the SP view). For example, an escalated comment reads "Disagreed" |
| `Clarification answer` | Filled only when the comment's **latest** response is a clarification request that has been answered |

**Errors.** They are always JSON, sent before the file starts:

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | A bad or unknown query param, or an admin without `programId` |
| 401 | `SP_SESSION_INVALID` | Missing or expired session |
| 404 | `SP_NOT_FOUND` | A timeline that does not cover the program, or another program's `programId` |
| 503 | `SERVICE_UNAVAILABLE` | The field catalog cannot be read |

If the server fails after the file has started, it cuts the connection. The `fetch` then rejects with a network error rather than returning an incomplete file. Show a generic "download failed, try again".
