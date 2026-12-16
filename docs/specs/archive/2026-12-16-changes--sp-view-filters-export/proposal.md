# Proposal — SP view: list filters, program comments export, and "changed in Reporting"

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-view-filters-export` |
| Slug | `sp-view-filters-export` — the branch name given in the brief |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → `nestjs`, `nestjs-feature`, `nestjs-data`, `nestjs-testing` · Angular (`client/package.json`), out of scope |
| Approval Mode | gated |
| Requirement source | Santi's brief (15-Dec-2026), qa-task-list QA-24 and QA-21, MG call 14-Dec ("the more filters, the better"), Yeck on Slack 14-Dec (SP export without assessors or emails). Source questions skipped: the brief names them, and there is no mockup because this is back-end only |
| Front contract already in staging | `client/src/app/core/api/sp.models.ts` (`SP_EXTRA_FILTERS`, `SP_EXTRA_FILTER_PARAM`, optional `options.mine/centers/submitters/editors`) · `client/src/app/core/api/sp-api.ts:21` (`LIST_PARAMS`) |
| Migration | `0028` (assigned to Santi) |
| Branch / worktree | `feat/sp-view-filters-export` from `origin/staging` (`fbd41d10`) · `D:\PRMS\onecgiar_qa-sp` |

## Intent

The Science Program (SP) needs three things in its QA view:

1. More filters on its results list.
2. One Excel file with every comment its program got in a timeline.
3. The reminder "You accepted this comment: update it in the Reporting Tool" goes away only when the program actually changes the field in Reporting.

The front is already built (Yeck). This change builds the server half.

## Recommendation first: split into 3 bounded specs

> **Split approved** (a1 for Santi, 15-Dec-2026): specs 1 and 2 are built in this session, in that order. For spec 3, only the proposal is written, listing the Reporting changes; Santi decides the Reporting twin separately.

The data for the 4 filters is not all in QA today. The Reporting fields we need have **different sources** and **different owners**:

| Filter / feature | Where the data lives today | Needs a Reporting change? |
|---|---|---|
| **Center** | Snapshot field `contributors.lead_center` (control list `centers`, with labels) — `onecgiar_pr/.../definitions/sections/contributors-partners.ts:507` | No |
| **Created by me** (`mine=created`) | Snapshot field `general.created_by` = the Reporting **user id** + a name label (`general-information.ts:151`). The SP session holds only `email` and `name` (`sp-access.store.ts:15-21`) | **Yes**, to match safely: Reporting sends its user id when it issues the SP code (additive field on `POST /sp-access/codes`) |
| **Submitted by me / Submitted by** | Reporting `submission.user_id`. Not in the catalog and not in the feed (the feed list only has `submitted_at`, `qa-results.repository.ts:143`) | **Yes**: add `submitted_by { id, name }` to the feed list items |
| **Edited by** | Reporting `result.last_updated_by`. Listed as "not for QA" in the catalog (`definitions/not-for-qa.ts:25`) | **Yes**: add `last_updated_by { id, name }` to the feed |
| **Program Excel** | QA only (reuse of F-061) | No |
| **changedInReporting in the SP view** | QA only (reuse of P2-3917 AC6) | No |

So the proposed split is:

| # | Spec | What | Depends on | Parallel-safe |
|---|---|---|---|---|
| 1 | `changes/sp-view-filters-export` (this one) | Center filter + program Excel | none | yes |
| 2 | `changes/sp-changed-in-reporting` | QA-21: `changedInReporting` per field in the SP result view | none | yes (only touches the SP result view and `reporting_field_changes`) |
| 3 | `changes/sp-people-filters` | "My results", Submitted by, Edited by | **Reporting (`onecgiar_pr`) change** + spec 1 (same columns and migration pattern) | no |

Why it is safe to ship spec 1 before spec 3: the front shows a filter **only when `options` includes its key** (`sp.models.ts`, the comment on `SP_EXTRA_FILTERS`). If the server sends `centers` and no `mine/submitters/editors`, the page shows only Center and never sends the other params. Nothing breaks.

## Problem / Current Behavior

- The SP list filters only by `status` and `resultTypeKey` (`sp-view.controller.ts`, `results()`). Any other query param gets a 400 (the front relies on this, `sp.models.ts`).
- The SP can only export one result at a time, as CSV: `GET /sp/timelines/:id/results/:code/comments.csv` (`sp-view.controller.ts`, `commentsCsv`).
- The admin xlsx (F-061, `server/src/assessment/comments-export/`) covers every program. It also has assessor columns: `Assessed by` and `Comment by` (`comments-export.rows.ts:23,29`).
- The SP result view does not carry `changedInReporting`. So the front compares against the last load, and the reminder never goes away if Reporting changes after the load. The round-2 review view already has it (`assessment-view.ts:477`, P2-3917 AC6, `server/src/assessment/AGENTS.md:112`). It does a live `RESULTS_FEED.details` compare and stores the first date the change was seen in `reporting_field_changes`.
- `timeline_results` stores no center: only `title` is copied from the snapshot at load time (`timeline-results.ts`, migration 0009).

## Proposed Outcome (spec 1)

- `GET /sp/timelines/:id/results` accepts `center` (csv of center ids, like `status`), and `options.centers` lists the centers of the program's results in that timeline as `{ key, label }`, sorted by label.
- The same route still refuses `mine`, `submittedBy` and `editedBy` with 400 until spec 3 ships. This matches the front's contract.
- New `GET /sp/timelines/:id/comments.xlsx`: one sheet with every comment **visible to the program** (`visible_to_program_at IS NOT NULL`, the same rule the SP view uses, `sp-view.store.ts:394`) across every result of the program in that timeline. It reuses the F-061 row builder and xlsx writer with **no assessor columns and no emails**. It honors the same list filters (`status`, `resultTypeKey`, `center`), so the file matches what the SP sees.

## Scope

- Migration `0028`: `timeline_results.lead_center_id varchar(32) NULL` + `lead_center_label varchar(…) NULL`, written at load time from the snapshot (like `title`), plus a backfill of the active timelines from DynamoDB (the `title-backfill.ts` pattern).
- SP list: `center` param, `options.centers`, SQL filter.
- SP export: route, controller, an SP column set (a subset of `EXPORT_HEADER`), scope = session program (an admin passes `programId`, like the other routes), same 404 rules.
- `front-contract.md` for Yeck (query param, options key, export URL, column list).
- Tests: store (filter + options), service (scope, 404), rows (no assessor column ever appears), migration gate on qatest.

## Non-Goals

- No `client/` changes (Yeck wires the button and the filter).
- No "My results", "Submitted by" or "Edited by" here (spec 3).
- No QA-21 here (spec 2).
- No change to the admin export's columns or behavior.
- No merge to `dev` or `staging`. Staging is frozen until PR #23 reaches `main`.

## Affected Users, Systems, And Specs

- SP users (program focal points) in the Reporting iframe.
- `server/src/assessment/sp-view/*`, `server/src/assessment/comments-export/*` (reuse; the admin output must stay byte-identical), `server/src/ingestion/load-runner.ts` / `loads.store.ts` (write the center at load), the Drizzle schema, migration `0028`.
- Related specs: `changes/comments-export` (F-061), `changes/lead-review-mg-feedback` (SP routes), `escalation/round-2-ppu` (AC6 — for spec 2).

## Visual Reference

- Source: None (back-end only). The UI already exists in staging: `client/src/app/core/api/sp.models.ts`, `sp-api.ts`.

## Requirement Delta Preview

### ADDED
- The SP list filters by lead center, and `options.centers` lists the centers that exist.
- The SP downloads one xlsx with every comment its program can see in the timeline, with no assessor names and no emails.
- A result's lead center is stored on its membership when it is loaded, and backfilled for memberships that already exist.

### MODIFIED
- `SpResultsQuery` allows `center`. Unknown params are still a 400.

### REMOVED
- None.

## Approach Options

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Store the center on `timeline_results` (0028) + backfill** | Copy it at load time like `title`, then filter in SQL | Fast list, plain SQL, same pattern as `title` (0009) | Needs a migration and a one-time backfill |
| B. Read the snapshots on each list call | `BatchGet` DynamoDB for every result of the program, then filter in memory | No migration | One DynamoDB round-trip per 100 results on every list call, and the filter happens outside SQL. This gets worse when spec 3 adds more filters |
| C. Ask Reporting to put the center in the feed list | Feed item gains `lead_center` | Spec 3 needs the same channel | Needs a Reporting change for data QA already has |

## Recommended Approach

**Option A.** It is the smallest safe path: the data is already in QA's snapshot, SQL filtering stays simple, and the same columns and backfill pattern will carry `created_by`, `submitted_by` and `last_updated_by` in spec 3.

For the export, add an `audience: 'admin' | 'program'` parameter to the existing rows builder. The program column set leaves out `Assessed by` and `Comment by`. A test asserts that no program row ever carries an assessor value. The admin path stays unchanged, and its existing tests prove it.

## Risks, Dependencies, And Open Questions

| # | Item | Proposal |
|---|---|---|
| Q-1 | Lead center only, or contributing centers too? | **Decided (a1 for Santi, 15-Dec-2026): lead center only.** Contributing centers are a possible later extension (`centers[]`) |
| Q-2 | Which columns the SP xlsx keeps | **Decided (a1 for Santi, 15-Dec-2026):** drop `Assessed by`, `Comment by`, the Lead/TPB/PPU decision columns, `Step` and `Field validation`. Keep the result, field, comment text, date, state and the program's own response |
| Q-3 | `Responded by` is a program user (a name, not an email), and the SP view already shows it (`SpResponse.respondedBy.name`) | Keep it |
| Q-4 | Round 2 comments: the SP view works on round-1 memberships (`SpResultRow`, "Round-1 results") | Export round 1 only, the same as the view |
| R-1 | Backfill reads DynamoDB for every active membership | Batch and idempotent, same as `title-backfill.ts`. It runs in the qatest deploy (memory: pipeline runs migrations) |
| R-2 | Conflict with `feat/reopen-step-one` in `assessment-view.ts` (spec 2 only) | Spec 2 stays in the SP files and reuses the store and feed compare without touching `assessment-view.ts` where it can |
| D-1 | Spec 3 needs `onecgiar_pr`: user id in `POST /sp-access/codes`, and `submitted_by` + `last_updated_by` in the feed list | **Santi's go-ahead before anything is written** |

## Success Criteria

- With `center=CENTER-02`, the list only shows results whose lead center is CENTER-02. `options.centers` lists every center the program has in that timeline, with labels.
- `mine`, `submittedBy` and `editedBy` still get a 400.
- The SP xlsx opens in Excel with one row per visible comment of the program. No column or cell names an assessor or carries an email (test-enforced).
- The admin xlsx output is unchanged (existing specs green).
- `npm run build` + server tests green; migration 0028 applied on qatest by the pipeline; walk on qatest.

## Next Step

After approval of the split:

```text
/akili-specify changes/sp-view-filters-export
```

Then `/akili-propose changes/sp-changed-in-reporting` (in parallel), and `changes/sp-people-filters` once the Reporting change is approved.
