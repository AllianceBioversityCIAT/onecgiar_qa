# Count the Lead's round-2 work by result state — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| `docs/specs/changes/lead-round-two-counts` | `requirements.md` (approved by Santi, 2026-12-15) | Approved (Santi, 2026-12-15; Judgment Day ESCALATED → N-2 fixed, not re-judged, by Santi's choice) | 2026-12-15 |

| Field | Value |
|---|---|
| Verified at | `origin/staging` `fbd41d10` (branch `719d785e`) |
| Backend route | `nestjs-data` (count statement) · `nestjs-feature` (counters model / OpenAPI) · `nestjs-testing` (suites) — per `software-architect` → `references/backend-routing.md` |
| Architecturally significant | No: three conditional sums on an existing grouped read (group-by unchanged), one additive response block. No migration, no new statement, no new route |

## 2. Executive Summary

The counters read (`buildCountQuery`) already groups the caller's memberships by QA status and current-step assessment status. It gains **three conditional sums** per existing group — how many of the group's memberships fall in each **Lead bucket** (`validated` / `escalated` / `not_yet`; others in none), the bucket computed in SQL from the membership's own Lead-step row. The group-by is unchanged (DD-5). The service adds the sums across groups into `counters.roundTwoLead`. Same statement, same scope, same four statements per page.

## 3. Architecture Overview

| Step | Where | Change |
|---|---|---|
| 1. Bucket | `worklist.store.ts` `buildCountQuery` | Three new selected aggregates: `SUM` of 1 when the membership's bucket (DD-1) is `validated`, `escalated`, `not_yet` respectively, else 0. **No new group-by column** (DD-5, P-9) |
| 2. Carry | `WorklistStatusCount` + `countByStatus` mapping | Optional numeric fields `leadValidated?`, `leadEscalated?`, `leadNotYet?` per group (absent = 0) |
| 3. Sum | `worklist.service.ts` `list` | `roundTwoLead: { validated, escalated, notYetAssessed }` from the groups, for every caller kind (Admin, reviewer, TPB-only, PPU-only) |
| 4. Zeros | `worklist.service.ts` no-active-role early return (literal at `:350-358`, the only literal `counters` in `server/src`) | `{ 0, 0, 0 }` |
| 5. Types | `WorklistCounters` (service), `WorklistCountersModel` (OpenAPI) | New required block |
| 6. Fake | `test/support/in-memory-assessment.ts` `countByStatus` / `listed` | Same bucket rule in TS, from the membership's Lead-step assessment; its group key `${status}\|${assessmentStatus}` is **unchanged** and each group carries the three bucket counts (P-11) |

## 4. Extended Directory Structure

| Path | New / changed |
|---|---|
| `server/src/assessment/worklist.store.ts`, `worklist.service.ts`, `models/worklist.model.ts` | Changed |
| `server/test/support/in-memory-assessment.ts` | Changed |
| `server/src/assessment/worklist.store-round-two-lead.spec.ts` (or inside `worklist.store.spec.ts`) | New SQL-reading spec |
| `docs/specs/changes/lead-round-two-counts/front-contract.md` | New |

## 5. Data Model

No change (RTL-NFR-3). Read only: `timeline_results.entry_round`, `timeline_results.ended_at`, `result_assessments.status` at the timeline's `lead_assessors` step position (unique per membership and step, P-3).

## 6. API Design

`GET /api/v1/timelines/:timelineId/worklist` → `data.counters.roundTwoLead`

| Field | Type | Meaning |
|---|---|---|
| `validated` | number | Round-2 memberships whose Lead row ended `quality_assessed` |
| `escalated` | number | Round-2 memberships whose Lead row ended `escalated` (whatever TPB/PPU did after) |
| `notYetAssessed` | number | Round-2 memberships not ended and not Auto-validated, with no finished Lead row |

Note in the description: the three may add up to less than the round-2 memberships — one ended (`released_qaed`) or Auto-validated without a Lead finish counts in none (RTL-R-2). Same scope as `total`; filters and page ignored. A TPB-only or PPU-only scope holds only Lead-escalated round-2 memberships (P-12), so for those callers `validated` and `notYetAssessed` are always 0.

## 7. Backend Module Design

