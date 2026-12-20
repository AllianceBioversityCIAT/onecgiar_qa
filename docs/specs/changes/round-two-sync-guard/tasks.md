# Round 2 sync guard — Tasks

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-sync-guard` |
| Branch | `feat/round-two-sync-guard` (from `origin/staging` 26bf719b). Flow: `feat/round-two-sync-guard-dev` cherry-picked onto `origin/dev` → qatest walk (T-6) → `staging` with Yeck's OK |
| Budget | 6 tasks · ~900 LOC (raised from ~480 by Santi 2026-12-20, tripwire after T-3) · 8 review rounds (`design.md` § 10) |
| Baseline (run at f8de217e) | `git grep -c roundTwoHasResults -- server/src client/src server/test` → 0 files · statement pins: `timeline-loads.spec.ts:319-320` `toBe(7)`, `timelines.service.spec.ts:1659-1660` `toBe(7)` · `"Nothing left to move"` only at `early-ready-strip.ts:77` |
| BA to confirm (blocks the tasks named) | **DD-5** one message on Overview/Results (T-5) · **Q-2** amber only while Round 2 is empty (T-4) · **Q-3** reminder from the last working day (T-3). Before each task: Santi's acceptance by ID recorded here, or Mariagiulia's answer. **Accepted by Santi, 2026-12-19 (execute start): DD-5, Q-2, Q-3 — all three defaults** |
| Off limits | `client/src/app/pages/workspace/review/**`, `early-move*.ts`, `step-two-move.ts`, `early-copy.ts`, `cycle-loads.ts`, `server/src/ingestion/**` |

## Dependency graph

```
T-1 ─┐
     ├─ T-3 ─ T-4 ─┐
T-2 ─┴──── T-5 ────┴─ T-6 (HITL, qatest)
```

T-1 and T-2 are server and independent (parallel-safe). T-3 → T-4 share `timeline-steps.ts` (serial). T-5 needs T-1 (Overview) and T-2 (Results) contracts.

## T-1: Timeline list carries `roundTwoHasResults` (admin-config)

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** RSG-R-1 (Scenario: Results loaded with the round-2 load — AND IT MUST count them), RSG-R-3 (Scenario: Results already moved early — server half), RSG-N-1 (no extra request), RSG-N-3 (absent when the port does not answer)
- **Design refs:** design.md § 4, § 5, § 6 (Port, List only), DD-2; ledger P-1, P-2, P-4, P-5, P-10, P-14
- **Scope:** `timeline-loads.ts` (optional `withRoundTwo`; `DrizzleTimelineLoads` one `EXISTS` statement shaped like `withLoad`), `timelines.service.ts` (`respond` option passed only by `listByCycle`), `timeline-response.ts` + Swagger model (optional field), `test/support/in-memory-admin-config.ts` (`markRoundTwo`, `roundTwo:` log), `server/src/admin-config/AGENTS.md` lines 36 and 40 ("eight" with the real adapter). Backend route: `nestjs-data` lead, test-first. Not touched: `read()` callers (get/create/edit/assign), `NoTimelineLoads`.
- **Tests:** `timeline-loads.spec.ts` (SQL shape: `IN` + `EXISTS … entry_round = 2`; rows with only `entry_round = 1` → not in the answer); `timelines.service.spec.ts` (list carries the field true/false; `get` and an edit response do **not** carry it; counts); `test/admin-config-timelines.e2e-spec.ts` (list over HTTP with `markRoundTwo`).
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && npx tsc --noEmit -p tsconfig.json` and `cd server && pnpm test:e2e --reporter=dot`
- **Falsifier:** change `entry_round = 2` to `entry_round >= 1` in the adapter → a timeline whose only rows are round 1 reads `true` and the SQL/answer spec goes red; pass `{ roundTwo: true }` from `read()` too → the "edit response has no field" spec goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1): the new specs fail on `withRoundTwo is not a function` / missing key before the code; quote the assertion-level red in `execution.md`.
- **Disqualifier:** a green list spec bound to `NoTimelineLoads` (no query, no field) proves nothing about the real adapter; the count pins must be read on the real adapter (`timeline-loads.spec.ts`) and on the world fake (`timelines.service.spec.ts`).
- **Consumers:** pins that change: `timeline-loads.spec.ts:289-320` (7 → 8; `many.asked` length 1 → 2), `timelines.service.spec.ts:1631-1675` (7 → 8 over the world fake, `roundTwo:` entry), exact-shape list pins in `timelines.service.spec.ts` and `test/admin-config-timelines.e2e-spec.ts`; unchanged: `timelines.service.spec.ts:1597` (six, `NoTimelineLoads`). Port fakes that keep compiling (optional method): `assessment-reviewers.service.spec.ts:141`, `timelines.service.spec.ts:2599`, `step-close.service.spec.ts:69`, `sp-export.service.spec.ts:80`.
- **Review:** full — shared port and statement-count contract (NFR-5) of a module other specs pin.
- **Done when:** list answers `roundTwoHasResults` from the real adapter; get/create/edit/assign responses byte-identical to before (spec); pins updated with their new values quoted; AGENTS.md says eight; all server gates green; falsifiers executed and red.
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd

## T-2: Worklist timelines carry `roundTwoHasResults` (assessment)

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** RSG-R-5 (all three scenarios — server half), RSG-N-1, RSG-N-3
- **Design refs:** design.md § 5, § 6 (Worklist), DD-3, DD-7; ledger P-7, P-12, P-15
- **Scope:** `worklist.store.ts` (`buildTimelinesQuery`: `roundTwoHasResults: exists(… entry_round = 2)` beside `movedEarly`, read as `Number(row…) === 1` like `:597`), `worklist.service.ts` (copy onto each offered timeline), `models/worklist.model.ts` (optional field + Swagger), `test/support/in-memory-assessment.ts` (`findTimelines` derives it from `world.memberships`). Backend route: `nestjs-data` lead, test-first. Not touched: the other `findTimelines` readers (field optional on the record).
- **Tests:** `worklist.store.spec.ts` (true with one round-2 membership of any state; false with round-1 only; same statement count); `worklist.service.spec.ts` (field on each timeline, whole timeline not scope: a Lead whose types hold no round-2 row while another type does → `true`); `test/assessment-worklist.e2e-spec.ts` (GET `/worklist/timelines`).
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && npx tsc --noEmit -p tsconfig.json` and `cd server && pnpm test:e2e --reporter=dot`
- **Falsifier:** add the caller's scope to the `EXISTS` → the "other type holds round 2 → true" spec goes red; drop `entry_round = 2` → the round-1-only fixture reads true.
- **Red run:** predicted — greenfield artifact (observed in T-2).
- **Disqualifier:** an in-memory fake that returns a constant would pass the e2e; the fake must derive it from stored memberships (KZ-ingestion--timeline-sync-1) and one e2e must flip it by adding a round-2 membership.
- **Consumers:** `worklist.store.spec.ts:623` row-mapping stub; shape pins `worklist.service.spec.ts:1415, 1450`; `test/assessment-worklist.e2e-spec.ts`; `findTimelines` readers that must compile unchanged: `assessment.service.ts:1077, 2990, 3427, 3983`, `sp-response.service.ts:312`, `comments-export.service.ts:98`.
- **Review:** checklist — additive field following the `movedEarly` precedent in the same statement.
- **Done when:** field present and correct on `/worklist/timelines`; the "timelines 2" pin in `server/src/assessment/AGENTS.md` unchanged; gates green; falsifiers red.
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd

## T-3: Cycle "Round 2 empty" and the Lead card reminder

- **Status:** [x] (Q-3 accepted by Santi 2026-12-19)
- **Size:** M
- **Depends on:** T-1 (contract)
- **Requirements:** RSG-R-1 (clause "clear as soon as the Admin starts a catch-up or a move"; Scenario: The Admin brings results in), RSG-R-3 (all four scenarios), RSG-N-3
- **Design refs:** design.md § 7.1, § 7.3, DD-6; ledger P-3, P-13
- **Scope:** `core/api/cycles.models.ts` (optional field), `cycle.mapper.ts` (map it), `cycle-view.ts` (`roundTwoEmpty(t)`: field false · `t.apiId` not in `earlyOpenIds` via `isEarlyOpen(t)` · `loads.active()?.timelineId !== t.id`), `cycle.logic.ts` (`timelineVM` last argument, default false; pure `lastWorkingDayBefore`; `StepCardVM.roundTwoReminder` for the live Lead step in `future`), `timeline-steps.ts` (render the reminder under the "Opens …" line). Design route: `impeccable-bridge` — copy and state only, existing tokens, no new layout; platform: web.
- **Tests:** `cycle.logic.spec.ts` (`lastWorkingDayBefore` table: Mon→Fri, Sun→Fri, Sat→Fri, Tue→Mon; reminder on opening day before the minute, off after it opens, off with the field absent, off on a Closed timeline); `cycle-view.spec.ts` (`roundTwoEmpty` false when the timeline is early-open or its load runs).
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** key the early check on `t.id` instead of `t.apiId` → the "early-open timeline → not empty" spec goes red; use calendar days instead of working days → the Sun→Fri row goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3).
- **Disqualifier:** a spec with today's date hard-coded off a weekend cannot see the weekend rule; the table must inject `today` for each weekday.
- **Consumers:** `cycle.logic.spec.ts` (asserts `catchUpApiId` per step, no full `StepCardVM` `toEqual` — re-check with `git grep -n "toEqual" client/src/app/pages/workspace/cycle/cycle.logic.spec.ts`); `cycle.mapper.spec.ts`; `timelineVM` callers `cycle-view.ts:91, 94`.
- **Review:** checklist — pure logic plus one template line; no move path touched.
- **Done when:** gates green; falsifiers red; Design-route evidence sentence: "uses existing `--text-muted` / warn tokens; no new component".
- **Skills:** angular-developer, impeccable-bridge, tdd

## T-4: Catch-up strip — amber and neutral states

- **Status:** [x] (Q-2 accepted by Santi 2026-12-19)
- **Size:** M
- **Depends on:** T-3
- **Requirements:** RSG-R-1 (main scenario; partial sync — no amber; every candidate waits — amber, BUT no new button; BUT no new button, drawer or step state), RSG-R-2 (neutral, no move action, Refresh stays), RSG-R-6 (BUT never on the step-three / step-two strips), RSG-N-2
- **Design refs:** design.md § 7.2 (branch table), DD-4; ledger P-6
- **Scope:** `early-ready-strip.ts` (input `roundTwoEmpty`, default false, read only when `kind() === 'catch-up'`; amber line in the `!available`, ready and none-ready branches; neutral sentence replaces "Nothing left to move" in `nothingLeft`; loading/error unchanged), `timeline-steps.ts:168` (pass it; lines 162 and 165 untouched). Design route: `impeccable-bridge` — `qa-tag--warn` tones, `role="status"`, AA in light and dark; platform: web.
- **Tests:** `early-ready-strip.spec.ts` new catch-up cases, one per branch of the § 7.2 table (6 rows) plus `roundTwoEmpty` on a `step-three` and a `step-two` strip → no amber.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; then `git diff origin/staging -- client/src/app/pages/workspace/cycle/early-ready-strip.spec.ts` shows **added** cases only (no edited or removed assertion).
- **Falsifier:** drop the `kind() === 'catch-up'` guard → the step-three/step-two "no amber" cases go red; render the amber in `nothingLeft` → the neutral case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** a case that sets `roundTwoEmpty` without a readiness fixture of that branch tests nothing; each case names its readiness fixture and asserts the branch text that sits under the amber.
- **Consumers:** `early-ready-strip.spec.ts` and `early-ready-strip.step-two.spec.ts` (must stay unedited), `timeline-steps.ts` usages `:162, :165, :168` (`git grep -n "qa-cycle-early-strip" client/src/app` → 3 hits).
- **Review:** full — the only change to a component the early moves share (RSG-R-6).
- **Done when:** the § 7.2 table has 6 rows, 0 missing in the spec; existing strip specs unedited and green; Design-route evidence sentence recorded.
- **Skills:** angular-developer, impeccable-bridge, tdd

## T-5: Overview lane warning and Results status line

- **Status:** [x] (DD-5 accepted by Santi 2026-12-19)
- **Size:** M
- **Depends on:** T-1, T-2
- **Requirements:** RSG-R-4 (scenario; BUT not for Lead, Assessor, TPB, PPU, Program), RSG-R-5 (three scenarios; BUT not Assessor-only/TPB/PPU/Program nor an Admin without a Lead assignment; AND IT MUST show beside a read-only banner), RSG-N-2, RSG-N-3
- **Design refs:** design.md § 7.4, § 7.5, DD-5, DD-8; ledger P-3, P-8, P-9
- **Scope:** `core/api/assessment.models.ts` (optional field); `overview-live.ts` (`fromTimeline` copies the field, `fromWorklistTimeline` does not; new `laneWarn(t)`; note text "Lead assessor step open · nothing in Round 2 yet" when warn), `overview-view.ts:562` (lane VM `warn`), `ov-timeline-lanes.ts` (warn tone on the note; no link in the lane button); `results.mapper.ts` (`roundTwoWaitingText`), `results-view.ts/.html` (own `@if` after the read-only / early-open chain at `:96-111`). Design route: `impeccable-bridge` — existing status-line style and warn tone; platform: web.
- **Tests:** `overview-view.spec.ts` / `overview-live` specs (Admin lane warns; same data through a reviewer lane does not; field absent → no warn); `results.mapper.spec.ts` (Lead step in progress + field false → text; Assessor-only → null; Admin with empty `roleSteps` → null; field true or absent → null); `results-view.spec.ts` (line renders together with a read-only banner).
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** put the line inside the `@else if` chain → the "with a read-only banner" spec goes red; copy the field in `fromWorklistTimeline` → the reviewer-lane spec goes red.
- **Red run:** predicted — greenfield artifact (observed in T-5).
- **Disqualifier:** a Results spec whose fixture has no `roleSteps` Lead entry proves only the null path.
- **Consumers:** `laneNote` callers (`overview-view.ts:562`, `git grep -n "laneNote(" client/src` → 2 hits incl. the definition) and their specs; `results.mapper.spec.ts`, `results-view.spec.ts`; `review-store.ts` reads the worklist timeline but is off limits and needs no change (optional field).
- **Review:** checklist — two read-only notices; no role logic beyond existing `roleSteps`.
- **Done when:** gates green; falsifiers red; Design-route evidence sentence recorded.
- **Skills:** angular-developer, impeccable-bridge, tdd

## T-6: HITL — qatest walk (dev copy)

- **Status:** [x] (closed by Santi 2026-12-20 with two items owed: dark mode, full step 2 → 3 early move — see execution.md T-6)
- **Size:** M
- **Depends on:** T-1 … T-5
- **Requirements:** P-9 and the step-gap premise (requirements § 3); RSG-R-1..R-6 end to end; RSG-N-2 (copy, contrast, light/dark, desktop + phone); RSG-R-6 on qatest
- **Design refs:** design.md § 7.6; requirements defect-class table rows "Wrong Round 2 empty" and "Copy/contrast/visual fit"
- **Scope:** branch `feat/round-two-sync-guard-dev` from `origin/dev`, cherry-pick T-1..T-5 (memory: dev and staging diverged), merge to `dev`, deploy to qatest. A TEST timeline whose Lead step is in progress and Round 2 empty (or one set up for it; W1/W2 results only).
- **Checklist (Santi):**
  1. P-9: with a Lead account, Results before any sync — what lists, and the status line shows.
  2. Admin: Cycle Lead card amber + existing button; Overview lane warn; reminder on a timeline whose step 3 opens next working day.
  3. Bring into round 2 → amber gone while it runs and after; Lead's line gone after reload.
  4. RSG-R-6: a step 2 → 3 "Move ahead early" on another test timeline behaves as before (strip, drawer, toast); no amber anywhere on the step-two/step-three strips.
  5. Step gap: read step 2 close and step 3 open on the walked timeline; record it.
  6. Light/dark, desktop and phone width for the three notices.
- **Verification:** results recorded in `execution.md` with screenshots or observations per checklist item.
- **Falsifier:** n/a (manual walk) — a checklist item that cannot be observed on qatest is recorded as owed, not as passed.
- **Red run:** n/a (no test gate)
- **Disqualifier:** walking a timeline where Round 2 already holds results cannot show the notices; the walk names the timeline and its round-2 count first.
- **Consumers:** none (no shared symbol changed)
- **HITL access & impact:** Santi's own TEST accounts (Admin and a Lead), credentials never in chat; the catch-up in item 3 moves TEST results into round 2 permanently — acceptable on TEST, use test results only.
- **Review:** skip-eligible — a manual walk with recorded evidence; claim to prove at execute time: every checklist item has an observation in `execution.md`.
- **Done when:** all six items recorded; HITL merge gate cleared (KZ-assessment--step-1-assessment-1); Yeck's OK requested for `staging`.
- **Skills:** claude-in-chrome

## Coverage (scenario / clause → task)

| Requirement | Scenario or clause | Task |
|---|---|---|
| RSG-R-1 | Step 3 opened, nothing brought in · BUT no new button/drawer/state | T-4 (strip), T-3 (state) |
| RSG-R-1 | Every candidate waits · BUT no button that today lacks | T-4 |
| RSG-R-1 | The Admin brings results in · clause "clears without reload" | T-3 (session state), T-6 item 3 |
| RSG-R-1 | Partial sync → no amber | T-1 (field), T-4 |
| RSG-R-1 | Round-2 load · AND IT MUST count them | T-1, T-6 item 3 |
| RSG-R-2 | No candidate · BUT no amber · no move action, Refresh stays | T-4 |
| RSG-R-3 | Opens Monday · Already moved early · Opening day · Sunday opening | T-3 |
| RSG-R-4 | Admin lands on Overview · BUT not for reviewer roles | T-5 |
| RSG-R-5 | Before the sync · BUT roles / Admin without Lead · AND IT MUST beside read-only banner | T-5 (front), T-2 (field) |
| RSG-R-5 | After the sync · Moved early before the date | T-5, T-2 |
| RSG-R-6 | Existing suites unedited · BUT no amber on step-three/step-two | T-4, T-6 item 4 |
| RSG-N-1 | No extra request | T-1, T-2 |
| RSG-N-2 | role="status", AA, text meaning | T-4, T-5, T-6 item 6 |
| RSG-N-3 | Absent field → no notice | T-1, T-3, T-5 |
