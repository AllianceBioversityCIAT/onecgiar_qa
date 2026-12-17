# Lead "Accepted but not implemented" highlight → PPU (QA-02 a) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-not-implemented-highlight` |
| Requirements | `requirements.md` (LNI-R-1..10, LNI-NFR-1..5), approved by Santi 2026-12-16 ("1" = Continue) |
| Depth | Full |
| Verified at | `origin/staging` `4e77cfb5` |
| Skills | nestjs-data (migration, SQL), nestjs-feature (DTO, OpenAPI), nestjs-testing; `none — project conventions` for the rules modules |
| Architecturally significant | No new module, route or topology; one new result route inside the existing round-2 state machine. Diagram slots unchanged |
| Judgment | Round 1: 3 severe (C-1..C-3) + 6 warnings (W-1..W-6), all folded into this revision (`judgment.md`) |
| Last updated | 2026-12-16 |

## 2. Executive Summary

Add one Lead decision (`not_implemented`) and one comment state (`not_implemented`). A field with a live not-implemented (NI) decision or case is **highlighted and grey** at every step until the PPU's Done.

- **Lead end:** a field highlighted by `escalate` **or** NI → the Lead row ends `escalated`, as today. When the result has **no live `escalate`** decision, the same transaction also creates the PPU's step-5 row (`pending`). The current step becomes `ppu`, so the existing *Pending PPU* / *Unresolved* status rows apply, and the TPB never covers the result (`ppuStraight`).
- **Mixed (TPB first):** the TPB decides only `escalated` comments. A field with a live NI case never turns green at step 4, and the TPB end flags it highlighted, so the TPB end returns `escalated` and the PPU follows (C-1, round-2 N-1).
- **PPU:** cases are `tpb_sided_assessor` **or** `not_implemented`. Its Done, end rule and release are unchanged; it works with or without a TPB row.

## 3. Architecture Overview

```mermaid
stateDiagram-v2
  [*] --> LeadReview: round 2
  LeadReview --> QualityAssessed: all core green, no highlight
  LeadReview --> TPB: ends escalated AND has live 'escalate'
  LeadReview --> PPU: ends escalated AND no live 'escalate' (step-5 row created)
  TPB --> QualityAssessed: all core green (an NI field is never green)
  TPB --> PPU: any sided assessor OR any NI field
  PPU --> QualityAssessed: every case Done AND core green
```

