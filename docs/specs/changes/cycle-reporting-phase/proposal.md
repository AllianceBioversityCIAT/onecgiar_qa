# Proposal — Open the reviewed version of the result in Reporting

> **Answer first:** the review page's **Open in Reporting** link opens the result's *latest* version in PRMS, because QA never knows Reporting's phase (version) id. Since one QA cycle maps to one PRMS phase (Santi, 2026-12-02), the smallest safe fix is a per-cycle **Reporting phase id** that the QA admin sets on the Cycle screen; the link then adds `?phase=<id>`. Empty setting → today's link.

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/cycle-reporting-phase` |
| Slug | `cycle-reporting-phase` — derived from the free-text argument (option B chosen by Santi) |
| Type | Change (follow-up to `changes/review-open-in-reporting`, whose premise P-8 was falsified on qatest) |
| Deliverable | software |
| Stack (detected) | Angular (`client/package.json`) → angular-developer, tailwind-design-system · NestJS (`server/package.json`) → nestjs, nestjs-feature, nestjs-data (migration) |
| Approval Mode | gated |
| Status | Approved (Santi, 2026-12-02) |
| Requirement source | Conversation with Santi, 2026-12-02 + qatest check of result 8561 (`?phase=36`). No Jira ticket. |
| Visual source | None — Santi declined a mockup (small field on the existing Cycle screen) |
| Author | Santi (via Claude), 2026-12-02 |
| Branch | `feat/cycle-reporting-phase`, stacked on `feat/review-open-in-reporting` (the link helper `reportingUrlFor` is not on `staging` yet) |
| Depends on | `changes/review-open-in-reporting` · Parallel-safe: no (same link helper and assessment header) |

## 2. Intent

When an assessor clicks **Open in Reporting**, PRMS opens the **same version** of the result that QA is reviewing, not whichever version is newest.

## 3. Problem / Current Behavior

| Today | Source |
|---|---|
| The link is the template with the result code only, no phase: `…/result-detail/8561/general-information` | `server/src/assessment/reporting-link.ts` (`reportingUrlFor`) |
| PRMS needs `?phase=<id>` to open a given version, e.g. `https://prtest.ciat.cgiar.org/result/result-detail/8561/general-information?phase=36`; without it, it opens another version | Santi's qatest check, 2026-12-02 (`changes/review-open-in-reporting/execution.md` § *Validation on qatest*) |
| Reporting's results feed sends `phase` as the **year**, not the phase id | `server/src/ingestion/fixtures/results-list.json:2` and `results-details.json:2` (`"phase": 2026`) |
| QA stores only the year with each snapshot | `server/src/ingestion/snapshot-store.port.ts:13` (`phaseYear`) |
| A cycle holds only `year` and lifecycle columns; no Reporting reference | `server/src/database/drizzle/schema/cycles.ts` |
| Cycles can be created, listed and activated; there is **no edit route** | `server/src/admin-config/cycles/cycles.controller.ts:94,114,133` |
| The client creates a cycle with `{ year }` only | `client/src/app/core/api/cycles-api.ts:38` |
| One QA cycle = one PRMS phase; when a cycle and its batches close, the next cycle opens a new phase | Santi, 2026-12-02 (business rule, not yet in `docs/qa-context.md`) |

## 4. Proposed Outcome

- The QA admin sets (and can correct) a **Reporting phase id** for a cycle on the Cycle screen, e.g. `36` for the 2026 cycle.
- Every review page link of a result in that cycle opens `…/result-detail/<code>/general-information?phase=<id>`.
- A cycle without the setting keeps today's link (no `phase`), with no error.
- Results of a closed cycle keep pointing to that cycle's phase after a new cycle opens.

## 5. Scope

- **Server:** nullable `reporting_phase_id` on `cycles` (migration); a route for the admin to set or clear it; the assessment header link adds `phase` when the result's cycle has it. One shared link function for both views.
- **Client:** show and edit the value on the Cycle screen (admin only), with help text: *"The `phase=` number in the PRMS address of a result."*
- **Docs:** add the business rule (one QA cycle = one PRMS phase) to `docs/qa-context.md` with date and source.
- **Tests:** link with/without phase; the route (admin only, validation, one log line); the Cycle screen field.

