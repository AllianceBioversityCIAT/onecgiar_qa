# Judgment Day — design of `changes/lead-not-implemented-highlight`

| Field | Value |
|---|---|
| Target | `requirements.md` (approved) + `design.md` (draft), checked against `origin/staging` `4e77cfb5` |
| Mode | judgment_day, two blind read-only judges (A, B), model ≠ author |
| Round | 1 |
| Status | closed — APPROVED after 2 fix rounds |

## Confirmed by both judges (severe)

| ID | Finding | Judges | Evidence | Fix |
|---|---|---|---|---|
| C-1 | In the mixed route the TPB can turn a field green while a not-implemented (NI) case sits on it. If no core field stays grey, the TPB end returns `quality_assessed` and releases the result with the NI case never Done. That breaks LNI-R-2 and LNI-R-4. The §7.2 "escalated flag" is read only for grey fields | A-1, B-1 | `round-two-rules.ts:250-254` (`tpbFieldGreen`); TPB decide `assessment.service.ts` ~2046-2067; `assessment-rules.ts:57-66` (`endOnFinish`); `ppuEffectiveOf` ~1684 | A field with a live NI case is never green at step 4 (`tpbFieldGreen`, the TPB decide write, `tpbEffectiveOf`), so the TPB end reads it grey and highlighted, giving `escalated` |
| C-2 | P-7 refuted: 7.1 misses readers | A-2, A-4, A-6, B-2 | Reporting-change gate `assessment.service.ts:3384` (`tpbAssessment !== null`); `checkReportingChanges` :3670 (`tpb_sided_assessor` only, B); facts and row builders `worklist.service.ts:760-775`, `worklist.store.ts:195-197, 852-853, 1044-1045`; in-memory twin `test/support/in-memory-assessment.ts:417-422`; literal enums `models/assessment.model.ts:197, 295-301, 353`; `DecisionChoice` `round-two-rules.ts:126` | Add each row to 7.1 and the tasks: gate reporting changes on "step-5 row exists"; NI in `checkReportingChanges`; `ppuStraight` in every facts builder, the SQL twin and the in-memory twin; extend the literal enums |
| C-3 | P-8 refuted: `addEscalator` only feeds `escalatedOn`, which hides `agree_program` choices. The LRM and Check-all guards live in `escalatedFieldKeys`. Routing needs a separate "live `escalate`" predicate | A-3, B-3 | `assessment-view.ts:762-772, 606-608`; `assessment.service.ts:402-410`, callers 728, 802, 1233, 2631, 2688, 3130 | `escalatedFieldKeys` covers `escalate` + NI (6 callers named); new `hasLiveEscalate` decides the route; redo the 7.1 row |

## Confirmed by both (warning → info, folded into the round-1 fix)

| ID | Finding | Judges |
|---|---|---|
| W-1 | `ppuStraight` derivation unstated: = `tpbAssessment === null` AND current assessment at the PPU step position; SQL twin in `reviewerRowCondition` (`worklist.store.ts:472-473`); a spec asserting TS and SQL agree | A-4, B-4 |
| W-2 | PPU paths with a null TPB row: `escalatedTpb` 404, `ppuDecideAt:1713`, `ppuEffectiveOf(tpb)` and `assessedOf(…, tpb)` take the TPB row as `pinnedBy` → accept null, with the Lead row as `pinnedBy` | A, B-6 |
| W-3 | Step-5 row at the Lead end: role `PPU`, `created_by` = the Lead actor, `field_config_version` = Lead's `context.version`, through `ensureAssessment` (idempotent), plus an audit row | A, B-7 |
| W-4 | Timeline without a PPU step: `isDecidable` has no timeline input (plumb a flag through the view at ~620/~800 and the decide path ~2610); re-check at the Lead end and refuse with a named error | A-5, B-5 |
| W-5 | Down script cannot "refuse"; no `COUNT(*)` pattern exists in 0027. Write a preflight comment with counts over all 4 columns, and note that rollback is lossy once used. Keep `from_state` nullable and `to_state` NOT NULL. The 0030 journal `when` must exceed every open branch's (0029 header). The snapshot and journal go in the tasks | A-7, B-8 |
| W-6 | "22 readers" appears in no document; the budget (6 tasks / 350 LOC) under-runs after C-1..C-3 | A-10, B-10 |

## Info (one judge)

| ID | Note | Judge |
|---|---|---|
| I-1 | Lead counts show NI-only results as Escalated: say so in `front-contract.md` | B-9 |
| I-2 | "To decide" count is vacuous for NI (accepted comments are never required): 7.1 row "unchanged" | A-8 |
| I-3 | `findEscalationThread` (`assessment.store.ts:1213-1290`) lists NI comments to the TPB as context (not decidable): state it in the front contract | A-9 |

## Premises

| # | A | B | Result |
|---|---|---|---|
| P-1..P-6 | confirmed | confirmed | confirmed (P-4 line is 82-85) |
| P-7 | refuted | refuted | **refuted** → C-2 |
| P-8 | partly refuted | refuted | **refuted** → C-3 |
| P-9 | confirmed (no second row; caveats W-2, W-3) | confirmed | confirmed |

No contradictions between judges.

## Round 1 re-judgment (scoped to the fix delta)

| Judge | Ledger verdict | New |
|---|---|---|
| A | C-2, C-3, W-1..W-6 resolved; C-1 **not resolved** | N-1 SEVERE (TPB end flag from `withAssessor` only → grey NI field refused, result stuck); N-2 `MembershipRecord` has no step-5 row; N-3 wrong `isDecidable` call sites |
| B | same; C-1 **partial** | N-1 SEVERE (same); N-2 `tpbFieldGreen` returns `null` with no items; N-3 call sites; N-4 `ppuStraight` wording |

N-1 confirmed by both → round-2 fix: §7.1 TPB-end row changed (`withAssessor` or live NI), `tpbFieldGreen` returns `false` with live NI, new `MembershipRecord.ppuAssessment` (P-11), call sites `assessment-view.ts:629, 800`, `assessment.service.ts:2609`, `ppuStraight` stated in row-existence form.

## Round 2 re-judgment (final, scoped)

| Judge | Verdict |
|---|---|
| A | All resolved; no new severe or warning. Suggestion: one test for "agreed field green + separate NI field grey" in the mixed route (→ tasks) |
| B | All resolved; no severe. Warning: `toRow` reads a worklist record, not a `MembershipRecord` → applied after approval as a wording fix in §7.2 (`ppuStraight` boolean from the SQL twin); suggestion: cross-reference `tpbEffectiveOf` from the TPB-end row (already covered by the "TPB decide write and `tpbEffectiveOf`" row) |

Counts: 4 severe confirmed over the lineage (C-1, C-2, C-3, N-1), all fixed; 0 open; 0 contradictions.

JUDGMENT: APPROVED ✅
