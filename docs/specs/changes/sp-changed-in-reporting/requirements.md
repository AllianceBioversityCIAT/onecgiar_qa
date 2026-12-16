# SP view: "changed in Reporting" per field (requirements)

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `changes/sp-changed-in-reporting` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Source | `proposal.md`, approved by Santi on 2026-12-15 (Q-1 accepted-comment fields only · Q-2 live read only while open to the program · Q-3 round-1 dates) · QA-21 |
| ID prefix | `CIR-R-n` (functional) · `CIR-NFR-n` |

## 2. Executive Summary

The SP result view gains an optional `changedInReporting { detectedAt, value?, labels? }` on each field where the program accepted a comment. The field gets it once QA sees that the value in Reporting differs from the load snapshot. The check runs when the program opens the result, while the result is open to it. It is the same rule the PPU uses on the review page (P2-3917 AC6). The first date is stored in the existing `reporting_field_changes`, and the current value is read live and never stored. There is no migration and no Reporting change.

## 3. Glossary

| Term | Meaning |
|---|---|
| Accepted field | A field with at least one SP-visible comment whose program-side state is `accepted` or `accepted_with_comment`. These are the states of the front's "update it in the Reporting Tool" reminder (`client/src/app/pages/sp/sp-format.ts:206-217`) |
| Open to the program | The SP result view is writable: the programs' step is `in_progress` and the answers are not closed (no round 2 for the result, and not removed in Reporting). This is `writable` in `SpViewService.result()` (`sp-view.service.ts:467`) |
| Snapshot | The result's values as QA loaded them (the round-1 membership's snapshot) |
| Detected | The first time QA saw a difference between Reporting's current value and the snapshot, for one (membership, field) |

## 4. System Context & Scope

**Today:**
- The SP field carries no change marker (`sp-view.model.ts:221-254`). The front's reminder compares against the snapshot, so an edit in Reporting "shows only after a new load" (`sp-format.ts:206-212`).
- The review page has the marker (`assessment-view.ts:476-481`). It is detected by the PPU open (`assessment.service.ts:3609-3667`) and stored with insert-ignore (`assessment.store.ts:1929-1936`).

**In scope:**
- The SP result read, `GET /sp/timelines/:timelineId/results/:resultCode`.
- Its OpenAPI model.
- The front contract.

**Out of scope:**
- The SP list, the comments export and the review page.
- The PPU AC6 path and `assessment.service.ts`.
- Any `client/` edit.
- Migrations and Reporting.

## 5. Stakeholders

| Who | Needs |
|---|---|
| Science Program (SP) | To see that its accepted change reached Reporting, and what Reporting holds now |
| Yeck (front) | An optional key to hide the reminder and show "Now in Reporting" |
| PPU / assessors | Nothing changes for them. The SP open writes the round-1 membership's rows only |

## 6. Functional Requirements

### CIR-R-1: Detect a change on open

When an SP session opens a result that is open to the program, the system SHALL read Reporting's current values of the accepted fields with one call. It SHALL compare them with the snapshot by the loader's rule, and SHALL store the fields that differ with the current time, keeping the first date.

#### Scenario: Accepted field changed
- GIVEN result R is open to the program, and its `title` has an `accepted` comment
- AND Reporting's title differs from the snapshot
- WHEN the SP opens R at 2026-12-16 14:02:11
- THEN the `title` field carries `changedInReporting.detectedAt` = `2026-12-16T14:02:11.000Z`
- AND `value` = Reporting's current title

#### Scenario: Second open keeps the first date
- GIVEN `title` was detected at 14:02:11
- WHEN the SP opens R again at 15:00
- THEN `detectedAt` is still 14:02:11
- AND `value` is the value read at 15:00

#### Scenario: No difference
- GIVEN Reporting's title equals the snapshot
- WHEN the SP opens R
- THEN `title` has no `changedInReporting` key and nothing is stored

#### Scenario: Only accepted fields are read
- GIVEN R has an `accepted_with_comment` comment on field A, a `disagreed` one on B and an `open` one on C
- WHEN the SP opens R
- THEN Reporting is asked for A only
- BUT it must NOT ask for, store or mark B or C
- AND IT MUST NOT call Reporting at all when no field is accepted

