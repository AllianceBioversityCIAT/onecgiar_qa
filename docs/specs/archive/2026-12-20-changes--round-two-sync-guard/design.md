# Round 2 sync guard — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-sync-guard` |
| Depth | Standard |
| Requirements | `requirements.md` (RSG-R-1..6, RSG-N-1..3) |
| Verified at | `f8de217e` (branch `feat/round-two-sync-guard` = `origin/staging` 26bf719b + proposal) |
| Judgment | Round 1 FAIL (C-1..C-5, S-1..S-3, `judgment.md`); this version carries the round-1 fixes |
| Stack skills | server: `nestjs`, `nestjs-data`, `nestjs-testing` · client: `angular-developer`, `impeccable-bridge` (notice copy and states only) |
| Backend lead | `nestjs-data` (two reads on existing paths; no migration, no endpoint) |

## 1. Executive summary

One fact travels from the server: **does this timeline hold any round-2 result?** — `roundTwoHasResults` (renamed from `hasRoundTwo`, which already means other things in step-reopen and the SP view, P-11). It is added to two reads the front already makes, and nowhere else:

- the Admin's timeline **list** `GET /cycles/:id/timelines` (Cycle + Overview), through one batched `EXISTS` on the existing loads port, only from `listByCycle` (not from create/edit/assign responses, C-3);
- every role's `GET /worklist/timelines` (Results), folded into the existing `findTimelines` statement like `movedEarly` (no extra statement, S-2).

The front combines it with what it already knows: the step state, the catch-up readiness (Cycle only), and the moves and loads it saw in this session (so a notice never outlives the action it asks for, C-4). No endpoint, migration, button, drawer or move changes.

## 2. Architecture overview

```mermaid
flowchart LR
  DB[(timeline_results<br/>entry_round = 2)] --> P[TimelineLoads.withRoundTwo<br/>one EXISTS, batched, list only]
  DB --> F[worklist findTimelines<br/>+ EXISTS, same statement]
  P --> A[GET /cycles/:id/timelines]
  F --> W[GET /worklist/timelines]
  A --> C[Cycle Lead card<br/>catch-up strip + reminder]
  A --> O[Overview lane]
  W --> R[Results status line<br/>assigned Lead]
  S[session state<br/>earlyOpenIds · active load · readiness moved] --> C
  E[GET early-readiness<br/>unchanged] --> C
```

| Requirement | Decided in | Inputs |
|---|---|---|
| RSG-R-1 amber | catch-up strip (`kind === 'catch-up'` only) | Lead step active · Round 2 empty (§7.1) · readiness not `nothingLeft` |
| RSG-R-2 neutral | same strip | Round 2 empty · `nothingLeft` |
| RSG-R-3 reminder | `timelineVM` → `timeline-steps.ts` | Lead step future · inside the reminder window (§7.3) · Round 2 empty |
| RSG-R-4 Overview | `overview-live.ts` Admin lanes | Lead step `in_progress` (server state) · `roundTwoHasResults === false` |
| RSG-R-5 Lead notice | Results | caller's `LEAD_ASSESSOR` role step `in_progress` · `roundTwoHasResults === false` |
| RSG-R-6 | nothing on the move paths | — |

## 3. Directory structure (touched)

| Path | Change |
|---|---|
| `server/src/admin-config/timelines/timeline-loads.ts` | optional `withRoundTwo(ids)` on the port; `DrizzleTimelineLoads` implements it |
| `server/src/admin-config/timelines/timelines.service.ts` | `listByCycle` asks for it; `respond` takes an option; other callers unchanged |
| `server/src/admin-config/timelines/timeline-response.ts` + timeline Swagger model | optional `roundTwoHasResults` |
| `server/src/admin-config/AGENTS.md` | the list is **eight** statements with the real adapter (two places, lines 36, 40) |
| `server/src/assessment/worklist.store.ts`, `worklist.service.ts`, `models/worklist.model.ts` | `roundTwoHasResults` in the `findTimelines` statement and on each worklist timeline |
| `server/test/support/in-memory-admin-config.ts` | `markRoundTwo(...)` + `withRoundTwo` logging `roundTwo:<ids>` (S-1) |
| `server/test/support/in-memory-assessment.ts` | `findTimelines` fake derives the flag from `world.memberships` |
| `client/src/app/core/api/cycles.models.ts`, `assessment.models.ts` | optional `roundTwoHasResults` |
| `client/src/app/pages/workspace/cycle/` `cycle.mapper.ts`, `cycle.logic.ts`, `cycle-view.ts`, `timeline-steps.ts`, `early-ready-strip.ts` | map, VM inputs, reminder, strip input |
| `client/src/app/pages/workspace/overview/` `overview-live.ts`, `ov-timeline-lanes.ts`, `overview-view.ts` | lane warn flag + tone |
| `client/src/app/pages/workspace/results/` `results.mapper.ts`, `results-view.ts/.html` | status line |

