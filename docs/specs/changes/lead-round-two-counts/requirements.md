# Count the Lead's round-2 work by result state — Requirements

## 1. Document Control

| Spec path | Status | Ticket | Depth | Last updated |
|---|---|---|---|---|
| `docs/specs/changes/lead-round-two-counts` | Approved (Santi, 2026-12-15) | QA-03 | Standard, small (one additive counter block, no migration, no new route) | 2026-12-15 |

| Field | Value |
|---|---|
| Type / Deliverable | Change / software |
| AI Agent | no |
| Approval Mode | gated |
| Source | `proposal.md` (this folder), approved by Santi 2026-12-15, option A; Q1/Q2 decided by `onecgiar-qa-a1` (Santi-delegated) 2026-12-15 |
| Verified at | `origin/staging` `fbd41d10` (branch `feat/lead-round-two-counts`, `719d785e`) |
| Requirement IDs | `RTL-R-<n>`, `RTL-NFR-<n>` |
| Extends | the worklist counters (F-010, P2-3916, P2-3917) · `escalation/round-2` (Lead finish outcomes) |
| Front | Yeck (counts + pie); this spec delivers `front-contract.md` |

## 2. Executive Summary

MG wants to see how far the Lead is in round 2: results **validated**, results **escalated**, and results **not yet assessed**. The worklist counters gain a block `roundTwoLead` with those three numbers, read from what the Lead's **Finish assessment** already stores. No new button, no migration. Nothing else in the counters changes.

## 3. Glossary

| Term | Meaning |
|---|---|
| Round-2 membership | A `timeline_results` row with entry round 2 |
| Lead row | The membership's assessment at its timeline's `lead_assessors` step |
| Validated | Lead row ended `quality_assessed` |
| Escalated | Lead row ended `escalated` |
| Not yet assessed | No finished Lead row (none, or `pending`), the membership has not ended, and it is not Auto-validated |
| Caller scope | The memberships `counters.total` counts for the caller (F-010) |

## 4. System Context & Scope

Today (cited at `fbd41d10`):

- `counters` = `pending`, `finished`, `total`, `autoValidated`, `byStatus`; caller scope; filters and page ignored (`server/src/assessment/models/worklist.model.ts:193-240`, `server/src/assessment/worklist.service.ts:425-470`).
- One grouped statement computes them: QA status × the current step's assessment status (`server/src/assessment/worklist.store.ts:764-783`). The worklist page runs four statements whatever the size (`worklist.service.ts:322-326`).
- The Lead's round-2 finish stores `quality_assessed` or `escalated` on its step's row (`server/src/database/drizzle/schema/result-assessments.ts:20-26`; `server/src/assessment/round-two-rules.ts`). The system never ends a round-2 Lead row (only the step-1 close, `server/src/assessment/step-close.service.ts`, `CLOSE_STEP_POSITION`).
- `byStatus` moves on after the Lead (an escalated result becomes `pending_tpb_review`, then TPB/PPU states), so it cannot count the Lead's work (`server/src/assessment/qa-status.ts:16-31`).

### In scope
- `counters.roundTwoLead { validated, escalated, notYetAssessed }` on the worklist page; OpenAPI; `front-contract.md`.

### Out of scope
- Front (Yeck). A Lead "validate" button. Any change to `pending`, `finished`, `total`, `autoValidated`, `byStatus` or QA statuses. Round-1, TPB or PPU work counts. Migrations.

## 5. Stakeholders / Personas

| Role | Need |
|---|---|
| QA Admin, MG (Admin view) | Round-2 Lead progress for the whole timeline |
| Lead assessor | Their own round-2 progress |
| TPB, PPU | The same block over their scope (informational, Q2) |
| Yeck | A stable key and meaning for the counts and pie |

## 6. Functional Requirements

### RTL-R-1: Count the Lead's round-2 outcomes
The worklist counters SHALL carry `roundTwoLead` with `validated`, `escalated` and `notYetAssessed`, counted over the round-2 memberships of the caller scope.

#### Scenario: Three outcomes
- GIVEN round-2 memberships in the caller scope whose Lead rows are `quality_assessed`, `escalated`, `pending`, and one with no Lead row (not ended)
- WHEN the caller lists the worklist
- THEN `roundTwoLead` is `{ validated: 1, escalated: 1, notYetAssessed: 2 }`
- AND IT MUST count each membership at most once

