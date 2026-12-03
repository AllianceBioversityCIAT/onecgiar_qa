# Judgment Day — design.md

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md` at commit `7e697ae` |
| Mode | judgment_day, round 1 |
| Judges | A and B, blind, read-only, model sonnet (author: opus) |
| Result | 0 confirmed severe · 1 suspect severe · 10 consensus warnings/suggestions · 5 single-judge items |

## Ledger

| ID | Severity (A / B) | Status | Finding | Evidence |
|---|---|---|---|---|
| JD-1 | warning / **severe** | suspect severe (both found it) | FR-4's BUT ("no user-visible text may contain highlight") is broken by live texts the design does not list: `assessor-drawer.ts:48`, `assessors.models.ts:73`, `overview-view.ts:699`; plus "Mark as highlight" / "Remove highlight" / "Highlighted" in `review-card-actions.ts:20-24`, `review-comments-drawer.html:4,149` (B: unreachable, mapper sets `highlight: null`, `review.mapper.ts:472`) | `grep -rniE highlight client/src/app --include=*.ts --include=*.html` |
| JD-2 | warning / warning | consensus | `threadTitle` is page-level (`review.mapper.ts:178`, `:994`), bound in `review-view.html:128,150`, `review-toc-section.{ts:38,html:83}`; per-field needs a field-VM property and template edits, missing from § 4 and the budget | `grep -rn threadTitle client/src` |
| JD-3 | warning / warning | consensus | FR-1: footer `mode` is `'normal'|'confirm'` (`review-footer.ts:20`), not the reviewer mode; how the count reaches the footer is unstated; `isEscalated` may hold on non-core fields; 0-escalation wording undefined while `finishOutcome` says Quality Assessed (`review.mapper.ts:884-888`) | as cited |
| JD-4 | warning / warning | consensus | FR-3 misses `results-table.ts:185` ("No open comments") and sort labels `:69-70` ("most/fewest open first") | as cited |
| JD-5 | warning / warning | consensus | DD-1 shared builder edits `sp-view/`, file location unnamed, import-cycle risk (`sp-view.store.ts` imports `worklist.store`); scopes differ (SP: round-1 step-1 assessment `sp-view.store.ts:339-343`; worklist: chain `worklist.store.ts:496-520`) — equality holds only because round-2 comments carry no SP response (no row) | as cited |
| JD-6 | warning / warning | consensus | `answeredCount` also feeds the `answered` sort (`worklist.store.ts:565-568`) and row select `:640`: no consumer row; NFR-1 "one subquery" is wrong (2–3 correlated subqueries) | as cited |
| JD-7 | warning / suggestion | consensus | P-8 is verifiable now: a program can change its response (`sp-response.service.ts:94`, `:180-186`; `comment-transitions.ts:27-33`); latest by `ORDER BY id DESC` (`sp-response.unit-of-work.ts:126-137`) | as cited |
| JD-8 | warning / warning | consensus | "Five read-side fixes" vs FR-1…FR-6 (five defects, six requirements) | design § 2 |
| JD-9 | warning / warning | consensus | Back owner: design/requirements say Santi; proposal § 1/§ 12 say Yeck | `proposal.md:19,164` |
| JD-10 | warning / warning | consensus | Docs stating the old rule are not in scope: `docs/sp-view/README.md:60`, LRL-R-2 in `escalation/round-2-live-result-list/requirements.md` (proposal § 11 requires it) | as cited |
| JD-11 | suggestion / suggestion | consensus | Use the existing `stepOfRole` (`role-steps.ts:100-106`, used by `ownAssessment` `assessment.service.ts:3047-3050`) | as cited |
| JD-12 | — / warning | single (B) | Rule description omits answered-clarification → `open` and `COALESCE(…,'open')`; extract verbatim | `sp-view.store.ts:277-290` |
| JD-13 | — / suggestion | single (B) | Line cites: status comment `:2970-2972`; `programSideState` defined `sp-state.ts:34` | as cited |
| JD-14 | warning / — | single (A) | Admin acting as TPB/PPU (`X-Acting-Role`) gets the new header via `effectiveRow` (`scope.ts:309-318`); FR-5 BUT says admin unchanged | as cited |
| JD-15 | suggestion / — | single (A) | Reversion note says `:411` is the only reader; P-5 also lists labels `:802`, `:840` | as cited |
| JD-16 | suggestion / — | single (A) | Re-stamp rows at `7e697ae` (no source diff since `52c1340`) | `git diff --stat 52c1340 7e697ae -- client server` |

## Status

No severe finding confirmed by both judges → no auto-fix round. Awaiting the user's decision on applying the consensus items as an Adjust round.

## Round 2 — scoped re-judgment (fix delta `7e697ae..ccb290e`)

| Judge | JD-1…JD-16 | New findings |
|---|---|---|
| A | 14 resolved, 2 partial (JD-9 proposal prose, JD-16 counts) | 0 severe · 2 warning · 4 suggestion |
| B | 16 resolved | 0 severe · 2 warning · 3 suggestion |

Consensus follow-ups (warnings/suggestions, applied as housekeeping, no severe):

| ID | Item | Applied |
|---|---|---|
| R2-1 | P-7 count "7" → 8 live texts in 5 files | design § 11 |
| R2-2 | Proposal option rationale still said "files Yeck owns" | proposal § 10, § 11 |
| R2-3 | P-9 verified at source (`sp-response.service.ts:156-179`); count line → 10 verified | design § 11 |
| R2-4 | `programState` range aligned to `:271-289`; requirements `role-steps.ts:214-233` | design, requirements |
| R2-5 | FR-2 says "behavior does not change" and names the two doc edits | requirements FR-2 |

JUDGMENT: APPROVED ✅ — no severe finding confirmed by both judges in either round; all round-1 items resolved.