Not touched: `pages/workspace/review/**`, `early-move*.ts`, `step-two-move.ts`, `early-copy.ts`, `cycle-loads.ts`, `server/src/ingestion/**`.

## 4. Data model

No schema change. "Holds a round-2 result" = at least one `timeline_results` row of the timeline with `entry_round = 2` (P-1), whatever brought it — round-2 load, step 2 → 3 move, catch-up (P-2) — and whatever its state. Deliberately narrower than step-reopen's `hasRoundTwo` (which also counts a zero-member round-2 load and `not_finished` round-1 rows, P-11): the question here is "has the Lead anything", not "did round 2 start".

## 5. API design

| Endpoint | Field | When present | Absent means |
|---|---|---|---|
| `GET /cycles/:id/timelines` | `roundTwoHasResults: boolean` | on this list, when the loads port answers it (`NoTimelineLoads` does not) | older server → no notice (RSG-N-3) |
| `GET /timelines/:id`, create, edit, assign responses | — | never (C-3) | — |
| `GET /worklist/timelines` | `roundTwoHasResults: boolean` | always | older server → no notice |

## 6. Backend module design

- **Port** (`nestjs-data`). `TimelineLoads.withRoundTwo?(timelineIds)` → ids holding a round-2 row: `SELECT t.id FROM timelines t WHERE t.id IN (…) AND EXISTS (SELECT 1 FROM timeline_results r WHERE r.timeline_id = t.id AND r.entry_round = 2)`, the shape of `withLoad` (`timeline-loads.ts:64-95`). Optional on the interface so the structural fakes keep compiling (DD-2). `NoTimelineLoads` omits it (no query, the "six" pin stays).
- **List only.** `respond(rows, now, { roundTwo: true })` is passed only by `listByCycle` (`timelines.service.ts:282-294`); `read()` (get, create `:553`, edit `:627`, assign) keeps calling `respond` without it, so their responses and statement counts do not change (P-10). With the real adapter the list runs **8** statements (was 7).
- **Worklist** (`nestjs-data`). `buildTimelinesQuery` gains `roundTwoHasResults: exists(… t.timelineId = timelines.id AND t.entryRound = 2)` beside `movedEarly` (`worklist.store.ts:550-558`), same statement (P-12); the service copies it onto each offered timeline. Whole timeline, never the caller's scope (DD-3).

## 7. Frontend / UX

### 7.1 "Round 2 empty" on the Cycle page (C-4)

`roundTwoEmpty(t)` in `cycle-view.ts` is true only when **all** hold:
- `t.roundTwoHasResults === false` (absent → false, RSG-N-3);
- `t.apiId` is not in `earlyOpenIds` (keyed by API id; an early load seen in GET loads, or a readiness that counted moved results — `cycle-view.ts:93, 182-183`, reuse `isEarlyOpen(t)`);
- no load of this timeline is running (`loads.active()?.timelineId !== t.id`, `cycle-loads.ts:55, 131`).

A finished catch-up or load reloads the list (`cycle-loads.ts:181`), so the server fact takes over. Between the end of a plain (non-early) load and the reloaded list, or when that quiet reload fails (`cycle-store.ts:123-124`, old list kept), the amber may show again until the next successful read — accepted (judgment J-R-2 A); an early or catch-up load stays covered by `earlyTimelines` (`cycle-loads.ts:178`), also when it moved 0 results. `timelineVM` gets it as a new last argument (default `false`), and passes it to the Lead step's card VM only.

### 7.2 Catch-up strip (`early-ready-strip.ts`)

New input `roundTwoEmpty` (default `false`), passed only at the catch-up usage (`timeline-steps.ts:168`) and read only when `kind() === 'catch-up'` (RSG-R-6). Per template branch:

