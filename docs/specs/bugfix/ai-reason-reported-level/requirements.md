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
| Pivot (G-1) | Santi, 2026-12-04: **"Solo hotfix"**. Gate G-1 showed that the TEST labels carry no level number (result 8565: `value: 16`, label `"Model/Early Prototype"`), so the level cannot be read from the label. A field with labels now gives no level, so no reason is asked. See `execution.md` § Pivot Record: T-1. |

## Executive Summary

The Review page reads the raw Reporting value of IRL / IUL (an option id, e.g. `13` or `16`) as the level. It then asks for a reason that is not needed, and the reason POST is always refused (the API accepts 0–9 only). The option label is only a name (e.g. "Model/Early Prototype"), so the level cannot be read from it either. The hotfix: when the field carries an option id (it has labels), no level is read and no reason is asked, so the field validates directly. Asking for the reason again needs the AI worker to expose the reported level (follow-up in `docs/ideas.md`).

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
- The IRL label text is a name with no level number: TEST, result 8565 (timeline 51), `innovation_dev.readiness_level` → `value: 16` (number), `labels: { readiness_levels: { "16": "Model/Early Prototype" } }` (captured 2026-12-04, G-1). IUL was not captured; the hotfix treats any field with labels the same way.
- In scope: the client reason check for IRL / IUL. Out of scope: the server, the AI contract, the FR-11 counts, the dialog's design, and asking the reason again for labelled fields (follow-up).

## Stakeholders / Personas

Assessors and Lead Assessors (the ones blocked today); Admin (reads FR-11).

## Functional Requirements

### FR-1: An option id is never read as the reported level

The system SHALL NOT read the reported level from the raw value when the field has labels (the value is an option id). It reads the raw value as a level only when the field has no labels, and only when it is one integer 0–9.

#### Scenario: Captured case — id 16 "Model/Early Prototype", AI 2

- GIVEN IRL with value `16`, labels `{ readiness_levels: { "16": "Model/Early Prototype" } }`, and an available AI suggestion of level 2
- WHEN the reviewer clicks Approve (or Check all)
- THEN the field is validated with no reason dialog
- BUT it must NOT read `16` as the level

#### Scenario: No labels (kept behavior)

- GIVEN IRL with value `6`, no labels, and an AI level of 3
- WHEN the reviewer clicks Approve
- THEN the dialog asks, as today

### FR-2: No readable level → no reason asked (hotfix)

When no 0–9 level can be read (the field has labels, the value is out of range, or it is not one number), the system SHALL validate the field without asking for a reason.

#### Scenario: Out-of-range value without labels

- GIVEN IRL with value `13`, no labels, and an AI level of 2
- WHEN the reviewer clicks Approve
- THEN the field is validated with no dialog
- BUT it must NOT send `13` as a level

## Non-Functional Requirements

- NFR-1: Client only. No change under `server/` or to `server/src/ai-suggestions/contract/**`.
- NFR-2: `npx ng build` is green (strict types).

## Defect Classes And Gates

| Defect class | Gate |
|---|---|
| Wrong level read (id read as level, out-of-range accepted) | Unit tests in `ai-reason.spec.ts` (`npx ng test`) |
| Dialog shown or not shown wrongly on Approve / Check all | Hook tests in `review-ai-hook.spec.ts`; `review-view.spec.ts` stays green |
| Type error the test runner does not catch | `npx ng build` |
| The dialog still opens on the real page | **No automated check** against TEST data. Substitute: a manual check on qatest at the HITL pause (G-2: Approve IRL on a result with labels → validated, no dialog). |

## Requirement ID Index

| ID | Title | Tasks |
|---|---|---|
| FR-1 | An option id is never read as the level | T-1, T-2 |
| FR-2 | No readable level → no reason asked | T-1, T-2 |
| NFR-1 | Client only | T-1, T-2 |
| NFR-2 | Build green | T-2 |
