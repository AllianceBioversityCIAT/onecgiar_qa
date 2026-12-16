# SP view: "changed in Reporting" per field (execution)

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/sp-changed-in-reporting` |
| Branch / worktree | `feat/sp-changed-in-reporting` · `D:\PRMS\onecgiar_qa-cir` |
| Approval Mode | gated |
| Leader | Opus (this session) · Implementer `akili-implementer` · Reviewer `akili-reviewer` |
| Started | 2026-12-15 |
| Budget (design § 8) | 3 tasks · ~90 prod LOC · ~220 test LOC · 4 review rounds |

## Task Execution History

### T-1: Detect the change and mark accepted fields · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Commit | `310338ed` |
| Requirements | CIR-R-1..R-6, CIR-NFR-1, NFR-2, NFR-4 |
| Files changed | `server/src/assessment/sp-view/sp-view.service.ts`, `sp-view.service.spec.ts` (`assessment.service.ts` untouched, DD-1) |
| Red run | Pre-change service, new tests: 7 red, e.g. `expected [] to deeply equal [ [ 'general.title' ] ]` (no feed call), `keeps the first date on a second open: expected undefined to deeply equal { …(2) }` |
| Falsifiers | (1) `writable` guard removed: `expected [ [ 'general.title' ] ] to deeply equal []`. (2) Every commented field asked: `expected [ [ 'general.title', …(2) ] ] to deeply equal [ [ 'general.title' ] ]`. (3) DD-3 dropped: `expected { Object (detectedAt) } to be undefined`. The withdrawn row was vacuous at first because of DD-6's early return; it was fixed by putting another field in `accepted`. (4) The log carried `error.message`: the log assertion failed. (5) The other membership id was read: 7 red. All five were reverted |
| Implementer verification | lint 0 (1 pre-existing warning), build 0, unit 5515 passed / 7 known env failures, e2e 1699 passed |
| Evidence re-run (Leader inline) | VERIFIED: build exit 0, `src/assessment/sp-view` 72 passed |
| Reviewer | `akili-reviewer`, full: **PASS** on all 10 must-checks. The helper mirrors AC6 line for line (`pick`, `changedFields`, the unit-of-work write). The write gate, DD-6 and the try/catch log are correct; the response's `writable`/`readOnlyReason` are unchanged; the DI tokens are provided in the module and in the e2e app |
| Runtime events | Implementer provider-limit death before any edit (the tree probe found it clean). Recovered at rung 3 (resume by message after the reset) |
| ADVISORY | The labels row uses `toMatchObject`; use `toEqual` so the CIR-R-4 cut is proven (→ T-2). A field that Reporting's answer leaves out counts as changed with no `value`, the same as AC6 (→ T-3 walk note). A failed write drops the value just read (by design § 2). Gate the marker on `field.mode === 'assessed'`, as comments are (→ T-2). `findReportingChanges` sits outside the try/catch, the same as the other reads |
| Spawns | Implementer: 30 calls, 136,135 tokens (+ cut run) · Reviewer: full |
| Running totals | Tasks 1/3 · prod LOC ~120 (budget 90) · review rounds 1/4 |

### T-2: OpenAPI model and e2e · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Commit | `417cf78e` |
| Requirements | CIR-NFR-3, CIR-R-1 and R-3 over HTTP, CIR-R-4 (advisory a) |
| Files changed | `sp-view/models/sp-view.model.ts`, `sp-view.service.ts` (mode gate), `sp-view.service.spec.ts`, `server/test/sp-changed-in-reporting.e2e-spec.ts` (new) |
| Red run | Advisory (b): `marks only assessed fields, like the comments: expected { …(2) } to be undefined`. e2e: predicted, model-only change (T-1 already serves the shape); `test/openapi.e2e-spec.ts` does not pin `SpFieldModel` (the Reviewer confirmed this) |
| Implementer verification | lint 0, build 0, unit 5516 passed / 7 known env failures, e2e 1701 passed |
| Evidence re-run (Leader inline) | VERIFIED: lint 0, build 0, `sp-view` unit 73 passed, new e2e 2 passed |
| Reviewer | `akili-reviewer`, checklist: **PASS** (model, e2e for an accepted field and for feed down, advisories a and b discriminating, scope, feed isolation per app) |
| Running totals | Tasks 2/3 · prod LOC ~130 (budget 90) · review rounds 2/4 |

### T-3: Front contract, push and hand-off · IN PROGRESS · 2026-12-15

| Field | Value |
|---|---|
| Status | `[~]`: everything is done except the qatest walk |
| Commits | `308234ef` (front contract + T-2 record), pushed as `feat/sp-changed-in-reporting` |
| Dev merge | Santi approved doing it here. Branch `dev-merge/sp-changed-in-reporting` from `origin/dev`, merge commit → `origin/dev` `7df80dd8` (fast-forward from `7a62800b`). 3 conflicts, all in sp-view. In the service, dev's `programsAnswerableFor` (move-ahead-early-step-two) now drives `writable = open && !answersClosed`, which feeds both the live check and the response. The model import was added. The spec keeps both of the appended describe blocks. Gate on the merge: lint 0, build 0, unit 6129 passed / 7 known env failures, e2e 1866 passed |
| Hand-off | SendMessage to `onecgiar-qa-a1` with the SHA and the resolution |
| Pending | The qatest walk: accept a comment, edit that field in Reporting TEST, open the result (the tag, value and labels show), open it again (same date). Also check a field that Reporting no longer sends (T-1 advisory) |

### Boot fix and qatest walk · 2026-12-15

| Field | Value |
|---|---|
| Incident | Dev deploys 196-199 failed at server start (found by Yeck in Jenkins): `ReferenceError: Cannot access 'AssessmentReportingChangeModel' before initialization`. Cause: T-2 made `sp-view.model.ts` import that model from `assessment.model.ts`, which imports `sp-view.model.ts` (an ESM cycle; decorators evaluated during the TDZ). Neither the unit nor the e2e harness reproduces the boot order |
| Fix | `3594263a`: the model moves to `models/reporting-change.model.ts` (re-exported by `assessment.model.ts`), plus a static guard `models/models-import-cycle.spec.ts`. Reproduced: `import('./dist/app.module.js')` threw the ReferenceError before the fix and passed after it. The guard is red without the fix and green with it. Gate: unit 5518 passed / 7 known env failures, e2e 1701 passed. On dev as `8fcb96ec` (merged by the coordinator), and QA TEST was back at 200 |
| Lesson | A model file must not import a module that imports it back. The guard pins this pair. Check `import('./dist/app.module.js')` after `pnpm build` when model imports change |
| Walk | SP06 from prtest. **Live detection not walkable with data**: no SP06 timeline has the programs step in progress ("AI flow validation" is Upcoming, the others are Closed), and 10185 is in round 2 (`answersClosed`), so by design (CIR-R-2) there is no Reporting read. Verified: the SP view opens without errors after the fix |
| Pending | The data walk when a programs step is open: accept a comment, edit that field in Reporting TEST, open the result (the tag and value show), open it again (same date) |
| Outcome | Approved for staging by Santi (2026-12-15), covered by the unit and e2e tests |