| Branch today | With `roundTwoEmpty` |
|---|---|
| quiet (step-two only) | n/a |
| loading / awaiting fresh read | unchanged, no notice |
| error | unchanged, no notice |
| `!r.available` (reason + Refresh) | amber line above the reason |
| ready groups (label + "Bring into round 2") | amber line above; button and drawer unchanged |
| `nothingLeft()` | neutral sentence "No results need a Round 2 review in this timeline." replaces "Nothing left to move"; Refresh stays |
| none ready (`noneReady` · N not resubmitted) | amber line above the line; no button (none today) |

Amber line: "Nothing in Round 2 yet. Lead assessors have no results to review." in `qa-tag--warn` tones, `role="status"`, text carries the meaning (RSG-N-2).

### 7.3 Lead card reminder

`StepCardVM.roundTwoReminder` (string, '' when off), rendered in `timeline-steps.ts` under the existing "Opens today at …" / "Opens in N days" line. On only for a live timeline (`apiId != null`, not Closed, as `catchUpApiId`), the `lead_assessors` step in `future` state, with `roundTwoEmpty` true and `today (Rome) >= lastWorkingDayBefore(openDay)` — pure helper in `cycle.logic.ts`: the opening day minus one day, stepping back over Saturday and Sunday; holidays ignored (Q-3). Because the state is `future` only until the opening minute, the opening day is included and the reminder stops at the minute (C-2). "Open early" implies `roundTwoEmpty` false (via `earlyOpenIds`), so both never show together.

### 7.4 Overview

`fromTimeline` (Admin lanes, `overview-live.ts:195`) copies `roundTwoHasResults`; `fromWorklistTimeline` does not (reviewer lanes never warn). `laneNote` keeps returning a string (`overview-live.ts:284`); a new `laneWarn(t)` is true when the Lead step's server state is `in_progress` and `roundTwoHasResults === false`, and then the note reads "Lead assessor step open · nothing in Round 2 yet" (today's `AUDIENCE_SHORT` wording plus the clause). The lane VM gets `warn: boolean`; `ov-timeline-lanes.ts` renders the note in the warn tone. The section's "Open Cycle" link (`ov-timeline-lanes.ts:68`) is the way to Cycle; no link inside the lane `<button>`. The lane `aria-label` appends the note only when `warn` (amended at T-5: while a step is open the label reads "step N of M, X% done" and omitted the note, so the warning would not be spoken).

### 7.5 Results

`roundTwoWaitingText(timeline)` in `results.mapper.ts`: the sentence of RSG-R-5 when `timeline.roleSteps` holds a `LEAD_ASSESSOR` entry `in_progress` and `roundTwoHasResults === false`, else `null`. Rendered as **its own `@if`** after the read-only / early-open chain (`results-view.html:96-111`), same status-line style, so a read-only banner never hides it (C-1 scope: assigned Leads only). It coexists with the "No results yet" card (`:114-121`) when the counters are 0.

### 7.6 States and edges

Loading / error / absent field → no notice. Light and dark through existing tokens; lines wrap on phone (`text-pretty`). Cycle uses the client Rome clock for step state, Overview and Results the server state: at the opening minute they may disagree for up to a minute (accepted). A pre-filled `role="status"` is read on focus, not announced (accepted; the text is visible).

## 8. Shared contracts

`roundTwoHasResults?: boolean` on the client `Timeline` (cycles) and `WorklistTimeline` (assessment) models; Swagger: "true when the timeline holds any round-2 result; computed on read; only on the cycle's timeline list".

## 9. Design decisions

| # | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | One boolean from the DB; "something to bring in" only from the readiness the catch-up strip already reads | Readiness reads the whole Reporting feed (`loads.service.ts:686-695`); re-deriving candidates elsewhere would duplicate `findEarlyCandidateCodes` (RCC-R-1) | Readiness per timeline on Overview; a DB copy of the candidate rule |
| DD-2 | `withRoundTwo` optional on the port, list only | Structural fakes keep compiling; create/edit/assign untouched (C-3) | Required method; field on every timeline response |
| DD-3 | Whole-timeline fact, not the caller's scope | Matches the glossary; a Lead whose types got nothing while others did sees no line — accepted, Q-2 territory | Scoped per Lead |
| DD-4 | Amber inside the catch-up strip, gated on `kind`, in every branch but loading/error/`nothingLeft` | Reuses the strip, button and drawer; covers the waiting-only and unavailable cases (C-5); step-three/step-two byte-identical (RSG-R-6) | A separate banner on the card |
| DD-5 | **Requirement adjustment** — Overview and Results show one message for both "something to bring in" and "nothing for Round 2" | Follows from DD-1; true in both; the Cycle card still tells them apart | Accepted by Santi 2026-12-19 (execute start); RSG-R-4/R-5 already updated |
| DD-6 | Session state clears the Cycle notice (`earlyOpenIds`, active load) | The list is loaded once; a move or catch-up does not reload it until the load ends (C-4); no edit to `early-move*.ts` or `cycle-loads.ts` | Reloading the list after a move (touches move code, RSG-R-6) |
| DD-7 | Worklist flag folded into `findTimelines` | Precedent `movedEarly`; zero extra statements; the worklist "timelines 2" pin (`server/src/assessment/AGENTS.md`) stays | A second batched port call (S-2) |
| DD-8 | Results notice only for assigned Leads | The worklist has no acting role (P-8 contradicted, C-1) | Inferring an Admin "act as" on the list |

Reversion challenge (Step 2.3): "Nothing left to move" is replaced on the catch-up strip when Round 2 is empty. *What does removing it break?* No catch-up assertion pins it — the pins at `early-ready-strip.spec.ts:112-133` are in the step-three describe; with `roundTwoEmpty` defaulting to `false` every existing fixture renders as today. Outcome: no design change.

## 10. Budget (tripwire)

| Expected | Value |
|---|---|
| Tasks | 6 |
| LOC | ~480 (≈180 production, ≈300 tests) |
| Review rounds | 8 |

## 11. Premise Ledger

