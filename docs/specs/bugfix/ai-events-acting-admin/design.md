# An Admin acting as Assessor can save the IRL / IUL reason — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Status | Draft — awaiting Santi's approval |
| Depth | Lite · Bug Mode |
| Requirements | `requirements.md` (FR-1, FR-2, NFR-1..3) |
| Base commit | `ff8134f` on `fix/ai-events-acting-admin` (from `origin/staging`) |
| Stack skills | NestJS → `nestjs`, `nestjs-testing` · Angular → `angular-developer` |
| Backend route | Lead `nestjs` (two existing routes take an existing decorator; no new endpoint, no persistence change) |
| Last updated | 2026-12-07 |

## 2. Executive Summary

Use the acts-as-reviewer mechanism the assessment routes already use. The client interceptor also tags the picked result's `/ai-suggestions` routes; the AI controller reads `@ActingRole()` and passes `asCaller(user, actingRole)` to the service. Everything downstream — `resolveAccess`, `effectiveRow`, `aiAudienceOf`, the usage row — already handles an acting row, so no rule changes.

## 3. Architecture Overview

| Step | Where | Change |
|---|---|---|
| 1 | `client/src/app/core/api/acting-role.ts` (`RESULT_ROUTE`, `actingRoleFor`) | The result-route pattern also matches `/timelines/:t/results/:r/ai-suggestions` and its sub-paths, for the picked result only |
| 2 | `server/src/assessment/ai-suggestions.controller.ts` (`list`, `record`) | Take `@ActingRole()`, pass `asCaller(user, actingRole)`; `@ApiActingRole()` on both; `record`'s description names the acting Admin |
| 3 | `server/src/assessment/ai-suggestions.service.ts` (`list`, `record` signatures) | Accept a `ReviewerCaller` instead of `AuthenticatedUser`; body unchanged |

## 4. Extended Directory Structure

No new files. Tests change in `client/src/app/core/api/acting-role.spec.ts` and `server/test/ai-suggestions.e2e-spec.ts` (with `server/test/assessment-admin-acting.e2e-spec.ts` as the exemplar for the header).

## 5. Data Model

No change. The usage row stores the effective role code, not the user (`ai-suggestions.service.ts:155-163`), so an acting Admin's rows read as `ASSESSOR` / `LEAD_ASSESSOR` — exactly what the decision asks (P-5).

## 6. API Design

Both AI routes gain the optional `X-Acting-Role` header, documented like the assessment routes. No body, status or error-code change (NFR-1).

## 7. Backend Module Design

- **DD-1 — Reuse `asCaller` on the AI controller.** Mirrors `assessment.controller.ts:88-93`. `resolveForAi` already takes a `ReviewerCaller` and calls `resolveMembership`, which hands `user.actingRole` to `resolveAccess` (P-2, P-3); for an Admin that yields one `byAdmin` row, which `effectiveRow` returns and `aiAudienceOf` maps to `reviewer` for ASSESSOR / LEAD_ASSESSOR and to `tpb` / `forbidden` for TPB / PPU (P-4). A non-Admin's acting role is ignored there (P-3). Rejected: widening `aiAudienceOf` for `admin` (proposal Option B — would let a plain Admin write).
- **DD-2 — `list` takes it too.** Same controller change. The acting Admin then gets the reviewer view (the copied mark and the role's fields) instead of the Admin read-only view (`test/ai-suggestions.e2e-spec.ts:288` pins the plain Admin case, which stays).

## 8. Frontend / UX Component Architecture

- **DD-3 — The interceptor tags the AI routes of the picked result.** Extend the result-route match in `acting-role.ts:58` to the `ai-suggestions` segment; the timeline/result check (`:72-73`) keeps the header off any other result. No UI change.

## 9. Shared Contracts

Header only. Client and server deploy in any order: without the server change the header is ignored (today's 403); without the client change the server sees no header (today's 403).

## 10. Design Decisions — reversion challenge (Step 2.3)

No DD removes delivered behavior: the plain-Admin 403 and the TPB/PPU refusals stay (FR-2). DD-2 changes what an **acting** Admin reads on `list` (Admin view → reviewer view); challenge — *what does it break?* The acting Admin already gets the reviewer view on every `/assessment` route (`admin/acts-as-reviewer` R1), so the AI chips now match the page around them. The plain-Admin read-only case (`e2e :288`) is untouched. Outcome: no breakage.

## 11. Premise Ledger

Count: 6 verified · 0 `UNVERIFIED`.
Blast-radius triggers: `live-path` (names the Approve → reason save action), `consumer` (changes the routes' accepted header and an exported function's matched paths).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Live path: Approve → dialog → `recordReason` → `POST …/ai-suggestions/:id/events` → interceptor `actingRoleFor` returns null for this URL (`client/src/app/core/api/acting-role.ts:58, 67-76`) → `AiSuggestionsController.record` (`ai-suggestions.controller.ts:90-103`, raw user) → `AiSuggestionsService.record` → `resolveForAi` → `aiAudienceOf` → `admin` → throw at `ai-suggestions.service.ts:142` | live-path | the cited lines; 403 `ASSESSMENT_READ_ONLY` seen on qatest 2026-12-07 (requestId `415f31f0…`) | ff8134f | DD-1/DD-3 patch code the Admin does not reach — High | — |
| P-2 | `resolveForAi` takes a `ReviewerCaller` and goes through `resolveMembership` | location | `server/src/assessment/assessment.service.ts:3217-3229` | ff8134f | DD-1 needs a service change — Low | — |
| P-3 | `resolveMembership` passes `user.actingRole` to `resolveAccess`, which gives an Admin one `byAdmin` row and ignores a non-Admin's acting role | location | `assessment.service.ts:3184-3191` (`admin`, `user.actingRole`); `scope.ts:80-112` doc "A non-admin's `actingRole` is ignored" | ff8134f | FR-2 non-Admin clause fails — High | — |
| P-4 | `effectiveRow` returns the `byAdmin` row on its round; `aiAudienceOf` maps ASSESSOR / LEAD_ASSESSOR → `reviewer`, TPB → `tpb`, PPU → `forbidden` | location | `scope.ts:309-318`; `ai-suggestions-rules.ts:39-62` | ff8134f | FR-1 / FR-2 role mapping wrong — High | — |
| P-5 | The usage row stores the effective role code, no user id | location | `ai-suggestions.service.ts:155-163` (`roleCode: audience.roleCode`, no user field) | ff8134f | The decision's "counts like an assessor" needs a data change — Low | — |
| P-6 | Consumers of the changed surfaces | consumer | `grep -rn "actingRoleFor\|RESULT_ROUTE" client/src --include=*.ts` → `acting-role.ts`, `acting-role.spec.ts`, `app.config.ts` (interceptor); `grep -rn "AiSuggestionsController\|ai-suggestions" server/test --include=*.ts -l` → `ai-suggestions.e2e-spec.ts`; AI controller list/record callers: the controller only | ff8134f | A consumer goes red unplanned — Low | T-1, T-2 `Consumers` |

## 12. Budget (Step 2.4)

| Measure | Expected |
|---|---|
| Tasks | 2 (T-1 server, T-2 client) — parallel-safe |
| LOC | ~20 production + ~90 test (e2e cases: acting Assessor event, acting Lead, plain Admin, acting TPB, non-Admin header; client spec cases) — sized from the gates (KZ-auth--user-management--core-2) |
| Review rounds | 1 per task (2), margin 1 |

## 13. Risks / Rollback

- Metrics mix by design (decision 2026-12-07). Rollback: revert the branch merge; the 403 returns, no data to undo.