#### Scenario: Escalated stays escalated
- GIVEN a result the Lead escalated
- WHEN the TPB (and later the PPU) finish it, so its QA status becomes `pending_ppu`, `unresolved` or `quality_assessed`
- THEN it still counts in `escalated`
- BUT it must NOT move to `validated`

#### Scenario: Round-1 memberships
- GIVEN round-1 memberships (any status)
- THEN they count in none of the three
- AND a scope with no round-2 membership answers `{ validated: 0, escalated: 0, notYetAssessed: 0 }`

### RTL-R-2: No Lead work to count counts nowhere (Q1, as amended after Judgment Day)
A round-2 membership with no finished Lead row SHALL count in no bucket when it has **ended** or is **Auto-validated**. Note: "removed / removed_not_submitted" is a round-1 state (a round-1 take-back, `end_reason = 'returned'`), so in round 2 the ended case in scope is a membership ended `released_qaed`; a membership ended `timeline_closed` is not in the scope at all.

#### Scenario: Ended before the Lead finished
- GIVEN a round-2 membership ended (`released_qaed`) with a `pending` Lead row (or none)
- THEN it counts in none of the three, and still counts in `byStatus` as today
- AND the contract states that `validated + escalated + notYetAssessed` may be less than the number of round-2 memberships for that reason

#### Scenario: Auto-validated
- GIVEN a round-2 membership with status `auto_validated` and no finished Lead row
- THEN it counts in none of the three (the Lead never assesses it)

#### Scenario: Ended after the Lead finished
- GIVEN a round-2 membership whose Lead row ended `quality_assessed` or `escalated`, later ended `released_qaed` (e.g. after the TPB/PPU close it)
- THEN it keeps counting in `validated` or `escalated` (the Lead's work was done)

### RTL-R-3: Same scope and stability as the other counters
`roundTwoLead` SHALL use the scope of `total`: filters and the page SHALL NOT change it; every caller (Admin, Lead, Assessor, TPB-only, PPU-only) gets the block over their own scope (Q2).

#### Scenario: Filters and page
- GIVEN any `status`, `programId`, `resultTypeKey`, `q`, `limit` or `cursor`
- THEN `roundTwoLead` equals the unfiltered value

#### Scenario: Other counters unchanged
- THEN `pending`, `finished`, `total`, `autoValidated` and `byStatus` are exactly what they are today for the same data
- BUT the worklist page must NOT run more statements than today (four, `worklist.service.ts:322-326`)

#### Scenario: Every response that carries counters
- GIVEN a worklist answer that carries `counters` without reading memberships (e.g. a timeline with no load)
- THEN it carries `roundTwoLead` with zeros

### RTL-R-4: Document the contract
The OpenAPI document SHALL describe `counters.roundTwoLead` (three required numbers, their meanings, and the RTL-R-2 note), and the spec SHALL hand Yeck `front-contract.md`.

## 7. Non-Functional Requirements

| ID | Attribute | Measure |
|---|---|---|
| RTL-NFR-1 | Performance | No new statement per page (stays four); no per-row query |
| RTL-NFR-2 | No regression | Existing worklist, counters, round-2 and OpenAPI suites pass with no behaviour assertion edited (key-only additions allowed) |
| RTL-NFR-3 | No migration | No file under `server/drizzle/` changes |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Wrong bucket (current-step status read instead of the Lead row; escalated moves after TPB) | e2e on the in-memory fake: Lead `quality_assessed` / `escalated` / `pending` / none, then TPB and PPU finishing the escalated one | — |
| Bucket SQL wrong (round-1 counted, ended rows counted, NULL step) | Store SQL spec reading the built count statement | Real MySQL only on qatest (no local DB): walk timeline 58 after its step-3 load |
| Other counters drift / extra statement | Existing counters e2e unchanged; statement-count assertions unchanged | — |
| Typed contract mismatch (store / fake / service / early-return paths) | `npm run build` | — |
| Front/back name mismatch | `front-contract.md` names = OpenAPI names | — |

## 8. Requirement ID Index

| ID | Title | Owning task(s) |
|---|---|---|
| RTL-R-1 | Count the three outcomes | Phase 3 |
| RTL-R-2 | Ended without Lead finish → no bucket | Phase 3 |
| RTL-R-3 | Same scope, stability, every response | Phase 3 |
| RTL-R-4 | Contract docs | Phase 3 |
| RTL-NFR-1..3 | Performance, no regression, no migration | Phase 3 |
