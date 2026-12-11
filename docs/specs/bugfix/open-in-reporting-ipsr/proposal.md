# Proposal — "Open in Reporting" opens the wrong page for Innovation Packages

> **In one line:** for an Innovation Package (IPSR), "Open in Reporting" builds a normal-result link (`/result/result-detail/<code>?phase=8`), and Reporting answers "Not reported in Reporting 2026". IPSR results live at `/ipsr/detail/<code>` with their own phase (`phase=9` for IPSR 2026). Fix: build the IPSR address for `innovation_package` results, with an IPSR phase the Admin sets per cycle.

## 1. Document Control

| Item | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Type | **Bug** |
| Deliverable | software |
| Approval Mode | gated |
| Status | **Approved — Santi, 2026-12-11, Option B** ("si vamos con la B apruebo y vamos con el specify") |
| Author / Date | Santi Sánchez (back-end owner) · 2026-12-11 |
| Requirement source | Excel findings log **F-063** (Agnes Schneidt, 08-Dec-2026, result 28866) + reproduction by Santi in PROD on 2026-12-11 (screenshot in session) |
| Stack (detected) | NestJS (`server/package.json`) → `nestjs-feature`, `nestjs`, `nestjs-data`, `nestjs-testing` · Angular (`client/package.json`) → `angular-developer` · Tailwind CSS (`client/package.json`) → `tailwind-design-system` |
| Related specs | `changes/review-open-in-reporting` (the link), `changes/cycle-reporting-phase` (the phase per cycle) |
| Branch | `fix/open-in-reporting-ipsr` (from `origin/staging`) |
| Depends on | none · Parallel-safe: **no** — the design adds one field to the shared membership select in `assessment.store.ts`, which Yeck is also changing for F-064 (design DD-6, P-12); coordinate the merge order. Corrected after judgment day (J-4) |

## 2. Intent

From the review page and the Science Program view, "Open in Reporting" must open the same result in PRMS for **every** result type, Innovation Packages included, so assessors can compare QA's copy with what the program reported (and find package evidence, as in F-063).

## 3. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| P-1 | The link is one env template, `SP_REPORTING_RESULT_URL`, with `{resultCode}` replaced, plus `phase=<id>` appended when the cycle has a phase | `server/src/assessment/reporting-link.ts:14-29`; `server/src/config/sp-access.config.ts:9-14` |
| P-2 | The phase is **one number per cycle** (`cycles.reporting_phase_id`, set by the Admin on the Cycle screen) | `server/src/assessment/assessment.store.ts:729`; migration `0017_cycle_reporting_phase` |
| P-3 | The builder never looks at the result type: the same address shape goes out for a KP, an innovation and an Innovation Package | `reporting-link.ts:14-29` (signature takes template, code, phase only) |
| P-4 | Two callers, same function: the review page header (`assessment.service.ts:3449-3453`) and the SP view (`sp-view.service.ts:452-455`, `:479-481`) | as cited |
| P-5 | PROD link for package 28866: `https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8` → Reporting: *"Not reported in Reporting 2026 … It was reported in the phases below: IPSR 2026 (OPEN)"* | Santi, PROD, 2026-12-11 (screenshot) |
| P-6 | The working IPSR address: `https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9` | Santi, PROD, 2026-12-11 |
| P-7 | Package 7949 (also an Innovation Package) gets the same broken shape (`/result/result-detail/7949/…?phase=8`) | Santi's hover screenshot, PROD, 2026-12-11 |
| P-8 | "The IPSR phase is always the Reporting phase + 1" | `UNVERIFIED — confirm at source before relying on it` (PRMS team: is it a rule, or a coincidence of how PRMS numbered its phases?) |

## 4. Proposed Outcome

- An `innovation_package` result links to `…/ipsr/detail/<code>/general-information?phase=<IPSR phase of the cycle>`.
- Every other result type keeps today's link, unchanged.
- The Admin sets the IPSR phase on the Cycle screen, beside the existing PRMS phase. When it is empty, the package link opens without a phase (as other results do when the cycle has none).
- Same address on the review page and in the SP view.

## 5. Scope

- `reporting-link.ts`: pick the IPSR template and the IPSR phase when the result type is `innovation_package`.
- Server config: an IPSR template, `SP_REPORTING_IPSR_RESULT_URL` (`https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information`), validated like the current one.
- `cycles`: a nullable `reporting_ipsr_phase_id` column (migration **0020**), the cycle read/write endpoint and model, the Cycle screen field.
- Both callers pass the result type.
- Regression tests (red first): the builder with an `innovation_package`, both callers, and the cycle endpoint.

## 6. Non-Goals

- Deep links to a section inside the IPSR page (step 3, evidence).
- Any change for other result types.
- Fetching phases from PRMS automatically (a nice-to-have, see Option C).

## 7. Affected Users, Systems, And Specs

| Who / what | Impact |
|---|---|
| Assessors, Lead, TPB, Admin (review page); SP members (SP view) | Package links open the right page |
| Admin (Cycle screen) | One more optional field: "PRMS IPSR phase" |
| Cris (PROD/TEST env) | **One new env var**, set once: `SP_REPORTING_IPSR_RESULT_URL` |
| Server: `reporting-link.ts`, `assessment.service.ts:3449`, `sp-view.service.ts:452,479`, `config/sp-access.config.ts`, `config/env.validation.ts`, `admin-config/cycles/*`, schema `cycles`, migration 0020 | Code |
| Client: `core/api/cycles.models.ts`, `cycles-api.ts`, `pages/workspace/cycle/cycle-view.*`, `cycle-store.ts` | Cycle field (Santi builds it; Yeck told before the merge — see R-2 update) |
| Specs | `changes/review-open-in-reporting`, `changes/cycle-reporting-phase` (FR deltas) |

