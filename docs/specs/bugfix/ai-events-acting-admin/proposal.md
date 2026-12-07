# An Admin acting as Assessor can save the IRL / IUL reason — Proposal

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Status | Draft — awaiting Santi's approval |
| Type | Bug |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-testing · Angular (`client/package.json`) → angular-developer |
| Approval Mode | gated |
| Branch | `fix/ai-events-acting-admin` (from `origin/staging`; `97589be` holds the business decision in `docs/qa-context.md`) |
| Source | Observed on qatest, 2026-12-07, while running G-1 of `bugfix/ai-reason-level-number` (no Jira ticket) · decision: Santi, 2026-12-07 |
| Depends on | none (independent of `bugfix/ai-reason-level-number`; both only meet in the dialog that triggers the call) |
| Author | Claude (Leader), run by Santi (owns `server/`) |
| Last updated | 2026-12-07 |

## 2. Intent

When the QA Admin acts as Assessor on a result, the IRL / IUL reason dialog must save, the field must validate, and the reason must count in the AI metrics like any assessor's. Santi's decision (2026-12-07): the Admin account belongs to the person who coordinates QA, so an acting Admin is an assessor.

## 3. Problem / Current Behavior

- An Admin who picks "Assessor" on a result sends `X-Acting-Role` only on the `/assessment` routes. The client interceptor matches `/timelines/:t/results/:r/assessment` and never `/ai-suggestions` (`client/src/app/core/api/acting-role.ts:58, 67-76`).
- The AI suggestions controller does not read the acting role. `list` and `record` pass the raw user to the service (`server/src/assessment/ai-suggestions.controller.ts:66-72, 90-103`), while the assessment controller uses `@ActingRole()` + `asCaller` (`server/src/assessment/assessment.controller.ts:30, 88-93`).
- Without an acting role, `aiAudienceOf` returns `admin` (`server/src/assessment/ai-suggestions-rules.ts:59`), and `record` rejects every non-reviewer with `AssessmentReadOnlyError` (`server/src/assessment/ai-suggestions.service.ts:140`).
- Result seen on qatest (timeline 54, result 10208): the dialog opens, `POST …/ai-suggestions/12f64b89…/events` → **403 `ASSESSMENT_READ_ONLY`**, and the client shows "The reason could not be saved, so nothing was validated". The same click by a real assessor returned 204 and validated the field.

## 4. Proposed Outcome

| Who | Action | Today | After |
|---|---|---|---|
| Admin acting as Assessor / Lead Assessor | Save the IRL / IUL reason | 403, field not validated | 204, field validated, usage row recorded |
| Same | Shown / copied / comment saved events | 403 (silently lost) | Recorded, counted in FR-11 |
| Same | Read the AI chips (`GET …/ai-suggestions`) | Admin audience | Reviewer audience of the acted role |
| Admin with no acting role | Any AI event | 403 | 403 — unchanged (reads only) |
| Admin acting as TPB / PPU | AI events | 403 | 403 — unchanged (`tpb` / `forbidden` audience) |

## 5. Scope

- Server: the two routes of `AiSuggestionsController` (`list`, `record`) take `@ActingRole()` and pass `asCaller(user, actingRole)`, as the assessment routes do. `resolveForAi` already takes a `ReviewerCaller` (`assessment.service.ts:3217-3219`), so the acting row flows into `effectiveRow` → `aiAudienceOf` with no rule change.
- Server: `@ApiActingRole()` on both routes; the `record` description ("Assessors and Lead Assessors only") also names an Admin acting as one.
- Client: the interceptor also tags `/timelines/:t/results/:r/ai-suggestions(/…)` for the picked result.
- Tests: client `acting-role.spec.ts`; server unit (controller passes the caller) and e2e (`server/test/ai-suggestions.e2e-spec.ts`: acting Admin → 204; plain Admin → 403; acting TPB → 403).

## 6. Non-Goals

- No change to `aiAudienceOf`, to the usage schema, or to `missing-reasons` (Admin-only analysis).
- No change for an Admin without an acting role (still read-only).
- No rewrite of usage rows lost before the fix (NFR-style data safety).
- No UI change: the dialog and its error copy stay.

## 7. Affected Users, Systems, And Specs

| Area | Effect |
|---|---|
| QA Admin (coordinator) | Can finish IRL / IUL reviews when acting as Assessor |
| AI metrics (FR-11, `ai-usage.store.ts:155-160`) | Gain the acting Admin's rows — intended (decision 2026-12-07) |
| Specs | `admin/acts-as-reviewer` (R1: the role travels on every assessment request); `assessment/ai-suggestions` (FR-8 "only a reviewer's use measures the AI" — now includes an acting Admin) |

## 8. Visual Reference

- Source: None
- Notes: no visual change; the existing dialog is reused.

## 9. Bug Diagnosis

### Observed Symptom
An Admin acting as Assessor clicks Approve on an IRL that is 2+ above the AI level, writes a reason, clicks Save: "The reason could not be saved, so nothing was validated." The field stays Not validated.

