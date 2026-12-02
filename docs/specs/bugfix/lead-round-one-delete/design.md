# Lead deletes other assessors' comments in round 1 — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/bugfix/lead-round-one-delete | requirements.md (FR-1…FR-4, NFR-1, NFR-2) | Approved (Santi, 2026-12-02) — Judgment Day APPROVED (`judgment.md`) | 2026-12-02 |

| Field | Value |
|---|---|
| Base code | `origin/staging` (`0043749`) **plus** the server part of `origin/fix/roles-lead-assessor-assesses` at `0dc7415` (F-036), ported by T-0. Yeck's branch starts at `0043749` and `staging` has no server change since (P-13), so after T-0 every `server/` file equals `0dc7415`'s and every line number below holds |
| Backend lead | `nestjs-feature` (endpoint behavior), `nestjs-testing` (unit + e2e) — stack from `server/package.json` (`@nestjs/core`) |
| Architecturally significant | No — one rule added to an existing route and one boolean to an existing response |

## 2. Executive Summary

A port, then three small changes inside `server/src/assessment/`:

0. **Port F-036 (server only).** Take the 18 `server/` files of `0dc7415` as they are (Yeck's code and tests), in one commit that credits him. No `client/` file. This gives the Lead the round-1 `ASSESSOR` row (FR-5) that everything below builds on (DD-6).
1. A pure `leadsType(access, facts)` in `scope.ts` answers "does the caller lead this result's type?" from the rows `resolveAccess` already builds: the caller's `LEAD_ASSESSOR` row, or an Admin's acting `ASSESSOR` row. No new field on `WorklistAccess`.
2. `deleteAt` lets a round-1 delete through for that caller, with the same guards and conditional `UPDATE` as round 2, and without the round-2 decision and end logic.
3. The view header gets `canDeleteComments`, computed from the same predicate the route uses.

## 3. Architecture Overview

No new module, route, table or migration. The change sits on the existing path: `AssessmentController` → `AssessmentService.deleteComment` / `open` → `scope.ts` (pure) → `AssessmentWriteStore`.

## 4. Extended Directory Structure

```text
# T-0: port of 0dc7415, server only (18 files, as Yeck wrote them)
server/src/users/permissions.ts                          # roleCovers, IMPLIED_ROLES
server/src/assessment/{scope,assessment.service,quick-comments.service,worklist.service}.ts
server/src/assessment/models/worklist.model.ts           # step in force + roleSteps (additive)
server/src/admin-config/timelines/{timelines.service,timeline-view}.ts
server/src/assessment/{scope-lead-assessor,scope,scope-effective-role,quick-comments.service,worklist.service}.spec.ts
server/src/admin-config/timelines/{timelines.service,timeline-view}.spec.ts
server/test/{admin-config-timelines,assessment-round-two-scope,assessment-worklist}.e2e-spec.ts

# T-1…T-3
server/src/assessment/
  scope.ts                           # leadsType()
  assessment.service.ts              # deleteAt round-1 path; refuse callback narrowed; header.canDeleteComments
  models/assessment.model.ts         # OpenAPI: canDeleteComments
  assessment.controller.ts           # route description (round 1 now allowed)
  AGENTS.md                          # line 72 "Delete (DD-9)": round 1 rule added
  scope-lead-assessor.spec.ts        # leadsType cases
  assessment-delete.service.spec.ts  # round-1 delete cases
  assessment.service.spec.ts         # :227 header toEqual gains canDeleteComments
server/test/
  assessment-round-one-delete.e2e-spec.ts   # new
  assessment-round-two-delete.e2e-spec.ts   # FR-4 (amended 2026-12-02): one fixture that reached a round-1 membership of a led type
  assessment-view.e2e-spec.ts               # :157 header toEqual gains canDeleteComments
docs/specs/assessment/step-1-assessment/front-contract.md  # header flag + round-1 delete
docs/specs/escalation/round-2/front-contract.md            # § 4.4: one line pointing at it
```

## 5. Data Model

No change. The delete writes `assessment_comments.deleted_at/deleted_by`, one `comment_events` row and one `assessment_audit` `comment_delete` row, as round 2 does (P-4, P-5).

## 6. API Design

| Method | Path | Roles (scope) | Request | Response | Errors (round 1) |
|---|---|---|---|---|---|
| POST | `/assessment-comments/:id/delete` | Round 1 (new): Lead of the result's type; Admin with `X-Acting-Role: ASSESSOR`. Round 2: unchanged | none | 200 `DeletedViewComment` (unchanged) | 404 out of scope / not a Lead / not on this assessment (TPB and PPU have no round-1 row, so 404 too) · 403 `ASSESSMENT_READ_ONLY` (Admin without the header) · 409 `ASSESSMENT_FINISHED` (auto-validated result, ended membership, or assessment not pending) · 409 `ASSESSMENT_STEP_CLOSED` (step not in progress) · 409 `ASSESSMENT_NO_FIELD_CONFIG` (as every write today) · 409 `ASSESSMENT_COMMENT_NOT_DELETABLE` |
| GET | `…/results/:resultCode/assessment` | unchanged | — | `header.canDeleteComments: boolean` added | unchanged |

## 7. Backend Module Design

### 7.1 `leadsType` (scope.ts)

`leadsType(access, facts)` is true when either:

- a reviewer row with role `LEAD_ASSESSOR` covers the result's **type and program**, ignoring its round. That row exists for any user assigned as Lead with a live Lead grant, and its types come from the **Lead grants only** (P-10); or
- the access has a `byAdmin` row with role `ASSESSOR` (an Admin acting as Assessor covers every type, FR-2).

Pure; no I/O; no new field on `WorklistAccess` (DD-1). It must **not** call `rowCovers` as is, because `rowCovers` rejects a row whose round differs from the membership's (`scope.ts` `rowCovers`); it compares the row's `resultTypes` and `programs` with the facts directly (R-3).

### 7.2 `deleteAt` (assessment.service.ts)

Round 1, in the order the code runs (round 2 keeps its current order, FR-4):

| # | Check | Answer when it fails |
|---|---|---|
| 1 | Comment exists (`findCommentContext`) | 404 |
| 2 | `resolveWrite` finds the membership in scope | 404 |
| 3 | **`refuse` callback (narrowed)**, run by `resolveWrite` before the step check (P-1): a round-1 membership is refused unless the caller is an Admin (`access.admin`, kept as today, so an Admin keeps its 403 or its acting row) or `leadsType(access, membershipFacts(membership))` | 404 — so a non-Lead never learns the step state (NFR-1) |
| 4 | `assertWritable(writeDecision)`: Admin with no acting row; auto-validated result; step not in progress | 403 `ASSESSMENT_READ_ONLY` · 409 `ASSESSMENT_FINISHED` · 409 `ASSESSMENT_STEP_CLOSED` |
| 5 | Effective row is TPB or PPU (round 2 only; unchanged) | 403 `ASSESSMENT_READ_ONLY` |
| 6 | Round 1: effective row is `ASSESSOR` **and** `leadsType` (second guard; it covers an Admin without the header who holds grants, P-11). Round 2: effective row is `LEAD_ASSESSOR` (unchanged) | 404 |
| 7 | `membership.ended`, or the held assessment (`heldAt`) not pending | 409 `ASSESSMENT_FINISHED` |
| 8 | Round 1: `target.assessmentId === held.id`. Round 2: previous or held (unchanged) | 404 |
| 9 | `assessedOf` — kept in round 1 for the pinned `version` that `lockForWrite` compares; `core` is unused in round 1 | 409 `ASSESSMENT_NO_FIELD_CONFIG` |
| 10 | In the transaction, after `lockForWrite` (which re-judges `writeDecision`): not own, not deleted, not withdrawn | 409 `ASSESSMENT_COMMENT_NOT_DELETABLE` |
| 11 | Conditional `UPDATE` (not deleted, no program response) | 409 `ASSESSMENT_COMMENT_NOT_DELETABLE` |

Round-1 writes in the transaction: the delete, the comment event, the audit row. Skipped in round 1: the decision drop and the round-2 end check (there are no decisions in round 1, and a delete validates nothing). The release dispatch is never called in round 1.

Comment event `actorRole`, round 1: the acting role (`ASSESSOR`) when the effective row is `byAdmin` (FR-2); `LEAD_ASSESSOR` otherwise (FR-1, R2) — keyed on the row, never on `access.admin` (P-11). Round 2 unchanged (`context.roleCode`).

An Admin **without** the header who also holds Lead grants gets grant rows (P-11), so it passes checks 3–6 and deletes **as a Lead** (history `LEAD_ASSESSOR`), as Admin-with-grants already works on every other write. FR-2's "keeps 403" covers an Admin with no covering row (R-5).

### 7.3 `header.canDeleteComments` (open)

`canDeleteComments = view writable AND NOT facts.ended AND (round 2 ? reviewerRole = LEAD_ASSESSOR : (reviewerRole = ASSESSOR AND leadsType(access, facts)))`.

"View writable" is the view's own `readOnlyReason === null`: `writeDecision` writable and the assessment not finished (P-7). `NOT facts.ended` mirrors the route's `membership.ended` (check 7): an ended membership (`released_qaed`, `returned`) stays in scope (`scope.ts:328-341`, P-12), so `writable` alone does not exclude it (R-1). Edge pinned by the flag-vs-route spec: with no round-1 assessment yet the flag may be `true`, and no other reviewer's comment can exist, so no delete is ever refused for it.

The flag never inspects a comment: per-comment refusals stay the route's 409.

### 7.4 Logging

No new action: the `loggedWrite` action `delete` and the audit action `comment_delete` already exist.

## 8. Frontend / UX Component Architecture

Out of scope (Yeck). Contract for him: show the delete control on another author's live comment when `header.canDeleteComments` is true; on 409 reload the view (as today, `client/src/app/core/api/assessment-api.ts:40`).

## 9. Shared Contracts or Package Extensions

- `AssessmentHeader.canDeleteComments: boolean` (server model + OpenAPI). The client model is Yeck's (`client/src/app/core/api/assessment.models.ts:361` area).
- The SP view header is another object (no `step`, no `reviewerRole`, has `reportingUrl`: `server/test/sp-view.e2e-spec.ts:148-156`) and does not get the flag.
- `docs/specs/assessment/step-1-assessment/front-contract.md`: one paragraph for the round-1 delete and the flag; `docs/specs/escalation/round-2/front-contract.md` § 4.4 gets one line pointing at it.

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | "Leads this type" is read from the existing `LEAD_ASSESSOR` reviewer row (types and programs from the Lead grants), plus the Admin's acting `ASSESSOR` row | A new `leadTypes` field on `WorklistAccess`: duplicates what the Lead row holds and touches 7 builders (P-9). Flag the round-1 `ASSESSOR` row: that row merges Assessor and Lead grants (P-3). Re-read grants in `deleteAt`: a scope rule outside `scope.ts` | No new field; `leadsType` must ignore the Lead row's round on purpose | FR-1, FR-2, FR-3, NFR-1 |
| DD-2 | Narrow F-036's `refuse` callback: it lets a round-1 membership through for an Admin (as today) or a Lead of the type, and refuses everyone else with 404 | Remove the callback for round 1: a non-Lead on a closed step would get 409 `ASSESSMENT_STEP_CLOSED`, revealing the comment (NFR-1) | The 404 for non-Leads keeps its place, before any step answer; check 6 repeats the rule on the effective row | FR-1, NFR-1 |
| DD-3 | Round 1 skips decisions and the end check | Run them: they read round-2 state that does not exist in round 1 | A round-1 delete never ends the assessment | FR-1 |
| DD-4 | The history names `LEAD_ASSESSOR` for a Lead in round 1, the acting role for an Admin's acting row | The effective role (`ASSESSOR`) for everyone: hides why the delete was allowed | `comment_events.actor_role` already holds `LEAD_ASSESSOR` (P-5) | FR-1 (R2), FR-2 |
| DD-5 | `canDeleteComments` is computed from `writable` + the same role rule, never from comments | Per-comment `deletable`: more payload; per-comment rules stay the route's | The front may show the button on a comment the route refuses (answered); it reloads on 409 | FR-3 |
| DD-6 | Port the server part of F-036 file by file from `0dc7415` (`git checkout 0dc7415 -- <18 server paths>`), one commit crediting Yeck | Cherry-pick `7317e60` + `0dc7415`: they mix `client/` and `server/`, so the front part (Yeck's, not shipping) would come along and need a revert. Rewrite F-036: redoes tested work | The branch carries Yeck's code unchanged; the front part stays out; Yeck reviews it in the PR | FR-5 |

### Reversion challenge (Step 2.3) — DD-2

Reverted behavior: F-036's 404 for every non-Admin round-1 delete. **What does removing it break?** If removed, a non-Lead Assessor on a closed step 1 would get 409 `ASSESSMENT_STEP_CLOSED` instead of 404 — the NFR-1 leak — because the step check runs after the callback (P-1). **Answer in the design:** the callback is narrowed, not removed (§ 7.2 check 3). The existing tests that pin round-2 delete refusals (`assessment-delete.service.spec.ts:470` non-Lead 404, `:501` Admin 403) are round-2 cases and stay unchanged (FR-4), except the sub-cases whose fixture reaches a round-1 membership of a led type (`noMembership`, `otherType`; and `assessment-round-two-delete.e2e-spec.ts` "comment outside the result types of the Lead"), updated per FR-4 as amended 2026-12-02; the round-1 regression tests are new (T-2).

## 11. Premise Ledger

Count: 14 verified · 0 `UNVERIFIED` (P-8 corrected after Judgment Day C-1; P-10, P-11 added in round 1; P-12 after R-1; P-13, P-14 with the T-0 port, not judged).
Blast-radius triggers: `live-path` (names a user action: the delete) · `shared-state` (`resolveWrite`'s callback and `WorklistAccess` rows are read by several paths) · `consumer` (response shapes `AssessmentHeader` and, through T-0, `WorklistTimeline` change).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | A round-1 delete is refused with 404 by `resolveWrite`'s `refuse` callback, which runs before `assertWritable(writeDecision)` | live-path | `POST /assessment-comments/:id/delete` → `assessment.controller.ts:342` → `deleteComment` → `deleteAt` (`assessment.service.ts:2422`) → `resolveWrite(…, refuse)` with `found.round === 1 && !scoped.admin` (`:2441-2446`); callback applied at `:2674`, `writeDecision` after it; `membership.round === 1 \|\| role !== LEAD` → 404 (`:2455`) | 0dc7415 | DD-2 changes; High | — |
| P-2 | A Lead of type T gets an `ASSESSOR` round-1 row covering T | existence | `scope.ts:120` `liveGrantsOf` with `roleCovers`; `:141-146` `resultTypes` from the grants (commit `7317e60`) | 0dc7415 | Check 6 never passes; T-0 did not port F-036 whole; High | — |
| P-3 | The round-1 `ASSESSOR` row merges Assessor and Lead grants, so it cannot say which types are led | shared-state | `scope.ts:120-146`: `liveGrantsOf(ASSESSOR)` keeps any grant whose role covers `ASSESSOR` (`roleCovers(assignment.roleCode, held)`), mapped into one `resultTypes` | 0dc7415 | DD-1's rejection of the row flag is wrong; Low | — |
| P-4 | The conditional `UPDATE` refuses a deleted or answered comment | existence | `assessment.store.ts:1333-1346` `buildDeleteComment`: `isNull(deletedAt)` and `NOT EXISTS sp_comment_responses` | 0dc7415 | Check 11 needs its own guard; Low | — |
| P-5 | `comment_events.actor_role` accepts `LEAD_ASSESSOR` | data-env | `assessment.service.ts:2552` `actorRole: context.roleCode` (`LEAD_ASSESSOR` on the round-2 delete); schema `comment-events.ts:36` `varchar(32)` not null, no enum (both judges) | 0dc7415 | DD-4 needs a migration; High | — |
| P-6 | `heldAt` returns the round-1 assessment for the step-1 position | existence | `assessment.service.ts:274-286` | 0dc7415 | Checks 7/8 read the wrong row; High | — |
| P-7 | The view's `readOnlyReason` is null only when `writeDecision` is writable and the assessment is not finished | live-path | `assessment.service.ts:2889-2895`; `finished` = assessment not pending (`:2838`) | 0dc7415 | FR-3's flag needs its own step/finish check; Low | — |
| P-8 | Two specs assert the whole view header and must gain the new key; no client file does | consumer | `git grep -n -E "header\)?\.toEqual" 0dc7415 -- server`: `server/src/assessment/assessment.service.spec.ts:227`, `server/test/assessment-view.e2e-spec.ts:157`, `server/test/sp-view.e2e-spec.ts:148` (the SP header: another object, § 9). Other readers of `reviewerRole` (non-spec): `server/src/assessment/models/assessment.model.ts:88`, `client/src/app/core/api/assessment.models.ts:361`, `client/src/app/pages/workspace/review/review-store.ts:246`, `review.mapper.ts:55,65` — they read keys, an added key changes nothing | 0dc7415 | More specs break; Low | T-3 (Consumers) |
| P-9 | `WorklistAccess` is built by `resolveAccess` and by literals | shared-state | `git grep -n "reviewerRows:" 0dc7415 -- 'server/src/assessment/*.ts'` (non-spec): literals `scope.ts:100-112` (the acting row), `sp-view/sp-view.service.ts:138`; `scope.ts:132` is `resolveAccess`'s local. `git grep -l -E "disabledRoles: \[" 0dc7415 -- server/src server/test` → 7 files (5 specs) | 0dc7415 | — (DD-1 adds no field, so nothing to update); Low | — |
| P-10 | The `LEAD_ASSESSOR` row's types and programs come from the Lead grants only | existence | `scope.ts:120-146`: for `row.role = LEAD_ASSESSOR`, `liveGrantsOf` keeps grants with `roleCovers(held, LEAD)` (only `held = LEAD`) and `roleCovers(assignment.roleCode, LEAD)` (only Lead grants; `IMPLIED_ROLES` maps Lead → Assessor, never back, `permissions.ts` `roleCovers`) | 0dc7415 | DD-1 reverts to a new field; High | — |
| P-11 | An Admin without the header who holds grants gets grant rows, not a `byAdmin` row | shared-state | `scope.ts:97-112`: the `byAdmin` branch only when `isAdmin && actingRole !== undefined`; else the grant loop | 0dc7415 | The actor role and check 6 key on the wrong thing; Low | — |
| P-12 | An ended membership (`released_qaed`, `returned`) stays in a reviewer's scope, and `MembershipFacts.ended` carries it | existence | `scope.ts:204` `ended: boolean`; `scope.ts:328-341` `listedFor` (`endedOk = !facts.ended \|\| …`); `assessment.service.ts:157` `ended: membership.ended` (Judgment Day R-1) | 0dc7415 | The `NOT facts.ended` term is redundant (harmless); Low | — |
| P-13 | Yeck's branch starts at today's `staging` and `staging` has no server change since, so the port is conflict-free and the line numbers hold | data-env | `git merge-base origin/staging origin/fix/roles-lead-assessor-assesses` → `0043749`; `git log --oneline 0043749..origin/staging` → empty; `git diff --name-only 0043749 origin/staging -- server` → empty; `git diff --stat 0043749 0dc7415 -- server` → 18 files, 501+/61− (2026-12-02) | 0043749 | T-0 needs a merge and every line number is re-checked; High. Re-run at T-0 start | T-0 (first step) |
| P-14 | T-0 changes the worklist `step` meaning ("the caller's step in force") and adds `roleSteps`; the front on `staging` reads `step` only | consumer | `git diff 0043749 0dc7415 -- server/src/assessment/models/worklist.model.ts` (description of `step`, new `roleSteps`); `git grep -n "WorklistTimeline\b" origin/staging -- client/src` → `assessment.models.ts:82`, `overview-live.ts:6,126`. For a plain Assessor the step is unchanged; for a Lead it becomes step 1 while it is open — the F-036 fix itself | 0043749 | The overview shows a Lead the wrong step; Low (Yeck's `roleSteps` use stays in his front) | — |

Readers of deleted comments already exclude them (no change needed; both judges): `assessment.store.ts:830,1423,1444,1463`, `worklist.store.ts:527,534`, `sp-view.store.ts:303,418`.

## 12. Budget (tripwire)

| Expected tasks | Expected LOC (prod + tests) | Expected review rounds |
|---|---|---|
| 4 (T-0 port + 3) | ~50 prod + ~260 tests written here; +~560 ported lines (Yeck's, 501+/61−, not rewritten) | 5 (T-0 one conformance round + 1 per task + 1 margin) |
