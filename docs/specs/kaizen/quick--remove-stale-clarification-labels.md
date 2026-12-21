# Kaizen Entry — quick/remove-stale-clarification-labels

## Document Control

| Field | Value |
|---|---|
| Spec Path | `quick/remove-stale-clarification-labels` (quick change, no spec folder; record in `docs/specs/quick/quick-log.md`) |
| Date | 2026-12-20 |
| Branch | kaizen/apply-2026-12-20 (work branch `fix/remove-stale-clarification-labels`, staging 7ad22b45) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Screens changed | 3 (Overview, Results filter, Export drawer text), one commit each | quick-log.md, 2026-12-20 rows |
| Reviewer FAIL rework attempts | 0 | quick, no harness |
| HALTs / FATAL_FAILs | 0 | — |
| Pivots | 0 | — |
| PRODUCT_BUGs | 0 | specs 213/213, `ng build` pass (branch and `-dev` copy) |
| Validation FAIL / WARN | 0 / 0 | qatest walk 2026-12-20 (Overview, Results filter + direct link, export text in served bundle) |
| `/akili-quick` escalations | 0 (the gate was exceeded slightly by two display-only conditions; Santi kept it as quick) | session, 2026-12-20 |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | — |
| Escaped defects (§3) | 0 | — |

## Lessons

- **KZ-quick--remove-stale-clarification-labels-1 — A green GitHub run is not a deployed qatest.** (Product, Low)
  - Root cause: the `qa-dev-cicd` workflow only triggers the Jenkins job; it reports success before qatest serves the new front. The first walk read the old bundle (`main-57TDJRU7.js`: Overview still showed "Clarification requested 0", export text still old) and could have been reported as a failed fix.
  - Evidence: session walk 2026-12-20 — old text found in the served chunks after run 50625485702 succeeded; the new bundle (`main-OA6KD62F.js`) arrived minutes later.
  - Standardization: → P1

## Noted, not a lesson

- The `/akili-quick` triviality gate was exceeded by two show-only-if-data conditions (~5 LOC, existing pattern at `overview-view.ts:516`); flagged before the edit and accepted by Santi. One occurrence — feeds the recurrence check.
- Santi asked "¿qué quieres que te confirme?": the closing report named the staging step without saying plainly "dev yes, staging no". Communication, one occurrence.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/infrastructure.md` — CI/CD line (line 36) |
| Edit | Append: "The GitHub run turns green once Jenkins is triggered, before qatest serves the new build: before a walk, check that the `main-*.js` named in `https://qatest.ciat.cgiar.org/` changed. (KZ-quick--remove-stale-clarification-labels-1)" |
| Severity | Low |
| Status | applied (2026-12-20) |
