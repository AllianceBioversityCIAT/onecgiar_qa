# Proposal: move groups of results ahead to step 3 early

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/move-ahead-early` |
| Slug | `move-ahead-early` — derived from the free-text argument |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs, nestjs-auth, nestjs-data, nestjs-testing, nestjs-production · Angular (`client/package.json`) → angular-developer · Tailwind CSS (`client/package.json`) → tailwind-design-system |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-14, with the condition that current behavior keeps working unchanged (no filter and no early mark = today's behavior, proven by regression tests) |
| Source | Santi, 2026-12-14, after MG's Teams message: Step 2 of the December testing batch is late, and she wants to test Lead assessor, TPB and PPU on the SAAF (SP03) and S4I (SP09) results before Christmas. No Jira ticket yet |
| Owner | Santi (back end). Front: Yeck, from the mockup |
| Branch | `feat/move-ahead-early`, from `origin/staging` `a5045fd2` |
| Verified at | `origin/staging` `a5045fd2` |

## 1. Intent

Today a timeline moves from step to step only by its dates, and all its results move together. This change lets the QA Admin send **a group of results that is ready** to step 3 (QA round 2, Lead assessors) **before step 3's date**. The other results keep their dates.

A group is picked by science program, by result type, or by program × result type.

## 2. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| C1 | The round a load enters is set by the step in force on the timeline's dates. A round-2 load can start only once step 3 is in force | `server/src/ingestion/loads.service.ts:325-331` (`stepInForce`, `entryRound`) |
| C2 | A load takes the whole scope of the timeline. The server accepts no filter by program or result type | `client/src/app/pages/workspace/cycle/load-drawer.ts:28-30`; `server/src/ingestion/loads.controller.ts:182-188` (`_body` unused) |
| C3 | A round-2 load takes a returned result only when Reporting shows it submitted again after the return. A result the step-1 close marked not finished is carried to the Lead | `server/src/ingestion/load-rules.ts:180-210` |
| C4 | Once a result has a round-2 membership, its program can no longer respond on it, whatever the step dates say | `server/src/assessment/sp-view/sp-response.service.ts:173-176` |
| C5 | A Lead writes only while step 3 is `in_progress` by date. The TPB writes only while step 4 is in progress. The PPU has no date window (`dateBound: false`) | `server/src/assessment/scope.ts:396-430`; `server/src/assessment/role-steps.ts:35-66` |
| C6 | A later round-2 load on the step-3 date skips a result already taken in round 2 in the same timeline | `server/src/ingestion/load-rules.ts:194-197` |

So moving the step-3 date earlier would close step 2 for **every** program, which is what MG wants to avoid.

## 3. Proposed Outcome

- **See what is ready.** For a timeline in step 2, the admin sees per program × result type how many returned results are back (submitted again in Reporting, plus the not-finished ones carried to the Lead) and how many are still missing.
- **Move a ready group.** The admin picks whole groups (a program, a result type, or single cells) and moves them. The server runs a round-2 load **limited to those groups**, even though step 2 is still in force.
- **The Lead works on them now.** For a result moved early, the Lead can write before step 3 opens. The program can no longer respond on it (C4, unchanged).
- **The rest is untouched.** Step dates do not change. On the step-3 date the normal load brings in everything else and skips what already moved (C6, unchanged).

## 4. Scope

- Back end only: `server/`.
- A read route with the readiness matrix of a timeline (program × result type).
- An extension of the load start that accepts an optional group filter and an `early` round-2 mode while step 2 is in force. The load preview is unchanged.
- A mark on each membership that came in early, so the role gating (C5) can let the Lead write on it before step 3's date.
- A migration for that mark (next free number: **0022**).
- A short front contract (`front-contract.md` in `/akili-specify`) for Yeck.

## 5. Non-Goals

- The front end (Yeck, from the mockup).
- Moving from step 1 to step 2 early (Knowledge Products in round 1). This needs per-result visibility of round-1 comments and is a separate change.
- An automatic move when a group completes. This waits for MG's answer (Q2).
- Changing what makes a result "ready" (Reporting resubmission, C3).
- Undoing a move.

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| QA Admin | New action in Cycle (front by Yeck) |
| Lead assessor | Sees and reviews moved results before step 3's date |
| Program (SP view) | Can no longer respond on moved results (already true per result, C4) |
| TPB / PPU | TPB: see Q3. PPU: no change (no date window) |
| Reporting | Same calls as a normal round-2 load (feed + intake lock), on fewer results |
| Specs | Extends archived `ingestion--timeline-sync` (loads) and `escalation/round-2` (Lead gating) |
| Files | `server/src/ingestion/loads.*`, `load-rules.ts`, `server/src/assessment/scope.ts`, `role-steps.ts`, the membership schema, plus a new migration |

## 7. Visual Reference

- Source: Self-contained HTML mockup (Impeccable, code-led, made from the real Cycle tokens and components)
- Location: https://claude.ai/artifact/Bi67HUGzek6pWvjhXot3cr
- Notes: covers the ready strip on the step-2 card, the "…" menu item, the drawer (by program, by result type, program × type), the confirmation, and step 3 marked "Open early". **One wording change is needed:** the mockup calls a group ready when its comments are "answered". The server can only move results that were **submitted again in Reporting** (C3), so the front should say "resubmitted" instead.

## 8. Requirement Delta Preview

### ADDED Requirements

- A readiness matrix per timeline: for each program × result type, the returned results submitted again, the not-finished results to carry, the ones still missing, and the ones already moved.
- An early round-2 load, limited to the chosen groups, allowed while the `programs` step (step 2) is in progress and step 1 has closed for every round-1 result.
- A membership mark, "moved early" (who and when). For those memberships, the Lead's step counts as open from the move until step 3 closes.
- An audit record of each early move (who, when, which groups, how many results), in the load history.

### MODIFIED Requirements

- Load start accepts an optional group filter; readiness is a new read (the preview is unchanged). With no filter the start behaves exactly as today.
- The Lead write decision (`writeDecision`) accepts an early membership while step 3 is still `upcoming`.

### REMOVED Requirements

- None.

## 9. Approach Options

| Option | What it does | Cost | Risk |
|---|---|---|---|
| **A. Early load by group (recommended)** | Reuses the round-2 load, adds a group filter and an `early` mode, and marks the memberships so the Lead may write | About 2 days of back end, plus tests | Low: the load rules, Reporting calls and SP blocking are the ones in use today |
| B. Each result carries its own step | A per-membership step position that replaces the timeline-wide step for every role and view | 1–2 weeks | High: touches every role gate, list, counter and the Overview |
| C. Move the step-3 date earlier | No code | Zero | Closes step 2 for every program (rejected by MG's need) |
| D. A complementary batch for SAAF/S4I | No code | Zero | Not possible: a result already in a timeline cannot enter another (`ACTIVE_IN_OTHER_TIMELINE`, `load-rules.ts:165-174`) |

## 10. Recommended Approach

**Option A.** It is the smallest safe path. A move is a normal round-2 load restricted to the chosen groups, so the eligibility rules (C3), the Reporting lock and the SP blocking (C4) are the ones already tested. The new pieces are the group filter, the early window check and one membership mark that the Lead gate reads. The `dateBound` precedent for the PPU (C5) shows the pattern.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| Q1 | May a group move while some of its results are not back yet? **Decided: no**, only complete groups (Santi, 2026-12-14) | — |
| Q2 | Manual or automatic? **Decided: manual**, a QA Admin action (Santi, 2026-12-14) | — |
| Q3 | **Blocking for MG's goal.** Step 4 (TPB) opens on its own date (January in the mockup example). To test the TPB before Christmas, should the TPB also write on moved results as soon as the Lead escalates them, without waiting for step 4? Recommended: yes, the same early mark opens the TPB's window | MG / Santi |
| Q4 | Does the Overview or the progress drawer count moved results under step 3 or step 2? Recommended: step 3 | Santi / Yeck |
| R1 | `assessment.service.ts` and `assessment.store.ts` were in the 10-Dec work split with Yeck. F-061 and F-064 are merged to staging (`2901f450`, `a5045fd2`), so the split should have lapsed. Confirm with Yeck before touching them | Santi |
| R2 | Migration number 0022: check `server/drizzle/meta/_journal.json` on `origin/staging` before merging to `dev` | Santi |
| R3 | Testing needs the qatest deploy (no local DB). The pipeline runs the migration | — |
| R4 | A move cannot be undone. The confirmation must name the count and the groups | Yeck (front) |

## 12. Success Criteria

- On the December testing batch (step 2 open), the admin moves SP03 and SP09 and only their resubmitted results enter round 2.
- A Lead reviews a moved result the same day. A Lead on a result that was not moved still gets "step upcoming".
- SP01 and SP06 can still respond in step 2 until the step-2 date.
- On the step-3 date, the normal load brings in the rest and skips the moved results.
- With no filter, the load preview and start answer exactly as today (regression tests).

## 13. Next Step

```text
/akili-specify changes/move-ahead-early
```