Comment states: `accepted | accepted_with_comment --(lead end, not_implemented)--> not_implemented --(ppu end, ppu_done)--> done`.

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/drizzle/0030_lead_not_implemented.sql`, `meta/0030_snapshot.json`, `meta/_journal.json` | New migration |
| `server/drizzle/rollback/0030_lead_not_implemented.down.sql` | New |
| `server/src/database/drizzle/schema/{assessment-comments,comment-decisions}.ts` | Enum members |
| `server/src/assessment/round-two-rules.ts` | `isDecidable` (+ PPU-step flag), `DecisionChoice`, `isPpuDecidable`, `tpbFieldGreen` |
| `server/src/assessment/comment-transitions.ts` | 2 transitions |
| `server/src/assessment/assessment.service.ts` | decide, `escalatedFieldKeys` / `hasLiveEscalate`, Lead end, TPB decide/end, PPU access, `ppuCases`, reporting-change gate, `checkReportingChanges` |
| `server/src/assessment/assessment-view.ts` | PPU-step flag plumbing; `escalatedOn` from NI too |
| `server/src/assessment/scope.ts`, `worklist.store.ts`, `worklist.service.ts`, `assessment.store.ts` | `ppuStraight` fact + SQL twin |
| `server/test/support/in-memory-assessment.ts` | In-memory twin of `ppuStraight` |
| `server/src/assessment/sp-view/sp-state.ts` | `REVIEW_STATES` |
| `server/src/assessment/comments-export/comments-export.rows.ts`, `sp-view/sp-export.rows.ts` | labels, Highlight column |
| `server/src/assessment/dto/decide-comment.body.ts`, `models/assessment.model.ts` | enum lists and prose |
| `docs/specs/changes/lead-not-implemented-highlight/front-contract.md`, `docs/qa-context.md` | New / updated |

## 5. Data Model

| Column | Before | After |
|---|---|---|
| `comment_decisions.decision` | 5 members | + `not_implemented` (last) |
| `assessment_comments.state` | 11 members | + `not_implemented` (last) |
| `comment_events.from_state` (nullable), `to_state` (NOT NULL) | `commentStates` | + `not_implemented` (same const; nullability kept) |

- Migration `0030_lead_not_implemented` (next after `0029_reopen_step_one`, P-1), from `drizzle-kit generate` on top of staging: `MODIFY COLUMN … ENUM(…)`, appending the member **last** so the stored ordinals do not move. No row is rewritten. Its journal `when` must exceed every open branch's last `when` (the `0029` header warns that an older `when` is silently skipped, W-5). If `feat/sp-export-all-rounds` or another branch adds a migration first, this one renumbers.
- `chk_comment_decisions_body` (`body IS NOT NULL OR decision = 'ppu_done'`) already requires a body for the new value (P-4).
- **Rollback is lossy once used** (W-5): `comment_events` is append-only, so after one NI decision the member cannot be removed without deleting history. The down script opens with a preflight comment: four `SELECT COUNT(*)` queries (decisions, comment states, both event columns) and the instruction to stop if any is non-zero. Code rollback comes first.

## 6. API Design

No new route. `POST …/comments/:commentId/decision` (Lead) accepts `decision: "not_implemented"` with a required `body`. Thread items list it in `choices` per LNI-R-1. The OpenAPI enum lists and the prose at `models/assessment.model.ts:197, 295-301, 353` gain the value (C-2). The admin export xlsx gains the *Highlight* column. Details for the front are in `front-contract.md`.

## 7. Backend Module Design

### 7.1 Reader inventory of the two enums and of the routing facts (LNI-NFR-4, KZ-escalation--round-2-1)

| Reader | What changes |
|---|---|
| `round-two-rules.ts` `isDecidable` (accepted branch) | `['escalate','not_implemented']` on a core field, round-1 origin, **when the timeline has a PPU step** (new input, W-4); otherwise unchanged |
| `round-two-rules.ts:126` `DecisionChoice` | + `not_implemented` |
| `round-two-rules.ts` `isDecisionRequired` / `undecidedCommentFields` / "to decide" count | Unchanged: accepted comments are never required, so NI never blocks and is never counted "to decide" (I-2) |
| `round-two-rules.ts` `isTpbDecidable` | Unchanged: only `escalated` → NI is never TPB-decidable |
| `round-two-rules.ts:250-254` `tpbFieldGreen` | Takes a "field has a live NI case" input; with it the function returns `false` (never `null`, never `true`), so an NI-only field with no escalated items does not fall back to its step-3 green (C-1, round-2 N-2) |
| `round-two-rules.ts` `isPpuDecidable` | `tpb_sided_assessor` **or** `not_implemented` |
| `comment-transitions.ts` | + `accepted|accepted_with_comment → not_implemented` (lead) · + `not_implemented → done` (ppu) |
| `assessment.service.ts:402-410` `escalatedFieldKeys` | Includes live NI decisions. Its 6 callers (728 Check all, 802, 1233 Lead end, 2631 and 2688 decide guards, 3130 withdraw/delete re-end) therefore treat an NI field as highlighted: no Agree beside it, Check all refused, the Lead end goes `escalated` (C-3) |
| `assessment.service.ts` new `hasLiveEscalate(decisions)` | Live `escalate` only; decides TPB-first vs straight (C-3) |
| `assessment.service.ts:1535-1536` `applyLeadDecisions` | `not_implemented` → state `not_implemented` explicitly (the fallback targets `lead_sided_program`, which the transition table refuses from an accepted state, so the comment would stay `accepted`; corrected at execute T4, 2026-12-16) |
| `assessment.service.ts` decide path (~2590-2640) | Clears the field's green like `escalate` (LNI-R-2); refuses with a named error when the timeline has no PPU step |
| TPB decide write (~2046-2067) and `tpbEffectiveOf` | Never write or read a step-4 green on a field with a live NI case (C-1) |
| TPB end (`assessment.service.ts:1203-1216`, `withAssessor`) | **Changed** (round-2 N-1): the per-field `escalated` flag passed to `endRoundTwoOnFinish` = `withAssessor.has(key)` **or** the field has a live NI case. Without it, a grey NI field reads `commented=false` (`round-two-rules.ts:73`) and `endOnFinish` refuses the Finish as undecided (`assessment-rules.ts:57-66`), so the result is stuck. The TPB end does not use `escalatedFieldKeys` |
| `tpbItems` (`state === 'escalated'`, ~1897) | Unchanged: excludes NI |
| `assessment.store.ts:1213-1290` `findEscalationThread` | Unchanged: lists NI comments to the TPB as context, not decidable (I-3, front contract) |
| `ppuCases` (~1643) | + `not_implemented` |
| `escalatedTpb` (~1628) / `ppuDecideAt` (~1713) | Accept a missing TPB row when `ppuStraight` (W-2) |
| `ppuEffectiveOf(…, tpb)` / `assessedOf(…, tpb, 'core')` | `tpb` nullable: skip the step-4 marks; `pinnedBy` = the Lead row (W-2) |
| `assessment.store.ts:217, 831, 983` `MembershipRecord` (+ in-memory twin) | New field `ppuAssessment` (the step-5 row, id and status, or `null`), built beside `tpbAssessment` (round-2 N-2 of judge A) |
| `assessment.service.ts:3384` reporting-change gate (`tpbAssessment !== null`) | Gate on `tpbAssessment !== null || ppuAssessment !== null` (C-2) |
| `assessment.service.ts:3670` `checkReportingChanges` (`tpb_sided_assessor`) | + `not_implemented` (C-2) |
| `applyPpuDecisions` | Unchanged (the transition table governs) |
| `sp-state.ts` `REVIEW_STATES` | + `not_implemented` → the program reads its latest response (LNI-R-6) |
| `program-side-state.sql.ts:6, 25` (SQL twin) | Reads `REVIEW_STATES` itself, so it follows with no edit |
| `COMMENT_STATE_LABELS`, `DECISION_LABELS` (Records, enforced by the build) | `Not implemented` / `Not implemented (to PPU)` |
| `models/assessment.model.ts:197, 295-301, 353` | Literal lists and prose gain the value (C-2) |
| `dto/decide-comment.body.ts:14` `LEAD_DECISIONS` | + `not_implemented`; body required |
| `assessment-view.ts:762-772` `addEscalator` → `escalatedOn` | Also from live NI, so `agree_program` is hidden beside it (C-3) |
| `isDecidable` call sites `assessment-view.ts:629`, `:800` (`withOwn`), `assessment.service.ts:2609` | Pass the PPU-step flag (W-4) |
| `leadBucketSumSql('escalated')` | Unchanged: the straight route counts as Escalated (LNI-R-7, I-1) |
| `qa-status.ts` `STATUS_RULES` + SQL twin | Unchanged: the straight route reads `ppu` + `pending` (P-6) |

### 7.2 Routing facts (LNI-R-3, R-4; W-1)

- **`ppuStraight`** = no step-4 (TPB) row **and** a step-5 (PPU) row exists. Because the current step is the MAX round-2 row (P-6), this equals "no TPB row and the current assessment sits at the PPU position"; the agreement spec targets the row-existence form (round-2 N-4).
  - TS: `membershipFacts` (`assessment.service.ts:174-186`) computes it as `tpbAssessment === null && ppuAssessment !== null` on `MembershipRecord`. The worklist's `toRow` (`worklist.service.ts:760-775`) does not see a `MembershipRecord`: it reads a `ppuStraight` boolean that the SQL twin adds to the worklist record and its select, beside `leadEscalated` / `tpbEscalated`.
  - SQL: a twin beside `leadEscalatedSql` in `worklist.store.ts` (NOT EXISTS a step-4 row AND EXISTS a step-5 row), read at `:195-197`, `:852-853`, `:1044-1045` and in `reviewerRowCondition` (`:472-473`).
  - In-memory twin: `test/support/in-memory-assessment.ts:417-422`.
- **Coverage:** the TPB covers when `leadEscalated && !ppuStraight`; the PPU covers when `tpbEscalated || ppuStraight`. One spec asserts that the TS fact, the SQL twin and the in-memory twin agree on the same fixtures.
- **Lead end** (outcome `escalated`): if `!hasLiveEscalate(decisions)`, the same transaction calls `ensureAssessment` (idempotent, `assessment.store.ts:1437-1451`) for the PPU step position with role `PPU`, `created_by` = the Lead actor, `field_config_version` = the Lead's `context.version`, and writes one audit row (W-3). With no PPU step on the timeline the end is refused with a named error (W-4).

### 7.3 Exports (LNI-R-9)

- Admin: a *Highlight* column after *Lead assessor comment*, reading `Escalated to TPB` (`escalate`), `Not implemented (PPU)` (`not_implemented`), or empty. The header grows from 28 to 29.
- SP: label only, through the shared `DECISION_LABELS`, once `feat/sp-export-all-rounds` is in staging (DD-7).

## 8. Frontend / UX Component Architecture

Out of scope (Yeck). `front-contract.md` gives the choice value and the label "Not implemented", the text rule and where the choice is offered. It also covers the PPU card reading both kinds, the TPB thread showing NI as context only (I-3), the Lead counts showing NI-only results as Escalated (I-1), the program reading Accepted, and the export columns.

## 9. Shared Contracts

`front-contract.md` (new). OpenAPI enum lists and prose (§6).

## 10. Design Decisions

| ID | Decision | Rejected | Req |
|---|---|---|---|
| DD-1 | A new decision **and** a new comment state | A `kind` column on `escalate` (every TPB reader must filter it) | R-1, R-4 |
| DD-2 | The Lead row keeps ending `escalated`; routing by `ppuStraight` | A new `result_assessments` status (touches every status reader and the Lead counts) | R-3, R-7 |
| DD-3 | Create the step-5 row at the Lead's end | Lazy creation at the PPU's first write (status would read *Pending for TPB review* until then) | R-3, R-7 |
| DD-4 | An NI field is grey and highlighted at the Lead, TPB and PPU steps until Done | A green field with a side case (QA could end before Done: C-1) | R-2, R-4 |
| DD-5 | `escalatedFieldKeys` includes NI (LRM guards and end), `hasLiveEscalate` routes | One helper for both (cannot tell "has NI" from "has escalate") | R-1..R-4 |
| DD-6 | Offered only when the timeline has a PPU step; the end re-checks and refuses | Offer always (a straight result with no step 5 would be stuck) | R-1, R-3 |
| DD-7 | The SP export part waits for `feat/sp-export-all-rounds` in staging | Duplicate the column here | R-9 |
| DD-8 | The migration appends members last; the down script carries a preflight count and states the loss | Reorder members; claim a refusing down script | NFR-1 |

**Reversion challenge (Step 2.3):** no DD removes delivered behavior. Two existing paths narrow. `applyLeadDecisions`' fallback no longer catches the new value, and the TPB green no longer applies to a field with an NI case. Asked what this breaks: nothing stored today holds `not_implemented`, so every existing decision and green keeps its path.

**Budget (tripwire, revised after judgment W-6):** 8 tasks · ~550 production LOC + ~900 test LOC · 12 review rounds (one per task, plus 4 of margin for the end-rule and scope tasks). Exceeding 10 tasks, ~1,800 LOC or 15 rounds stops and escalates.

## 11. Premise Ledger

Count: 11 rows · 11 verified · 0 `UNVERIFIED`.
Blast-radius triggers: `live-path` (Lead *Finish review*, TPB decide/end, PPU *Done*), `shared-state` (comment state and decision enums; routing facts read by scope, worklist and service), `consumer` (stored enum fields, OpenAPI enums, export columns).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The last migration on staging is `0029_reopen_step_one` | data-env | `ls server/drizzle` → `0028_sp_lead_center.sql`, `0029_reopen_step_one.sql`, `meta`, `rollback`; journal ends at idx 29 (judges A, B) | `4e77cfb5` | The number changes (Low) | — |
| P-2 | Accepted core comments take only `escalate` today | location | `server/src/assessment/round-two-rules.ts:174-177` | `4e77cfb5` | R-1 scope changes (High) | — |
| P-3 | The Lead end writes `lead_sided_program` for any non-`escalate` decision | location | `assessment.service.ts:1535-1536` | `4e77cfb5` | The 7.1 row is unnecessary (Low) | — |
| P-4 | The body CHECK requires text for every decision but `ppu_done` | data-env | `server/src/database/drizzle/schema/comment-decisions.ts:82-85` | `4e77cfb5` | The migration also changes the CHECK (Low) | — |
| P-5 | TPB coverage = Lead row `escalated`; PPU coverage = TPB row `escalated` | shared-state | `scope.ts:242-243`; `worklist.store.ts:373-393`, twins at `:472-473` | `4e77cfb5` | DD-2 routing changes (High) | — |
| P-6 | The current step is the highest round-2 step row, and `ppu`+`pending` reads *Pending PPU* / *Unresolved* | live-path | `worklist.store.ts:341` (MAX `step_position`); `qa-status.ts:133-147` | `4e77cfb5` | DD-3 needs a new status rule (High) | — |
| P-7 | Every reader of the two enums and of the routing facts is in 7.1 / 7.2 | consumer | Author greps (`Record<CommentState\|…`, `'tpb_sided_assessor'\|'lead_sided_program'`, `'escalate'\|'ppu_done'`, `'escalated'`) plus the judges' additions: `round-two-rules.ts:126, 250-254`; `assessment.service.ts:402-410, 2046-2067, 3384, 3670`; `worklist.service.ts:760-775`; `worklist.store.ts:195-197, 852-853, 1044-1045`; `models/assessment.model.ts:197, 295-301, 353`; `test/support/in-memory-assessment.ts:417-422` | `4e77cfb5` | A reader falls through (High) | — |
| P-8 | The LRM guards (no Agree beside a highlight, Check all) live in `escalatedFieldKeys` and its 6 callers; `addEscalator` only hides `agree_program` choices | location | `assessment.service.ts:402-410`, callers 728, 802, 1233, 2631, 2688, 3130; `assessment-view.ts:606-608, 762-772` (judges A, B) | `4e77cfb5` | The C-3 fix misses a guard (High) | — |
| P-9 | The PPU write path reuses the existing step-5 row (no second row); `ensureAssessment` is `INSERT … ON DUPLICATE KEY` | live-path | `assessment.service.ts:338` (`heldAt`), `:1446`; `assessment.store.ts:1437-1451` (judges A, B) | `4e77cfb5` | DD-3 changes to lazy creation (High) | — |
| P-10 | The TPB green of a field reads only its escalated items (`null` when it has none); `endOnFinish` returns `quality_assessed` when no core field is grey and refuses a grey field whose flag is false; the TPB end builds that flag from `withAssessor` only | live-path | `round-two-rules.ts:73, 250-254`; `assessment-rules.ts:57-66`; `assessment.service.ts:1203-1216` (judges A, B, round 2) | `4e77cfb5` | The C-1 / N-1 fixes are unnecessary (High) | — |
| P-11 | `MembershipRecord` carries the TPB row but no step-5 row | location | `assessment.store.ts:217, 831, 983` (judge A, round 2) | `4e77cfb5` | `ppuAssessment` is not needed (Low) | — |
