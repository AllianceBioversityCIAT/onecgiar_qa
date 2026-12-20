# Round 2: two ways to bring results in, shown side by side — Proposal

| Field | Value |
|---|---|
| Spec Path | `docs/specs/changes/round-two-bring-in-choices` |
| Slug | `round-two-bring-in-choices` — taken from the branch name the brief gives |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → nestjs, nestjs-data, nestjs-testing · Angular 22 (`client/package.json`) → angular-developer |
| Approval Mode | gated |
| Branch | `feat/round-two-bring-in-choices` (from `origin/staging`). Flow: `-dev` copy → `dev` (qatest) → `staging` with Yeck's OK |
| Owner | Santi |
| Source | Santi, 2026-12-20: follow-up of R2-2 (`docs/specs/archive/2026-12-20-changes--round-two-sync-guard/archive-summary.md` § 9, third item). No Jira ticket. No mockup. |
| Related | `changes/round-two-move-existing-only` (catch-up), `changes/round-two-core-comments-only` (core filter), archived `round-two-sync-guard` (RSG-R-6) |
| Off limits | `client/src/app/pages/workspace/review/**`; every file under `server/` |

## 1. Intent

Mariagiulia sees two ways to put results into Round 2 and does not know which to use. Both stay (Santi's decision). They will show **in one drawer, side by side**, each with one sentence that says what it does, how many results it would bring, and why it is greyed out when it is. The end screen will name the way that was used, instead of "Results loaded" for both.

## 2. Problem / current behavior (verified in code on `origin/staging`)

### What each way really does

| | A. "Bring into round 2" (catch-up) | B. "Load results into QA round 2" (sync) |
|---|---|---|
| Where it is | Button on the strip of the Lead card, only while the Lead step is in progress (`client/.../cycle/cycle.logic.ts:415` `catchUpApiId`; `timeline-steps.ts:170-171`) | `···` menu of the timeline card (`cycle.logic.ts:446-448`), opens `load-drawer.ts` |
| Server call | `POST timelines/:id/loads` **with** `earlyCells` (`server/src/ingestion/loads.controller.ts:210`, description) | Same route **without** `earlyCells` |
| Source of results | Only results **already in this timeline** (round-1 memberships); Reporting is read only to see if they were resubmitted (`early-readiness.ts:226-248` `earlyCandidateRoundOne`) | The Reporting Tool feed for the timeline's **whole scope**, every page (`loads.service.ts:421-434` preview, same rules as the run) |
| What it takes | Returned results resubmitted after the return, and results the step-1 close carried to the Lead (`early-readiness.ts:240-246`) — the returned ones **only with a round-1 comment on a core field** (`loads.store.ts:754-829`; carried ones are not filtered) (`loads.service.ts:715-721` `coreCommentsOnly: leadWindow`; `load-runner.ts:355` `coreCommentsOnly: run.catchUp`) | **New** results (not yet in this timeline), returned results resubmitted after the return **whatever their comments were**, and carried results (`load-rules.ts:161-227` `skipVerdict`: kinds `new`, `resubmitted`, `carried`) |
| What it leaves out | Not resubmitted ("waiting"), results with only non-core comments, results already in round 2, groups the Admin did not pick (`early-readiness.ts:240-246`; drawer copy `early-copy.ts:150-182`) | Returned and not resubmitted (`RETURNED_NOT_RESUBMITTED`), held by another timeline, already in this timeline, listed twice (`load-rules.ts:166-217`); plus the feed filters (not W1/W2, no lead program…, `load.copy.ts:5-16`) |
| Scope chosen by the Admin | Yes: groups (program × result type) picked in the matrix | No: the timeline's own scope, all of it (`load-drawer.ts:28-31`) |
| When allowed | Lead step in force and in progress, last step not closed, cycle open, step-1 close reached every round-1 result (`early-readiness.ts:65-102`, `inLeadWindow` 125-135; `loads.controller.ts:210` `LOAD_ROUND_ONE_OPEN`) | Any time until the last step closes; enters the round of the step in force, so round 2 during the Lead step (`load-rules.ts:65-74` `entryRound`); refused while the step-1 close has not reached every round-1 result (`LOAD_ROUND_ONE_OPEN`), while another load runs in the cycle (`LOADS_ALREADY_RUNNING`), or with no catalog (`LOADS_CATALOG_MISSING`) (`loads.controller.ts:194-208`) |
| Counts already available | Readiness matrix: per cell `resubmitted`, `carried`, `waiting`, `moved`, `ready` (`early-readiness.ts:181-205`) | Preview: `toLoad.total`, `new`, `resubmitted`, `carried`, `roundOneOpen`, `window` (`loads.service.ts:138-160`; `load-drawer.ts:96-125`) |
| End screen | Same summary drawer: early moves are followed as a normal load (`cycle-loads.ts:119`, `early-move.ts:38`) | Summary drawer, title `'Results loaded'` (`load-summary-drawer.ts:78`) |

### Consequences today

- **The two can bring different results for the same timeline.** B also loads resubmitted results whose round-1 comments were all on **non-core** fields — the ones Mariagiulia said must not reach Round 2 (`changes/round-two-core-comments-only` § 1). B also loads **new** results. A never does either.
- Order matters: after A, B still takes the new and the non-core resubmitted results; after B, A has nothing left (those results now hold a round-2 row, `early-readiness.ts:239`).
- When no group is ready and Round 2 is empty, the strip shows the amber notice with **no button** (`early-ready-strip.ts:87-93`), while B may still be possible from the menu.
- Both end on "Results loaded" (`load-summary-drawer.ts:78`), so the Admin cannot tell afterwards which way ran.

## 3. Proposed outcome

On the Lead card, one button opens one drawer, **"Bring results into round 2"**, with two cards side by side (stacked on a phone). Each card says what it takes, what it leaves out, how many it would bring now, and why it is disabled when it is. Choosing a card continues in the **existing** drawer for that way (matrix for A, preview for B), with no change to their rules. The end screen's title names the way used.

### Proposed copy (English, for approval)

**Drawer**
- Title: `Bring results into round 2`
- Subtitle: `There are two ways to fill round 2 for the Lead assessors. They take different results.`

**Card A — catch-up**
- Heading: `Bring back resubmitted results`
- What it does: `Takes only results already in this timeline that had a round-1 comment on a core field and were resubmitted in the Reporting Tool, plus results carried to the Lead. You choose the groups. No new result is loaded.`
- Count: `{N} results ready in {G} groups` · second line, when any: `{W} not resubmitted yet stay out`
- Button: `Pick programs and result types`
- Disabled, with the reason shown under the heading:
  - nothing ready: `Nothing to bring back yet: no result with core comments has been resubmitted.`
  - every other reason: the existing catch-up text (`unavailableText('catch-up', …)`, e.g. round 1 still open, last step closed).

**Card B — sync**
- Heading: `Load from the Reporting Tool`
- What it does: `Checks the Reporting Tool for this timeline's whole scope and loads everything that qualifies: new results, results resubmitted after a return (whatever their comments were, core or not), and results carried to the Lead.`
- Count: `{T} results: {new} new · {resubmitted} resubmitted · {carried} carried`
- Note, always on this card: `This also loads resubmitted results that only had comments on non-core fields.`
- Button: `Review and load`
- Disabled, with the reason:
  - round 1 still open: `{n} round-1 results have not been closed by step 1 yet, so round 2 cannot load.`
  - nothing to load: `Nothing to load right now: no submitted result in this timeline's scope qualifies.`
  - last step closed / cycle closed / no catalog / another load running: the existing load texts (`load.copy.ts`).

**End screen (summary drawer title)**

| Way | Title now | Title proposed |
|---|---|---|
| B, sync | Results loaded | `Results loaded from the Reporting Tool` |
| A, catch-up | Results loaded | `Resubmitted results brought into round 2` |
| Step 2 → 3 early move | Results loaded | `Results moved ahead to step 3` |
| Failed (any) | The load stopped | unchanged |

**Strip on the Lead card:** the button `Bring into round 2` stays and opens the new drawer. It also shows when no group is ready but card B can run, so the amber "nothing in round 2 yet" notice always points at an action.

## 4. Scope

| In | Out |
|---|---|
| New choice drawer with the two cards, counts and reasons (front, `pages/workspace/cycle/`) | Any file under `server/` |
| The catch-up strip's button opens it; button shown when only B can run | Who is a candidate, what each load takes, refusals (RCC, RTM, MAE rules) |
| Summary drawer title by way | The early-move matrix drawer and the load drawer internals (opened as they are) |
| Copy in English; specs for the new drawer and titles | `pages/workspace/review/**` |
| | Step 1 → 2 and step 2 → 3 early moves (their strips unchanged) |

## 5. Non-goals

- Picking one way for Mariagiulia or hiding either.
- Making B follow the core-comment rule (that is a server rule change — see Q-1).
- Notifications, new server fields, or counts of non-core results (not available without a server change).

## 6. Affected users, systems, specs

- **Admin** (Mariagiulia): Cycle view, Lead card.
- Front: `cycle/early-ready-strip.ts` (catch-up branch only), new `cycle/round-two-choice-drawer.ts`, `cycle/load-summary-drawer.ts`, `cycle/cycle-loads.ts` (carry the way into the finished load), `cycle/cycle-view.ts/.html` (wiring), `cycle/early-copy.ts` / `load.copy.ts` (texts).
- Back: none.
- Specs amended: `changes/round-two-move-existing-only` (strip entry), archived `round-two-sync-guard` RSG-R-6 (see § 11).

## 7. Visual reference

- Source: None. Reuses the drawer (`QaDrawer`), the tinted card of the load hero (`load-drawer.ts:105`), `qa-tag--warn`, and existing buttons. `/akili-specify` sketches the two-card layout (side by side ≥ sm, stacked below).

## 8. Requirement delta preview

**ADDED**
- R-1: One drawer shows both ways side by side, each with heading, one-sentence effect, current count, and a disabled state with its reason.
- R-2: Card A count = sum of `resubmitted + carried` of the ready cells of the readiness read; card B count = the preview's `toLoad`.
- R-3: Card B always states that it also takes non-core resubmitted and new results.
- R-4: The summary title names the way used (table in § 3).

**MODIFIED**
- The catch-up strip's button opens the choice drawer instead of the matrix drawer, and shows when only B can run (today: no button, `early-ready-strip.ts:87-93`).

**UNCHANGED (RSG-R-6 kept)**
- Every server rule, route and refusal; the matrix drawer and the load drawer as opened; the step-1 → 2 and step-2 → 3 strips.

## 9. Approach options

| Option | What | Size | Risk |
|---|---|---|---|
| **A — Choice drawer in front of the two existing drawers** (recommended) | New small drawer: two cards with counts and reasons; each continues into the existing drawer unchanged. Reads: the readiness (already read by the strip) + one preview call on open | ~1 day front + qatest walk | Low: the two drawers and their specs stay as they are |
| B — One merged drawer | Put the matrix and the preview inline in one drawer with a toggle | ~2–3 days | Medium: merges two large components (515 + 304 lines) and their suites |
| C — Copy only | Rename the menu item and add a line to each drawer | ~2 h | Does not meet "both visible in the same drawer" |

## 10. Recommended approach

**Option A.** It is the only one that shows both ways together without touching what either does. Each card is a doorway into a drawer that already works and is already tested.

## 11. Risks, dependencies, open questions

- **Q-1 (Santi / Mariagiulia — business):** B loads resubmitted results with **only non-core** comments, which Mariagiulia said must not reach Round 2. Keep B as it is with the warning on its card (this proposal), or change B to follow the core rule? Changing B is a server rule change — **stopped here as the brief asks**; it would be its own spec.
- **Q-2 (Santi):** the `···` menu item "Load results into QA round 2": keep it opening the load drawer directly (recommended: it also serves other steps), or open the choice drawer while the Lead step is in progress?
- **RSG-R-6 wording:** the catch-up's **rules and server path** stay unchanged; its **entry button** changes (it opens the choice drawer). Santi to confirm this reading before `/akili-specify`.
- **Card B cost:** the preview reads every feed page of the timeline (`loads.service.ts:400-434`). Read it only when the drawer opens, with the existing skeleton.
- **Telling catch-up from a step 2 → 3 move at the end screen:** a load item only says `early` (`loads.models.ts:108-109`), not which move. Plan: carry the kind from the flow that started it (`early-move.ts` knows its `kind`) into the followed load. `UNVERIFIED — confirm in design that every followed load is started in the same session` (a page reload shows no summary for an older load today — to confirm).
- **Carried results and the core filter (verified):** the core-comment condition applies to returned results only; carried results (still open with the step-1 not-finished mark) are candidates whatever their comments (`loads.store.ts:754-829`). Card A's sentence says so by naming them separately.
- KZ-ingestion--timeline-sync-2: strip tests that pin "no button when none ready" are owned by this change; list them in design.
- KZ-changes--round-one-finish-all-fields-2: no control is removed; the menu item stays (Q-2).
- KZ-changes--round-two-sync-guard-1: task Scope copies every "not touched" file in `cycle/`.
- No local DB: checks on qatest.

## 12. Success criteria

- On qatest, Lead step in progress: the Lead card opens one drawer with both cards, each with its count and, when greyed out, its reason.
- Card A's count equals the strip's ready count; card B's count equals the load drawer's preview total.
- Each card continues into today's drawer and the result is the same as today.
- The end screen says which way ran.
- Early-move and load suites stay green with no assertion edits beyond the strip's button pins.

**Decision:** Option A approved by Santi, 2026-12-20, with the recommended answers: Q-1 — B stays as it is, with the non-core warning on its card (no server change); Q-2 — the `···` menu item keeps opening the load drawer directly; RSG-R-6 — rules and server paths unchanged, the catch-up entry button opens the choice drawer.

## 13. Next step

```text
/akili-specify changes/round-two-bring-in-choices
```
