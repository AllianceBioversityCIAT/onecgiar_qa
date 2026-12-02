# Open in Reporting from the review page — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-open-in-reporting` |
| Status | Approved (Santi, 2026-12-02) |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-02) · user feedback sheet row |
| Related | `docs/sp-view/reporting-integration.md` § 5 (P2-3911, the SP view's "Open in Reporting") |
| Last updated | 2026-12-02 |

## 2. Executive Summary

Every QA reviewer (Assessor, Lead assessor, TPB, PPU, Admin) gets an **Open in Reporting** link on the review page, so they can check in PRMS what the program originally reported, as the old QA app allowed. The link is the one the Science Program view already uses.

## 3. Glossary

| Term | Meaning |
|---|---|
| Reporting / PRMS | The Reporting Tool, where programs report results |
| Review page | `/results/:code` (`client/src/app/app.routes.ts:69`) — the per-result assessment screen in QA |
| Reporting result URL | The server-configured address template with a `{resultCode}` placeholder (`SP_REPORTING_RESULT_URL`) |

## 4. System Context & Scope

- **In scope:** the review page header (all roles that can open it) and the assessment view's header contract.
- **Out of scope:** Results list rows, the SP view, deep links to a field, passing a phase to Reporting.
- **Current behavior:**
  - The review page header has no link to Reporting — `client/src/app/pages/workspace/review/review-view.html:69-104`.
  - The SP view already shows **Open in Reporting** from `header.reportingUrl` — `client/src/app/pages/sp/sp-result-page.ts:74-78`.
  - The server fills the result code into `SP_REPORTING_RESULT_URL`; unset → `null` — `server/src/assessment/sp-view/sp-view.service.ts:471-476`.
  - The template opens Reporting's current phase — `docs/sp-view/reporting-integration.md:105`. That the current phase is the right target is an inference from `docs/qa-context.md:52` (configuration happens on the active phase; Angel, 2026-10-21) — `UNVERIFIED — confirm at source before relying on it` (design P-8, Santi at validate).

## 5. Stakeholders / Personas

| Role | What they need |
|---|---|
| Assessor, Lead assessor, TPB, PPU | Compare QA's copy of a field with what the program reported, without losing their place in QA |
| Admin | Same, while reading or acting as another role |
| Santi (product) | Parity with the old QA app |

## 6. Functional Requirements

### FR-1: The review page links to the result in Reporting

The review page SHALL show an **Open in Reporting** link for the result being reviewed, when the server provides a Reporting result URL.

#### Scenario: Link configured

- GIVEN the server has a Reporting result URL configured
- WHEN any user who can open the review page opens result 8565
- THEN the header shows **Open in Reporting**
- AND activating it opens Reporting's page for result 8565 in a new browser tab
- AND the QA review page stays open in the original tab
- BUT it must NOT depend on role, round, step, read-only state or the result's QA status
- AND IT MUST announce to screen readers that it opens in a new tab, be reachable with the keyboard, and not give the opened page access to QA's window (`noopener noreferrer`)

#### Scenario: Link not configured

- GIVEN the server has no Reporting result URL configured
- WHEN the review page loads
- THEN no **Open in Reporting** link is shown
- BUT it must NOT show an empty, disabled or broken link, nor an error

#### Scenario: Phone width

- GIVEN a 375 px wide screen
- WHEN the review page loads with the link configured
- THEN the link is visible in the title area and the page has no horizontal scroll

### FR-2: The assessment view carries the Reporting link

The assessment view returned by the server SHALL include, in its header, the Reporting address of the result, or `null` when none is configured.

#### Scenario: Built from the same template as the SP view

- GIVEN the template `https://reporting.example.org/result/{resultCode}/general-information`
- WHEN the assessment view of result 4021 is read
- THEN `header.reportingUrl` is `https://reporting.example.org/result/4021/general-information`
- AND the SP view of the same result returns the same address
- AND IT MUST be `null` when the template is unset
- BUT it must NOT change any other field of the view, nor any write route

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure |
|---|---|---|---|
| NFR-1 | Compatibility | A client reads a view from a server without the field | No error; no link shown (field treated as absent) |
| NFR-2 | Accessibility | Link in the header | WCAG 2.2 AA: visible focus, accessible name includes "opens in a new tab" |

### Defect classes and their gates

| Defect class | Gate |
|---|---|
| Wrong URL (code not substituted, template drift from SP view) | Server unit test (`pnpm test`) |
| Field missing from the API contract / type mismatch | `pnpm build` + `npx ng build` |
| Link shown when unset, or hidden when set | Client spec (`npx ng test`) |
| Missing `target`/`rel`/sr-only text | Client spec on the rendered anchor |
| Layout on phone (wrap, overflow) | No automated check — human check in the browser at 375 px and desktop at the validate pause |

## 8. Requirement ID Index

| ID | Title |
|---|---|
| FR-1 | The review page links to the result in Reporting |
| FR-2 | The assessment view carries the Reporting link |
| NFR-1 | Compatibility with an older server |
| NFR-2 | Accessibility of the link |
