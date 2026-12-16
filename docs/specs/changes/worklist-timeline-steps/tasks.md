# Every step's dates on each worklist timeline (F-096) — Tasks

## Dependency graph

```
T-1 (steps on the worklist timeline + OpenAPI + tests) → T-2 (front contract note + full gates)
```

| Est. | Production LOC | Test LOC |
|---|---|---|
| T-1 | ~35 | ~150 |
| T-2 | 0 (docs) | 0 |
| **Total** | **~35** | **~150** |

## T-1: Return every step on each worklist timeline

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (all three scenarios: five steps — AND IT MUST same `status` as the admin view, hold included; BUT must NOT carry person data · same for every caller — BUT must NOT depend on roles · no steps — AND IT MUST keep the key), FR-2 (existing keys unchanged; BUT must NOT add a DB statement), FR-3 (OpenAPI scenario), NFR-1, NFR-2
- **Design refs:** design.md § 3, § 6, § 7, DD-1..DD-4; P-1..P-8
- **Scope:**
  - `server/src/assessment/worklist.service.ts`:
    - add `steps` to `WorklistTimelineOption` (a step type with `position`, `name`, `audience`, `opensAt`, `closesAt`, `status`)
    - in the existing `offered.map`, build `steps` from `timeline.steps` with ONE `viewTimeline({ steps, assignedRoles: [], now, hasLoad })` per timeline
    - put `steps` after `roleSteps` and before the optional `earlyOpen` (DD-4)
    - read nothing from `access` or `admin` (DD-2)
  - `server/src/assessment/models/worklist.model.ts`:
    - new `WorklistTimelineStepModel`: `position` number, `name` string, `audience` enum of the five audiences, `opensAt`/`closesAt` strings (Rome minute), `status` enum `closed`/`in_progress`/`upcoming`, with a description that names the hold rule and says the state is not the caller's own
    - `steps` (`[WorklistTimelineStepModel]`, required) on `WorklistTimelineModel`
  - Consumers (key-only edits): the three pins in P-6
  - Not touched: store, SQL, fakes, controller, guards, `step`, `roleSteps`, `defaultTimelineId`
  - **Backend route:** lead `nestjs-feature` · support `nestjs-testing` · test-first
- **Tests:**
  - `src/assessment/worklist.service.spec.ts`, new `describe('F-096 steps')`:
    - (a) A 5-step timeline with a load at a minute inside step 3 returns 5 steps in position order with stored names, audiences and dates, and `status` `closed`, `closed`, `in_progress`, `upcoming`, `upcoming`.
    - (b) Each `status` equals `viewTimeline(...).stepStates[position]` for the same steps, minute and load.
    - (c) A timeline on hold (step 1 opened, no load) returns every step `upcoming`. Its Lead `roleSteps` still read through `roleStepState` (unchanged).
    - (d) An Assessor, a Lead and an Admin with no reviewer role on the same timeline get `toEqual` `steps`.
    - (e) Every step's keys are exactly the six (`Object.keys` sorted); no `role` and no person field.
    - (f) A timeline with no steps returns `steps: []` and `Object.hasOwn(option, 'steps')`.
  - `test/assessment-worklist.e2e-spec.ts`: the `toEqual` at `:108` gains `steps` for its fixture timeline. Add one e2e for (d) across two callers through HTTP.
  - `src/assessment/worklist-moved-early.service.spec.ts`: `:181` key list gains `'steps'` after `'roleSteps'`; `:189` `toEqual(moved)` gains `steps`.
  - `test/openapi.e2e-spec.ts`: `WorklistTimelineModel.required` contains `steps`; the item schema has the six properties, with `status` enum `['closed','in_progress','upcoming']` and `audience` enum the five audiences.
- **Verification:** `cd server && npx vitest run src/assessment && npx vitest run --config ./vitest.config.e2e.ts test/assessment-worklist.e2e-spec.ts test/openapi.e2e-spec.ts && npm run build`
- **Falsifier:**
  - Compute `status` with `roleStepState` per step's audience. The `programs` step (no reviewer row) has no state, so (a)/(b) go red.
  - Drop the hold by passing `hasLoad: true`. (c) reads `in_progress` instead of `upcoming`, red.
  - Build `steps` from `roleSteps` (caller-dependent). (d) differs between callers, red.
  - Spread the whole `WorklistStep` plus `state`. (e) gets extra or wrong keys, red.
  - Omit the key when empty (`...(steps.length ? { steps } : {})`). (f) `hasOwn` is false, red.
  - Name the field `state`. OpenAPI and (a) are red.
  - Assign `status: 'open'` to the typed step. `npm run build` is red while vitest stays green (compile gate).
