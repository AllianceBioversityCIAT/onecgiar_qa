# Proposal: the Lead deletes other assessors' comments in round 1

## Document Control

| Field | Value |
|---|---|
| Type | Bug (a rule of the previous QA platform lost in the rebuild) |
| Deliverable | software |
| Spec Path | bugfix/lead-round-one-delete |
| Slug | `lead-round-one-delete` — derived from the free-text argument, narrowed after the *Already fixed?* check |
| Stack (detected) | NestJS (`server/package.json`) → `nestjs-feature`, `nestjs`, `nestjs-auth`, `nestjs-data`, `nestjs-testing`, `nestjs-production` · Angular (`client/package.json`) → `angular-developer` · Tailwind CSS (`client/package.json`) → `tailwind-design-system` |
| Scope | Back end only (`server/`). The front part (the delete button in round 1) is Yeck's |
| Depends on | none — the server part of F-036 (Yeck, `fix/roles-lead-assessor-assesses`, the Lead's round-1 reviewer row) is ported into this spec (T-0): Yeck will not merge that branch (2026-12-02) |
| Parallel-safe | no — both touch `server/src/assessment/assessment.service.ts` (`deleteAt`, `resolveWrite`) and `scope.ts` |
| Branch | `fix/lead-assessor-round-one` from `origin/staging` (`0043749`) |
| Requirement source | QA Lead (Mariagiulia), QA chat 2026-12-02; the previous platform's code (`AllianceBioversityCIAT/QA`); QA issue sheet row "Lead assessor unable to access the platform". No Jira ticket yet |
| Approval Mode | gated |
| Author | Santi, 2026-12-02 |

## Intent

Bring back a rule the previous QA platform had for four years: on the result types they lead, the Lead assessor can delete another assessor's comment **during round 1**, on any field, as long as the program has not answered it.

## Problem / Current Behavior

- In round 1 there is one shared assessment per result and step, written by every assessor (`docs/specs/assessment/step-1-assessment/design.md:106`, unique `timeline_result_id, step_position`).
- Yeck's F-036 fix lets a Lead work round 1 with Assessor rights on the types they lead (`git show 7317e60`, `server/src/users/permissions.ts` `roleCovers`; `server/src/assessment/scope.ts` `resolveAccess`). So a Lead can now validate and comment in round 1.
- The delete route stays round-2 only. `POST /assessment-comments/:id/delete` refuses any round-1 membership with the 404 before the step check (staging: `server/src/assessment/assessment.service.ts:2453` `membership.round === 1`; F-036 branch: the `refuse` callback of `resolveWrite`, commit `7317e60`).
- The view does not tell the front whether the caller may delete others' comments. The front infers it from the Lead mode, which only exists in round 2 (`client/src/app/pages/workspace/review/review.mapper.ts:560`, `review-view.ts:224`).
- The previous platform showed the delete icon to the author, the Admin or the Lead of the indicator, with no round or core-field condition, only while the comment had no reply (`AllianceBioversityCIAT/QA` `client/src/app/comment/comment.component.html:42`; the Lead is the `isLeader` flag of `qa_indicator_user`, `server/src/api/indicators/entities/indicators-user.entity.ts:27`).

## Proposed Outcome

- A Lead can delete another reviewer's comment on a round-1 result of a type they lead, on any field (core or not), while step 1 is open and the round-1 assessment is still pending.
- The view says so with `header.canDeleteComments`, so the front shows the button from that flag alone (contract agreed with Yeck, 2026-12-02).
- Round 2 does not change.

## Scope

| In | Out |
|---|---|
| Open `deleteComment` to round 1 for a Lead of the result's type | The front button (Yeck) |
| Know "the caller leads this type" in round 1, where the effective row is `ASSESSOR` | Any change to round 2, TPB or PPU |
| `header.canDeleteComments` in the assessment view (both rounds) | The front part of F-036 and the delete button (Yeck) |
| Unit and e2e tests, regression first | Showing the delete history (P2-3915) |
| Contract note for the front (`front-contract.md`) | Data fix: setting back the Leads that QA coordination moved to Assessor (an ops step after deploy) |

## Non-Goals

- No second Lead mode in round 1: in round 1 the Lead keeps `header.reviewerRole = 'ASSESSOR'` (F-036) and the Assessor screens.
- No change to the rule "never Assessor and Lead on the same type" (`server/src/users/role-assignments.repository.ts:124`).
- Plain Assessors still cannot delete others' comments (they withdraw their own).

## Affected Users, Systems, And Specs

| What | How |
|---|---|
| Lead assessors | Can delete others' comments in round 1 |
| `server/src/assessment/assessment.service.ts` | `deleteAt`, `resolveWrite` refusal, view header |
| `server/src/assessment/scope.ts` | A way to answer "leads this type" (see Approach) |
| `server/src/assessment/models/` + OpenAPI | `canDeleteComments` in the header |
| `docs/specs/escalation/round-2/requirements.md` FR-10 | Extended to round 1 (this spec references it, does not rewrite it) |
| Readers of comments (SP view, worklist counters, export) | Already exclude deleted comments (`server/src/assessment/AGENTS.md`, *Delete (DD-9)*) — to re-check, not to change |
| Front (Yeck) | Reads `header.canDeleteComments` |

## Visual Reference

- Source: None
- Notes: back-end change; the button already exists in Review for round 2.

## Bug Diagnosis

### Observed Symptom

A Lead assessor cannot delete another assessor's comment in round 1. Before F-036 they could not even open round 1 (issue sheet: "it says it will open on Dec 10").

### Reproduction Steps

1. A user with `LEAD_ASSESSOR` on type T, assigned to a timeline as Lead; step 1 in progress (F-036 branch).
2. An Assessor comments a field of a round-1 result of type T.
3. The Lead calls `POST /assessment-comments/:id/delete` on that comment.
4. Expected: 200 with `deletedAt`, `deletedBy`. Actual: 404 `ASSESSMENT_NOT_FOUND`.

### Root Cause (confirmed)

A requirement gap, not a coding slip. The round-2 spec defined the delete for step 3 only (`docs/specs/escalation/round-2/requirements.md` FR-10; DD-9 in `server/src/assessment/AGENTS.md`), and the code refuses round 1 on purpose (`assessment.service.ts:2453`; kept by `7317e60`). The previous platform's rule (Lead deletes at any stage) was never written into the new platform's requirements.

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all --since=30.days -- server/src/assessment/scope.ts server/src/assessment/role-steps.ts`; `git log --all -i --grep=lead --since=14.days`; `git branch -a --list '*lead*'` (2026-12-02) | **Partly.** `7317e60` and `0dc7415` on `origin/fix/roles-lead-assessor-assesses` (Yeck) fix round-1 access. The delete is explicitly left round-2 only in `7317e60`. This proposal covers only the delete and the flag |
| **Live path?** | `POST /assessment-comments/:id/delete` → `assessment.controller.ts:342` → `AssessmentService.deleteComment` → `deleteAt` → `resolveWrite` (F-036 `refuse`: `round === 1 && !admin` → 404) | On the path: the refusal is the first branch a round-1 membership hits |
| **Siblings on the same state** | Withdraw of an own comment: round 1 already allowed (`isWithdrawWindowOpen`, `role-steps.ts:162`). Admin acting as `ASSESSOR` (`X-Acting-Role`): also 404 today in round 1 via `membership.round === 1` (`assessment.service.ts:2453`). Front `canDelete` (`review.mapper.ts:560`, `review-view.ts:224`) | Admin acting: decide in Open questions. Front: Yeck |
| **Downstream consumers** | Readers that drop deleted comments: SP view, worklist counters, end rules, comments export ("include deleted comments", P2-3914). Tests: `assessment-delete.service.spec.ts`, `test/assessment-round-two-*.e2e-spec.ts` (delete scenarios), `scope-lead-assessor.spec.ts` (F-036) | The round-2 delete tests must stay green; the round-1 regression tests are new (no F-036 test pins a round-1 delete — corrected in design, Judgment Day C-5) |

### Fix Strategy

`/akili-specify` (Lite) in Bug Mode: regression test first (a Lead's round-1 delete is 404 today → red), then the fix.

## Approach Options

| Option | How | Trade-off |
|---|---|---|
| **A. `leadTypes` on the access** (recommended) | `resolveAccess` also returns the result types the caller leads on this timeline (live `LEAD_ASSESSOR` grants through a Lead assignment). `leadsType(access, facts)` answers the delete and the flag | One pure helper next to F-036's code; works whatever row is effective. A field more on `WorklistAccess` |
| B. Flag the round-1 row `asLead` | Mark the `ASSESSOR` row built from a Lead grant | Wrong when the user is Assessor on type X and Lead on Y: `liveGrantsOf` merges both into one row, so the flag can't tell X from Y |
| C. Read the grants again in `deleteAt` | Look up the caller's Lead grants at delete time | Puts a scope rule outside `scope.ts`; the view flag would need the same query again |

## Recommended Approach

Option A:

1. `scope.ts`: a pure `leadsType(access, facts)`. *(Refined in `design.md` DD-1 after Judgment Day S-3: it reads the existing `LEAD_ASSESSOR` row instead of a new `leadTypes` field; an Admin acting as `ASSESSOR` counts, per OQ-2.)*
2. `deleteAt`: replace the round-1 404 with: round 1 → effective row `ASSESSOR` **and** `leadsType` → allowed; otherwise the same 404 as today. Then the same rules as round 2: step 1 `in_progress` (from `writeDecision`), round-1 assessment `pending` else `ASSESSMENT_FINISHED`, the comment on that assessment, not own / not deleted / not withdrawn / not answered → else `ASSESSMENT_COMMENT_NOT_DELETABLE`, same conditional `UPDATE`, `comment_events` and `comment_delete` audit. No decisions to drop in round 1. A round-1 delete never ends the review (it validates nothing).
3. View: `header.canDeleteComments` = the view is writable **and** (`reviewerRole = LEAD_ASSESSOR`, or round 1 with `leadsType`). Per-comment rules stay the server's (409 on a bad target).
4. Tests: unit (`scope`), service (`assessment-delete`), e2e for round 1; round-2 delete e2e unchanged.

## Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R1 | Depends on F-036 (Yeck) reaching `staging`; work on top of it to avoid a conflict in `deleteAt` / `resolveWrite` | Santi + Yeck |
| R2 | The audit row's actor role: in round 1 the effective role is `ASSESSOR`. Record `LEAD_ASSESSOR` on the delete event so the history says a Lead deleted it? | Specify (recommend: yes) |
| OQ-1 | Can the Lead still delete once the round-1 assessment is finished but before the program answers (the old app allowed it while there was no reply)? This proposal says no: only while it is pending | QA Lead, via Santi |
| OQ-2 | Admin acting as `ASSESSOR` in round 1: may it delete? The old app let an Admin delete any comment | Santi |
| OQ-3 | `canDeleteComments` in round 2 too (recommended, one rule for the front) — confirm with Yeck | Yeck |
| Ops | After the deploy, the Leads moved to Assessor as a workaround must get `LEAD_ASSESSOR` back (remove the Assessor grant on that type first, D2 rule) | QA coordination |

## Success Criteria

- A Lead deletes another assessor's comment on a round-1 result of a type they lead, core or not: 200, the comment leaves the thread, the counts and the program view.
- The Lead cannot delete their own comment, an answered one, or one on a type they do not lead (409 / 404 as today).
- A plain Assessor still gets 404 on the delete route.
- `header.canDeleteComments` is `true` for the Lead of the result's type in round 1 (and an Admin acting as `ASSESSOR`, OQ-2) with a writable view and a pending assessment, and for the Lead in round 2 (OQ-3, implemented as recommended); `false` otherwise.
- Every round-2 delete test still passes.

## Next Step

```text
/akili-specify bugfix/lead-round-one-delete
```

Bug Mode (regression test first).
