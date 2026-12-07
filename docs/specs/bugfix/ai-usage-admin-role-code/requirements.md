# Record an acting Admin's AI usage under its own role code — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Status | Draft — awaiting Santi's approval |
| Type | Bug |
| Deliverable | software |
| AI Agent | no — the AI worker is untouched; this changes how usage of its output is labelled |
| Depth | Lite · Bug Mode |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-07, Option B, no Jira ticket) |
| Extends | `assessment/ai-suggestions` (FR-8 usage, FR-11 missing reasons) · `bugfix/ai-events-acting-admin` (archived 2026-12-07) |
| Last updated | 2026-12-07 |

## 2. Executive Summary

An acting Admin's AI usage is stored as `ADMIN_AS_ASSESSOR` / `ADMIN_AS_LEAD_ASSESSOR`, and never takes the once-per-step slot of a real reviewer (or the reverse). The acting Admin can still save the IRL / IUL reason, and the missing-reasons check and the TPB marks still count it.

## 3. Glossary

| Term | Meaning |
|---|---|
| Acting Admin | A QA Admin whose request carries `X-Acting-Role` (or the client's default act-as, F-035) |
| Usage row | One `ai_suggestion_usage` row: `shown`, `copied`, `comment_saved`, `validated_above_ai` |
| Slot | The once-per rule: one row per (suggestion, result, step, action) today |

## 4. System Context & Scope

Current behavior:

- An acting Admin's row stores the acted role, exactly like a real reviewer's (`server/src/assessment/ai-suggestions.service.ts:161`; `ai-suggestions-rules.ts:53-56`).
- The slot has no role component (`server/src/database/drizzle/schema/ai-suggestion-usage.ts:77-82`); a repeat is a 204 that stores nothing (`server/src/assessment/ai-usage.store.ts:61`). Whoever posts first holds the slot.
- No query reads `role_code` (`ai-usage.store.ts` `marksFor`, `missingReasons`); there is no metrics report yet.

In scope: the role code written for an acting Admin; the slot rule; the docs that state the 2026-12-07 decision. Out of scope: metrics reports (P2-4193 / 4194), client, rows stored before the fix.

## 5. Stakeholders

| Role | Need |
|---|---|
| AI metrics (P2-4193 / 4194, Santi / Yeck) | Tell coordinator usage from assessor usage |
| Real Assessor / Lead | Their usage is never lost because an Admin looked first |
| QA Admin (coordinator) | Keeps finishing IRL / IUL reviews while acting (no regression) |

## 6. Functional Requirements

### FR-1: An acting Admin's usage row names the Admin

The system SHALL store an acting Admin's usage row with the role code `ADMIN_AS_<acted role>`.

#### Scenario: Acting Admin's event is labelled (the regression)

- GIVEN an Admin acting as Assessor on a round-1 result with an available AI suggestion
- WHEN the Admin's page posts `shown` (or `copied`, `comment_saved`, `validated_above_ai`)
- THEN the event is accepted (204) and stored with role code `ADMIN_AS_ASSESSOR`
- BUT it must NOT be stored as `ASSESSOR`

#### Scenario: Acting Lead Assessor

- GIVEN an Admin acting as Lead Assessor on a round-2 result
- WHEN a usage event is posted
- THEN it is stored with role code `ADMIN_AS_LEAD_ASSESSOR`

#### Scenario: Real reviewers keep their role code

- GIVEN a real Assessor (or Lead Assessor)
- WHEN a usage event is posted — with or without an `X-Acting-Role` header
- THEN it is stored as `ASSESSOR` (or `LEAD_ASSESSOR`), as today
- BUT a non-Admin's header must NOT produce an `ADMIN_AS_*` code

### FR-2: An Admin and a real reviewer never share a slot

The system SHALL keep the once-per rule per role code: one row per (suggestion, result, step, action, role code).

#### Scenario: Assessor after the Admin

- GIVEN an acting Admin already posted `shown` on a suggestion at a step
- WHEN the real Assessor posts `shown` on the same suggestion and step
- THEN both rows are stored (`ADMIN_AS_ASSESSOR` and `ASSESSOR`)

#### Scenario: Admin after the Assessor

- GIVEN the real Assessor already posted `validated_above_ai` on a suggestion at a step
- WHEN an acting Admin posts `validated_above_ai` on the same suggestion and step
- THEN the Admin's row is stored too

#### Scenario: A repeat by the same role still stores nothing

- GIVEN a row for (suggestion, result, step, action, role code)
- WHEN the same role posts the same action again
- THEN the answer is 204 and no second row is stored
- AND IT MUST keep `comment_saved` once per comment, as today

### FR-3: Nothing else changes for the acting Admin

The system SHALL keep every behavior delivered by `bugfix/ai-events-acting-admin`.

#### Scenario: The reason still saves

- GIVEN an acting Admin on a round-1 IRL / IUL result 2+ levels above the AI
- WHEN the Admin approves and saves a one-line reason
- THEN `validated_above_ai` answers 204 and the field validates
- BUT a plain Admin (no acting role) must NOT be able to post — 403 `ASSESSMENT_READ_ONLY`, as today

#### Scenario: Readers still count the Admin

- GIVEN usage rows written by an acting Admin
- WHEN the missing-reasons check runs, or a TPB lists the suggestions
- THEN the Admin's rows count exactly as a reviewer's did before (an Admin's `validated_above_ai` clears a missing reason; an Admin's `copied` lights "copied by reviewer")
- AND IT MUST count a suggestion once when both an Admin row and a reviewer row exist (no doubled marks or reasons)

## 7. Non-Functional Requirements

| ID | Attribute | Requirement |
|---|---|---|
| NFR-1 | Contract | No change to request or response bodies; new values of the stored `role_code` only |
| NFR-2 | Data | One migration that only changes the unique key, in a single statement each way (never a moment without a once-key); no column added, no row rewritten. A rollback script exists, states its precondition (no Admin + reviewer pair on one narrower key, ignoring `comment_saved` rows whose `dedupe_action` is NULL) and leaves the wider key in place if that precondition fails |
| NFR-3 | Build | Server `npm run build`, `npm run lint`, `npm test`, full `npm run test:e2e` green (Node 20) |
| NFR-4 | Docs | `docs/qa-context.md` states the corrected decision (Admin usage counts, labelled `ADMIN_AS_*`) and drops its stale "fix is on branch" note; `server/src/assessment/AGENTS.md` and the `record` Swagger text match |

## 8. Defect Classes And Gates

| Defect class | Gate |
|---|---|
| Admin row still stored as the acted role (the bug) | e2e `server/test/ai-suggestions.e2e-spec.ts`: acting Admin → stored `ADMIN_AS_ASSESSOR` (red `ASSESSOR` before) |
| Label leaks to a real reviewer (non-Admin header) | Same e2e: non-Admin with header → `ASSESSOR` |
| Slot still shared (Admin first loses the Assessor's row) | e2e on the fake store + a store/SQL test of the unique key (the fake must enforce the same key as the migration) |
| Readers double-count after two rows | Unit/e2e on `marksFor` and `missingReasons` with an Admin + reviewer pair (two `shown`, two `validated_above_ai` → counts 1), and a pair whose `reportedLevel`s differ (any row passing the 2+ filter qualifies the key) |
| Migration wrong or not reversible | `schema.spec.ts` pins the new DDL and that up and down are each a single `ALTER`; migration + rollback SQL read in review. No automated MySQL run in CI — substitute: Santi applies `0018` on qatest and checks `SELECT VERSION()` and `SHOW INDEX FROM ai_suggestion_usage` at the HITL pause |
| Type error the runner misses | `npm run build` |
| Docs state the old decision | Grep `docs/qa-context.md`, `server/src/assessment/AGENTS.md`, the controller for "recorded as that role" / "like any assessor's" / "fix is on branch" — read in review |

## 9. Requirement ID Index

| ID | Title |
|---|---|
| FR-1 | An acting Admin's usage row names the Admin |
| FR-2 | An Admin and a real reviewer never share a slot |
| FR-3 | Nothing else changes for the acting Admin |
| NFR-1..4 | Contract, data, build, docs |