Count: 15 rows — 13 verified, 1 contradicted (P-8, design follows it), 1 `UNVERIFIED` (P-9, High).
Blast-radius triggers: `live-path` (Admin opens Cycle/Overview; a Lead opens Results), `shared-state` (catch-up strip shared by three kinds; `earlyOpenIds` read by several cards), `consumer` (timeline list shape, worklist timeline shape, `TimelineLoads` port, statement pins).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | A round-2 membership is a `timeline_results` row with `entry_round = 2`; the column only holds 1 or 2 | location | `server/src/assessment/worklist.store.ts:445` `${t.entryRound} = 2`; CHECK `IN (1,2)` `server/src/database/drizzle/schema/timeline-results.ts:226` (judge B) | f8de217e | High: §6 query wrong | — |
| P-2 | Every way into Round 2 writes such a row: a 2 → 3 move stamps `movedEarlyAt` on a round-2 row (`loads.store.ts:866-867`); a catch-up writes the same membership without the stamp (`server/src/ingestion/load-runner.ts:579-583`, "a catch-up … is not a move ahead"); every load (round-2 load and catch-up alike) writes members with `entryRound: load.round` (`server/src/ingestion/loads.unit-of-work.ts:656`), the round of the step in force (`:388`) | existence | cited lines | f8de217e | High: RSG-R-1 scenario 3 fails | — |
| P-3 | Live paths: Cycle `cycle-store.ts:117` `api.timelines(active.id)` → `timelineVM` → `timeline-steps.ts:168` catch-up strip for the active Lead step (`cycle.logic.ts:392`); Overview Admin lanes `overview-live.ts:212-223` from `cycles.timelines`, reviewer lanes `:228-234` from `/worklist/timelines`; Results `results-store.ts:144` `api.timelines()`, `roleSteps` read in `results.mapper.ts:85` | live-path | cited lines | f8de217e | High: field lands where nothing reads it | — |
| P-4 | Statement pins that change: `timeline-loads.spec.ts:289-312` (7 → 8, and `many.asked` length 1 → 2); `timelines.service.spec.ts:1631-1665` (7 over the world fake, `loads:` filter → +1 `roundTwo:` entry); `server/src/admin-config/AGENTS.md:36, 40` "seven". Unchanged: `timelines.service.spec.ts:1597` six with `NoTimelineLoads` | data-env | cited lines (judges A J-4, B J-7) | f8de217e | Low: the owning task edits them | — |
| P-5 | `TimelineLoads` readers: `timelines.service.ts`, `worklist.service.ts`, `assessment.service.ts`, `step-close.service.ts`, `step-reopen.store.ts`, `sp-view.service.ts`, `sp-response.service.ts`; implementers `timeline-loads.ts` (2), `test/support/in-memory-admin-config.ts:214`, `in-memory-assessment.ts:1041`; fakes `assessment-reviewers.service.spec.ts:141` (typed), `timelines.service.spec.ts:2599`, `step-close.service.spec.ts:69`, `sp-export.service.spec.ts:80` (structural) | consumer | `grep -rln "withLoad" server/src server/test`; `grep -rn "withLoad:" server/src server/test` | f8de217e | Low: optional method keeps them compiling | — |
| P-6 | `qa-cycle-early-strip` has three usages: `kind="step-two"` `timeline-steps.ts:162`, default step-three `:165`, `kind="catch-up"` `:168`; "Nothing left to move" is pinned only in the step-three describe (`early-ready-strip.spec.ts:112-133`) | shared-state | `grep -rn "qa-cycle-early-strip" client/src/app --include=*.ts`; spec lines | f8de217e | High: amber leaks into a move strip | — |
| P-7 | Worklist timeline shape readers: client `assessment.models.ts`, `overview-live.ts`, `results.mapper.ts`, `review-store.ts` (+ specs; additive field, read-only for review); server `worklist.model.ts`, `worklist.service.ts`, `worklist.service.spec.ts:1415, 1450` (shape pins), `worklist-moved-early.service.spec.ts:181-190, 246-249` (exact-shape pin, added at T-2), `test/assessment-worklist.e2e-spec.ts`; timeline list exact-shape pins `timelines.service.spec.ts`, `test/admin-config-timelines.e2e-spec.ts` | consumer | `grep -rln "roleSteps"`, `grep -rln "assignedCount"` over `server/src server/test client/src` | f8de217e | Low: exact-shape pins take the new key | — |
| P-8 | `GET /worklist/timelines` resolves access with no acting role, so a pure Admin gets `roleSteps = []` | other | **contradicts the earlier claim**: `worklist.service.ts:333-337` `resolveAccess(user, timeline.roleCodes, admin)`; `scope.ts:93-110` acting branch needs `actingRole`; `roleSteps` from `access.reviewerRows` `:378-381` | f8de217e | — (DD-8 follows it) | — |
| P-9 | A Lead in step 3 with no round-2 row sees their round-1 rows and no explanation | data-env | `UNVERIFIED — confirm at source before relying on it` (code: `worklist.store.ts:692-707` keeps a round-1 row with no later in-scope membership; `results.mapper.ts:158-163` no read-only reason for a writable Lead) | — | High: if Results hides the list differently, the notice placement changes | qatest walk task (Santi) |
| P-10 | `respond()` is reached by `listByCycle` (`timelines.service.ts:282-294`) and by `read()` (`:253-262`), which serves get, create (`:553`) and edit (`:627`) | consumer | cited lines | f8de217e | High: create/edit responses and counts change | — |
| P-11 | `hasRoundTwo` already exists: `step-reopen.store.ts:355-384` (round-2 load incl. zero members, `entry_round > 1`, `not_finished`) and `sp-view.store.ts:461` (`round >= 2`) | existence | cited lines (judges A J-6, B J-12) | f8de217e | Low: naming collision | — |
| P-12 | `findTimelines` already folds `movedEarly: exists(…)` into its one statement | location | `worklist.store.ts:550-558` | f8de217e | Low: DD-7 adds a statement instead | — |
| P-13 | Cycle keeps session move/load state: `earlyOpenIds` (`cycle-view.ts:93`), `loads.active()` with `timelineId` (`cycle-loads.ts:55, 131`); a finished load reloads the list (`cycle-loads.ts:181`) | location | cited lines | f8de217e | High: C-4 fix does not hold | — |
| P-14 | The admin-config in-memory loads fake stores no memberships; it only knows `markLoaded` and logs `loads:` | data-env | `server/test/support/in-memory-admin-config.ts:205-229` | f8de217e | Low: e2e cannot set the flag | — |
| P-15 | `findTimelines` (`WorklistTimelineRecord`) has more readers than the worklist list: `assessment.service.ts:1077, 2990, 3427, 3983`, `sp-response.service.ts:312`, `comments-export.service.ts:98`, `worklist.service.ts:337`; row-mapping stub `worklist.store.spec.ts:623`; booleans read as `Number(row…) === 1` (`worklist.store.ts:597`). The new key is optional on the record, so they compile unchanged and ignore it | consumer | judge A re-judgment J-R-3, cited lines | f8de217e | Low: a typed fake needs the optional key | — |