### CIR-R-2: No live read outside the window

When the result is not open to the program, the system SHALL NOT call Reporting. The view SHALL still show the stored dates, without `value`.

#### Scenario: Step closed
- GIVEN `title` was detected while the step was open
- AND the programs' step is now closed (or R has a round 2, or it was removed in Reporting)
- WHEN the SP opens R
- THEN `title` carries `{ detectedAt }` only
- AND Reporting is not called

### CIR-R-3: Reporting failure never fails the view

If Reporting cannot be read, the system SHALL return the view with the dates already stored and no `value`. It SHALL log the failure with ids only.

#### Scenario: Reporting down
- GIVEN `title` was detected before
- AND Reporting now answers 503
- WHEN the SP opens R
- THEN the response is 200, and `title` carries `{ detectedAt }` only
- AND one warn line `sp_reporting_change_check_failed` carries the membership id and the error class name
- BUT it must NOT carry a URL, a body or a value

### CIR-R-4: Labels of the current value

When the read carries labels for a field's control lists, `changedInReporting.labels` SHALL hold them, cut to that field's lists, the same as the review page (`reportingNowOf`).

#### Scenario: Control-list field
- GIVEN accepted field `contributors.lead_center` changed to `CENTER-05`, and the read labels it "CIAT"
- WHEN the SP opens R
- THEN `labels` carries `{ centers: { "CENTER-05": "CIAT" } }`

### CIR-R-5: Round-1 membership only

The SP view SHALL read and write the changes of the round-1 membership it already reads (`membershipFor`, round 1). It SHALL NOT read the round-2 membership's rows.

#### Scenario: Round-2 dates stay on the review page
- GIVEN the round-2 membership of R has a PPU-detected change on `title`
- AND the round-1 membership has none
- WHEN the SP opens R
- THEN `title` has no `changedInReporting`

### CIR-R-6: The marker reaches only accepted fields

A stored date SHALL show only on a field that is still accepted at read time. A field whose accepted comment was later withdrawn or deleted SHALL NOT show it.

#### Scenario: Date stored, comment withdrawn
- GIVEN `title` was detected
- AND its only accepted comment is now withdrawn
- WHEN the SP opens R
- THEN `title` has no `changedInReporting`

## 7. Non-Functional Requirements

| ID | Attribute | Requirement |
|---|---|---|
| CIR-NFR-1 | Reporting load | At most one `details` call per SP open, for one result id, and only for the accepted fields |
| CIR-NFR-2 | Privacy and logs | The failure log carries ids and the error class name only. The response carries no assessor data, and the snapshot is never rewritten |
| CIR-NFR-3 | Compatibility | The key is optional and the rest of the response is unchanged. The review page and the AC6 behaviour are unchanged (existing specs stay green) |
| CIR-NFR-4 | Concurrency | Two opens at once store one row per field: insert-ignore on the unique (`timeline_result_id`, `field_key`) key, and the first date stays |

## 8. Defect classes and their gates

| Defect class | Gate |
|---|---|
| Wrong fields read or marked (states, round) | Service spec with fixtures for every state, using different fields per state |
| Date rewritten on a later open | Service spec over a fake that enforces insert-ignore, plus the existing `recordReportingChanges` SQL spec |
| A Reporting call outside the window | Service spec: the fake feed counts calls (0 when closed) |
| A Reporting failure breaks the view or leaks data | Service spec: the feed throws, then assert 200 and the log text |
| Response shape drift | e2e on `/sp/timelines/:id/results/:code`, plus the openapi spec |
| Real Reporting values and labels | No automated check. Covered by a **qatest walk** with an SP session (accepted field edited in Reporting) |

## 9. Requirement ID Index

| ID | Task |
|---|---|
| CIR-R-1, R-2, R-3, R-4, R-5, R-6, NFR-1, NFR-2, NFR-4 | T-1 |
| NFR-3 (model, e2e, openapi) | T-2 |
| Front contract, qatest walk | T-3 |
