# Reporting phase per cycle — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/cycle-reporting-phase` |
| Status | Approved (Santi, 2026-12-02) |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard (a migration, a new admin write route, a changed link contract) |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-02) · qatest check of result 8561 |
| PRD stories | US-1 (admin configures the cycle), US-11 (compare with what was reported) |
| Related | `changes/review-open-in-reporting` FR-1, FR-2, DD-4 (superseded here) · `admin-config/cycle-timelines` |
| Last updated | 2026-12-02 |

## 2. Executive Summary

The QA admin records, per cycle, the PRMS **phase id** (the version number PRMS shows as `?phase=36`). Every **Open in Reporting** link of a result in that cycle — on the review page and in the Science Program view — then opens that exact version in PRMS. A cycle without the value keeps today's link.

## 3. Glossary

| Term | Meaning |
|---|---|
| PRMS phase id | The number PRMS uses to identify a reporting phase (a version of a result), visible as `?phase=<id>` in a PRMS result address — e.g. `36` on TEST for 2026 |
| Cycle | A QA cycle (one per year). One QA cycle corresponds to exactly one PRMS phase (Santi, 2026-12-02) |
| Open in Reporting link | The link built from `SP_REPORTING_RESULT_URL` (`changes/review-open-in-reporting`) |

## 4. System Context & Scope

- **In scope:** storing and editing the phase id on a cycle (ADMIN), showing it on the Cycle screen, adding it to the Open in Reporting link in the assessment view and the SP view, the business rule in `docs/qa-context.md`.
- **Out of scope:** any change to Reporting or the results feed; looking the phase id up from Reporting; per-result or per-timeline phases; a link in the Results list; a cycle audit table (none exists today).
- **Current behavior:**
  - The link carries the result code only — `server/src/assessment/reporting-link.ts` (`reportingUrlFor`), used at `assessment.service.ts:2927-2930` and `sp-view.service.ts:448`/`:472-474`.
  - PRMS opens another version when `?phase=` is missing — Santi's qatest check, 2026-12-02 (result 8561, `?phase=36`).
  - QA has no phase id anywhere — `grep -rniE "phase_id|phaseId|reporting_phase" server/src server/test client/src docs` (excluding this spec) → 0 hits.
  - Cycles store only `year` and lifecycle columns — `server/src/database/drizzle/schema/cycles.ts:29-66`.
  - Cycles can be created, listed and activated; no edit route — `cycles.controller.ts:94,114,133`.
  - Cycle routes are ADMIN-only at class level — `cycles.controller.ts:58`.
  - Cycle writes produce one `admin_config` log line and no audit row — `cycles.service.ts:217-249`; `grep -rniE "audit" server/src/admin-config/cycles` (non-spec) → 0.

## 5. Stakeholders / Personas

| Role (PRD § 3) | Scope | What they need |
|---|---|---|
| ADMIN | Global | Set the cycle's PRMS phase id once, correct it if wrong, clear it |
| Assessor, Lead assessor, TPB, PPU, ADMIN | Review page | The link opens the version they are reviewing |
| PROGRAM (SP view) | Own results | The same link opens the version under QA |
| Santi (product) | — | The business rule recorded in `docs/qa-context.md` |

## 6. Functional Requirements

### FR-1: The admin sets, changes or clears a cycle's PRMS phase id

The system SHALL let an ADMIN set a cycle's PRMS phase id to a positive whole number, change it, or clear it, whatever the cycle's status (draft, active, closed).

#### Scenario: Set the value

- GIVEN the 2026 cycle has no PRMS phase id
- WHEN an ADMIN sets it to `36`
- THEN the cycle reads `36` from then on, in the cycle list and on the Cycle screen
- AND one `admin_config` log line records the write (actor, cycle, outcome)
- AND IT MUST be repeat-safe: sending the same value again succeeds and leaves `36`

#### Scenario: Change or clear

- GIVEN the cycle has `36`
- WHEN an ADMIN sets `37`, or clears the value
- THEN the cycle reads `37`, or no value

#### Scenario: Closed cycle

- GIVEN the 2025 cycle is closed
- WHEN an ADMIN sets its PRMS phase id through the API (the Cycle screen does not reach closed cycles — FR-2)
- THEN the value is saved
- BUT it must NOT change the cycle's status or any other cycle field

#### Scenario: Invalid value

- GIVEN any cycle
- WHEN the value sent is `0`, negative, a decimal, text, or above the stored range
- THEN the request is refused with `400 VALIDATION_FAILED` naming the field
- BUT it must NOT change the stored value

#### Scenario: Not an admin

- GIVEN a signed-in user without ADMIN
- WHEN they try to set the value
- THEN the request is refused with `403`
- BUT it must NOT change the stored value

#### Scenario: Unknown cycle

- WHEN an ADMIN sets the value on a cycle id that does not exist
- THEN the request is refused with `404`

### FR-2: The Cycle screen shows and edits the value

The Cycle screen SHALL show the **active** cycle's PRMS phase id and let the admin edit it. The screen only ever holds the active cycle (decision: Santi, 2026-12-02, judgment J-1); the value set while the cycle is active stays stored after it closes.

#### Scenario: Show and edit

- GIVEN an ADMIN on the Cycle screen while the 2026 cycle is active
- WHEN the page loads
- THEN it shows "PRMS phase" with the stored value, or "Not set"
- AND an edit control lets the admin type a number, save it, or clear it
- AND a help text says where the number comes from: the `phase=` number in the PRMS address of a result
- AND after a save the screen shows the new value without a reload

