# Proposal — Open the result in Reporting from the review page

> **Answer first:** assessors want a link from the QA review page to the same result in PRMS (Reporting Tool), as the old QA app (`qa.cgiar.org`) had. The new QA already builds this link for the Science Program view (`SP_REPORTING_RESULT_URL`); the review page does not use it. The smallest safe path is to reuse that link in the review page header.

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/review-open-in-reporting` |
| Slug | `review-open-in-reporting` — derived from a feedback screenshot (no slug given) |
| Type | Change (feature parity with the old QA app; not a regression in the new app) |
| Deliverable | software |
| Stack (detected) | Angular (`client/package.json`) → angular-developer, tailwind-design-system · NestJS (`server/package.json`) → nestjs, nestjs-feature |
| Approval Mode | gated |
| Requirement source | User feedback sheet row (screenshot, 2026-12-02): *"impossible to check in PRMS directly the result — I'd like the link to go to the result in PRMS, as before, to check what was originally reported"*. Jira ticket: none yet |
| Author | Santi (via Claude), 2026-12-02 |
| Branch | `feat/review-open-in-reporting` (from `origin/staging`) |
| Depends on | none · Parallel-safe: yes |

## 2. Intent

While reviewing a result, an assessor (and the other QA roles) can open that result in PRMS in one click, to compare QA's copy with what the program originally reported.

## 3. Problem / Current Behavior

| Today | Source |
|---|---|
| The review page header shows code, Science Program, type, status, timeline and step, plus *Back to results*. No link to PRMS. | `client/src/app/pages/workspace/review/review-view.html:69-104` |
| The Science Program view already has an **Open in Reporting** button, built from `header.reportingUrl`. | `client/src/app/pages/sp/sp-result-page.ts:74-78` |
| The server builds that URL from the env template `SP_REPORTING_RESULT_URL` (`{resultCode}` placeholder); unset → `null`, no button. | `server/src/assessment/sp-view/sp-view.service.ts:471-476`, `server/src/config/sp-access.config.ts:9-15` |
| The assessment view header (`AssessmentHeaderModel`) has `resultCode` but no URL. | `server/src/assessment/models/assessment.model.ts:55-56` |
| The old QA app had this link. | `UNVERIFIED — confirm at source before relying on it` (feedback says "as before"; Santi to confirm what the old link opened) |
| The documented template opens the **current** phase in Reporting. | `docs/sp-view/reporting-integration.md:105` |

## 4. Proposed Outcome

- The review page header shows an **Open in Reporting** link next to the result code / actions, for every QA role that opens the review page (Assessor, Lead assessor, TPB, PPU, Admin).
- It opens the result in PRMS in a **new tab**, so the review is not lost.
- If the link is not configured on a server, the button is simply not shown (same as the SP view).

## 5. Scope

- Server: add `reportingUrl: string | null` to the assessment view header, reusing the same template logic as the SP view (one shared helper, not a copy).
- Client: map it in `review.mapper.ts` and render the button in the review header (spartan `hlmBtn` + `qaBtn`, `target="_blank" rel="noopener noreferrer"`, sr-only "(opens in a new tab)").
- Tests: server unit test for the header URL (set / unset); client spec for button shown / hidden.

## 6. Non-Goals

- No link in the **Results list** table (can be a follow-up idea if Santi wants it).
- No deep link to a specific field or section inside PRMS.
- No change to the SP view or to how Reporting handles phases.
- No new data from Reporting (QA does not fetch anything new).

## 7. Affected Users, Systems, And Specs

| Area | Impact |
|---|---|
| Assessors, Lead assessors, TPB, PPU, Admin | New button on the review page |
| `server/src/assessment/assessment-view.ts`, `models/assessment.model.ts` | New header field |
| `server/src/assessment/sp-view/sp-view.service.ts` + `config/sp-access.config.ts` | Template helper moves to a shared place (no behavior change) |
| `client/.../review/review.mapper.ts`, `review-model.ts`, `review-view.html` | Map + render |
| Env var `SP_REPORTING_RESULT_URL` | Now used by both views; name is SP-specific (see Risks) |
| Related specs | `docs/sp-view/*` (P2-3911), `docs/specs/assessment/step-1-assessment` |

## 8. Visual Reference

- Source: None (reuses the existing **Open in Reporting** secondary button from the SP view).
- Location: `client/src/app/pages/sp/sp-result-page.ts:74-78` as the pattern.
- Notes: placement in the review title row, aligned right with *Check all*; on phones it wraps under the meta line. Juanpa can confirm placement.

## 9. Requirement Delta Preview

### ADDED Requirements

- The review page shows an **Open in Reporting** link that opens the current result in PRMS in a new tab, for every role with access to the review page.
- The link is hidden when the server has no Reporting result URL configured.

### MODIFIED Requirements

- The assessment view header carries `reportingUrl` (nullable), built the same way as the SP view's.

### REMOVED Requirements

- None.

## 10. Approach Options

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Server builds the URL (reuse template)** | Shared helper from `SP_REPORTING_RESULT_URL`; add to assessment header | One source of truth; one env var per environment; same as SP view; no client config | Small server + client change |
| B. Client builds the URL | New Angular environment value per env | Front-only | Second copy of the URL per environment; drifts from the SP view; env files differ per deploy |
| C. Rename env var to `REPORTING_RESULT_URL` and use it in both | As A, plus rename | Clearer name | Touches deploy config in TEST/PROD; needs coordination with Yeck/Juanda |

## 11. Recommended Approach

**Option A.** It is the smallest safe path: the link logic, its validation (`https://` + `{resultCode}`) and its env value already exist and are deployed for the SP view, so the review page gets the same link with no new configuration. Renaming the variable (C) can be done later without changing behavior.

## 12. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R1 | **Phase:** the template opens the result's **current** phase in Reporting. If a result was reviewed for an earlier phase and has since moved, the assessor may see newer data than what was reported. Does Reporting accept a `?phase=` parameter, and should QA pass the timeline's phase? | Santi / Juanda |
| R2 | `SP_REPORTING_RESULT_URL` must be set in TEST and PROD, or the button stays hidden. | Yeck / Juanda |
| R3 | The env var name says "SP" but now serves both views (cosmetic; Option C later). | Yeck |
| Q1 | Did the old QA app open the result's general information page, or another tab? | Santi |
| Q2 | Should assessors who are not logged into PRMS see the button anyway (PRMS will ask them to log in)? Default: yes. | Santi |
| Q3 | Also add the link to each row of the Results list? (Non-goal for now.) | Santi |

## 13. Success Criteria

- From any result's review page, one click opens that same result in PRMS in a new tab.
- The button is keyboard-reachable, labelled for screen readers, and works on phone widths.
- With the env var unset, no button and no errors.
- `npx ng build` and server tests green.

## 14. Next Step

```text
/akili-specify changes/review-open-in-reporting
```
