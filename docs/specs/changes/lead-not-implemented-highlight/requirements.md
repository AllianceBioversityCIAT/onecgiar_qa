# Lead "Accepted but not implemented" highlight → PPU (QA-02 a) — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-not-implemented-highlight` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Full (migration on two enumerated columns, a new result route, PPU scope) |
| Approval Mode | gated (inherited from `proposal.md`) |
| Proposal | `proposal.md` — approved by Santi, 2026-12-16 ("si apruebo vamos con specify") with the recommended answers to Q1–Q3 |
| Scope of this document | **Back end only.** The front (second button, labels, PPU card copy) is Yeck's and reads `front-contract.md` |
| Extends | `escalation/round-2` (FR-8, FR-11) · `escalation/round-2-tpb` · `escalation/round-2-ppu` · `changes/lead-review-mg-feedback` (LRM-R-1..3) · `changes/comments-export` (F-061) · `changes/sp-view-filters-export` (SVF-R-8, as amended 2026-12-16) |
| Requirement IDs | `LNI-R-<n>`, `LNI-NFR-<n>` |
| Verified at | `feat/lead-not-implemented-highlight` from `origin/staging` `4e77cfb5` |
| Last updated | 2026-12-16 |

## 2. Executive Summary

The Lead assessor gets a second highlight on round-1 comments the program **accepted** on **core** fields: **Not implemented → PPU** (MG's "accepted but not implemented"; e.g. result 10214). At the end of the Lead's review such a comment becomes a **PPU case** directly:

- a result whose only highlights are "not implemented" **skips the TPB** and waits for the PPU (*Pending PPU*);
- a result that also has *Escalate to TPB* items goes to the TPB first, as today; the TPB decides only its own items, and the PPU then works both kinds;
- the PPU closes a "not implemented" case with the existing **Done**; the result ends Quality Assessed when no case is open and every core field is green.

Both comment exports name the two highlights apart. The program keeps reading such a comment as **Accepted**.

## 3. Glossary

| Term | Meaning |
|---|---|
| Accepted comment | A round-1 comment in state `accepted` or `accepted_with_comment` |
| Escalate (to TPB) | The existing Lead decision `escalate` — "highlight of disagreement", goes to the TPB |
| Not implemented | The new Lead decision on an accepted core comment — "accepted but not implemented", goes to the PPU |
| Not-implemented case | A comment the Lead's end moved by a *Not implemented* decision; a PPU case from then on |
| TPB case / PPU case | As today: a comment the TPB must decide (`escalated`) / a comment the PPU must mark Done (`tpb_sided_assessor`) — now also a not-implemented case |
| Straight to PPU | A result whose Lead review ends with not-implemented cases and no TPB case |

## 4. System Context & Scope

**Today:**

| Behavior | Source |
|---|---|
| On an accepted core comment the Lead may only `escalate`; it is optional and never blocks | `server/src/assessment/round-two-rules.ts:174-177` (`isDecidable`); `LRM-R-1` |
| Decision kinds: `agree_program`, `escalate`, `tpb_agree_program`, `tpb_agree_assessor`, `ppu_done` | `server/src/database/drizzle/schema/comment-decisions.ts:22-28` |
| Comment states end at `lead_sided_program`; no "not implemented" state | `server/src/database/drizzle/schema/assessment-comments.ts:25-38` |
| The Lead's end moves `escalate` → `escalated`, any other live decision → `lead_sided_program` | `server/src/assessment/assessment.service.ts:1528-1556` (`applyLeadDecisions`) |
| A TPB reviewer covers a membership only when its Lead row ended `escalated`; a PPU reviewer only when its TPB row ended `escalated` | `server/src/assessment/scope.ts:242-243` (`rowCovers`); SQL twins `worklist.store.ts:373-382` |
| A PPU case is only a `tpb_sided_assessor` comment; the PPU works only after a TPB row ended `escalated` | `round-two-rules.ts:277-285`; `assessment.service.ts:1628-1663` (`escalatedTpb`, `ppuCases`) |
| *Pending PPU* = current step TPB ended `escalated`, or PPU step open | `server/src/assessment/qa-status.ts:137-147` |
| The program reads a reviewed comment's state from its latest response | `server/src/assessment/sp-view/sp-state.ts:26-35` (`programSideState`) |
| Exports label the Lead decision "Escalated to TPB" / "Agreed with the program" | `server/src/assessment/comments-export/comments-export.rows.ts:109` (`DECISION_LABELS`) |

**In scope:** the decision, the comment state, the Lead end, the TPB and PPU routing and scope, the result status on the new route, Lead round-2 counts, both exports, OpenAPI text, migration, `front-contract.md`, `docs/qa-context.md` § Lead/PPU.

**Out of scope:** any front file (Yeck) · round 1 · non-core fields · comments the program disagreed with or left open · the Lead's own round-2 comments (Q3) · TPB decisions · notifications · QA-30/QA-31.

**Dependency:** the SP export's Lead-decision column exists only on `feat/sp-export-all-rounds` (not yet in `staging`). LNI-R-9's SP part lands after that branch reaches `staging`, or is rebased onto it.

## 5. Stakeholders / Personas

| Role | What changes |
|---|---|
| Lead assessor | A second highlight on accepted core comments |
| TPB | Never sees a result whose only highlights are "not implemented"; never decides a not-implemented case |
| PPU | Gets not-implemented cases, straight from the Lead or after the TPB; closes them with Done |
| QA Admin | New route in statuses, counts and exports |
| Science Program | Nothing visible: the comment still reads Accepted |
| Yeck (front) | Reads `front-contract.md` |

## 6. Functional Requirements

### LNI-R-1 — The Lead may mark an accepted core comment "Not implemented"

The system SHALL offer the Lead assessor, on a round-1 **accepted** comment of a **core, actionable** field in a round-2 review, the choice **Not implemented** in addition to *Escalate to TPB*. It SHALL require a comment text, as *Escalate* does. Like *Escalate* on an accepted comment, it is optional and never blocks validating the field or *Finish review*.

#### Scenario: Offered on an accepted core comment
- GIVEN a round-2 Lead review of result 10214, whose core field *Title* carries a round-1 comment the program **accepted**
- WHEN the Lead reads the thread
- THEN the comment offers the choices *Escalate to TPB* and *Not implemented*, and neither is required
- AND IT MUST refuse *Not implemented* without a text (`VALIDATION_FAILED`)

#### Scenario: Not offered elsewhere
- GIVEN a comment the program **disagreed** with, an **open** comment, a comment on a **non-core** field, the Lead's **own round-2** comment, or a **deleted** comment
- WHEN the Lead reads it, or posts *Not implemented* on it
- THEN *Not implemented* is not among its choices
- BUT it must NOT be stored: the post is refused (`ASSESSMENT_DECISION_NOT_ALLOWED`, as an undecidable choice is today)
- AND a TPB, PPU, assessor or admin not acting as Lead can never post it

#### Scenario: Changed before the end
- GIVEN the Lead marked a comment *Not implemented*
- WHEN, before *Finish review*, the Lead changes it to *Escalate to TPB* or clears it
- THEN only the last decision counts, as for any Lead decision today

### LNI-R-2 — A not-implemented field stays grey until the PPU's Done

While a not-implemented case on a core field is not Done, that field SHALL read **grey** and the result SHALL NOT end Quality Assessed (Q1, Santi 2026-12-16). When the Lead marks *Not implemented*, a green mark on that field is cleared, as *Escalate* clears it today.

#### Scenario: Lead finishes with a not-implemented field
- GIVEN every other core field of the result is green and one core field carries a *Not implemented* decision
- WHEN the Lead clicks *Finish review*
- THEN the review ends and the result does **not** become Quality Assessed
- AND IT MUST NOT be refused as `core_undecided`: a not-implemented decision counts as decided, like *Escalate*

### LNI-R-3 — Straight to the PPU when there is no TPB case

When the Lead's review ends with one or more not-implemented cases and **no** TPB case, the result SHALL go **straight to the PPU**: it reads *Pending PPU*, it is listed for the PPU reviewers of its scope, and the TPB never sees it.

#### Scenario: Only not-implemented
- GIVEN the Lead marks one accepted core comment *Not implemented* and escalates nothing
- WHEN the review ends
- THEN the comment becomes a not-implemented case and the result reads *Pending PPU*
- AND the PPU of the result's scope lists it and can open it
- BUT it must NOT appear in any TPB list, count or Overview lane, and a TPB opening it by URL gets the same 404 as any result out of scope
- AND IT MUST NOT read *Pending for TPB review* at any point

### LNI-R-4 — Mixed: TPB first, then the PPU gets both kinds

When the Lead's review ends with **both** TPB cases and not-implemented cases, the result SHALL go to the TPB as today. The TPB SHALL see and decide only the TPB cases. When the TPB's review ends, the result SHALL go to the PPU if **any** PPU case is open — the TPB sided with the assessor, **or** a not-implemented case — and SHALL end Quality Assessed only when none is open and every core field is green.

#### Scenario: TPB sides with the program, a not-implemented case is open
- GIVEN a result with one escalated comment and one not-implemented case
- WHEN the TPB sides with the program on the escalated comment and finishes
- THEN the result reads *Pending PPU*, with the not-implemented case as its only PPU case
- BUT it must NOT end Quality Assessed
- AND the TPB must NOT be offered a decision on the not-implemented case at any point

#### Scenario: TPB sides with the assessor
- GIVEN the same result, and the TPB sides with the assessor
- WHEN the TPB finishes
- THEN the PPU sees two cases: the TPB one and the not-implemented one

### LNI-R-5 — The PPU closes a not-implemented case with Done

The PPU SHALL mark a not-implemented case **Done** (and clear its Done) exactly as a TPB-sided case. The result SHALL end Quality Assessed, with one `qaed` release, on the Done that leaves no case open while every core field is green.

#### Scenario: Last case Done
- GIVEN a result straight to the PPU with one not-implemented case
- WHEN the PPU marks it Done
- THEN the field turns green, the result ends Quality Assessed and one release is queued
- BUT a clear (un-Done) never ends the result

### LNI-R-6 — The program keeps reading Accepted

The program (SP view, SP export) SHALL read a not-implemented case as the state of its latest program response — **Accepted** / **Accepted with comment** — never as a new state (Q2).

#### Scenario: SP view after the Lead's end
- GIVEN a comment the program accepted, then marked *Not implemented* and ended by the Lead
- WHEN the program opens the result
- THEN the comment reads *Accepted*, as before the Lead's review

### LNI-R-7 — Statuses and counts place the new route

- A result straight to the PPU SHALL read *Pending PPU*, and *Unresolved* once the timeline's PPU step is closed — the same two rows a TPB-routed result reads today.
- The Lead round-2 counts (`changes/lead-round-two-counts`) SHALL count a result whose Lead review ended with a not-implemented case in the **Escalated** bucket.
- The *Not implemented* choice SHALL be counted as a decided comment in the Lead's "to decide" count, like *Escalate*.

#### Scenario: Counts
- GIVEN three results that ended round 2: one validated, one escalated to the TPB, one straight to the PPU
- WHEN the admin reads the Lead round-2 counts
- THEN they read 1 validated · 2 escalated · 0 not yet

### LNI-R-8 — Audit trail

Every *Not implemented* decision, its change, and its move at the Lead's end and at the PPU's Done SHALL write the same audit and `comment_events` rows the other decisions write, with the actor's role.

### LNI-R-9 — Both exports name the two highlights apart

- The admin comments export (F-061) SHALL label the Lead decision **"Not implemented (to PPU)"** vs **"Escalated to TPB"**, and SHALL add a column **Highlight** after *Lead assessor comment* with `Escalated to TPB`, `Not implemented (PPU)`, or empty.
- The SP export SHALL label the Lead decision the same way in its *Lead assessor decision* column (SVF-R-8 as amended 2026-12-16).
- Comment state cells SHALL read a not-implemented case as **Not implemented** in the admin export and, per LNI-R-6, as the program-side state in the SP export.

#### Scenario: One row of each
- GIVEN a result with one escalated and one not-implemented comment
- WHEN the admin downloads the export
- THEN the two rows read `Escalated to TPB` and `Not implemented (PPU)` in *Highlight*
- BUT the SP export must NOT name any reviewer

### LNI-R-10 — Contract for the front

`front-contract.md` SHALL give the front: the new choice value, where it is offered, its text rule, the new comment state and how each reader (Lead, TPB, PPU, admin, program) sees it, and the export changes.

## 7. Non-Functional Requirements

| ID | Category | Requirement | Measure |
|---|---|---|---|
| LNI-NFR-1 | Migration safety | One additive migration (`0030`): new enum members only; no row rewritten; manual down script under `server/drizzle/rollback/` | `schema.spec.ts` migration checks; qatest pipeline applies it |
| LNI-NFR-2 | No regression | Lead, TPB, PPU, worklist, status, export and SP suites pass with no behavior assertion edited (fixtures and new cases allowed) | `npm test`, `npm run test:e2e` |
| LNI-NFR-3 | Boot order | The built app module loads after the change | `node -e "import('./dist/app.module.js')"` (KZ-changes--sp-changed-in-reporting-1) |
| LNI-NFR-4 | Reader completeness | Every reader of the two changed enums is listed in `design.md` with what the new value does there | design review (KZ-escalation--round-2-1) |
| LNI-NFR-5 | Privacy | No reviewer name, nickname or email in the SP export | export rows spec |

### Defect classes and gates

| Defect class | Gate |
|---|---|
| Choice offered/refused wrongly | `round-two-rules` unit specs + e2e Lead decision |
| Result routed to the wrong step (TPB sees it, PPU doesn't) | scope unit specs (TS and SQL twins agree) + e2e Lead → PPU and Lead → TPB → PPU |
| Result ends QA too early / never | PPU end unit + e2e |
| Status/count wrong | `qa-status` table spec + worklist SQL spec |
| A reader of the enums falls through on the new value | LNI-NFR-4 inventory; a TS `Record<CommentState,…>` / exhaustive switch fails the build (`tsc`) |
| Migration wrong | `schema.spec.ts`; real MySQL only on qatest (no local DB) — **HITL walk on qatest** with result 10214 or a copy |
| Export cell wrong | rows specs |
| Type-only defect | `npx tsc --noEmit -p tsconfig.json` (KZ-auth--user-management--core-1) |

Accepted risk: real-MySQL behavior of the enum change is seen only on qatest (no local DB allowed by the org).

## 8. Requirement ID Index

| ID | Title |
|---|---|
| LNI-R-1 | The Lead may mark an accepted core comment "Not implemented" |
| LNI-R-2 | A not-implemented field stays grey until the PPU's Done |
| LNI-R-3 | Straight to the PPU when there is no TPB case |
| LNI-R-4 | Mixed: TPB first, then the PPU gets both kinds |
| LNI-R-5 | The PPU closes a not-implemented case with Done |
| LNI-R-6 | The program keeps reading Accepted |
| LNI-R-7 | Statuses and counts place the new route |
| LNI-R-8 | Audit trail |
| LNI-R-9 | Both exports name the two highlights apart |
| LNI-R-10 | Contract for the front |
| LNI-NFR-1..5 | Migration, no regression, boot order, reader completeness, privacy |
