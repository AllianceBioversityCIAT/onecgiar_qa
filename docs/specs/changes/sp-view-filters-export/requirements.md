# SP view: center filter and program comments export — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/sp-view-filters-export` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard + migration notes (one additive migration, one new route, one backfill) |
| Approval Mode | gated (inherited from `proposal.md`) |
| Proposal | `proposal.md`, approved by Santi on 2026-12-15 ("Si aprueb vamos con specify"). Split and Q-1/Q-2 decided by `onecgiar-qa-a1` for Santi on 2026-12-15 |
| Scope of this document | **Back end only.** The front (Yeck) is already in staging and reads `front-contract.md` |
| Siblings | `changes/sp-changed-in-reporting` (QA-21, next) · `changes/sp-people-filters` (proposal only, blocked on Reporting) |
| Requirement IDs | `SVF-R-<n>`, `SVF-NFR-<n>` |
| Verified at | `feat/sp-view-filters-export` `fbd41d10` |
| Last updated | 2026-12-15 |

## 2. Executive Summary

Two things for the Science Program (SP) view, both on the server:

1. **Center filter.** The SP results list can be filtered by **lead center**, and its options list the centers the program's results have. QA reads the lead center from the result's snapshot when it loads the result, stores it on the membership, and fills it in for results that were loaded before.
2. **Program comments export.** One xlsx with every comment the program can see in the timeline, for every result the list shows. The file has no assessor names, no emails and no internal review outcomes.

"My results", "Submitted by" and "Edited by" keep returning 400 until `changes/sp-people-filters` ships.

## 3. Glossary

