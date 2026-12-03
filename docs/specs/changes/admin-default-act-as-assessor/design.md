# Admin opens results acting as Assessor by default — Design

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/admin-default-act-as-assessor` |
| Depth | Lite |
| Requirements | `requirements.md` (approved 2026-12-03) |
| Stack | Angular (`client/package.json`) → angular-developer · no backend |
| Status | Approved — Phase 2 (Santi, 2026-12-03) |

## Executive Summary

Drop the grant condition from the F-035 auto-pick so every Admin opens as the round's offered reviewer role, keep the round order and the "Read only" behavior as they are, and update the Admin banner copy on the results list. No server, API, or data change.

## Architecture Overview

Unchanged. Open flow: review route → `ReviewView` → `ReviewStore.load` → auto-pick → `ActingRoleState.set` → interceptor adds `X-Acting-Role` → view read again → painted.

## Extended Directory Structure

| File | Change |
|---|---|
| `client/src/app/pages/workspace/review/review-store.ts` | auto-pick no longer needs assignments; comment updated |
| `client/src/app/pages/workspace/review/review-store.acting.spec.ts` | F-035 cases rewritten for "any Admin" |
| `client/src/app/pages/workspace/results/results.mapper.ts` | `admin_read_only` banner copy (FR-4) |
| `client/src/app/pages/workspace/results/results.mapper.spec.ts` | exact-text assertion for the Admin banner |

## Data Model · API Design · Backend Module Design · Shared Contracts

n/a — front-only; the server already offers `actingRoles` and accepts `X-Acting-Role`.

## Frontend / UX Component Architecture

No new component. The "Act as" picker (`admin-role-picker.ts`) already reflects the store's `actingRole`. Only the preselected option changes, plus one banner string. No layout change.

## Design Decisions

| DD | Decision | Req |
|---|---|---|
| DD-1 | The auto-pick (`ownActingRole`) keeps its guards — server reads `admin_read_only`, no `actingRole` yet, role is offered — and its round order (`OWN_ROLES_BY_ROUND`), and **drops the `holds(role)` grant check**. Its assignments parameter goes away; the caller in `load` stops reading the session's assignments. Rename to reflect it (e.g. `defaultActingRole`). | FR-1, FR-3 |
| DD-2 | The auto-pick stays only in `load` (open), never in `reload`, so "Read only" sticks for that result until it is opened again. | FR-2 |
| DD-3 | TPB / PPU stay out of the default list. | FR-1 BUT |
| DD-4 | Replace the Admin banner string with the FR-4 text exactly; the other three strings untouched. | FR-4 |

**Rejected:** remembering the last pick (proposal Option B), a per-user setting (Option C) — see `proposal.md` § 9.

### Reversion challenge (Step 2.3) — DD-1 removes the grant guard

*What does removing it break?* (1) The tests that pin "a pure Admin still reads only" and "a grant for another type does not count" (`review-store.acting.spec.ts:145`, `:152`) — expected, rewritten in T-1. (2) Admin edits become real reviewer actions by default and step dates do not stop them — accepted by Santi (proposal R1). (3) A result offering only TPB/PPU — unchanged, still Read only (`review-store.judge.spec.ts:203` uses `['TPB']`; stays green). No unaddressed breakage.

## Premise Ledger

Count: 5 verified · 0 UNVERIFIED.
Blast-radius triggers: `live-path` (user action "open a result"), `consumer` (exported `ownActingRole` renamed; banner string changed). `shared-state` none apply — `ActingRoleState` semantics unchanged; only who sets it on open.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Opening a result reaches the auto-pick: `ReviewView` calls `store.load`, which calls `ownActingRole` when there is no pick | live-path | `review-view.ts:288` → `review-store.ts:331-333` | c91ae1e | DD-1 targets the wrong place (High) | — |
| P-2 | The only gate keeping a pure Admin read only is `holds(role)` | location | `review-store.ts:1044-1049` | c91ae1e | DD-1 insufficient (High) | — |
| P-3 | `reload` (used by "Read only") never re-runs the auto-pick | location | `review-store.ts:962-973` (no call to `ownActingRole`) | c91ae1e | FR-2 breaks; DD-2 needs a flag (High) | — |
| P-4 | `ownActingRole` readers: only `review-store.ts` and `review-store.acting.spec.ts` | consumer | `grep -rln "ownActingRole" client server --include=*.ts` (excl. node_modules) → 2 files | c91ae1e | T-1 misses a caller (Low) | — |
| P-5 | The Admin banner string is read by `results-view.ts:306` via `readOnlyText`; only `results.mapper.spec.ts` tests `readOnlyText`; no e2e pins the text (`sp-result-page.ts` has its own unrelated `readOnlyText`) | consumer | `grep -rn "results open read only\|readOnlyText" client --include=*.ts --include=*.html` → mapper:99, results-view:14/306, mapper.spec:2/126-127, sp-result-page:103/251 | c91ae1e | T-2 misses a pin (Low) | — |

## Budget (Step 2.4)

| Tasks | LOC | Review rounds |
|---|---|---|
| 2 | ~60 (≈10 prod, ≈50 tests) | 2 |

Matches Lite.
