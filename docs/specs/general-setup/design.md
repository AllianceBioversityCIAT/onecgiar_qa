# Template — `design.md`

> Format source for every spec's `design.md` (`/akili-specify` Phase 2). Extends `docs/trd/trd.md`; never contradicts it without an ADR-style decision here **and** a TRD update proposal.

## Conventions

| Item | Rule |
|---|---|
| Backend placement | One NestJS module per domain under `server/src/<module>/` (TRD § 4); persistence behind repositories (Drizzle in `server/src/database/drizzle/schema/`, ElectroDB entities in the DynamoDB layer) |
| Frontend placement | Lazy route per feature under `client/src/app/pages/<feature>/`; reuse `client/src/app/spartan/` and `client/src/app/ui/` first |
| Tokens | Only tokens from `docs/ux-ui/design.md` § 7; new tokens are a design decision. When the design bans a token or sets a contrast floor for the feature, grep each reused component from `client/src/app/ui/` and `client/src/app/spartan/` for it; a hit is a scope decision made before approval |
| API | `/api/v1/...`, error envelope and cursor pagination (TRD § 6) |
| Decisions | Each non-trivial decision: issue → decision → alternatives → consequence, tied to FR/NFR IDs. A decision that reuses an existing column or field for a second meaning (lease as backoff, status as flag) names every requirement that must tell the two meanings apart and how it still can; if none can, it says so before approval |
| Premise Ledger | Row shape, classes, triggers, citation rules and absent-values are defined **once** in `/akili-specify` Step 2.2 (*Premise Ledger* block). This template only reserves the section; it does not redefine them |
| Values from another source | A view that shows a value the snapshot does not hold (a live Reporting read) names, in a Premise Ledger row, where that value's display labels come from |
| Shared writes | When a change adds a caller or role to a write that is deduplicated or feeds metrics (unique key, once-per-step row), the ledger lists the key and every path that now reaches the write — including default entries such as the Admin's automatic act-as (F-035) — and states whose row wins |
| `live-path` premises | A `live-path` premise cites every step that can refuse or filter the request **before** the cited line (guards, scope or timeline resolution, status filters), not only the forward call chain; a scenario that needs a state one of those steps rejects is flagged at specify time |
| Late decisions | When an open question is decided after requirements are approved, the edit that folds it into the design lists every requirement BUT / AND IT MUST clause and DD on the same window or state, and states that the new text does not contradict them. (changes/move-ahead-early) |
| Reversion challenge | A clause that keeps existing tests 'unchanged' while a behavior is reverted MUST cite a grep for the tests whose fixtures reach the reverted path (not only the tests named for it), and list every hit as kept or updated |
| Removed UI controls | When a change removes or hides a UI control, list what the user could reach only through it (content, links, server paths) and say where each one lives after the change (KZ-changes--round-one-finish-all-fields-2) |
| New values in existing columns | When a design writes a new value into an existing column, list every reader of that column (file:line) with the requirement that governs it; a reader under a 'sees X unchanged' requirement needs a mapping or a new column, decided in the design |
| Budget | The `**Budget (tripwire):**` line that closes § 10 derives the test-LOC estimate from the requirements' defect-class gates (one suite per gate: role × route matrices, concurrency fakes, log spies, contract fixtures, router tests through the real `appConfig`), not from a production-to-test ratio |

## Skeleton

```markdown
# <Spec title> — Design

## 1. Document Control
| Spec path | Requirements | Status | Last updated |
|---|---|---|---|

## 2. Executive Summary

## 3. Architecture Overview
<Where this sits in the TRD container view; a component diagram with legend only when the module is complex.>

## 4. Extended Directory Structure
<Tree of new/changed paths in server/ and client/.>

## 5. Data Model
<MySQL tables (columns, keys, indexes, migration name) and/or DynamoDB entities (pk/sk/GSI). Immutability and dedupe rules.>

## 6. API Design
| Method | Path | Roles (scope) | Request | Response | Errors |
|---|---|---|---|---|---|

## 7. Backend Module Design
<Controllers, services, ports, adapters; state transitions; jobs; error mapping.>

## 8. Frontend / UX Component Architecture
<Routes, components (atomic breakdown), state (signals/resources), UI states, tokens used.>

## 9. Shared Contracts or Package Extensions
<DTOs mirrored in client/; Reporting contract changes; env vars added to server/.env.example.>

## 10. Design Decisions
| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|

## 11. Premise Ledger
<Count line>
<Trigger line>
<Table per /akili-specify Step 2.2 — or `Premise Ledger: none — <reason>`. Never omit the section.>
```
