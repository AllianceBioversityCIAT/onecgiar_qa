# Lead deletes other assessors' comments in round 1 — Requirements

## 1. Document Control

| Spec path | Status | PRD stories | Last updated |
|---|---|---|---|
| docs/specs/bugfix/lead-round-one-delete | Approved (Santi, 2026-12-02) | US-8 (LEAD_ASSESSOR = "everything an assessor does, plus…", `docs/prd.md` § 3) | 2026-12-02 |

| Field | Value |
|---|---|
| Type | Bug — Bug Mode (regression test mandatory) |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite |
| Approval Mode | gated |
| Depends on | none. The Lead's round-1 access (F-036) is ported into this spec (FR-5, T-0) from `origin/fix/roles-lead-assessor-assesses` (`7317e60`, `0dc7415`, Yeck): that branch will not be merged (Yeck, 2026-12-02: "esa no la vamos a subir, es solo por si te ahorra algo") |
| Decisions at the requirements gate | Santi, 2026-12-02: deletes only while the round-1 assessment is open (OQ-1); an Admin acting as Assessor may delete (OQ-2); the history names the Lead role (R2). OQ-3 (flag also in round 2) recommended, to confirm with Yeck — implemented as recommended (T-3); still to confirm with Yeck |

## 2. Executive Summary

On the result types they lead, a Lead assessor can delete another reviewer's comment during round 1, on any field, while the round-1 assessment is open and the program has not answered. The previous QA platform allowed it; the rebuild kept the delete for round 2 only. The assessment view tells the front, with one flag, whether the caller may delete others' comments.

## 3. Glossary

| Term | Meaning |
|---|---|
| Lead of a type | A user with a live `LEAD_ASSESSOR` grant on the result type, assigned to the timeline as Lead |
| Round-1 assessment | The one shared step-1 assessment of a result, written by every assessor (`docs/specs/assessment/step-1-assessment/design.md:106`) |
| Answered | The comment has a program response (P2-3911) |
| Delete | Soft delete: the row stays with who and when; the comment leaves every list, count and end rule (`escalation/round-2#FR-10`) |

## 4. System Context & Scope

- **In scope:** the Lead's round-1 access as an Assessor (FR-5, server part of F-036, ported); the delete route in round 1; a `canDeleteComments` flag in the assessment view header; the history of a round-1 delete.
- **Out of scope:** every front change, including the delete button and the front part of F-036 (overview, cycle people, role definitions) — Yeck; round 2, TPB, PPU behavior; showing the delete history (P2-3915); restoring the Leads moved to Assessor (ops step).
- **Current behavior:**
  - On `staging`, a user holding only `LEAD_ASSESSOR` gets no round-1 reviewer row: step 1 reads "opens Dec 10" (step 3) and the worklist is empty (commit message of `7317e60`, F-036; `ROLE_STEPS` `LEAD_ASSESSOR` `round: 2`, `server/src/assessment/role-steps.ts`).
  - On `staging`, a round-1 delete answers 404 (`server/src/assessment/assessment.service.ts:2453`, `membership.round === 1`); on Yeck's branch the same 404 comes from the `refuse` callback (`found.round === 1 && !scoped.admin`).
  - On Yeck's branch a Lead already writes round 1 as an Assessor (`roleCovers`, `server/src/users/permissions.ts`; `resolveAccess`, `server/src/assessment/scope.ts`), with server tests (`server/src/assessment/scope-lead-assessor.spec.ts`, 192 lines).
  - The round-2 delete records the comment event with the effective role and a `comment_delete` audit row (`server/src/assessment/assessment.service.ts:2537-2552`).
  - The view header has no delete flag; the front infers it from the round-2 Lead mode (`client/src/app/pages/workspace/review/review.mapper.ts:560`).

## 5. Stakeholders / Personas

| Role (PRD § 3) | Scope | What they need |
|---|---|---|
| LEAD_ASSESSOR | Per result type | Delete a weak round-1 comment of another assessor on the types they lead |
| ASSESSOR | Per result type | Unchanged: withdraws only their own comments |
| ADMIN (acting as Assessor) | All | Same delete as the Lead in round 1 |
| Front (Yeck) | — | One flag to show or hide the delete button |

## 6. Functional Requirements

### FR-1: The Lead deletes another reviewer's comment in round 1

On a round-1 result of a type they lead, the Lead SHALL be able to delete a comment written by another reviewer on the round-1 assessment, on any field (core or not), while step 1 is in progress and the round-1 assessment is pending.

#### Scenario: Delete (the regression case)
- GIVEN a Lead of type T, step 1 in progress, a round-1 result R of type T with a pending assessment
- AND an open comment C by another assessor on a non-core field of R, not answered
- WHEN the Lead calls `POST /assessment-comments/C/delete`
- THEN the answer is 200 with `deletedAt` and `deletedBy` = the Lead
- AND C leaves R's thread, counts and the program view
- AND IT MUST record the comment event with actor role `LEAD_ASSESSOR` and a `comment_delete` audit row
- BUT it must NOT change any field validation, nor end the assessment

