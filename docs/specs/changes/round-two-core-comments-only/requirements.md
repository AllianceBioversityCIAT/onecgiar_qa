# Round-2 catch-up: only results with round-1 core comments — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-core-comments-only` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Proposal | `proposal.md`, Option A approved by Santi 2026-12-18; Santi reads Mariagiulia's QA - GROUP message of 09:44 ("quiero que se pasen a ronda 2 los resultados que recibieron comentarios en core fields en ronda 1 (pero tendría que ver cuáles están unsubmitted)") as the OK for Option A. Q-1 (non-resubmitted core results) stays open for a follow-up |
| Gates | Phase 1, 2 (Judgment Day APPROVED, `judgment.md`) and 3 approved by Santi, 2026-12-18 |
| Amends | `changes/round-two-move-existing-only` RTM-R-2, RTM-R-6 (Lead window only) |
| Deadline | 19 Dec 2026, 14:59 CET (step 3 of the December testing batch closes; no extension) |

## 1. Executive summary

In the Lead window, the "Bring into round 2" catch-up counts and moves **only results that received at least one live round-1 comment on a core field**. The Admin also sees **which** results are back and which still wait for the program, by result code. The step-1 → 2 and step-2 → 3 early moves are unchanged.

## 2. Glossary

| Term | Meaning |
|---|---|
| Core field | An Assessed field flagged core in the field-config version the round-1 assessment was made under (pinned version), for the result's type |
| Live comment | A round-1 comment that is neither withdrawn nor deleted, in any other state |
| Catch-up | The early (cell) move while the Lead assessors step is in force (`changes/round-two-move-existing-only`) |
| Candidate | A result the catch-up counts: returned in round 1 (or carried, see RCC-R-1), with no round-2 row |
| Back / waiting | Candidate the feed shows resubmitted (or carried) / candidate the load would not take yet |

## 3. System context and scope

- **Candidates today:** the catch-up's candidates are round-1 rows that ended `returned` or are carried unfinished, with no round-2 row (`server/src/ingestion/loads.store.ts:727-761` `buildEarlyCandidateCodes`; `server/src/ingestion/early-readiness.ts:233-248` `earlyCandidateRoundOne`).
- **Returned means any comment:** a round-1 result ends `returned` on ANY non-withdrawn comment, core or not (`server/src/assessment/assessment-rules.ts:44-48`).
- **Pinned config:** an assessment pins its field-config version as (cycle, number) (`server/src/database/drizzle/schema/result-assessments.ts:56-59`, joined that way at `server/src/assessment/assessment.store.ts:927-933`, round-1 join). Core is `field_config_version_items.is_core` (`server/src/database/drizzle/schema/field-config-version-items.ts:29`).
- **Counts only:** the readiness answers counts per cell, not codes (`client/src/app/core/api/loads.models.ts:148-172`).
- **PROD, timeline 2, 2026-12-18:** of 27 returned results, 18 have a core-field comment and 9 do not (comments export plus Fields config; see `proposal.md` §2).

In scope: the candidate rule in the Lead window, the readiness codes, the drawer list. Out of scope: other early moves, the normal load, the round-1 end rule, non-resubmitted results (proposal Option B).

## 4. Stakeholders

| Who | Need |
|---|---|
| Mariagiulia (QA owner) | The Lead sees in round 2 only results with core comments; she sees which ones the program has not resubmitted |
| Admin running the catch-up | Counts and moves match that rule |
| Lead assessors | Receive only results with core comments |

## 5. Functional requirements

### RCC-R-1: In the Lead window, a returned candidate needs a live round-1 core comment

While the Lead assessors step is in force (the catch-up window), a **returned** round-1 result SHALL be a candidate only when it has at least one live round-1 comment on a core field of its pinned field-config version and result type. A **carried** result (not finished at the step-1 close) stays a candidate as today (unconfirmed default of proposal Q-2; timeline 2 has none).