## 6. Non-Goals

- No change to Reporting or to the results feed (that is option A, below).
- No automatic lookup of the phase id from Reporting.
- No per-result or per-timeline phase.
- The SP view link: out of scope unless Santi wants it (see Q2).
- No link in the Results list rows.

## 7. Affected Users, Systems, And Specs

| Area | Impact |
|---|---|
| Admin | New field on the Cycle screen |
| Assessors, Lead assessors, TPB, PPU, Admin | The review link opens the reviewed version |
| `server/src/database/drizzle/schema/cycles.ts` + new migration | New nullable column (`qadb` migration step by the team) |
| `server/src/admin-config/cycles/**` | New edit route, DTO, log action |
| `server/src/assessment/reporting-link.ts`, `assessment.service.ts` | Link adds `phase` |
| `client/src/app/pages/workspace/cycle/**`, `client/src/app/core/api/cycles-api.ts` | Show / edit the value |
| `docs/qa-context.md` | Business rule |
| Related specs | `changes/review-open-in-reporting`, `admin-config/cycle-timelines` |

## 8. Visual Reference

- Source: None.
- Location: the Cycle screen (`client/src/app/pages/workspace/cycle/cycle-view.ts`), reusing its existing inputs and buttons.
- Notes: a small labelled number field with help text; Juanpa can adjust the look later.

## 9. Requirement Delta Preview

### ADDED Requirements

- The admin can set, change or clear a cycle's Reporting phase id.
- When the result's cycle has a phase id, the review page link adds `?phase=<id>`.

### MODIFIED Requirements

- `review-open-in-reporting` FR-2: the assessment header URL is the template filled with the result code **plus** the cycle's phase when set (DD-4 of that spec is superseded).

### REMOVED Requirements

- None.

## 10. Approach Options

| Option | How | Pros | Cons |
|---|---|---|---|
| **B. Per-cycle setting in QA** | Admin types the phase id on the cycle; QA adds `?phase=` | QA-only; no Reporting dependency; fits "one cycle = one phase" | A person must enter the right number; a migration and a new route |
| A. Reporting sends the phase id | The results feed adds the phase id; QA stores it per result | Always exact, nobody types it | Needs the Reporting team and a feed contract change; slower |
| C. QA looks it up from Reporting by year | QA asks Reporting for the phase id of the cycle's year | No typing | Needs a Reporting endpoint whose existence is `UNVERIFIED — confirm at source before relying on it`; a year may have several phases |

## 11. Recommended Approach

**Option B.** Santi confirmed one QA cycle maps to one PRMS phase, so a single value per cycle is enough and keeps the fix inside QA. An empty value falls back to today's link, so nothing breaks while it is unset. Option A can replace the manual value later without changing the link.

## 12. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R1 | A wrong phase id sends assessors to the wrong version. Mitigation: help text, and the admin can correct it any time | Admin |
| R2 | New column needs `pnpm db:migrate` on `qadb`, TEST and PROD | Juanda / Cris |
| R3 | Stacked on `feat/review-open-in-reporting`; that branch must reach `staging` first (Yeck's OK) | Yeck |
| R4 | Does PRMS accept `?phase=` on every result page, or only `general-information`? `UNVERIFIED — confirm at source before relying on it` | Santi (check in PRMS) |
| Q1 | Can a closed cycle's phase id still be edited? Decided: yes, admin only, through the API; the Cycle screen edits the active cycle only (Santi, 2026-12-02, judgment J-1) | Santi |
| Q2 | Should the SP view's link also get `?phase=`? Default: yes, same function (programs also see a version) | Santi |
| Q3 | Is the phase id the same number on TEST and PROD for the same year? If not, each environment sets its own (it is data, not config, so that works) | Santi / Juanda |

## 13. Success Criteria

- With the 2026 cycle set to `36`, result 8561's review link on qatest is `https://prtest.ciat.cgiar.org/result/result-detail/8561/general-information?phase=36` and opens the reviewed version.
- With the value empty, the link is unchanged from today.
- Only the admin can set the value; the write is logged (one `admin_config` line — cycles have no audit table).
- `npx ng build`, client tests, server lint/build/tests/e2e green.

## 14. Next Step

```text
/akili-specify changes/cycle-reporting-phase
```