#### Scenario: Refusals
- BUT it must NOT delete:
  - the Lead's own comment → 409 `ASSESSMENT_COMMENT_NOT_DELETABLE` (they withdraw it)
  - a comment already deleted or withdrawn, or one the program answered → 409 `ASSESSMENT_COMMENT_NOT_DELETABLE`
  - once the round-1 assessment is no longer pending → 409 `ASSESSMENT_FINISHED`
  - while step 1 is not in progress → 409 `ASSESSMENT_STEP_CLOSED` (or the step-upcoming refusal the write path gives today)
  - on a result type the caller does not lead → 404, the same body as an unknown comment
- AND IT MUST keep the 404 for a plain Assessor (no Lead grant on T), even on their own timeline

### FR-2: An Admin acting as Assessor deletes in round 1

A QA Admin with `X-Acting-Role: ASSESSOR` SHALL delete under FR-1's rules on any round-1 result, whatever the step dates (admin/acts-as-reviewer R2).

#### Scenario: Admin acting
- GIVEN an Admin with `X-Acting-Role: ASSESSOR` and comment C by an assessor on a round-1 result
- WHEN it deletes C
- THEN 200, and the comment event carries the acting role `ASSESSOR`
- BUT it must NOT delete without the header: an Admin without it keeps today's 403 `ASSESSMENT_READ_ONLY`

### FR-3: The view says whether the caller may delete others' comments

The assessment view header SHALL carry `canDeleteComments` (boolean, always present).

#### Scenario: Flag values
- GIVEN the view of a result
- THEN `canDeleteComments` is `true` when the view is writable and:
  - round 1: the caller leads the result's type, or is an Admin acting as `ASSESSOR`; and the round-1 assessment is pending or not created yet
  - round 2: the effective role is `LEAD_ASSESSOR` and the Lead review is pending (today's delete rule)
- AND it is `false` in every other case (plain Assessor, TPB, PPU, read-only Admin, ended review, closed step)
- BUT it must NOT be `true` where the route would refuse every comment for a reason that does not depend on the comment

### FR-4: Round 2 does not change

The round-2 delete (`escalation/round-2#FR-10`) SHALL keep its behavior and answers. Its existing tests stay unchanged, except the cases whose fixture sends the Lead's delete to a **round-1** membership of a type the Lead leads: those pinned F-036's "404 for every round-1 membership", which this bug reverses, and are updated (Santi, 2026-12-02, T-2 Pivot Record).

#### Scenario: Round-2 regression
- GIVEN the existing round-2 delete tests
- WHEN the suite runs after the change
- THEN they pass unchanged, except the round-1-fixture cases above: a "type outside the Lead" case retypes the round-1 row too and keeps its 404; a "no round-2 membership" case reaching an ended round-1 membership of a led type expects the round-1 answer (409) (after T-0, which brings Yeck's own updates to `assessment-round-two-scope.e2e-spec.ts`; FR-4 binds T-1…T-3)

### FR-5: The Lead works round 1 as an Assessor (F-036, ported)

On the result types they lead, a user assigned to the timeline as Lead SHALL have every Assessor right in step 1 (worklist, view, validate, comment, finish), with `header.reviewerRole = 'ASSESSOR'`, and keep the Lead powers of step 3.

#### Scenario: Lead sees and works step 1
- GIVEN a user with only a `LEAD_ASSESSOR` grant on type T, assigned to a timeline as Lead, step 1 in progress
- WHEN they open the worklist and a round-1 result of type T
- THEN the worklist lists it, step 1 is the step in force (not "opens" on the step-3 date), and the view is writable with `reviewerRole = 'ASSESSOR'`
- BUT it must NOT give a plain Assessor any Lead power (an Assessor never stands for a Lead)
- AND IT MUST keep the rule "never Assessor and Lead on the same type" (`server/src/users/role-assignments.repository.ts:124`)

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Security (scope) | A caller outside the Lead's types → 404 identical to an unknown comment | Same body, e2e | 404-that-tells-nothing rule of the assessment module |
| NFR-2 | Integrity | Two concurrent deletes, or a delete racing a program answer | One wins; the other is 409; one conditional `UPDATE` decides | Lock order of `escalation/round-2` design § 5 |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Scope leak (Assessor or wrong type can delete) | `scope` unit spec + e2e (`pnpm test`, `pnpm test:e2e`) | — |
| Wrong refusal (code or order) in round 1 | Service spec + e2e | — |
| Round-2 regression | Existing `test/assessment-round-two-*.e2e-spec.ts`, `assessment-delete.service.spec.ts` | — |
| Flag drifts from the route | View unit spec asserting both for the same fixtures | — |
| History records the wrong role | e2e reads `comment_events.actor_role` | — |
| Type error in the header contract | `pnpm build` | — |
| Front does not read the flag | none here | Yeck's task; accepted outside this spec |
| Port drift (a server file of F-036 left out, or a front file pulled in) | `git diff --stat 0dc7415 HEAD -- server` empty after T-0; `git diff --name-only origin/staging HEAD -- client` empty | — |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Lead deletes in round 1 | Delete; Refusals | T-1, T-2 |
| FR-2 | Admin acting deletes | Admin acting | T-1, T-2, T-3 |
| FR-3 | `canDeleteComments` | Flag values | T-3 |
| FR-4 | Round 2 unchanged | Round-2 regression | T-2, T-3 |
| NFR-1 | Scope 404 | — | T-2 |
| NFR-2 | Concurrency | — | T-2 (reuse) |
| FR-5 | Lead works round 1 as Assessor | Lead sees and works step 1 | T-0 |
