# Judgment Day — bugfix/open-in-reporting-ipsr (design)

| Field | Value |
|---|---|
| Target | `requirements.md` (approved) + `design.md` draft, commit `0769d8af` |
| Mode | Two blind read-only judges (A, B), `akili-reviewer`, model `sonnet` (author: opus) |
| Round | 1 |
| Date | 2026-12-11 |

## Confirmed by both judges

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| J-1 (A-1, B-1) | **severe** | P-8 count "44 files" does not reproduce: the cited search returns **43** (server/src 26, server/test 9, client/src 8) | Both judges by Grep; architect re-run: `grep -rln …` → 43, `git grep -l …` → 43 |
| J-2 (A-3, B-4) | warning | New endpoint's audit action not decided: `cycle_reporting_phase_update` is in the closed union `admin-config.context.ts:4-14`, logged at `cycles.service.ts:191`, asserted in `cycles.service.spec.ts:715,736`, `admin-config-cycles.e2e-spec.ts:705,714`, documented in `admin-config/AGENTS.md:39` | as cited |
| J-3 (A-7, B-3) | warning | § 4 test doubles incomplete: `vitest.config.e2e.ts:43`, `assessment-app.ts:137,299-303` (spAccess override type), `ingestion-app.ts:105`, `real-load-writer.ts:85`, `in-memory-assessment.ts:116,918` (FakeTimeline), plus `Cycle` literals in ingestion/timelines/field-config specs; `tsconfig.build.json` excludes specs, so the build gate does not cover them | as cited |
| J-4 (A-6, B-5) | warning | Proposal "Parallel-safe: yes (does not touch the membership select)" and R-2 (Cycle field is Yeck's) contradict DD-6 and P-9 | `proposal.md` § 1, R-2 vs design DD-6, P-9 |
| J-5 (A-9, B-7) | suggestion | Docs/descriptions describing one template go stale: `server/src/config/AGENTS.md:17,47`, `docs/sp-view/README.md:75`, `docs/sp-view/reporting-integration.md:105`, `assessment.model.ts:95`, `sp-view.model.ts:292`; `env.validation.spec.ts:178-198` needs IPSR cases | as cited |
| J-6 (A-10, B-9) | suggestion | Budget (~330 LOC) looks low once the fixtures, schema pins and duplicated Cycle field are counted | as cited |

## Reported by one judge (suspect, not auto-fixed)

| ID | Judge | Severity | Finding |
|---|---|---|---|
| S-1 | A-2 | warning | `schema.spec.ts:309-310` ("exactly twenty SQL files"), `:3339-3342` (last journal idx 19), `:713-727` (cycles column set); `cycles.unit-of-work.spec.ts:25-30` positional rows; `admin-config-cycles.e2e-spec.ts:936-972` OpenAPI `CycleModel.required` pin |
| S-2 | A-4 | warning | § 3 misstates the `phase=` rule: source inserts before the first `#` only, joined with `?` or `&` (`reporting-link.ts:25-28`) |
| S-3 | A-5 | warning | Task order: the select change (T-2) cannot compile before the column (T-3); P-12 points at the wrong task |
| S-4 | A-8 | warning | P-3 marks the Yeck/F-064 part verified; it is a map, not source (P-12 already holds it) |
| S-5 | B-2 | warning | `reportingUrlFor` signature change not decided; 8 positional calls in `reporting-link.spec.ts`; service spec config literals `{ apiKey, reportingResultUrl }` |
| S-6 | B-6 | warning | Deploy order: the new select column fails every view read if code runs before migration 0020; cite `docs/infrastructure.md:45` (pipeline migrates first) and the rollback order |
| S-7 | B-8 | suggestion | `cycles.controller.ts:152-175` range off; the guard is class-level `@RequirePermission(Permission.ADMIN_ACCESS)` at `:60` |
| S-8 | A-11 | suggestion | `requirements.md` status still "Draft — Phase 1" |
| S-9 | A-12 | suggestion | 0020 free checked only on this tree |

## Premise Ledger verdicts

P-1, P-2, P-4, P-5 confirmed by both · P-3 confirmed (source part) · P-7 confirmed locally · **P-8 refuted (43)** · P-6, P-9 not re-run (git history) · P-10, P-11, P-12 remain UNVERIFIED.

## Contradictions between judges

None.

## Status

Round 1 complete. Awaiting the user's choice on J-1 (the only confirmed severe finding).
