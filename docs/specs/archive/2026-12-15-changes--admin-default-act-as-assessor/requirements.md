# Admin opens results acting as Assessor by default — Requirements

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/admin-default-act-as-assessor` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-03 — Option A) |
| Extends | `docs/specs/admin/acts-as-reviewer/` · F-035 (`0f9ab0a`) |
| Status | Approved — Phase 1 (Santi, 2026-12-03) |

## Executive Summary

Every QA Admin opens a result already acting as the round's reviewer role (round 1 Assessor, round 2 Lead Assessor) when the server offers it. Today only an Admin who also holds that grant does (F-035); a pure Admin lands on "Read only" and re-picks on every result.

## Glossary

| Term | Meaning |
|---|---|
| Act as | The Admin's role picker on the review page (Read only · Assessor · Lead Assessor · TPB · PPU) |
| Offered roles | `actingRoles` the server returns for this result (ADMIN only) |
| Pure Admin | A user with the ADMIN role and no Assessor / Lead Assessor grant |

## System Context & Scope

- Current: the auto-pick on open requires a grant for the result type (`client/src/app/pages/workspace/review/review-store.ts:1044-1049`, `holds(role)`); a pure Admin reads only (pinned by `review-store.acting.spec.ts:145`).
- "Read only" chosen in the picker re-reads the view without a new auto-pick (`review-store.ts:962-973`, `reload` does not call the auto-pick) — this stays.
- In scope: front only (review page store, results list Admin banner, and their tests). Out: server, remembering picks, TPB/PPU defaults.

## Stakeholders / Personas

| Who | Need |
|---|---|
| QA Admin (Mariagiulia) | Not pick "Act as: Assessor" on every result |
| QA business (Santi) | Accepted the risk that Admin edits are real reviewer actions by default |

## Functional Requirements

### FR-1: Admin opens as the round's reviewer role

The review page SHALL, on open, act as the first offered role in round order — round 1: Assessor, then Lead Assessor; round 2: Lead Assessor, then Assessor — for any Admin the server reads as `admin_read_only` with no role, whether or not the Admin holds a reviewer grant.

#### Scenario: Pure Admin, round 1
- GIVEN a pure Admin and a round-1 result that offers Assessor
- WHEN the Admin opens the result
- THEN "Act as" shows Assessor selected and the controls are writable
- AND IT MUST read the view for the role before painting it (no "Read only" flash)
- BUT it must NOT pick TPB or PPU, nor a role the result does not offer

#### Scenario: Pure Admin, round 2
- GIVEN a pure Admin and a round-2 result that offers Lead Assessor
- WHEN the Admin opens it
- THEN Lead Assessor is selected

#### Scenario: Nothing to act as
- GIVEN a result that offers no Assessor / Lead Assessor (e.g. only TPB, or none)
- WHEN the Admin opens it
- THEN it opens "Read only", with a single view read

### FR-2: Read only stays a choice

#### Scenario: Back to Read only
- GIVEN the Admin opened a result acting as Assessor
- WHEN they pick "Read only"
- THEN the view is read again and stays read only for that result
- BUT it must NOT auto-pick a role again until the result is opened again

### FR-3: Non-Admins unchanged

- Users the server already reads as a reviewer (not `admin_read_only`) get no pick from this rule.
- A pick still never travels to another result.

### FR-4: The Admin banner on the results list tells the truth

The results list banner shown to an Admin (`admin_read_only`) SHALL read exactly: *"You are viewing this timeline as an admin: results open as Assessor (Lead Assessor in round 2). Switch to Read only in Act as."*

#### Scenario: Admin opens the results list
- GIVEN an Admin on the results list of a timeline
- WHEN the banner shows
- THEN it shows the text above
- BUT it must NOT change the other banners (step upcoming / closed / no step)

## Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-1 | At most one extra view read per open (same as F-035) |

## Defect classes → gates

| Defect class | Gate |
|---|---|
| Wrong role / no pick / pick on non-Admin | Unit: `review-store.acting.spec.ts` (`cd client && npx vitest run src/app/pages/workspace/review`) |
| Type error from changed signature | `cd client && npx ng build` |
| Wrong banner text / other banners changed | Unit: `results.mapper.spec.ts` |
| Visual flash of Read only | Unit asserts 2 reads before `ready`; manual check on qatest at the HITL pause |

## Requirement ID Index

| ID | Title |
|---|---|
| FR-1 | Admin opens as the round's reviewer role |
| FR-2 | Read only stays a choice |
| FR-3 | Non-Admins unchanged |
| FR-4 | Admin banner on the results list |
| NFR-1 | One extra read at most |

## Decisions

- FR-4 added at the Phase 1 gate (Santi, 2026-12-03): update the Admin banner copy.