| Term | Meaning |
|---|---|
| Lead center | The snapshot field `contributors.lead_center`: one CGIAR center code per result (e.g. `CENTER-02`), labelled by the snapshot's `labels.centers` |
| Listed result | A row of `GET /sp/timelines/:id/results` for the program, before the query filters are applied |
| Visible comment | A comment the program can see today: `visible_to_program_at` set, not deleted, not withdrawn (the SP view's rule) |
| Program-side state | The state the program reads for a comment (`programSideState`, DD-11): a review outcome (Lead, TPB, PPU) never shows |

## 4. System Context & Scope

**Today:**

- The SP list accepts `programId`, `status` and `resultTypeKey`. Any other param is a 400 (`server/src/assessment/sp-view/dto/sp-view.query.ts:47-71`, together with the global pipe's whitelist). The front depends on this 400 (`client/src/app/core/api/sp.models.ts`, the comment on `SP_EXTRA_FILTERS`).
- The list reads one SQL statement and filters in memory. Its options come from every listed row, before the filters (`server/src/assessment/sp-view/sp-view.service.ts:256-304`).
- `timeline_results` stores no center. Of the snapshot, only `title` is copied at load time (`server/src/ingestion/load-runner.ts:545`, `titleOf`). The memberships loaded before migration 0009 got their title from a bootstrap backfill (`server/src/assessment/title-backfill.ts`).
- The snapshot holds `contributors.lead_center` as a CLARISA center code, labelled through the `centers` control list (`onecgiar_pr/onecgiar-pr-server/src/api/qa-catalog/definitions/sections/contributors-partners.ts:507-528`; `values/label-sources.ts:309-318`).
- The SP can export one result at a time, as CSV (`sp-view.controller.ts`, `commentsCsv`; `sp-csv.ts`).
- The admin xlsx (F-061) reads the worklist of a Cognito user and selects assessor nicknames (`server/src/assessment/comments-export/comments-export.service.ts:81-120`; `comments-export.rows.ts:52-80`).

**In scope:** the `center` param and `options.centers`; migration 0028 and the write at load time; the backfill; `GET /sp/timelines/:timelineId/comments.xlsx`; OpenAPI text; `front-contract.md`; `docs/qa-context.md` (SP export rule).

**Out of scope:** `client/`; `mine`, `submittedBy`, `editedBy`; contributing centers (a possible extension, Q-1); QA-21; the admin export's columns and behavior; any Reporting change.

## 5. Stakeholders / Personas

| Role | What changes |
|---|---|
| SP user (program focal point, in the Reporting iframe) | Filters by center; downloads one xlsx for the whole timeline |
| Reporting admin (SP session, `isReportingAdmin`) | Same, for the program they pass in `programId` |
| Yeck (front) | Reads `front-contract.md`: the filter already appears when `options.centers` comes back; he adds the export button |
| QA admin | Nothing: the admin xlsx is unchanged |

## 6. Functional Requirements

### SVF-R-1 — Filter the SP list by lead center

`GET /sp/timelines/:timelineId/results` SHALL accept `center`: center codes, comma-separated or repeated, like `status`. A result is kept when its lead center is one of them. `center` combines with `status` and `resultTypeKey` by AND.

#### Scenario: One center
- GIVEN the program's timeline lists results A (lead center `CENTER-02`), B (`CENTER-05`) and C (no lead center)
- WHEN the SP asks with `center=CENTER-02`
- THEN only A is in `rows`
- AND `options` is the same as without the filter
- BUT it must NOT match part of a code (`CENTER-0` does not match `CENTER-02`), nor ignore case (`center-02` does not match `CENTER-02`). Codes are compared whole, after trimming the query values and dropping empty ones (`center=CENTER-02, CENTER-05,` is two values)

#### Scenario: Center and status together
- GIVEN A (`CENTER-02`, Pending) and D (`CENTER-02`, Assessed)
- WHEN the SP asks with `center=CENTER-02&status=pending`
- THEN only A is in `rows`

#### Scenario: Unknown center
- WHEN the SP asks with `center=CENTER-99`, which no listed result has
- THEN `rows` is empty and the answer is 200
- AND IT MUST still return 400 `VALIDATION_FAILED` for more than 50 values, or for a value longer than 32 characters

### SVF-R-2 — Offer the centers as options

The list SHALL return `options.centers`: the distinct lead centers of the listed results, as `{ key: <code>, label: <name> }`, sorted by label. The label comes from the snapshot's `labels.centers`, or is the code when that label is missing.

#### Scenario: Options from every listed result
- GIVEN A (`CENTER-02`, "IITA - International Institute of Tropical Agriculture"), B (`CENTER-05`), and E (also `CENTER-02`)
- WHEN the SP lists with or without filters
- THEN `options.centers` holds `CENTER-02` once and `CENTER-05` once, sorted by label
- BUT it must NOT list a center that no listed result has

#### Scenario: No result has a lead center
- GIVEN no listed result has a lead center
- THEN `options` carries no `centers` key, so the front shows no Center filter

### SVF-R-3 — The other QA-24 filters stay closed

Until `changes/sp-people-filters` ships, the list SHALL keep refusing `mine`, `submittedBy` and `editedBy`, and `options` SHALL NOT carry `mine`, `submitters` or `editors`.

#### Scenario: Unsupported filter
- WHEN the SP asks with `submittedBy=1`
- THEN the answer is 400 `VALIDATION_FAILED`, as it is today

### SVF-R-4 — Store the lead center when a result is loaded

Every membership a load creates, in round 1 or round 2, SHALL store its snapshot's lead center code and label. A snapshot with no lead center, or with a value that is not a code, stores none. Either way the membership records that its lead center was read.

#### Scenario: New load
- GIVEN a load takes a result whose snapshot has `contributors.lead_center = "CENTER-02"` and `labels.centers["CENTER-02"] = "IITA - …"`
- THEN its new membership stores `CENTER-02` and "IITA - …", and is marked as read
- AND IT MUST cut a label longer than the column, the same way the title is cut

#### Scenario: No lead center
- GIVEN the snapshot has no `contributors.lead_center`, or holds `null`
- THEN the membership stores no center and is still marked as read

### SVF-R-5 — Fill the lead center of results loaded before

Memberships created before migration 0028 SHALL get their lead center from their snapshot once, with no manual SQL, when the application starts.

#### Scenario: Backfill
- GIVEN memberships that were never read for a lead center
- WHEN the application starts
- THEN each one gets its snapshot's lead center (or none) and is marked as read
- AND a second start writes nothing
- BUT it must NOT overwrite a membership that a load marked as read in the meantime
- AND it must NOT keep the application from starting, or fail it, when a snapshot cannot be read (the row stays unread, a warning carries ids only, and the next start tries again)

### SVF-R-6 — Which membership's center counts

A listed result's lead center SHALL be the center of its **latest** membership in the timeline: round 2 when there is one, else round 1. This is the same membership whose program owns the result (LRL-R-3).

#### Scenario: Round 2 changed the center
- GIVEN result A was loaded in round 1 with `CENTER-02` and resubmitted in round 2 with `CENTER-05`
- THEN the list filters and offers A as `CENTER-05`

#### Scenario: Round 2 not read yet
- GIVEN A's round-2 membership has not yet been read for a lead center (the backfill has not reached it)
- THEN A is filtered and offered with its round-1 center, and never drops out of the list
- BUT once the round-2 membership has been read with no lead center, A has none

### SVF-R-7 — Download the program's comments as xlsx

`GET /sp/timelines/:timelineId/comments.xlsx` SHALL return one xlsx for the program, covering exactly the results that `GET /sp/timelines/:timelineId/results` returns with the same `programId`, `status`, `resultTypeKey` and `center`. Scope and 404s are the list's.

#### Scenario: Whole timeline
- GIVEN the program's step has started and the list shows 12 results, 8 of them with visible comments
- WHEN the SP downloads the file with no filters
- THEN the file has one row per visible comment of those 8 results, plus one row with empty comment columns for each of the other 4
- AND rows are ordered by result code, then field order, then comment date

#### Scenario: Filters apply
- WHEN the SP downloads with `center=CENTER-02`
- THEN the file covers only the results the list shows with `center=CENTER-02`

#### Scenario: Before the programs step
- GIVEN the programs step has not started (the list shows `comments: 0`)
- THEN the file has one row per listed result and no comment rows

#### Scenario: No assessors' step
- GIVEN the timeline has no step whose audience is the assessors
- THEN the file has one row per listed result and no comment rows

#### Scenario: Answer to an older response
- GIVEN the program asked for clarification, the assessor answered, and the program then disagreed
- THEN the comment's `Clarification answer` cell is empty, because the answer belongs to an older response

#### Scenario: Scope
- WHEN a non-admin session asks for another program's `programId`, or a timeline that does not cover its program
- THEN the answer is the list's 404 `SP_NOT_FOUND` in the JSON envelope, and no file is sent
- AND an admin session without `programId` gets the list's 400

### SVF-R-8 — The program file shows roles, never people

*(Amended 2026-12-16, Santi: every round and the Lead / TPB decisions are included; the file names the role, never the person. Before, round 1 only and no decisions.)*

The SP xlsx SHALL have exactly these columns, in order: `Result code`, `Title`, `Result type`, `QA status`, `Round`, `Role`, `Section`, `Field`, `Comment`, `Comment date`, `Comment state`, `Program response`, `Program response text`, `Responded by`, `Responded at`, `Clarification answer`, `Lead assessor decision`, `Lead assessor comment`, `TPB decision`, `TPB comment`. It covers every membership (round 1 and round 2) of each listed result.

#### Scenario: Every round, by role
- GIVEN a result with assessor comments in round 1, one escalated by the Lead and decided by the TPB, and a Lead comment in round 2
- WHEN the SP downloads the file
- THEN every comment is a row with its round and its role (`Assessor`, `Lead assessor`, `TPB`, `PPU`, or `QA Admin` when an admin acted as the role)
- AND the escalated comment shows the Lead decision and text and the TPB decision and text
- BUT it must NOT contain a reviewer's name, nickname or email
- AND it must NOT contain a withdrawn comment, a deleted comment, or an assessors comment not yet visible to the program
- AND IT MUST write every cell as a plain value, never as a formula (a comment starting with `=` reads as text), as the admin file does

### SVF-R-9 — File behavior is the admin file's

The SP xlsx SHALL be sent as an attachment named `sp-qa-comments-<program code>-timeline-<id>-<YYYY-MM-DD>.xlsx` (Rome date), with `Cache-Control: no-store`. An error before the file starts keeps the JSON envelope. A failure after the file started cuts the connection, so a broken file never opens as if it were whole.

### SVF-R-10 — The admin export does not change

`GET` of the admin xlsx (F-061) SHALL keep its route, columns, rows and permission exactly as they are.

#### Scenario: Regression
- WHEN the existing comments-export specs run
- THEN they pass with no change to their expectations

## 7. Non-Functional Requirements

| ID | Requirement |
|---|---|
| SVF-NFR-1 | The list reads no snapshot: the center comes from SQL, in the list's single statement |
| SVF-NFR-2 | The export reads comments one page of memberships at a time (at most 200 per statement) and streams rows; it never holds the whole file in memory |
| SVF-NFR-3 | Migration 0028 is additive (three nullable columns), with a `.down.sql` that removes them; existing rows read as "not read" |
| SVF-NFR-4 | Logs carry ids and counts only: never a center label, a title, a comment or a name |
| SVF-NFR-5 | Everything stored in the repo is in English (CLAUDE.md § 2.1) |

## 8. Defect classes and their gates

| Defect class | Gate |
|---|---|
| Wrong filter or options (case, AND, latest membership) | Service unit specs with fixtures where the latest and round-1 centers differ (`npm test`) |
| Privacy leak in the SP xlsx (assessor, email, internal state) | Rows unit spec that fills every assessor-like field of the fixture with a marker and asserts it is in no cell, plus a header spec that pins the 14 columns |
| A load writes no center, or the backfill overwrites a load | Unit specs of the load mapping and of the backfill's conditional UPDATE (generated SQL via `toSQL()`) |
| Type mismatch the test runner erases | `npm run build` (Nest/tsc) on every code task |
| Migration SQL invalid on MySQL | **No local DB** (org rule). Substitute: `drizzle-kit generate` produces a migration identical to the hand-written one, and the qatest deploy runs it (the pipeline runs migrations). Accepted risk until the qatest walk |
| Real snapshot shape differs from the catalog (code not a string) | Confirmed at source (design P-5: Reporting's golden-bindings spec gives `'CENTER-02'`). Final check on a real snapshot: the T-6 qatest walk reads `options.centers` for a real program. The parser takes a non-empty string, or turns a number into text |
| Admin export changes | The existing F-061 specs, unchanged (SVF-R-10) |

## 9. Requirement ID Index

| ID | Short name | Task |
|---|---|---|
| SVF-R-1 | Center filter | T-3 |
| SVF-R-2 | Center options | T-3 |
| SVF-R-3 | Other filters stay closed | T-3 |
| SVF-R-4 | Store at load | T-1, T-2 |
| SVF-R-5 | Backfill | T-2 |
| SVF-R-6 | Latest membership | T-3 |
| SVF-R-7 | SP xlsx route | T-4, T-5 |
| SVF-R-8 | Privacy columns | T-4 |
| SVF-R-9 | File behavior | T-5 |
| SVF-R-10 | Admin unchanged | T-4, T-5 |
| SVF-NFR-1..5 | — | T-1..T-6 |
