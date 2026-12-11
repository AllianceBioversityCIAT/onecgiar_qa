# "Open in Reporting" opens Innovation Packages on their IPSR page — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Status | Approved — Santi, 2026-12-11 (Phase 1 "1") |
| Type | Bug |
| Deliverable | software |
| AI Agent | no — a link builder and a cycle setting; no model involved |
| Depth | Lite · Bug Mode |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-11, Option B); Excel findings log F-063 (Agnes Schneidt, 08-Dec-2026) |
| Extends | `changes/review-open-in-reporting` (the link) · `changes/cycle-reporting-phase` (the phase per cycle) |
| Last updated | 2026-12-11 |

## 2. Executive Summary

An Innovation Package's "Open in Reporting" link SHALL point to PRMS's IPSR page (`/ipsr/detail/<code>/…`) with the cycle's **IPSR phase**, which the Admin sets per cycle beside the existing PRMS phase. Every other result type keeps today's link.

## 3. Glossary

| Term | Meaning |
|---|---|
| IPSR | PRMS's Innovation Package and Scaling Readiness module. Innovation Packages (`innovation_package`) live there, under their own route and phase |
| PRMS phase | `cycles.reporting_phase_id`, the `phase=` number of normal results (8 for Reporting 2026 in PROD) |
| IPSR phase | The new per-cycle number for Innovation Packages (9 for IPSR 2026 in PROD) |
| Result template | `SP_REPORTING_RESULT_URL`, today's link template |
| IPSR template | `SP_REPORTING_IPSR_RESULT_URL`, the new template for packages |

## 4. System Context & Scope

Current behavior:

- Every link is built from one template plus the cycle's PRMS phase; the result type is never read (`server/src/assessment/reporting-link.ts:14-29`).
- Two callers: the review page header (`server/src/assessment/assessment.service.ts:3449-3453`) and the SP view (`server/src/assessment/sp-view/sp-view.service.ts:452-455`, `:479-481`).
- The Admin sets the PRMS phase with `PUT /cycles/:id/reporting-phase` (`server/src/admin-config/cycles/cycles.controller.ts:161`) on the Cycle screen (`client/src/app/pages/workspace/cycle/cycle-view.html`).
- PROD, package 28866: the link `…/result/result-detail/28866/general-information?phase=8` lands on "Not reported in Reporting 2026"; `…/ipsr/detail/28866/general-information?phase=9` opens the package (Santi, 2026-12-11; `UNVERIFIED — confirm at source before relying on it`: user-stated, settled by T-5's qatest/PROD check).

In scope: the link for `innovation_package`, the IPSR template, the IPSR phase per cycle (store, endpoint, Cycle screen field). Out of scope: deep links inside the IPSR page, automatic phase discovery, any other result type.

## 5. Stakeholders

| Role | Need |
|---|---|
| Assessors, Lead, TPB, Admin (review page); SP members (SP view) | Reach the package in PRMS in one click (F-063) |
| QA Admin | Fix a wrong IPSR phase in the app, without a deploy |
| Cris (env owner) | One new env var, set once per environment |

## 6. Functional Requirements

### FR-1: An Innovation Package links to its IPSR page

The system SHALL build the "Open in Reporting" link of an `innovation_package` result from the IPSR template, with `phase=<IPSR phase of the result's cycle>`.

#### Scenario: Package 28866 (the regression)

- GIVEN the IPSR template `https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information`, and a cycle with PRMS phase 8 and IPSR phase 9
- WHEN the assessment view of package 28866 is read
- THEN `header.reportingUrl` is `https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9`
- BUT it must NOT be `…/result/result-detail/28866/general-information?phase=8`

#### Scenario: SP view gives the same link

- GIVEN the same template and cycle
- WHEN an SP member opens package 28866 in the SP view
- THEN its `reportingUrl` equals the review page's link

#### Scenario: No IPSR phase on the cycle

- GIVEN the IPSR template is set and the cycle has no IPSR phase
- WHEN a package's link is built
- THEN it is the IPSR address without `phase=`
- BUT it must NOT borrow the PRMS phase

#### Scenario: IPSR template not configured

- GIVEN `SP_REPORTING_IPSR_RESULT_URL` is unset
- WHEN a package's link is built
- THEN it is today's link (result template + PRMS phase), so nothing gets worse before the env var is set
- AND IT MUST still be `null` when the result template is unset too

### FR-2: Every other result type keeps today's link

The system SHALL build the link of any result type other than `innovation_package` exactly as today.

#### Scenario: A KP, an innovation, a policy change

- GIVEN a cycle with PRMS phase 8 and IPSR phase 9
- WHEN the link of a `knowledge_product` (or `innovation_development`, `policy_change`, …) result is built
- THEN it is `…/result/result-detail/<code>/general-information?phase=8`
- BUT it must NOT use the IPSR template or the IPSR phase

### FR-3: The Admin sets the IPSR phase per cycle

The system SHALL let an Admin set or clear a cycle's IPSR phase, and SHALL return it with the cycle.

#### Scenario: Set and read

- GIVEN an Admin and a draft, active or closed cycle
- WHEN the Admin sets the IPSR phase to 9
- THEN the cycle reads back `reportingIpsrPhaseId: 9`, and the next package link uses it
- AND IT MUST accept only a whole number 1 to 4294967295, or `null` to clear (same rule as the PRMS phase)
- BUT it must NOT change the PRMS phase or anything else on the cycle

#### Scenario: Not an Admin

- GIVEN a user who is not an Admin
- WHEN they try to set the IPSR phase
- THEN the request is refused exactly as the PRMS phase endpoint refuses it today

#### Scenario: Cycle screen

- GIVEN an Admin on the Cycle screen
- WHEN they look at the PRMS phase field
- THEN a "PRMS IPSR phase" field sits beside it, with the same input rules, and saves the same way

## 7. Non-Functional Requirements

| ID | Attribute | Requirement |
|---|---|---|
| NFR-1 | Config | `SP_REPORTING_IPSR_RESULT_URL` is optional and validated like `SP_REPORTING_RESULT_URL` (`https://` with `{resultCode}`); an invalid value stops startup with a clear message; listed in `server/.env.example` and `docs/infrastructure.md` |
| NFR-2 | Data | One migration (**0020**): one nullable column on `cycles`, no row rewritten; rollback script drops it |
| NFR-3 | Contract | Additive only: a new field on the cycle model; `reportingUrl` keeps its type |

### Defect classes and their gates

| Defect class | Gate |
|---|---|
| Wrong path or phase for a package / wrong link for another type | Unit tests of the builder (`reporting-link.spec.ts`) + the two callers' specs |
| Endpoint accepts a bad value or touches other fields | Cycle endpoint unit + e2e tests |
| Type mismatch in the new field (client ↔ server, fixtures) | `ng build`, the server `nest build`, and `npx tsc --noEmit -p tsconfig.json` in `server/` (the only one that type-checks specs and `test/`; the build config excludes them) |
| Migration wrong on MySQL | **No local MySQL** (org rule): the qatest deploy runs migration 0020; checked at the qatest walk (T-5) |
| The live PRMS route or phase is not what Santi saw | **No automated check**: human check at the qatest/PROD walk (T-5), clicking the link of 28866 |

## 8. Requirement ID Index

| ID | Title | Tasks |
|---|---|---|
| FR-1 | Package links to its IPSR page | Phase 3 |
| FR-2 | Other types keep today's link | Phase 3 |
| FR-3 | Admin sets the IPSR phase per cycle | Phase 3 |
| NFR-1..3 | Config, data, contract | Phase 3 |