- **Red run:** predicted — greenfield artifact (observed in T-1). Before the change, `option.steps` is `undefined` in every new assertion and `required` lacks `steps`. T-1 quotes the observed reds in `execution.md`.
- **Disqualifier:**
  - The (b) parity test recomputes the expected value with the same helper the service calls through a shared mock, instead of calling `viewTimeline` directly on the fixture.
  - The fixture's step states are all equal, so the mutated readings do not diverge. Fixture (a) must hold at least one `closed`, one `in_progress` and one `upcoming`.
  - Any existing assertion other than the three P-6 pins edits a value, not just adds a key.
- **Consumers:**
  - Pins: `test/assessment-worklist.e2e-spec.ts:108`, `src/assessment/worklist-moved-early.service.spec.ts:181,189` (P-6).
  - Front: `origin/feat/overview-timeline-dates` `WorklistTimelineStep` (P-7), optional field, which T-2 cross-checks.
- **Review:** full — response shape the front depends on.
- **Done when:**
  - All new cases are green and each red was observed and quoted.
  - The three pins have key-only edits.
  - Build is green, and so is OpenAPI.
  - No new store method and no new DB call: `git diff` touches no `*.store.ts`.
- **Skills:** nestjs-feature, nestjs-testing, tdd

## T-2: Front contract note and full gates

- **Status:** [x]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-3 (front contract note), NFR-2 (whole suites)
- **Design refs:** design.md § 6, DD-1..DD-4, P-7; judgment.md J-6
- **Scope:** `docs/specs/changes/worklist-timeline-steps/front-contract.md`. It covers:
  - the route
  - the `steps` item shape with an example
  - that the key is always present (`[]` when there are no steps)
  - position order
  - the `status` rule, hold included (step 1 opened and no load → all `upcoming`)
  - that the list is the same for every caller and is not the caller's step (`step` / `roleSteps` stay)
  - on a moved-early (`earlyOpen`) timeline, `status` is the timeline's date state, and moved rows may be writable while a step reads `upcoming`
  - no person data
  - the names cross-checked against `origin/feat/overview-timeline-dates`
  - **Backend route:** none — docs and gate run
- **Tests:** none new.
- **Verification:**
  - Run `cd server && npm run lint && npm run build && npx vitest run && npm run test:e2e`.
  - Run `git show origin/feat/overview-timeline-dates:client/src/app/core/api/assessment.models.ts | grep -n "WorklistTimelineStep" -A 10`, and check that the note's field names and the OpenAPI names equal the front's.
- **Falsifier:** a note that says `state` or `order`, or that omits the hold, fails the name and rule cross-check. A unit failure not on the known environmental list fails the gate.
- **Red run:** n/a (no test gate)
- **Disqualifier:** a failing suite is reported as pre-existing without being shown to fail by name on `origin/staging` too. The 7 known environmental failures (`no-qa-tokens` ×5, `ai-contract`, `node:sqlite`) may be cited by name from `docs/specs/archive/2026-12-15-changes--result-origin-new-updated/execution.md` T-4. Their names must match.
- **Consumers:** none (no shared symbol changed).
- **Review:** checklist — docs plus gate evidence.
- **Done when:** the note is written, the names match the front, and lint, build, unit and e2e are green (or a failure is shown to be pre-existing). The branch is ready to push, which needs Santi's OK.
- **Skills:** cognitive-doc-design, nestjs-testing

## Coverage (scenario / clause → task)

| Clause | Task |
|---|---|
| FR-1 five steps: order, names, audiences, dates, statuses | T-1 (a) |
| FR-1 AND IT MUST same status as admin view, hold included | T-1 (b), (c) |
| FR-1 BUT must NOT carry person data | T-1 (e) |
| FR-1 same for every caller; BUT must NOT depend on roles | T-1 (d) + e2e |
| FR-1 no steps → `[]`; AND IT MUST keep the key | T-1 (f) |
| FR-2 existing keys unchanged | T-1 (the three pins change by key only; other suites unchanged) · T-2 (full suites) |
| FR-2 BUT must NOT add a DB statement | T-1 Done-when (no `*.store.ts` change) |
| FR-3 OpenAPI | T-1 (openapi e2e) |
| FR-3 front contract note | T-2 |
| NFR-1 / NFR-2 | T-1, T-2 |