#### Scenario: States

- WHEN saving
- THEN the save control shows a loading state and cannot be pressed twice
- AND on a refusal (`400`) the field shows the error message next to it and keeps the typed value
- AND on a network or server error the existing error toast appears and the stored value stays shown
- AND IT MUST accept only whole numbers in the field (no letters), keyboard-reachable, with a visible label

#### Scenario: No active cycle

- GIVEN there is no active cycle (only a draft, or none)
- WHEN the Cycle screen loads
- THEN no PRMS phase field is shown
- BUT it must NOT offer to edit a draft or a closed cycle's value on this screen (that stays an API action, FR-1)

#### Scenario: Phone width

- GIVEN a 375 px wide screen
- THEN the value, its edit control and help text are visible without horizontal scroll

### FR-3: The link opens the reviewed version

The Open in Reporting link SHALL add the cycle's PRMS phase id as the `phase` parameter, in the assessment view and in the SP view, for every result whose cycle has it.

#### Scenario: Cycle has a phase id

- GIVEN the template `https://prtest.ciat.cgiar.org/result/result-detail/{resultCode}/general-information` and result 8561 in a cycle with phase id `36`
- WHEN the assessment view or the SP view of 8561 is read
- THEN `header.reportingUrl` is `https://prtest.ciat.cgiar.org/result/result-detail/8561/general-information?phase=36`
- AND both views return the same address

#### Scenario: Cycle without a phase id

- GIVEN the result's cycle has no phase id
- THEN the address is exactly today's (no `phase` parameter)

#### Scenario: Closed cycle after a new one opens (forward-looking)

- GIVEN the 2025 cycle (phase `30`) is closed and the 2026 cycle (phase `36`) is active
- WHEN a 2025 result's view is read
- THEN its address carries `phase=30`

> **Amended 2026-12-02 (Santi, at the T-2/T-3 gate):** today neither view can serve a closed cycle's result — both resolve the timeline through active-cycle-only queries (`worklist.store.ts:356-359`, `sp-view.store.ts:213-216`; one active cycle at most, `uq_cycles_active_key`), so a 2025 result returns `404` once 2026 is active. This scenario applies once closed-cycle results become readable. What holds now and is tested: the link takes the phase from **the result's own cycle**, never from the active cycle (e2e cases with two cycles of different phases; the fake marks both `active` because the views only serve the active cycle).

#### Scenario: Template already has a query string

- GIVEN a template that already contains `?` (e.g. `…/{resultCode}?tab=1`)
- THEN `phase` is added as another parameter (`…?tab=1&phase=36`), before any `#fragment`
- BUT it must NOT produce a second `?`, and must NOT change, re-encode or normalize any other character of the address
- AND IT MUST NOT fail on any template the server accepts at startup (`https://` + `{resultCode}`)

#### Scenario: No template

- GIVEN `SP_REPORTING_RESULT_URL` is unset
- THEN `reportingUrl` stays `null` whatever the cycle holds

- BUT for every scenario: the link must NOT depend on role, round, step, read-only state or QA status (unchanged from `changes/review-open-in-reporting` FR-1).

### FR-4: The business rule is recorded

`docs/qa-context.md` SHALL state that one QA cycle corresponds to one PRMS phase, that the next cycle opens a new phase, with date and source (Santi, 2026-12-02).

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Compatibility | Existing cycles after the migration | Every existing cycle reads "no phase id"; no data rewrite; links unchanged until an admin sets a value | — |
| NFR-2 | Compatibility | A client that does not know the new field | The cycle and view responses only gain a field; no existing field changes | — |
| NFR-3 | Reversibility | The migration is rolled back | A down script removes the column; the app on the previous version keeps working | — |
| NFR-4 | Accessibility | The edit control | WCAG 2.2 AA: label, visible focus, error announced next to the field | — |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Phase not appended / appended wrongly (`?` vs `&`, encoding) | Server unit spec of the link function | — |
| One view gets the phase and the other not | Server unit specs (assessment + SP view) and e2e pins | — |
| Column/migration drift (DDL, nullable, rollback) | `schema.spec.ts` + `pnpm build` | Applying to `qadb`/TEST/PROD is a human step (Juanda / Cris) |
| Route open to non-admins, bad validation, repeat not safe | Server e2e (`admin-config-cycles.e2e-spec.ts`) incl. OpenAPI | — |
| Response shape breaks a reader | Strict e2e pins + `pnpm build` + `npx ng build` | — |
| Screen does not show / save / clear, wrong states | Client specs (`npx ng test`) | — |
| Layout at 375 px, focus ring | No automated check (jsdom) | Human browser check at the validate pause (desktop + 375 px) |
| The admin types a wrong number | No check can know the right number | Accepted risk — help text, editable any time |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Admin sets, changes or clears the phase id | Set · Change/clear · Closed · Invalid · Not admin · Unknown cycle | T-1 |
| FR-2 | Cycle screen shows and edits it (active cycle) | Show/edit · States · No active cycle · Phone | T-4 (data: T-3) |
| FR-3 | The link opens the reviewed version | Has phase · Without · Closed cycle (forward-looking) · Query string · No template | T-2 |
| FR-4 | Business rule recorded | — | T-5 |
| NFR-1…4 | Compatibility, reversibility, accessibility | — | NFR-1, NFR-3: T-1 · NFR-2: T-1, T-3 · NFR-4: T-4 |