### Reproduction Steps
1. qatest, Admin account, result 10208 in timeline 54 (IRL reported 7, AI 5). Act as: Assessor.
2. Innovation development → Approve on readiness → dialog → reason → Save and validate.
3. Expected: 204 and Validated. Actual: `POST …/events` → 403 `{"code":"ASSESSMENT_READ_ONLY"}` (requestId `415f31f0-a9e5-402a-8a01-94977e0f8fca`, 2026-12-07T11:20:57Z).

### Root Cause (confirmed)
The acting role never reaches the AI route: the client interceptor does not tag `/ai-suggestions` (`acting-role.ts:58`), and the server controller does not read it (`ai-suggestions.controller.ts:66-103`). With no acting row, the Admin's audience is `admin` (`ai-suggestions-rules.ts:59`) and `record` refuses it (`ai-suggestions.service.ts:140`). Confirmed by contrast: the same request from a real assessor in the same tab returned 204 (`execution.md` of `bugfix/ai-reason-level-number`, G-1 follow-up).

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all --oneline -- server/src/assessment/ai-suggestions.controller.ts server/src/assessment/ai-suggestions-rules.ts client/src/app/core/api/acting-role.ts` (latest: `d9530c3`, `cea9a53`, `2f7ca1e`, `26f96c2` — none adds the acting role to the AI route); `git grep -l "ActingRole\|asCaller" <every branch> -- server/src/assessment/ai-suggestions.controller.ts` → no hit | Not fixed on any branch |
| **Live path?** | Approve → `ReviewAiHook.reasonAsk` → dialog → `recordReason` → `POST /timelines/:t/results/:r/ai-suggestions/:id/events` (interceptor `actingRoleFor` → `null`, `acting-role.ts:67-76`) → `AiSuggestionsController.record` (`:90-103`, raw user) → `AiSuggestionsService.record` → `resolveForAi` → `aiAudienceOf` → `admin` → `:140` throw | On the path — confirmed by the 403 code |
| **Siblings on the same state** | `AiSuggestionsController.list` (`:66-72`) — same missing acting role: an acting Admin reads the AI chips with the Admin audience, not the reviewer one. Events `shown`, `copied`, `comment_saved` go through the same `record` (`:140`) and are lost today. `AiAnalysisController.missingReasons` — Admin-only, no acting role meant: not a sibling | `list` and all four event actions are in scope |
| **Downstream consumers** | Client `acting-role.spec.ts`; server `test/ai-suggestions.e2e-spec.ts`; FR-11 counts (`ai-usage.store.ts:155-160`); Swagger text of `record` | Tests updated; counts change by design |

Security: the acting role is honoured only for an Admin (`resolveAccess`, `scope.ts:80-112`: "A non-admin's `actingRole` is ignored"), so a reviewer cannot raise its own access through the header.

### Fix Strategy
Pass the acting role into the AI route on both sides — the smallest change, using the mechanism the assessment routes already use. Route: `/akili-specify` (Lite) in **Bug Mode**, with regression tests (e2e: acting Admin `validated_above_ai` red 403 before, green 204 after).

## 10. Approach Options

| Option | What | Trade-off |
|---|---|---|
| **A. Honour `X-Acting-Role` on the AI routes (client + server)** | Interceptor tags `/ai-suggestions`; controller uses `@ActingRole()` + `asCaller` | Same rule as every assessment route; no rule change; the acting Admin counts as the acted role |
| B. Let any Admin record events, no acting role | `aiAudienceOf` returns writer for `admin` | Counts Admin reads without a role; contradicts "Admin without a pick reads only" (`acting-role.ts` doc, R1) |
| C. Skip the event for Admins and only validate | Client validates without the POST | Loses the reason and the metric — against Santi's decision |

## 11. Recommended Approach

**Option A.** It reuses the existing acts-as-reviewer contract, touches two small spots, and makes the AI route behave like every other route the acting Admin already uses.

## 12. Risks, Dependencies, And Open Questions

- **Metric mix:** FR-11 counts now include the coordinator's rows when acting. Accepted by decision (Santi, 2026-12-07).
- **Deploy skew:** server first is safe (no header → same as today). Client first is also safe (the server ignores the header until deployed).
- **Lead Assessor acting:** the acted role `LEAD_ASSESSOR` is a reviewer audience (`ai-suggestions-rules.ts:53-56`) — covered by the same change; one e2e case.
- Kaizen `KZ-auth--user-management--core-2`: size the test budget from the gates (unit interceptor, e2e acting Admin / plain Admin / acting TPB), not by ratio.
- Open: none.

## 13. Success Criteria

- On qatest, an Admin acting as Assessor saves the reason on 10208-like data: event 204, field Validated.
- A plain Admin (no pick) still gets 403 on events.
- `ng build`, server build and all suites green.

## 14. Next Step

```text
/akili-specify bugfix/ai-events-acting-admin
```

Bug Mode (Lite): regression test red before the fix, green after.
