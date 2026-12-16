# Archive Summary — Worklist filter by assessor (F-095 back)

**Outcome:** delivered to production. The back end is on `main` through PR #24, merged on 2026-12-16. The qatest walk passed on two timelines. The "Assessed by" menu is Yeck's, from `front-contract.md`.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Worklist filter by assessor (F-095, back end) |
| Owner | Santi (back end) · Yeck (front, from `front-contract.md`) |
| Branch | `feat/worklist-assessor-filter` |
| Archive run | 1 |

## 2. Original Spec Path

`docs/specs/changes/worklist-assessor-filter/`

## 3. Archive Date

2026-12-16

## 4. Final Status

| Gate | Result |
|---|---|
| Tasks | 2 / 2 `[x]`. T-1 Reviewer PASS on attempt 1; T-2 `REVIEW_SKIPPED` (doc, skip-eligible) |
| Merges | dev `2d0761fd` (conflicts with `worklist-kp-type-melia` resolved by keeping both features) · staging `60c826c6` · main via PR #24 (2026-12-16) |
| Test report / validation report | None. Accepted by Santi when he approved the archive (2026-12-16): the evidence is the suites and falsifiers in `execution.md` plus the qatest walk |

## 5. Requirements Delivered

| Requirement | What it does |
|---|---|
| WAF-R-1 | `GET /timelines/:id/worklist?assessedBy=<ids>` lists rows whose **Assessed by** holds any of the ids: round 1 = the current-step assessment's reviewers, round 2 = `finished_by`. Combines with the other filters by AND; counters ignore it |
| WAF-R-2 | `/worklist/options` returns `assessors: [{id, nickname}]` from the caller's scope, sorted by nickname (case-insensitive, null last, then id); `[]` for a caller with no role |
| WAF-R-3 | No change: assessors already had the program filter |
| WAF-NFR-1..2 | Additive change; options gains the assessor reads with a fixed statement count, none per row |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Query | `dto/worklist.query.ts`, `worklist.controller.ts` |
| Service / store | `worklist.service.ts`, `worklist.store.ts` (`assessorWhere`, `buildRoundOneAssessorsQuery`, `buildRoundTwoAssessorsQuery`, `findAssessors`), `models/worklist.model.ts` |
| Test support | `test/support/in-memory-assessment.ts` |
| Tests | `worklist.store.spec.ts`, `worklist.service.spec.ts`, `test/assessment-worklist.e2e-spec.ts` (12 new cases); `assessorIds: []` added to three store specs |
| Docs | `front-contract.md` |

Size: about 545 LOC against a ~350 budget. The overrun is mostly tests and was accepted by Santi.

## 7. Test Evidence Summary

| Evidence | Result |
|---|---|
| Unit + e2e | 174 worklist unit + 70 e2e passed; `nest build` OK. After the dev merge: 192 unit + 82 e2e passed |
| Falsifiers | Round 2 reading reviewers, filter on the counters, options without scope: each went red and was restored |
| qatest walk (2026-12-15, dev `8fcb96ec`) | Timeline 57: 3 assessors. Timeline 58: 4 assessors. Every filtered row holds the id; OR across ids adds up (3 + 1 = 4); counters do not change; `abc` returns 400 |

## 8. Validation Summary

No `/akili-validate` run (accepted). Real MySQL runs the `EXISTS ((select …))` predicate and both assessor reads.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Outcome |
|---|---|---|
| 1 | No e2e test of the null-nickname sort | Accepted: the service spec covers it |
| 2 | Deleted-user edge | Accepted: the foreign key prevents it |
| 3 | WAF-R-3 not walked while logged in as an assessor (the walk used an admin session) | Accepted: the code is unchanged and the e2e scoped-reviewer case covers it |
| 4 | Front "Assessed by" menu | Yeck's (`front-contract.md`) |

## 10. Historical Notes

- The Reviewer corrected the spec: WAF-NFR-2 was amended to three extra statements, because the scope needs the load check. After the dev merge with KP, options is four statements in total, through the shared `scopeFor`.
- The qatest 503 after the dev deploy came from an import cycle in `feat/sp-changed-in-reporting` (310338ed), not from this spec. Before the staging push, the built app module was loaded to confirm it boots.

## 11. Diagrams

None. The spec has no `diagrams/` folder or diagram slot.