## 8. Visual Reference

- Source: None. The Cycle screen gets one field shaped like the existing "PRMS phase" field (`cycle-view.html`).
- Notes: no other UI change; the "Open in Reporting" button stays as is.

## 9. Bug Diagnosis

### Observed Symptom
"Open in Reporting" on an Innovation Package lands on Reporting's "Not reported in Reporting 2026" page instead of the package (F-063: the assessor could not reach the package evidence).

### Reproduction Steps
1. PROD, active cycle (PRMS phase 8). Open package **28866** (or **7949**) on the review page.
2. Hover / click **Open in Reporting**.
3. **Expected:** `…/ipsr/detail/28866/general-information?phase=9` opens the package. **Actual:** `…/result/result-detail/28866/general-information?phase=8` → "Not reported in Reporting 2026 … IPSR 2026 OPEN".

### Root Cause (confirmed)
`reportingUrlFor` (`server/src/assessment/reporting-link.ts:14-29`) builds every link from one template and one cycle phase, with no input for the result type. PRMS serves Innovation Packages under a different route (`/ipsr/detail/`) and a different phase id, so for that type both the path and the phase are wrong. Confirmed by the PROD link (P-5) and by the working address (P-6).

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all -i -E --grep="ipsr\|F-063\|open in reporting\|reporting link"` → only the original link (`95b30d43`, `956337f6`) and the phase per cycle (`62000d51`, `eaa5dae0`), none about IPSR. `git grep -i "ipsr/detail"` over `server/src client/src` on the 40 most recent remote branches → **no hit** | **Not fixed** anywhere. Proceed |
| **Live path?** | Review page: `GET` assessment view → `assessment.service.ts:3449` → `reportingUrlFor` (`reporting-link.ts:14`) → `header.reportingUrl` → button. SP view: `sp-view.service.ts:452` → `reportingUrlOf` (`:479`) → `reportingUrlFor`. No branch on result type anywhere on the path | **On the live path.** Root cause confirmed |
| **Siblings on the same state** | SP view link (`sp-view.service.ts:452,479`): same function, same bug for packages | **In scope** |
| **Downstream consumers** | `server/src/assessment/reporting-link.spec.ts`; e2e `server/test/sp-view.e2e-spec.ts`, `assessment-view.e2e-spec.ts`; OpenAPI (`models/assessment.model.ts:95`, `sp-view.model.ts:292`, cycle model); client review header and `pages/sp/sp-result-page.ts` (read `reportingUrl` only, no change); Cycle screen | Tests + cycle field in scope; link readers unchanged |

No data integrity or security effect: the link is read-only and points to PRMS, where access is checked.

### Fix Strategy
Smallest safe correction: give the builder the result type; for `innovation_package`, use the IPSR template and the cycle's IPSR phase. Logic + config + migration → `/akili-specify` (Lite) in **Bug Mode**, with a regression test that is red before the fix.

## 10. Approach Options

| Option | What | Effort | Risk |
|---|---|---|---|
| A. Rule in code | Package → path `/ipsr/detail/…`, phase = cycle phase **+ 1**. No migration, no UI, no env var | ~2–3 h | **High if P-8 is a coincidence**: a wrong link next cycle, with nothing to fix it from the app |
| **B. IPSR phase per cycle + IPSR template** | New cycle field (migration 0020) set by the Admin, and an env template for the IPSR route | ~1 day (back) + ~1 h (Cycle field, front) | Low. The Admin fixes the phase in the app, no deploy; one env var for Cris, once |
| C. B + read phases from PRMS | QA asks PRMS for the open phases and fills both numbers | Days | Needs a PRMS endpoint; not needed to fix F-063 |

## 11. Recommended Approach

**Option B.** It is the smallest fix that will not break again next cycle, and it follows the path `cycle-reporting-phase` already took (the phase is data the Admin owns, not code). If the PRMS team confirms the "+1" rule (P-8), the new field can default to *phase + 1* in the Cycle screen, but it stays editable.

## 12. Risks, Dependencies, And Open Questions

| # | Item |
|---|---|
| OQ-1 | **Is "IPSR phase = Reporting phase + 1" a PRMS rule?** (P-8). Changes only the default, not the design → PRMS team / Santi |
| OQ-2 | Do other results ever live under `/ipsr/` (e.g. innovations bundled in a package)? Assumed **no**: only `innovation_package` |
| R-1 | Cris must add `SP_REPORTING_IPSR_RESULT_URL` on TEST and PROD before the deploy. Without it the package link falls back to today's link (no worse than now) |
| R-2 | File split with Yeck (2026-12-10 map): `assessment.service.ts` needs a warning before editing (one line at `:3449`); the Cycle screen field is front (`cycle-view.*`, `cycle-store.ts`; `cycle.logic.ts` is on his list). Coordinate, or Yeck builds the field. **Update (design, J-4):** Santi built the PRMS phase field and nobody touched it in 3 days, so Santi builds the twin and tells Yeck before the merge; the membership select is shared with F-064 (P-12) |
| R-3 | Migration number: **0020** is the next free one on staging (0018, 0019 taken) |

## 13. Success Criteria

- Package 28866 on PROD: "Open in Reporting" opens `…/ipsr/detail/28866/general-information?phase=9`.
- A KP or an innovation still opens `…/result/result-detail/<code>/general-information?phase=8`.
- Same links in the SP view.
- Regression test red before the fix, green after; server and client builds green.
- F-063 moves to *Fixed* in the Excel log.

## 14. Next Step

```text
/akili-specify bugfix/open-in-reporting-ipsr
```
(Bug Mode, Lite depth: mandatory regression test.)
