# Every step's dates on each worklist timeline (F-096) — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/worklist-timeline-steps` |
| Branch | `feat/worklist-timeline-steps` (worktree `D:\PRMS\onecgiar_qa-f096`), base `origin/staging` `7b944a3a` |
| Approval Mode | gated: Santi approved `/akili-execute` on 2026-12-15 ("si") |
| Leader | Claude Opus 5.5 (T1) · Implementer `akili-implementer` · Reviewer `akili-reviewer` |
| Budget (design.md § 10) | 2 tasks · ~35 prod + ~150 test LOC · 2–3 review rounds; tripwire > 3 tasks, ~350 LOC, 5 rounds |
| Constraint | Push only with Santi's OK; no merge to dev or staging (`onecgiar-qa-a1` merges to dev) |

## Task Execution History

### T-1: Return every step on each worklist timeline — PASS (2026-12-15)

- **Attempts:** 1
- **Attempt 1:** files changed: `server/src/assessment/worklist.service.ts`, `server/src/assessment/models/worklist.model.ts`, `server/src/assessment/worklist.service.spec.ts`, `server/src/assessment/worklist-moved-early.service.spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/openapi.e2e-spec.ts` (6 files, +355; no `*.store.ts`, no fakes, no controller)
  - **Red (before the service change, service spec):**
    - (a) `AssertionError: expected undefined to deeply equal [ { position: 1, …(5) }, …(4) ]`
    - (c)/(d) `AssertionError: Target cannot be null or undefined.`
    - (e) `TypeError: steps is not iterable`
    - (f) `AssertionError: expected false to be true // Object.is equality` (`Object.hasOwn`)
    - (b) `TypeError: Cannot read properties of undefined (reading 'map')`
    - e2e and OpenAPI reds: **predicted, not observed (greenfield)**, as the Reviewer recorded
  - **Falsifiers (each red against the post-change code, reverted):**
    1. Per-audience `roleStepState`: all 6 F-096 cases red.
    2. `hasLoad: true`: (c) red.
    3. Steps built from `roleSteps`: (a)–(d) red.
    4. `...step` spread: green at first (inert fixture: the fake's steps have exactly the five keys). Fixture (e) was hardened with stored `round` and `assigneeEmail`, and then (e) went red.
    5. Key omitted when empty: (f) red.
    6. `status: 'open'`: `tsc -p tsconfig.build.json` red, `TS2322 … status: "open" … not assignable`.
    - Falsifier "named `state`" was not run separately. It is covered by construction: (a), (e) and OpenAPI pin the key `status`.
  - **Implementer verification:**
    - `npx vitest run src/assessment`: 1830 passed / 3 skipped.
    - Worklist and openapi e2e: 76/76.
    - `npm run build`: exit 0.
    - ESLint not run: the server lints with oxlint (`npm run lint`).
  - **Evidence re-run (Leader inline, non-author): VERIFIED**
    - Same three commands: 1830 passed / 3 skipped · 76/76 · build exit 0.
    - `npm run lint`: one warning that was already there (`schema.spec.ts:3816`).
    - `git diff --stat`: 6 files, +355.
  - **Reviewer:** **PASS**. DD-1 (one `viewTimeline` per timeline, hold via `timing.hasLoad`), DD-2 (nothing from access/admin), DD-3 (six explicit fields, `status`), DD-4 (key order) and FR-1..FR-3 all hold. No disqualifier fires. The 3 pins are key-only.
  - runtime events: none
- **Review intensity:** not skipped, override (b) response shape.
- spawns:
  - implementer: not reported by host (48 calls, ~165k tokens, ended complete)
  - reviewer: not reported by host (8 calls, ~58k tokens, ended complete)
- **ADVISORY (4R, not gating):**
  - READABILITY: test (c) does not also assert a Lead's `roleSteps` on hold (that code path is unchanged).
  - RELIABILITY: `timelineStates[step.position]` is typed non-optional. `viewTimeline` covers every given step today.
  - RISK: the requirements defect table said "e2e `Object.hasOwn`" (fixed, see decisions).
  - READABILITY: the model description says "not the caller own step" (missing possessive).
- **Requirements covered:** FR-1 (all scenarios and clauses), FR-2, FR-3 (OpenAPI), NFR-1, NFR-2 (assessment suites)
- **Decisions made:**
  - The `audience` enum uses `stepAudiences` (`database/drizzle/schema/timeline-steps.ts`), the same array the admin `timeline.model.ts` uses. It is a read-only import.
  - Execute-time spec edit: `requirements.md` § 7 defect row "Key omitted or caller-dependent" now names the gate where it lives, service spec (f) `Object.hasOwn` + caller equality (service d, e2e). The meaning of no requirement changed (Reviewer advisory).
- **Not Done / Assumptions (Implementer, verbatim summary):** ESLint not found (oxlint is the linter; `npm run lint` passed in the re-run); CRLF kept; audience enum source as above; the e2e compares Assessor vs Admin, and the Lead is covered in service (d). No owed item.
- **Running totals vs budget:** tasks 1/2 · ~36 prod + ~320 test LOC (test LOC above the ~150 estimate; total ~355, just above the ~350 tripwire line) · review rounds 1

## Budget note (T-1)

The total is ~355 LOC against a tripwire of ~350. Production code is on estimate (~36 vs ~35). The overrun is test code: the six F-096 cases with full fixtures, one e2e and one OpenAPI test. T-2 adds documentation only (0 LOC of code). Reported to Santi at this gate, per the tripwire rule.

### T-2: Front contract note and full gates — PASS (2026-12-15)

- **Attempts:** 1
- **Attempt 1:** files changed: `docs/specs/changes/worklist-timeline-steps/front-contract.md` (new; written by the Leader — docs — audited by an independent Reviewer)
- **Full gates on HEAD `e38a968f` (+ the note), Leader-run, recorded before the verdict:**
  - `npm run lint` → one pre-existing warning (`schema.spec.ts:3816`)
  - `npm run build` → exit 0
  - `npx vitest run` → `Tests 7 failed | 5511 passed | 9 skipped (5527)`
  - `npm run test:e2e` → `Test Files 57 passed (57)`, `Tests 1701 passed (1701)`
- **The 7 unit failures by name, the same 7 shown failing on pristine `origin/staging` `fbd41d10`** (`docs/specs/archive/2026-12-15-changes--result-origin-new-updated/execution.md`, T-4 entry): `no-qa-tokens.spec.ts` ×5 (scans the real source tree · signs no token in server/src · reads secrets only in their config file · reads CLARISA_API_KEY only … · reads SP_ACCESS_API_KEY only …), `ai-contract.spec.ts` (every copied file matches the manifest …), `schema.spec.ts` 0019 backfill (`node:sqlite`)
- **Name cross-check vs front (`origin/feat/overview-timeline-dates`, `client/src/app/core/api/assessment.models.ts`):** `WorklistTimelineStep { position, audience, name, opensAt, closesAt, status: StepState }`, `StepState = 'upcoming' | 'in_progress' | 'closed'`, `WorklistTimeline.steps?` — equal to `WorklistTimelineStepModel` and to the note. The front comment states its fallback ("Absent on a server that does not send them yet (the front then shows the caller's own step only)"), which the note cites
- **Reviewer (checklist): PASS** — every T-2 scope bullet covered; every claim checked against the code (`worklist.service.ts:336-363` key order, `:157` `readOnlyReason`, `timeline-view.ts:76-88` hold, `timelines.controller.ts:159`, `timeline.model.ts:100`); disqualifier not triggered (7 failures match by name)
- runtime events: none
- **Review intensity:** not skipped — override (a) the note is an obligation the front executes
- spawns: reviewer not reported by host (ended complete)
- **ADVISORY (4R, not gating):** READABILITY — the "already on dev" statement about the front branch is relayed by `onecgiar-qa-a1`, not read from dev here; READABILITY — the archived QA-11 log truncates the 0019 test name (match rests on file, describe block and `node:sqlite`)
- **Requirements covered:** FR-3 (front contract note), NFR-2 (full suites)
- **Running totals vs budget:** tasks 2/2 · ~36 prod + ~320 test LOC (+ docs) — over the ~350 tripwire by test LOC, accepted by Santi at the T-1 gate ("1", 2026-12-15) · review rounds 2 (≤ 5)

## Summary

| Task | Result | Attempts | Commit |
|---|---|---|---|
| T-1 `steps` on each worklist timeline | PASS | 1 | `e38a968f` |
| T-2 front contract + full gates | PASS | 1 | T-2 commit |

- **Budget:** 2/2 tasks · ~36 prod + ~320 test LOC (over the ~350 line by test code; accepted by Santi) · 2 Reviewer verdicts.
- **No migration, no DB change.** Nothing to walk on qatest beyond: `GET /worklist/timelines` returns `steps` on every timeline, and Yeck's Overview shows all dates.
- **Not pushed:** push needs Santi's OK; `onecgiar-qa-a1` merges to dev.

## dev / qatest (2026-12-15)

- **dev:** `e87f4cfe` (`--no-ff` on `8fcb96ec`, no conflict). Merged tree:
  - `nest build` green; `import('./dist/app.module.js')` → `import ok [ 'AppModule' ]` (past decorators; then stops only at env validation, no `.env` locally)
  - e2e 1897/1897
  - unit 8 failed / 6209 passed: the 7 known environmental failures plus `schema.spec.ts > … 0025 move_ahead_early_step_two > rolls back …`. That one fails on `8fcb96ec` without F-096 too, so it predates this merge; reported to `onecgiar-qa-a1`.
- **CI:** `qa-dev-cicd` run 49699482956 success.
- **qatest walk** (read-only; Santi's Chrome, signed in as QA Admin; the app's own `GET /worklist/timelines` response, captured by hooking the page's request; nothing written):

| Check | Result |
|---|---|
| Every timeline carries `steps` | ✅ 11/11 timelines, key order `id,name,kind,roles,step,roleSteps,steps` (+ `earlyOpen` last on 57, 58) |
| 5 steps, position order, six keys each | ✅ every timeline: positions 1..5, audiences assessors→ppu, 6 keys per step |
| `status` per timeline | ✅ 57: step 1 `in_progress` (to 16-Dec 23:59), 2–5 `upcoming`. 58: 1–2 `closed`, 3 `in_progress` (16–17 Dec), 4–5 `upcoming`. 55: 1 `closed`, 2 `in_progress`, 3–5 `upcoming`. Main Batch (49): all `upcoming` (2027). Past test timelines: all `closed` |
| Yeck's Overview "Timeline" card | ✅ as Admin: "When each step opens and closes. Times are CET (Rome)." with all 5 steps per timeline (Main Batch: Step 1..5 with dates and "Upcoming") |
| The same card for a non-admin role | **Not walked:** the qatest user menu offers no Act as, and this session cannot sign in as a reviewer. `steps` is caller-independent by construction (DD-2) and by test (service d, e2e caller equality) |
