# Requirements — Round-2 fields of a result that changed type

## Document Control

| Field | Value |
|-|-|
| Spec Path | `bugfix/round-two-type-change-updated` |
| Type | Bug (Bug Mode) |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite (Bug Mode) — one stored-data repair keeps it above a one-task fix |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 21-dic-2026) |
| Owner | Santi |

## Executive Summary

When a result changes type between round 1 and round 2, QA must record which fields changed, as it already does for a result that keeps its type. Every reader then agrees: the "Updated" tag, Before/Now, "Not changed since round 1", and the round-1 green that round 2 carries. Rows already loaded with the old rule are repaired once, on their own.

## Glossary

| Term | Meaning |
|-|-|
| Type change | The round-2 membership's result type differs from the previous membership's (`policy_change` → `other_output`) |
| Changed fields | The list stored on a round-2 membership naming the keys whose value differs from the previous load |
| Carried green | A core field green in round 1, uncommented and unchanged, read as green in round 2 without a new mark |
| Legacy row | A round-2 membership stored with only the type marker (`["result_type_key"]`) |

## System Context & Scope

- Today a type change stores only the type marker and compares no values (`server/src/ingestion/load-runner.ts:697-698`), so no field reads as changed (`server/src/assessment/assessment-view.ts:835`) and a changed field can be carried green (`server/src/assessment/assessment.service.ts:912-918`).
- Seen on qatest result 10336, timeline 63: five fields changed, all `updated: false` (read 21-dic-2026, `GET …/assessment?round=1|2`).
- In scope: the loader's type-change rule, a one-time repair of legacy rows, the front "Not changed" guard.
- Out of scope: which results enter round 2, the 96-key CHECK, any new UI.

## Stakeholders / Personas

| Who | Needs |
|-|-|
| Lead assessor (step 3), TPB (step 4), PPU (step 5) | To see exactly which fields the program changed |
| Santi (owner), Cris (PROD) | A repair that needs no manual step on TEST or PROD |

## Functional Requirements

### FR-1: A type change records the fields that changed

The loader SHALL store, for a round-2 membership whose type changed, the type marker plus every key of the new snapshot whose value differs from the previous snapshot or is absent from it.

#### Scenario: The 10336 case
- GIVEN a round-1 membership of type `policy_change` with Result level Outcome
- WHEN a round-2 load brings the same result as `other_output` with Result level Output
- THEN the stored changed fields hold `result_type_key` and `general.result_level`
- AND every other key whose value differs (Result type, the changed ToC keys) is listed too
- BUT it must NOT list a key the new snapshot does not have (a field only the old type had)
- AND IT MUST stay within the 96-key limit; a list that would pass it is stored as the type marker alone and logged with ids only
- AND IT MUST NOT fail the load when the earlier snapshot is missing on a type change: the marker alone is stored and logged with ids only (today's outcome)

#### Scenario: Same type unchanged
- GIVEN a round-2 load of a result whose type did not change
- THEN the changed fields are computed exactly as today (same hash → empty; otherwise the per-key diff)

### FR-2: Every round-2 reader follows the stored list

With FR-1's list, the round-2 view SHALL mark each listed field `updated`, carry its previous value (Before/Now), and never carry a listed field's round-1 green.

#### Scenario: Updated and Before/Now
- GIVEN the 10336 round-2 membership after FR-1 or FR-3
- WHEN the Lead opens the result
- THEN Result level reads `updated: true` with previous value Outcome
- AND the accepted round-1 comment does not say "Not changed since round 1"

#### Scenario: No carried green on a changed field
- GIVEN a core field green and uncommented in round 1 whose value changed with the type
- WHEN round 2 computes its state
- THEN the field is not carried green
- BUT a core field green and uncommented in round 1 whose value did not change MUST still be carried green

### FR-3: Legacy rows are repaired once

The server SHALL, on start and without blocking it, recompute the changed fields of every legacy row from its two snapshots, with FR-1's rule.

#### Scenario: Repair
- GIVEN a legacy row whose two snapshots exist
- WHEN the server starts
- THEN the row holds FR-1's list
- AND the next start does not read it again (only a row whose list is still the marker alone, an overflow, is read again; the end-of-run log counts it)
- BUT it must NOT overwrite a row whose changed fields are no longer exactly the type marker (a load wrote it meanwhile)
- AND IT MUST leave a row whose snapshot read fails unchanged, logged with ids only, and retried on the next start

### FR-4: The front never says "Not changed" when the value changed

The round-2 card SHALL show "Not changed since round 1" (and the accepted-unchanged alert) only when the field is not `updated` AND the value when commented equals the value now. A value copy that was cut for size cannot prove a change, so it keeps today's rule (the server's `updated` decides).

#### Scenario: Server still says not updated
- GIVEN an accepted round-1 comment whose value then (Outcome) differs from the value now (Output)
- AND the field arrives with `updated: false`
- THEN the card does not say "Not changed since round 1" and the field shows no accepted-unchanged alert
- BUT an accepted comment whose value then equals the value now, on a field not `updated`, MUST still say it
- AND IT MUST still say it for a long value whose copy was cut, on a field not `updated`

## Non-Functional Requirements

| ID | Requirement |
|-|-|
| NFR-1 | A request that writes (sign-off, decisions) still reads no DynamoDB; the fix lives in the stored list |
| NFR-2 | Logs carry ids only, never values (project NFR-5) |
| NFR-3 | No schema change and no migration |

## Defect classes and their gates

| Defect class | Gate |
|-|-|
| Wrong changed-key list on a type change (FR-1) | `load-runner.spec.ts` regression, `cd server && pnpm test` |
| A reader ignores the list (FR-2: updated, previous, carried green) | `assessment` service/view specs, `pnpm test` |
| Repair overwrites a fresh row or loops (FR-3) | backfill spec on the generated SQL and the conditional write, `pnpm test` |
| Front note shown on a changed value (FR-4) | `review` mapper spec, `cd client && npx ng test` |
| Type errors the runner erases | `pnpm build` (server) and `npx ng build` (client) |
| The real 10336 card on TEST | No automated check reaches TEST data: HITL walk on qatest after the dev deploy |

## Requirement ID Index

| ID | Title |
|-|-|
| FR-1 | A type change records the fields that changed |
| FR-2 | Every round-2 reader follows the stored list |
| FR-3 | Legacy rows are repaired once |
| FR-4 | The front never says "Not changed" when the value changed |
| NFR-1…3 | No DynamoDB on writes · ids-only logs · no schema change |
