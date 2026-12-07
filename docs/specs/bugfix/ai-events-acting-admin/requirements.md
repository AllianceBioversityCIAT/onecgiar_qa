# An Admin acting as Assessor can save the IRL / IUL reason — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Status | Draft — awaiting Santi's approval |
| Type | Bug |
| Deliverable | software |
| AI Agent | no — the AI worker is untouched; this changes who may record usage of its output |
| Depth | Lite · Bug Mode |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-07, Option A) · decision in `docs/qa-context.md` (Santi, 2026-12-07) |
| Extends | `admin/acts-as-reviewer` (the acting role travels on the result's routes) · `assessment/ai-suggestions` (FR-8: only a reviewer's use is recorded) |
| Last updated | 2026-12-07 |

## 2. Executive Summary

An Admin who acts as Assessor (or Lead Assessor) on a result is treated as that reviewer on the AI routes too: the IRL / IUL reason saves, the field validates, and the usage counts in the AI metrics. An Admin with no acting role keeps reading only.

## 3. Glossary

| Term | Meaning |
|---|---|
| Acting Admin | A QA Admin who picked a reviewer role on one result's review page; the client sends it as `X-Acting-Role` |
| AI routes | `GET /timelines/:t/results/:r/ai-suggestions` (list) and `POST …/ai-suggestions/:id/events` (usage events) |
| Usage events | `shown`, `copied`, `comment_saved`, `validated_above_ai` |

## 4. System Context & Scope

Current behavior:

- The client sends `X-Acting-Role` only on the result's `/assessment` routes, comment withdraw/delete and quick comments, never on `/ai-suggestions` (`client/src/app/core/api/acting-role.ts:58-76`).
- The AI controller passes the raw user to the service on `list` and `record` (`server/src/assessment/ai-suggestions.controller.ts:66-72, 90-103`); the assessment controller uses `@ActingRole()` + `asCaller` (`server/src/assessment/assessment.controller.ts:30, 88-93`).
- With no acting role an Admin's AI audience is `admin` (`server/src/assessment/ai-suggestions-rules.ts:59`), and `record` refuses it with `ASSESSMENT_READ_ONLY` (`server/src/assessment/ai-suggestions.service.ts:140`).
- Seen on qatest 2026-12-07 (timeline 54, result 10208): acting Admin → 403; real assessor, same click → 204 (`docs/specs/bugfix/ai-reason-level-number/execution.md`, G-1).

In scope: the two AI routes, server and client. Out of scope: `aiAudienceOf`, the usage schema, `missing-reasons`, the dialog, usage lost before the fix.

## 5. Stakeholders

| Role | Need |
|---|---|
| QA Admin (coordinator, Santi) | Finish IRL / IUL reviews while acting as Assessor |
| AI metrics (FR-11) | Count the acting Admin's usage like an assessor's (decision 2026-12-07) |

## 6. Functional Requirements

### FR-1: The acting role reaches the AI routes

The system SHALL treat an Admin who acts as a reviewer role on a result as that role on the result's AI routes, exactly as on its assessment routes.

#### Scenario: Acting Admin saves the IRL reason (the reported bug)

- GIVEN an Admin acting as Assessor on a result whose IRL level number is 7 and whose available AI level is 5
- WHEN the Admin approves IRL and saves a one-line reason
- THEN the `validated_above_ai` event is accepted (204) and stored
- AND the IRL field is validated
- BUT it must NOT answer 403 `ASSESSMENT_READ_ONLY`

#### Scenario: Acting Admin's other usage events are recorded

- GIVEN the same acting Admin
- WHEN a `shown`, `copied` or `comment_saved` event is posted
- THEN it is recorded and counts in the AI metrics like an assessor's

#### Scenario: Acting Admin reads the AI chips as the acted role

- GIVEN the same acting Admin
- WHEN the review page lists the result's AI suggestions
- THEN it gets the AI list the acted role gets (TPB: with the copied marks; PPU: refused; Assessor / Lead: the same list as today)
- AND IT MUST send the acting role only for the picked result (another result's AI routes carry no header)

### FR-2: No acting role, or a non-reviewer role, stays read-only

#### Scenario: Plain Admin

- GIVEN an Admin with no acting role on the result
- WHEN a usage event is posted
- THEN the system refuses it with 403 `ASSESSMENT_READ_ONLY`, as today

#### Scenario: Admin acting as TPB or PPU

- GIVEN an Admin acting as TPB (or PPU) on a result of that role's round
- WHEN a usage event is posted
- THEN the system refuses it as it refuses a real TPB (or PPU) today
- BUT a non-Admin's `X-Acting-Role` must NOT change its access

#### Scenario: Acting role off its round

- GIVEN an Admin acting as a role whose round is not the result's round (e.g. Assessor on a round-2 result)
- WHEN a usage event is posted
- THEN the system refuses it with 403 `ASSESSMENT_READ_ONLY`, as the assessment routes treat the same Admin today

## 7. Non-Functional Requirements

| ID | Attribute | Requirement |
|---|---|---|
| NFR-1 | Contract | No change to the request or response bodies of the AI routes; the header is the only addition. An unknown header value is refused with 400 `VALIDATION_FAILED`, as on the assessment routes (already a documented 400 of both AI routes) |
| NFR-2 | Data | No schema change; no rewrite of past usage rows |
| NFR-3 | Build | Server `npm run build` and client `npx ng build` are green |

## 8. Defect Classes And Gates

| Defect class | Gate |
|---|---|
| Server ignores the acting role (the bug) | e2e in `server/test/ai-suggestions.e2e-spec.ts`: acting Admin `validated_above_ai` → 204 (red 403 before) |
| Acting role widens access too far (plain Admin, TPB, non-Admin) | Same e2e: plain Admin → 403; acting TPB → refused; non-Admin with header → unchanged |
| Client does not tag the AI routes, or tags another result's | `client/src/app/core/api/acting-role.spec.ts` (`npx ng test`) |
| Type error the runner misses | `npm run build` (server), `npx ng build` (client) |
| End-to-end on real data | No automated check across client + server together. Substitute: HITL on qatest — Admin acting as Assessor saves a reason on a 2+ gap IRL (timeline 54 or a new batch) |

## 9. Requirement ID Index

| ID | Title |
|---|---|
| FR-1 | The acting role reaches the AI routes |
| FR-2 | No acting role, or a non-reviewer role, stays read-only |
| NFR-1..3 | Contract, data, build |
