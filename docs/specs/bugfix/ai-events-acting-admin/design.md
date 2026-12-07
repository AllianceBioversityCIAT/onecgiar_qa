# An Admin acting as Assessor can save the IRL / IUL reason — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Status | Draft — awaiting Santi's approval |
| Depth | Lite · Bug Mode |
| Requirements | `requirements.md` (FR-1, FR-2, NFR-1..3) |
| Base commit | `09ec19b` on `fix/ai-events-acting-admin` (from `origin/staging`) |
| Judgment | `judgment.md` — APPROVED, INFO J-1..J-9 applied 2026-12-07 |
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
| 4 | Docs that would go stale (J-7) | `client/src/app/core/api/acting-role.ts:7-15, 62-65` (route list in the comments); `server/src/assessment/AGENTS.md` acting-role row (which routes take the header); `list` Swagger description (`ai-suggestions.controller.ts:52`, "an Admin sees them read-only" → add the acting Admin) |

## 4. Extended Directory Structure

No new files. Tests change in `client/src/app/core/api/acting-role.spec.ts` and `server/test/ai-suggestions.e2e-spec.ts` (with `server/test/assessment-admin-acting.e2e-spec.ts` as the exemplar for the header). "The IRL field is validated" (FR-1 sc.1) is the existing client flow after a 204 (`validations` PUT); no new automated gate — it is covered by the HITL on qatest (requirements § 8).

## 5. Data Model

No change. The usage row stores the effective role code, not the user (`ai-suggestions.service.ts:155-163`), so an acting Admin's rows read as `ASSESSOR` / `LEAD_ASSESSOR` — exactly what the decision asks (P-5).

## 6. API Design

Both AI routes gain the optional `X-Acting-Role` header, documented like the assessment routes. No body change. One status path is new on these routes: an unknown header value → 400 `VALIDATION_FAILED` (from `@ActingRole()`), already listed in both routes' documented 400s, so `openapi.e2e-spec.ts` stays green (NFR-1, J-5).

## 7. Backend Module Design

- **DD-1 — Reuse `asCaller` on the AI controller.** Mirrors `assessment.controller.ts:88-93`. `resolveForAi` already takes a `ReviewerCaller` and calls `resolveMembership`, which hands `user.actingRole` to `resolveAccess` (P-2, P-3); for an Admin that yields one `byAdmin` row, which `effectiveRow` returns and `aiAudienceOf` maps to `reviewer` for ASSESSOR / LEAD_ASSESSOR and to `tpb` / `forbidden` for TPB / PPU (P-4). Off its round the acting row is dropped and the Admin stays `admin` → 403 (P-7) — the same as on the assessment routes, so tests pick a fixture on the acted role's round. A non-Admin's acting role is ignored there (P-3). Rejected: widening `aiAudienceOf` for `admin` (proposal Option B — would let a plain Admin write).
- **DD-2 — `list` takes it too.** Same controller change. The list body differs only for a TPB (it adds the copied / edited marks, `ai-suggestions.service.ts:98-105`); an Admin and an Assessor get the same body (`e2e :288`, `:300`). So the observable effect is on the acted round-2 roles: acting TPB gets the TPB marks, acting PPU gets 403 `AI_SUGGESTIONS_FORBIDDEN` like a real PPU; acting Assessor / Lead see the same list as today (P-9).

## 8. Frontend / UX Component Architecture

- **DD-3 — The interceptor tags the AI routes of the picked result.** Extend the result-route match in `acting-role.ts:58` to the `ai-suggestions` segment; the timeline/result check (`:72-73`) keeps the header off any other result. No UI change.

## 9. Shared Contracts

Header only. Client and server deploy in any order: without the server change the header is ignored (today's 403); without the client change the server sees no header (today's 403).

## 10. Design Decisions — reversion challenge (Step 2.3)

No DD removes delivered behavior: the plain-Admin 403 and the TPB/PPU refusals stay (FR-2). DD-2 changes what an **acting TPB / PPU** Admin reads on `list` (Admin body → TPB marks; Admin body → 403 for PPU); challenge — *what does it break?* A real PPU already gets that 403 on the same page, so the client already handles it; the acting Admin already gets the acted role's view on every `/assessment` route (`admin/acts-as-reviewer` R1). The plain-Admin case (`e2e :288`) is untouched. Outcome: no breakage.

## 11. Premise Ledger

