# Round 2 sync guard: never let the Lead step open empty without telling anyone — Proposal

| Field | Value |
|---|---|
| Spec Path | `docs/specs/changes/round-two-sync-guard` |
| Slug | `round-two-sync-guard` — derived from the free-text argument (name given in the brief's branch) |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → nestjs, nestjs-data, nestjs-testing · Angular 22 (`client/package.json`) → angular-developer |
| Approval Mode | gated |
| Branch | `feat/round-two-sync-guard` (from `origin/staging` 26bf719b). Flow: `-dev` copy → `dev` (qatest) → `staging` with Yeck's OK |
| Owner | Santi |
| Source | Santi + Héctor meeting, 2026-12-19; Miro "QA process 2026", table "Round 2 actions", item **R2-2 "Prevent an empty review"**, Step 3, To build; "What to check" starts "Ask for scope and confirm sy[nc]…". No Jira ticket. |
| Related | `changes/round-two-move-existing-only` (catch-up, PR #29), `changes/round-two-core-comments-only` (PR #30), `changes/move-ahead-early` (step 2 → 3), round-1 banner redirect (staging 1e3a1f4d, PR #31 — **not** repeated here) |
| Off limits | `client/src/app/pages/workspace/review/**` (tooltips session, already in dev) |

## 1. Intent

When the Lead step (step 3, QA round 2) is open, or about to open, and nothing has been brought into round 2, **the platform says so**: to the QA Admin, with the existing button to fix it, and to the Lead, so an empty list never reads as "the platform does not work". Héctor's principle: the platform controls the process, not the person. Whether it should also **block** the step is a business decision (§ 10, Q-1).

## 2. Problem / current behavior

**How round 2 gets its results today**

- Steps open by date, computed on read; there is no "open round" button (`server/src/admin-config/timelines/timeline-view.ts:79-87`; front `client/src/app/pages/workspace/cycle/cycle.logic.ts:71-82` `stepState`).
- The only hold is for **step 1**: a timeline whose step 1 opened with no load reads `waiting_for_load` ("Waiting for results") and every step stays `upcoming` (`timeline-view.ts:62-66, 76-77, 101-108`). Nothing similar exists for round 2: once step 1 had a load, step 3 opens on its date whether or not anything entered round 2.
- Results enter round 2 three ways, all manual: the round-2 load ("Load results into QA round 2", `cycle.logic.ts:421`, `loads.controller.ts:210`), the early move from the step-2 card (`changes/move-ahead-early`), and the catch-up strip on the Lead card while step 3 is in progress (`cycle.logic.ts:392` `catchUpApiId`, `early-ready-strip.ts`, drawer `cycle-view.html:308-319`, server `loads.controller.ts:174` `early-readiness`).
- The catch-up strip shows only on the **Cycle** page, only on the Lead card, and only once step 3 is `active` (`cycle.logic.ts:392`). Its `moved` count covers results moved early, **not** a normal round-2 load (`server/src/ingestion/early-readiness.ts:196, 217-218`).

**Where step 3 can be "open and empty"**

| # | Case | What the Admin sees today | What the Lead sees today |
|---|---|---|---|
| E-1 | Step 3's date arrived; no round-2 load, no move, no catch-up | Cycle: Lead card "In progress" plus the catch-up strip "N groups ready · Bring into round 2" (`early-ready-strip.ts:58-79`). Overview: "Lead step open / Closes …", no warning (`overview-live.ts:267-288`) | Results list with no round-2 row. Exactly what shows (round-1 rows read-only, or "No results yet" `results-view.html:114-121`) — `UNVERIFIED — confirm on qatest with a Lead account` |
| E-2 | Partial sync: only some cells / the pilot scope brought in | Strip still offers the remaining ready groups and "N not resubmitted in this timeline" | Only the brought-in results; nothing says more may come |
| E-3 | Results resubmitted **after** the sync | The strip shows them as ready again, but only if the Admin goes back to Cycle (it reads fresh on mount, `early-ready-strip.ts:183-193`) | Nothing changes until the Admin acts |
| E-4 | Correctly empty: no candidate (e.g. every returned result had only non-core comments, `changes/round-two-core-comments-only`) | Strip "Nothing left to move" (`early-ready-strip.ts:80-82`) | Same empty list as E-1 — indistinguishable from a forgotten sync |
| E-5 | Before the date: step 3 opens tomorrow and nothing is in round 2 | Step-2 card strip "Move ahead early" (only for fully-resubmitted groups); nothing on the Lead card | n/a (step not open) |

The core gap: **nobody is told**. The Admin has to remember to look at one strip on one card; the Lead cannot tell E-1 (forgotten) from E-4 (nothing to do).

## 3. Proposed outcome

- **Admin:** from the day before step 3 opens until it closes, a timeline with no results in round 2 (or with results still ready to bring in) shows an amber notice on the Lead card **and** on Overview, with the existing "Bring into round 2" / "Load results into QA round 2" action. The scope choice and confirmation stay in the existing drawer (that covers the Miro's "ask for scope and confirm sync").
- **Lead:** when step 3 is open and they have no round-2 result, the Results page says *"The QA Admin has not brought results into Round 2 yet."* instead of an empty or misleading list. When the timeline really has nothing for round 2 (E-4) it says so differently.

## 4. Scope

| In | Out |
|---|---|
| Amber notice on the Lead step card (Cycle) for E-1, E-2, E-3, E-5, reusing the catch-up strip and its drawer | The round-1 banner redirect (done, PR #31) |
| One line on Overview "Where each timeline stands" per affected timeline, linking to Cycle | Any change to who is a candidate (PR #30 rules stay) |
| Lead empty state on Results for step 3 with no round-2 rows | `pages/workspace/review/**` |
| Copy in English; specs for the new states | Automatic sync at step open (Héctor: manual stays; "no automatic" is also the move-ahead rule in `docs/qa-context.md`) |
| | A hard block on the step opening — only if Q-1 says so (Option C) |

## 5. Non-goals

- New screens, drawers or buttons: every action reuses an existing one.
- Notifications/e-mails to the Admin (could be a later idea).
- Changing step dates or the step-1 hold.

## 6. Affected users, systems, specs

- **Admin** (Mariagiulia): Cycle Lead card, Overview. **Lead assessors**: Results page.
- Front: `client/src/app/pages/workspace/cycle/` (`cycle.logic.ts`, `timeline-steps.ts`, `early-ready-strip.ts`), `overview/overview-live.ts`, `results/results-view.*`.
- Back: none for Option A/B if the existing reads are enough (see § 9); Option C touches `timeline-view.ts`, worklist and sweepers.
- Specs amended: `changes/round-two-move-existing-only` (strip states).

## 7. Visual reference

- Source: None (no mockup needed).
- Notes: reuses the existing amber "Waiting for results" tag (`cycle.logic.ts:338`, `qa-tag--warn`), the catch-up strip, and `qa-state-card` on Results. `/akili-specify` will sketch the three copy states.

## 8. Requirement delta preview

**ADDED**
- R-1 (Admin, Cycle): the Lead card warns when step 3 opens within 1 day or is open, and round 2 holds no result or results are ready to bring in; the warning carries the existing action.
- R-2 (Admin, Overview): the timeline row shows the same warning with a link to Cycle.
- R-3 (Lead, Results): step 3 open and zero round-2 rows in scope → "The QA Admin has not brought results into Round 2 yet." (E-1) or "No results need a Round 2 review in this timeline." (E-4).

**MODIFIED**
- The catch-up strip (`changes/round-two-move-existing-only`) gets an amber "nothing in round 2 yet" state instead of the neutral one.

- R-5 (non-regression, Santi 2026-12-19): the early moves are untouched. The step 2 → 3 move (`changes/move-ahead-early`), the step 1 → 2 move and the catch-up keep their rules, buttons, drawers and server paths; this change only reads. Results moved early count as "in round 2" (they are round-2 memberships, `early-readiness.ts:217-218`), so a timeline with early-moved results never shows the "nothing brought in" warning, and a Lead working moved results before step 3's date never sees the empty-state message. The amber state is added to the `catch-up` strip only, never to the `step-three` or `step-two` strips.

**OPEN**
- R-4 (only with Option C): step 3 does not open until the Admin brings results in or confirms "nothing to bring" — Q-1.

## 9. Approach options

| Option | What | Back (`server/`) | Size | Risk |
|---|---|---|---|---|
| **A — Tell the Admin** | Amber notice on the Lead card (reusing the strip) and on Overview, with the existing button | None if Overview reads the Admin worklist counter `roundTwoLead` (round-2 memberships, `worklist.store.ts:437-453`) or the readiness read per timeline. A tiny back add (`roundTwoCount` on the timeline read) if N reads per Overview are too many | ~1 day front (+ ~2 h back if the count is added) | Low |
| **B — A + tell the Lead** (recommended) | A, plus the Lead's Results empty state (E-1 vs E-4 wording) | Same as A. Telling E-1 from E-4 for a Lead needs one flag (any round-2 candidate left?) — the readiness read is Admin-only (`loads.controller.ts:115`), so ~2–3 h back to expose a yes/no on the worklist response | ~1.5 days total | Low; Results is not under `review/**` |
| C — Hold step 3 until synced | Like the step-1 hold: step 3 stays `upcoming` ("Waiting for results") until a round-2 load/move happens or the Admin confirms "nothing to bring" with scope | Yes: `timeline-view.ts` hold rule, `hasLoad` per round, worklist writability, step-close sweeper, the TPB/PPU dates after a held step | ~3–5 days + qatest walk | **High**: dates stop meaning what the calendar says; the step-close sweeper and the step-2 close interact; business decision (Q-1) |

## 10. Recommended approach

**Option B.** It closes both halves of Héctor's complaint — the Admin is told and handed the button, the Lead is told it is not a bug — with no new screen and no new rule. It reuses the strip, the drawer (scope + confirm), the amber tag and the state card. Option C can follow later as its own spec if Mariagiulia/Ángel decide the platform must block (Q-1); B's notices stay useful under C.

## 11. Risks, dependencies, open questions

- **Q-1 (Mariagiulia / Ángel — business):** must step 3 be **blocked** from opening until the Admin syncs or confirms "nothing to bring"? If yes, what happens to step 3's close date while held, and to step 4/5? Decides Option C. Not decided here.
- **Q-2 (Mariagiulia):** for E-2/E-3 (partial sync, late resubmissions), warn only while round 2 is empty, or whenever results are ready to bring in? Recommendation: amber when empty, neutral "N ready to bring in" otherwise.
- **Q-3 (Mariagiulia):** how early to warn before step 3 opens — 1 working day? (team does not count weekends).
- **Verify on qatest:** what a Lead sees in step 3 with no round-2 rows (E-1 row of the table is UNVERIFIED).
- **Overview cost:** one readiness read per timeline may be heavy; decide in design between the worklist counter and a small back field.
- KZ-ingestion--timeline-sync-2: any test pinning the strip's current neutral states is owned by this change.
- KZ-changes--round-one-finish-all-fields-2: no control is removed (n/a), noted for design.
- No local DB: any MySQL check happens on qatest.

## 12. Success criteria

- On qatest, with step 3 open and nothing brought in: the Admin sees the amber notice on Cycle and Overview and reaches the existing drawer in one click.
- A Lead in the same timeline reads "The QA Admin has not brought results into Round 2 yet." — never an unexplained empty list.
- After the Admin brings results in, both notices clear on the next read.
- E-4 shows the "nothing needs Round 2" wording, not the warning.
- Early moves unchanged (R-5): the existing move-ahead-early, step-two and catch-up specs stay green with no edit, and on qatest a timeline with results moved early to step 3 shows no warning.

**Decision:** Option B approved by Santi, 2026-12-19, on the condition that it does not affect the early moves (R-5).

## 13. Next step

```text
/akili-specify changes/round-two-sync-guard
```
