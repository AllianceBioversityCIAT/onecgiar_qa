# Requirements — IRL/IUL reason check reads the level, not the option id

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-reported-level` |
| Type | Bug |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite · Bug Mode |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-04); approach changed at specify, see below |
| Approach decision | Santi, 2026-12-04: "Hotfix + level from the label" (client only). The proposal's Option A was dropped because the AI view schema is the AI worker's vendored contract (`server/src/ai-suggestions/contract/manifest.json`, enforced by `server/src/ai-suggestions/ai-contract.spec.ts:37-43`). |

## Executive Summary

The Review page reads the raw Reporting value of IRL / IUL (an option id, e.g. `13`) as the level. It then asks for a reason that is not needed, and the reason POST is always refused (the API accepts 0–9 only). The fix reads the level from the option's label. When no 0–9 level can be read, it does not ask, so the field validates directly.

## Glossary

| Term | Meaning |
|---|---|
| Option id | The id Reporting sends as the value of a list field (`field.value`) |
| Option label | Its text in `field.labels[<list>][<id>]` |
| Reported level | The 0–9 IRL / IUL level the result reports |

## System Context & Scope

- Today the level is `levelOf(field.value)` (`client/src/app/pages/workspace/review/ai/review-ai-hook.ts:128`, `ai-reason.ts:33-37`).
- The API refuses `validatedLevel` outside 0–9 (`server/src/assessment/dto/ai-suggestion-event.body.ts:92-96`), and it refuses any level other than the stored `reportedValue` (`server/src/assessment/ai-suggestions-rules.ts:331`).
- List fields carry their labels as `labels: { <list>: { <id>: <label> } }` (`client/src/app/core/api/assessment.models.ts:199, 314`).
- The IRL / IUL label text carries the level number — `UNVERIFIED — confirm at source before relying on it`.
- In scope: the client reason check for IRL / IUL. Out of scope: the server, the AI contract, the FR-11 counts, and the dialog's design.

## Stakeholders / Personas

Assessors and Lead Assessors (the ones blocked today); Admin (reads FR-11).

## Functional Requirements

### FR-1: The reported level comes from the option label

The system SHALL read the reported level from the field's option label when the field has labels, and from the raw value only when it has none.

#### Scenario: Screenshot case — id 13, level 2, AI 2

- GIVEN IRL with value `13`, a label carrying level 2, and an available AI suggestion of level 2
- WHEN the reviewer clicks Approve (or Check all)
- THEN the field is validated with no reason dialog
- BUT it must NOT read `13` as the level

#### Scenario: Real gap — label level 5, AI 2

- GIVEN IRL with a label carrying level 5 and an AI level of 2
- WHEN the reviewer clicks Approve
- THEN the dialog says "The reported level 5 …" and Save sends `validatedLevel: 5`
- AND IT MUST send only an integer 0–9

#### Scenario: No labels (kept behavior)

- GIVEN IRL with value `6`, no labels, and an AI level of 3
- WHEN the reviewer clicks Approve
- THEN the dialog asks, as today

### FR-2: No readable level → no reason asked (hotfix)

When no 0–9 level can be read (the label has no level number, the id has no label, or the value is out of range), the system SHALL validate the field without asking for a reason.

#### Scenario: Unreadable label

- GIVEN IRL with value `13` and a label with no level number
- WHEN the reviewer clicks Approve
- THEN the field is validated with no dialog
- BUT it must NOT fall back to the raw id `13`

## Non-Functional Requirements

- NFR-1: Client only. No change under `server/` or to `server/src/ai-suggestions/contract/**`.
- NFR-2: `npx ng build` is green (strict types).

## Defect Classes And Gates

| Defect class | Gate |
|---|---|
| Wrong level parsed (id read as level, label not parsed, out-of-range accepted) | Unit tests in `ai-reason.spec.ts` (`npx ng test`) |
| Dialog shown or not shown wrongly on Approve / Check all | Component tests in `review-view.spec.ts` |
| Type error the test runner does not catch | `npx ng build` |
| The label level differs from the worker's stored `reportedValue`, so the server still refuses | **No automated check** (worker repo is external). Substitute: a manual check on TEST at the HITL pause (Santi: one result with a real gap, the POST returns 2xx). |

## Requirement ID Index

| ID | Title | Tasks |
|---|---|---|
| FR-1 | Reported level from the option label | T-1, T-2 |
| FR-2 | No readable level → no reason asked | T-1, T-2 |
| NFR-1 | Client only | T-1, T-2 |
| NFR-2 | Build green | T-2 |