Count: 9 verified · 0 `UNVERIFIED`.
Blast-radius triggers: `live-path` (names the Approve → reason save action), `consumer` (changes the routes' accepted header and an exported function's matched paths).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Live path: Approve → dialog → `recordReason` → `POST …/ai-suggestions/:id/events` → interceptor `actingRoleFor` returns null for this URL (`client/src/app/core/api/acting-role.ts:58, 67-76`) → `AiSuggestionsController.record` (`ai-suggestions.controller.ts:90-103`, raw user) → `AiSuggestionsService.record` → `resolveForAi` → `aiAudienceOf` → `admin` → throw at `ai-suggestions.service.ts:140` | live-path | the cited lines; 403 `ASSESSMENT_READ_ONLY` seen on qatest 2026-12-07 (requestId `415f31f0…`) | ff8134f | DD-1/DD-3 patch code the Admin does not reach — High | — |
| P-2 | `resolveForAi` takes a `ReviewerCaller` and goes through `resolveMembership` | location | `server/src/assessment/assessment.service.ts:3217-3229` | ff8134f | DD-1 needs a service change — Low | — |
| P-3 | `resolveMembership` passes `user.actingRole` to `resolveAccess`, which gives an Admin one `byAdmin` row and ignores a non-Admin's acting role | location | `assessment.service.ts:3184-3191` (`admin`, `user.actingRole`); `scope.ts:80-112` doc "A non-admin's `actingRole` is ignored" | ff8134f | FR-2 non-Admin clause fails — High | — |
| P-4 | `effectiveRow` returns the `byAdmin` row on its round; `aiAudienceOf` maps ASSESSOR / LEAD_ASSESSOR → `reviewer`, TPB → `tpb`, PPU → `forbidden` | location | `scope.ts:309-318`; `ai-suggestions-rules.ts:39-62` | ff8134f | FR-1 / FR-2 role mapping wrong — High | — |
| P-5 | The usage row stores the effective role code, no user id | location | `ai-suggestions.service.ts:155-163` (`roleCode: audience.roleCode`, no user field) | ff8134f | The decision's "counts like an assessor" needs a data change — Low | — |
| P-6 | Consumers of the changed surfaces | consumer | `grep -rn "actingRoleFor\|RESULT_ROUTE" client/src --include=*.ts` → `acting-role.ts`, `acting-role.spec.ts`, `app.config.ts` (interceptor); `grep -rln "ai-suggestions" server/test --include=*.e2e-spec.ts` → `ai-suggestions`, `assessment-round-two-effective-role`, `assessment-round-two-ppu`, `assessment-round-two-tpb`, `assessment-round-two-view`, `ingestion-ai-jobs`, `openapi` (all but the first send no acting header; `openapi` pins codes, not headers — unaffected, run in the full e2e); service `list`/`record` callers: the controller only | 09ec19b | A consumer goes red unplanned — Low | `tasks.md` T-1, T-2 `Consumers` |
| P-7 | Off its round, `effectiveRow` drops the acting row (`acting.round !== facts.round` → `undefined`), so `aiAudienceOf` falls to `admin` | location | `scope.ts:313-316`; `ai-suggestions-rules.ts:59` | 09ec19b | FR-2 off-round scenario wrong; e2e fixtures on the wrong round — High | — |
| P-9 | `list` differs by audience only for TPB (marks); Admin and reviewer bodies are the same | location | `ai-suggestions.service.ts:98-105`; `test/ai-suggestions.e2e-spec.ts:288-305` | 09ec19b | T-1 `list` test cannot tell the fix apart — High | — |
| P-8 | The review page re-reads the AI list after the act-as pick is set, so the list call carries the header | location | `review-store.ts:331-343` (pick set before the view); `review-ai-hook.ts:80-92` (list loads on each view change) | 09ec19b | FR-1 sc.3 shows a stale Admin view — Low | — |

## 12. Budget (Step 2.4)

| Measure | Expected |
|---|---|
| Tasks | 2 (T-1 server, T-2 client) — parallel-safe |
| LOC | ~20 production (+ ~10 doc/comment lines) + ~150 test — sized from the gates (KZ-auth--user-management--core-2): e2e acting Assessor `validated_above_ai` + stored `roleCode`, acting Assessor `shown`/`copied`/`comment_saved`, acting TPB `list` marks, acting PPU `list` 403, acting Lead (round 2), acting TPB (round 2), acting PPU, off-round acting Assessor, non-Admin header; server unit (controller passes the caller); client spec (AI routes tagged, other result not) |
| Review rounds | 1 per task (2), margin 1 |

## 13. Risks / Rollback

- Metrics mix by design (decision 2026-12-07). Rollback: revert the branch merge; the 403 returns, no data to undo.