#### Scenario: Core comment makes a candidate

- GIVEN a result returned in round 1 with a live comment on "Evidence" (core for its type in the pinned version)
- WHEN the readiness is read, or a catch-up runs, in the Lead window
- THEN the result is a candidate: counted back when resubmitted, waiting otherwise, and moved when back and its cell is chosen

#### Scenario: Only non-core comments

- GIVEN a result returned in round 1 whose live comments are all on non-core fields (e.g. "Gender equality … tag")
- WHEN the readiness is read, or a catch-up runs, in the Lead window
- THEN it is not counted in back, waiting or ready, and the run does not take it
- BUT it must NOT appear in the "N not resubmitted" figure or the hero counts

#### Scenario: Core comment withdrawn or deleted

- GIVEN a result whose only core-field comment was withdrawn (or deleted), with live comments only on non-core fields
- THEN it is not a candidate

#### Scenario: Pinned version decides

- GIVEN a field that was core when the round-1 assessment was made and is no longer core today (or the reverse)
- THEN the pinned version decides, never today's configuration

- AND IT MUST use one definition for the readiness and for the run, so the counts and the move never disagree
- AND IT MUST leave the step-1 → 2 and step-2 → 3 early moves (outside the Lead window) and the normal load unchanged

### RCC-R-2: The readiness names the candidates of each cell

The early readiness SHALL return, per cell, the result codes counted as back and the codes counted as waiting, alongside today's counts, in every window.

#### Scenario: Codes match counts

- GIVEN a cell with 2 back and 1 waiting
- THEN it lists 2 back codes and 1 waiting code, sorted ascending
- AND IT MUST keep every existing field and count unchanged (additive contract)

### RCC-R-3: The catch-up drawer shows which results are still waiting

In the catch-up drawer, the Admin SHALL see the waiting result codes ("Not back yet") grouped by science program.

#### Scenario: Waiting codes shown

- GIVEN SP09 with waiting codes 28859 and 28886
- WHEN the Admin opens the catch-up drawer
- THEN a "Not back yet" block lists "SP09: 28859, 28886"
- BUT it must NOT be shown in the step-2 → 3 or step-1 → 2 drawers
- AND with no waiting code the block is not shown

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| RCC-NFR-1 | No migration, no new route; the readiness contract change is additive (optional fields). |
| RCC-NFR-2 | The core check is one SQL condition in the candidate statement (no per-result round trips). |
| RCC-NFR-3 | All user-facing text in English. |

## 7. Defect classes and gates

| Defect class | Gate |
|---|---|
| Wrong candidate rule (core, withdrawn, deleted, pinned version, window) | Store statement spec + readiness/runner unit specs (`npx vitest run src/ingestion`) |
| Statement wrong on real MySQL (join on version number, enum, null handling) | **No automated gate runs the SQL** (no local DB, org rule; the store spec compares `toSQL()` text; the e2e use the in-memory store). Substitute, HITL by Santi: (1) on qatest, a readiness read on a timeline **in its Lead step** with mixed core/non-core comments, codes compared one by one with its comments export; (2) on PROD, before any move, the readiness codes compared with the 18/9 list, after checking that the pinned version is today's (design P-15) and that no non-core result was already moved (P-16) |
| Readiness and run disagree | Runner spec using the same fixture as the readiness spec |
| Other moves changed | Existing step-two / step-three early specs and e2e green |
| Contract/type break | `npm run build` (server), `npx ng build` (client) |
| Drawer shows codes in wrong kind | Drawer spec (catch-up vs step-three) |

## 8. Requirement ID index

| ID | Title |
|---|---|
| RCC-R-1 | In the Lead window, a returned candidate needs a live round-1 core comment |
| RCC-R-2 | The readiness names the candidates of each cell |
| RCC-R-3 | The catch-up drawer shows which results are still waiting |
| RCC-NFR-1..3 | Additive contract, one statement, English |