- **Store:** the bucket is a CASE (DD-1) over `t.entryRound`, `t.status`, `t.endedAt` and the **Lead row status**, read by a correlated scalar sub-select of `result_assessments` (own alias, distinct from `lead_step` / `lead_esc` / `lead_esc_step`) where the row's membership is `t.id` and its step position is `leadStepSql()` (P-2, P-10). One row at most (P-3). A timeline without a Lead step yields NULL → no Lead row. The bucket is used only inside three `SUM(CASE … THEN 1 ELSE 0 END)` aggregates; the group-by stays `status_key, result_assessments.status` (DD-5), and nothing else in the statement changes. `countByStatus` maps each sum through `Number(...)` (MySQL returns `SUM` as a DECIMAL string), like `count: Number(row.count)` at `worklist.store.ts:842`.
- **Service:** adds each group's three sums across all groups; a group with a field absent reads as 0 (stubs in `worklist.service.spec.ts:1472-1475` omit them). It does **not** depend on `tpbOnly` / `ppuOnly` (Q2). Groups are not split, so every existing sum (`total`, `byStatus`, `pending`, `finished`, `autoValidated`) is untouched (P-11).
- **Fake:** `listed()` already walks the scope with the world's assessments; it adds the Lead-step assessment status per membership (the timing's `lead_assessors` step), keeps its group key, and accumulates the three bucket counts per group.

## 8. Frontend / UX Component Architecture

None here. Yeck draws the counts and pie from `counters.roundTwoLead`; `front-contract.md` gives him the contract.

## 9. Shared Contracts or Package Extensions

`WorklistCountersModel` gains `roundTwoLead` (a nested object model with three required numbers). Additive for the front.

## 10. Design Decisions

| ID | Issue | Decision | Alternatives rejected | Requirements |
|---|---|---|---|---|
| DD-1 | How to tell the bucket | Round 1 → none. `entry_round = 2`: Lead row `quality_assessed` → `validated`; `escalated` → `escalated`; otherwise (no row, `pending`, or `returned` — impossible in round 2, `round-two-rules.ts`) → `not_yet` only when `ended_at IS NULL` **and** the membership status is `pending` (written as `status = 'pending'`, never as a `<> 'auto_validated'` comparison: P-13; equivalent in scope, P-12), else none. Order: the Lead row wins over `ended_at` and status, so a finished Lead row keeps its bucket after the membership ends `released_qaed` (J-2, J-3, J-7) | Read the current-step assessment (`a.status`): after TPB/PPU act it is their row, so an escalated result would drift (P-4); read the QA status: same drift | RTL-R-1, RTL-R-2 |
| DD-2 | Where to compute | Three aggregates on the existing counters statement | A fifth statement (breaks the four-statement rule, RTL-NFR-1, P-5); compute in TS per row (per-row reads) | RTL-NFR-1, RTL-R-3 |
| DD-3 | Who gets it | Every caller, over the scope of `total`, independent of the TPB-only / PPU-only counter variants | Only Admin and Lead (Q2 decided otherwise) | RTL-R-3 |
| DD-4 | Literal `counters` without a read | The no-active-role early return (the only literal) carries zeros | Omit the block (front would need to guard) | RTL-R-3 "Every response" |
| DD-5 | Bucket as aggregates, not a group column (round-2 fix after Judgment Day) | Conditional `SUM`s per existing group; the group-by text stays exactly `group by status_key, result_assessments.status`, so the spec anchor at `worklist.store.spec.ts:323` holds unedited | A group column in any position: `group by lead_bucket, status_key, …` and `… status, lead_bucket` both break the anchor (literal start and `$` end) → a behaviour-assertion edit (RTL-NFR-2) | RTL-NFR-2 |

Reversion challenge (Step 2.3): not triggered — nothing is removed or inverted.

**Budget (tripwire):** 2 tasks · ~60 production LOC + ~200 test LOC (one suite per defect-class gate: store SQL spec, service sums incl. TPB/PPU-only and early return, e2e on the fake with a TPB/PPU follow-through, OpenAPI; plus key-only additions to the 6 exact-`counters` edit sites, P-6) · 2–3 review rounds. Exceeding 3 tasks, ~400 LOC or 5 rounds stops and escalates.

## 11. Premise Ledger

