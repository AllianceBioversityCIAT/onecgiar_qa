# Proposal — Lead "Accepted but not implemented" highlight → PPU (QA-02 a)

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/lead-not-implemented-highlight` |
| Slug | `lead-not-implemented-highlight` — derived from free-text argument (QA-02 a) |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → nestjs, nestjs-data, nestjs-feature, nestjs-testing · Angular 22 + Tailwind 4 (`client/package.json`) → angular-developer, tailwind-design-system |
| Approval Mode | gated |
| Requirement source | MG's mail of 2026-12-14 (relayed by Santi in Slack, group "qa-task-list", 2026-12-14 15:05); qa-task-list row QA-02 (a)/(b) |
| Business decisions | Santi, 2026-12-16 (this session): routing straight to PPU; accepted core comments only; PPU uses the existing Done |
| Branch | `feat/lead-not-implemented-highlight` (from `origin/staging`) |
| Depends on | none (builds on `escalation/round-2`, `escalation/round-2-tpb`, `escalation/round-2-ppu`, `changes/lead-review-mg-feedback`, all archived) |
| Parallel-safe | no — touches the round-2 end, PPU scope and the decision enum shared with every round-2 spec |
| Front owner | Yeck (button, alert icon) — needs `front-contract.md` |

## Intent

Let the Lead assessor flag, in round 2, a core-field comment the program **accepted but did not implement** (e.g. result 10214), and send that case **straight to the PPU**, which closes it with the existing *Done*. Both comment exports must tell the two highlight types apart.

## Problem / Current Behavior

| Today | Source |
|---|---|
| On an accepted comment (`accepted`, `accepted_with_comment`) of a core field the Lead's only choice is `escalate` (→ TPB) | `server/src/assessment/round-two-rules.ts:174-177` (`isDecidable`, `OPTIONAL_DECISION_STATES`) |
| Decision kinds are `agree_program`, `escalate`, `tpb_agree_program`, `tpb_agree_assessor`, `ppu_done` | `server/src/database/drizzle/schema/comment-decisions.ts:22-28` |
| The Lead's end moves `escalate` → `escalated`, everything else → `lead_sided_program` | `server/src/assessment/assessment.service.ts:1528` (`applyLeadDecisions`) |
| A PPU case is only a `tpb_sided_assessor` comment | `server/src/assessment/round-two-rules.ts:277-285` (`isPpuDecidable`); `assessment.service.ts:1643` (`ppuCases`) |
| The PPU can only work a result whose TPB step-4 row ended `escalated` | `server/src/assessment/assessment.service.ts:1628` (`escalatedTpb`) |
| A PPU reviewer row covers a membership only when `tpbEscalated` | `server/src/assessment/scope.ts:243` (`rowCovers`) |
| The admin export shows the Lead decision as "Escalated to TPB" / "Agreed with the program"; the SP export (new today) shows the same labels | `server/src/assessment/comments-export/comments-export.rows.ts:109` (`DECISION_LABELS`) |
| So "accepted but not implemented" can only be escalated to the TPB, who has nothing to judge (the program agreed) | MG mail 2026-12-14 |

## Proposed Outcome

1. The Lead, on an accepted core comment, has a second choice besides *Escalate to TPB*: **Not implemented → PPU** (required text, like Escalate).
2. On the Lead's end, that comment moves to a new state (working name `not_implemented`), and the result goes to the PPU:
   - **no TPB escalation in the result** → the result skips the TPB and waits for the PPU;
   - **with TPB escalations** → the TPB decides its own; the PPU then gets both kinds of case.
3. The PPU marks a `not_implemented` case **Done** (`ppu_done`) exactly as a `tpb_sided_assessor` case; the result ends Quality Assessed when no case is open and every core field is green.
4. Both exports label the Lead decision "Not implemented → PPU" vs "Escalated to TPB", plus a **Highlight** column (`Escalated to TPB` / `Not implemented (PPU)` / empty) in the admin export.

## Scope

- Back: enum values (decision + comment state) with migration `0030` (next free after `0029_reopen_step_one`), decision rules, Lead end, TPB skip, PPU cases/scope/end, worklist status and lists for TPB/PPU, assessment view (offered choices), both exports, OpenAPI, `front-contract.md`.
- Tests: rules units, end-to-end Lead → PPU and Lead → TPB → PPU paths, export rows, migration spec, boot-order gate (KZ-changes--sp-changed-in-reporting-1).

## Non-Goals

- The front (Yeck): button, alert icon, PPU card copy.
- Changing *Escalate to TPB*, the TPB decisions, or round 1.
- Non-core fields, or comments the program disagreed with (they keep Agree / Escalate).
- Notifications/emails for the new case.
- QA-30 / QA-31 (third-party views).

## Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Lead assessor | New choice on accepted core comments |
| TPB | Does not see results whose only cases are "not implemented" |
| PPU | Receives the new cases, closes them with Done |
| QA Admin, Overview, counts | New result route (step 3 → step 5); status labels and Lead round-2 counts (`changes/lead-round-two-counts`) must place it |
| SP view | Program-side state of the new comment state (reads as Accepted) |
| Specs touched | `escalation/round-2`, `escalation/round-2-tpb`, `escalation/round-2-ppu`, `changes/lead-review-mg-feedback`, `changes/comments-export`, `changes/sp-view-filters-export` |

## Visual Reference

- Source: None (backend change; the front reuses the existing Escalate control and the QA-02 (c) alert icon).
- Notes: Yeck designs the second button from `front-contract.md`.

## Requirement Delta Preview

### ADDED
- Lead decision `not_implemented` (working name), allowed only on `accepted` / `accepted_with_comment` comments of core, actionable fields; requires text.
- Comment state `not_implemented`; transitions `accepted|accepted_with_comment → not_implemented` (lead) and `not_implemented → done` (ppu).
- Result route Lead → PPU when the result has "not implemented" cases and no TPB escalation.
- Export: Highlight column (admin); new decision label in both exports.

### MODIFIED
- `isDecidable`: accepted core comments offer `escalate` **and** `not_implemented`.
- Lead end outcome: a new outcome for "PPU only" alongside `quality_assessed` / `escalated`.
- PPU cases: `tpb_sided_assessor` **or** `not_implemented`; PPU access no longer requires a TPB `escalated` row when the result came straight from the Lead.
- PPU scope (`rowCovers`): covers results that reached step 5 either way.

### REMOVED
- None.

## Approach Options

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. New decision + new comment state, direct Lead → PPU route** (recommended) | Add enum values; Lead end routes to PPU when only "not implemented" cases exist; PPU reads both case kinds | Matches MG and Santi's decisions; cases stay distinct for exports and counts | Touches end rules, scope and status (new values in existing columns → list every reader, KZ-escalation--round-2-1) |
| B. Reuse `escalate` with a "kind" column | Add `highlight_kind` to `comment_decisions`; TPB auto-skips those | No enum change on comment state | Every TPB reader must filter the kind; easy to leak a PPU case into the TPB list |
| C. Route through the TPB, auto-decided | Lead marks it; at the TPB end it auto-becomes `tpb_sided_assessor` | Smallest PPU change | Contradicts the decision (straight to PPU); the TPB step must open for nothing |

## Recommended Approach

**Option A.** It keeps each case kind a first-class state, so the exports, counts and PPU list read it directly, and it follows Santi's routing decision. The cost is the reader inventory of the two enums, which `/akili-specify` must list in full (KZ-escalation--round-2-1).

## Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R1 | New values in `comment_decisions.decision` and `assessment_comments.state`: every reader (program-side state, SP view, worklist status SQL, counts, exports, transitions table) must be listed (KZ-escalation--round-2-1) | specify |
| R2 | Result status between Lead end and PPU when the TPB is skipped (today `escalated` means "pending TPB"); the Overview and counts must not count it as TPB work | specify |
| R3 | Timing: the Lead works in step 3 from 2026-12-17; this cannot reach PROD before then. Cases the Lead escalates to the TPB tomorrow stay on today's path | Santi |
| R4 | Migration on qatest only via the dev pipeline (no local DB) | — |
| Q1 | Is the field grey while a "not implemented" case is open (so the result cannot end QA until Done)? Recommended: yes, same as a PPU case today | Santi |
| Q2 | Program-side label of the new state in the SP view: keep "Accepted" (recommended) or a new "Not implemented" label? | Santi |
| Q3 | Can the Lead also mark the Lead's own round-2 comments, or only round-1 accepted ones? Recommended: round-1 accepted only | Santi |

## Success Criteria

- A Lead can mark an accepted core comment "Not implemented → PPU" with text; not on disagreed/open comments or non-core fields.
- A result with only such cases skips the TPB and appears to the PPU; with TPB escalations too, the TPB sees only its own and the PPU gets both afterwards.
- PPU *Done* closes the case; the result ends Quality Assessed when nothing is open and every core field is green.
- Both exports distinguish the two highlights; no reviewer name in the SP export.
- Server gate (lint, `tsc` incl. specs, unit, e2e, build, boot-order load) green; walked on qatest with result 10214 or a copy.

## Next Step

```text
/akili-specify changes/lead-not-implemented-highlight
```