Count: 13 verified (P-9..P-13 added and P-2, P-6, P-8 re-pinned after Judgment Day) · 0 `UNVERIFIED`.
Blast-radius triggers: `consumer` fires (response shape `counters`, exported `WorklistStatusCount` / `WorklistCounters`) · `live-path` and `shared-state`: none apply — no user action branches differently and no shared state or lifecycle changes; the read is side-effect free.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Counters come from one grouped statement over the caller scope (QA status × current-step assessment status), filters ignored | location | `server/src/assessment/worklist.store.ts:764-783` (`buildCountQuery`); `server/src/assessment/worklist.service.ts:425-426` ("F-010: the counters ignore the filters") | `fbd41d10` | DD-2 picks another statement (High) | — |
| P-2 | A SQL helper returns the timeline's `lead_assessors` step position (NULL when none) | existence | `server/src/assessment/worklist.store.ts:318-321` (`leadStepSql`, correlated to the outer `t.timelineId`; `buildCountQuery` selects `.from(t)`, `:764-783`) | `fbd41d10` | Write the subquery inline (Low) | — |
| P-3 | At most one assessment per membership and step | data-env | `server/src/database/drizzle/schema/result-assessments.ts:77` (`unique('uq_result_assessments_membership_step')`) | `fbd41d10` | The Lead-row subquery could return several rows; needs an aggregate (High) | — |
| P-4 | The Lead's round-2 finish writes `quality_assessed` or `escalated` on its own step row, and the round-2 current assessment later moves to TPB/PPU rows | data-env | `server/src/database/drizzle/schema/result-assessments.ts:20-26`; `server/src/assessment/round-two-rules.ts` (FR-11/12/13); `worklist.store.ts:294-315` (`leadEscalatedSql` reads the Lead row by audience, not the current step) | `fbd41d10` | DD-1 reads the wrong row (High) | — |
| P-5 | The worklist page runs four statements whatever the size | other | `server/src/assessment/worklist.service.ts:322-326` | `fbd41d10` | DD-2 could add one (Low) | — |
| P-6 | Tests that pin the exact `counters` object or its consumers | consumer | `git grep -n "counters).toEqual\|counters: {" -- server/test server/src` → 9 hits; the **6 edit sites** are `server/src/assessment/worklist.service.spec.ts:296`, the shared const at `:536-541` (compared at `:546,552,558`), `:1437`; `server/test/assessment-round-two-scope.e2e-spec.ts:498`; `server/test/assessment-worklist.e2e-spec.ts:187`; the typed `WorklistPage` fixture `server/src/assessment/comments-export/comments-export.service.spec.ts:49`. `:913` is relational (no edit). `git grep -ln "WorklistStatusCount\|countByStatus\|buildCountQuery" -- server` → `worklist.store.ts`, `worklist.service.ts`, `worklist.store.spec.ts`, `worklist.service.spec.ts`, `scope-ppu.spec.ts`, `scope-tpb.spec.ts`, `test/support/in-memory-assessment.ts`, `src/assessment/AGENTS.md` | `fbd41d10` | They gain `roundTwoLead` (key-only) or break (Low) | — |
| P-7 | The system never ends a round-2 Lead row (only the step-1 close ends rows by system) | data-env | `server/src/assessment/step-close.service.ts` (`CLOSE_STEP_POSITION` import); `server/src/database/drizzle/schema/result-assessments.ts:28-36` (`ended_by_system` comment: step-1 close) | `fbd41d10` | A system-ended Lead row would need its own bucket rule (Low) | — |
| P-8 | The no-active-role answer builds `counters` literally, without the count read; it is the only literal `counters` in `server/src` | location | `server/src/assessment/worklist.service.ts:350-358` (inside the guard `:345-359`) | `fbd41d10` | DD-4 has nothing to cover (Low) | — |
| P-9 | An existing spec anchors the count statement's group-by tail | consumer | `server/src/assessment/worklist.store.spec.ts:323` — ``/group by status_key, `result_assessments`.`status`$/`` | `fbd41d10` | DD-5: the group-by must not change at all (no column in any position keeps the literal `group by status_key,` start and the `$` end), else a behaviour assertion is edited (High) | — |
| P-10 | Round-2 end reasons in scope: only `released_qaed` (ends either round on the release ack); `returned` (and so `removed` / `removed_not_submitted`) is a round-1 take-back; `timeline_closed` rows are not listed | data-env | `server/src/database/drizzle/schema/timeline-results.ts:62-71`; `server/src/assessment/qa-status.ts:153-158`; `server/src/assessment/worklist.store.ts:379-384` (`endedListed`); `server/src/ingestion/loads.store.ts:403-409` | `fbd41d10` | RTL-R-2's ended case would differ (Low) | — |
| P-11 | The service sums read only `status` / `assessmentStatus` of each group, and the fake groups by `${status}\|${assessmentStatus}` | location | `server/src/assessment/worklist.service.ts:443-446,461-487`; `server/test/support/in-memory-assessment.ts:638-656` | `fbd41d10` | A per-group aggregate could change an existing sum (High; DD-5 keeps groups unsplit) | — |
| P-12 | A reviewer scope admits `auto_validated` memberships; a TPB row admits only Lead-escalated memberships and a PPU row only TPB-escalated ones | location | `server/src/assessment/worklist.store.ts:359` (`inArray(m.status, ['pending','auto_validated'])`), `:362-363` (`leadEscalatedSql` / `tpbEscalatedSql` in `reviewerRowCondition`) | `fbd41d10` | DD-1's Auto-validated rule or the TPB/PPU note would be moot (Low) | — |
| P-13 | An existing spec asserts the count SQL with Auto-validated shown contains no `<> 'auto_validated'`; membership statuses are only `pending`, `auto_validated`, `not_in_qa` | consumer | `server/src/assessment/worklist.store.spec.ts:175-179`; `server/src/database/drizzle/schema/timeline-results.ts:37-41` | `fbd41d10` | DD-1 must word the rule as `status = 'pending'`, else a behaviour assertion breaks (High) | — |
