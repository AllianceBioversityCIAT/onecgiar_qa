# SP view: "changed in Reporting" per field (tasks)

Order: T-1 → T-2 → T-3 (serial).

| ID | Task | Requirements | Size |
|---|---|---|---|
| T-1 | Detection and marker in `SpViewService.result()` | CIR-R-1..R-6, NFR-1, NFR-2, NFR-4 | M |
| T-2 | OpenAPI model + e2e | NFR-3 | S |
| T-3 | Front contract, push, hand-off, qatest walk | the walk (real values and labels) | S |

---

## T-1: Detect the change and mark accepted fields

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (~80 prod LOC · ~160 test LOC) |
| Requirements | CIR-R-1 (all scenarios), R-2, R-3, R-4, R-5, R-6, NFR-1, NFR-2, NFR-4 |
| Design | § 2, § 4 DD-1..DD-6, § 6; P-1..P-9 |
| Review | `full`: a GET that writes, and a call out to Reporting |
| Skills | nestjs-data, nestjs-testing, tdd |

**Scope.**
- `server/src/assessment/sp-view/sp-view.service.ts`:
  - The constructor gains `@Inject(ASSESSMENT_UNIT_OF_WORK) unitOfWork` and `@Optional() @Inject(RESULTS_FEED) feed?`, **both last** (P-9). Update the hand-built constructions in `sp-view.service.spec.ts`.
  - A private `reportingChangesOf(...)`, as in design § 2:
    - one `details` call only when `writable`, at least one field is accepted, and a feed is present;
    - `changedFields` over the picked keys;
    - record through `unitOfWork.run(({ assessments }) => assessments.recordReportingChanges(...))` with whole-second time (DD-5);
    - `findReportingChanges` for the round-1 membership;
    - `reportingNowOf` with `catalog` control lists.
  - The `try/catch` covers the read and the write. On error: warn `sp_reporting_change_check_failed membership=<id> <ErrorName>` and continue with the stored dates.
  - `withComments` adds `changedInReporting` for accepted fields with a stored row only (DD-3).
  - `SpViewFieldOut` gains `changedInReporting?`.
- Do not touch `assessment.service.ts`.

**Tests** in `sp-view.service.spec.ts`, over fakes:
- **The feed fake** records each call's `fieldKeys` and counts the calls.
- **The store fake** for the write keeps the first date (insert-ignore), so a second record call with a later time does not overwrite.
- **Rows:**
  - Accepted field changed: `detectedAt` is the clock cut to whole seconds and `value` is the read value.
  - Second open: same `detectedAt`, new `value`.
  - No difference: no key and no write.
  - States: `accepted_with_comment` on A, `disagreed` on B, `open` on C → the call asks for `['A']` only. With no accepted field there are 0 calls and no store read (DD-6).
  - Window closed (`stepState` closed, or `owner.hasRoundTwo`, or removed in Reporting): 0 calls; a stored date shows `{ detectedAt }` only.
  - Feed throws: the view resolves, `{ detectedAt }` only, and exactly one warn line containing `sp_reporting_change_check_failed`, the membership id and the error name, but not the error message.
  - Labels: the read labels `CENTER-05` → `labels: { centers: { 'CENTER-05': 'CIAT' } }`, cut to the field's lists.
  - Round 1 only: a stored row on another membership id does not show (CIR-R-5).
  - Withdrawn: a stored date on a field whose accepted comment is now withdrawn does not show (CIR-R-6).
  - No feed (`undefined`): stored dates only, and nothing throws.

| Verification field | Value |
|---|---|
| Falsifier | Drop the `writable` guard → the closed-window row sees 1 call. Ask for every commented field → the states row sees `['A','B','C']`. Overwrite instead of insert-ignore → the fake has no such path; instead, drop DD-3 → the withdrawn row shows the tag. Log `error.message` → the log assertion fails. Use the round-2 membership id → the round-1-only row fails |
| Red run | Execute on the pre-change code: the "accepted field changed" row fails with `changedInReporting` undefined. Quote it |
| Disqualifier | A feed fake that ignores `fieldKeys` and returns every value hides the "accepted only" rule: the fake must return only the asked keys. State fixtures must put different states on **different** fields |
| Consumers | `new SpViewService(` in `sp-view.service.spec.ts` (`:15`, `:140`); DI in `assessment.module.ts` (both tokens already provided); `test/support/assessment-app.ts` (the e2e world). Run `pnpm test` and `test/sp-*.e2e-spec.ts` |

**Done.** Red quoted. Full gate green. Falsifiers run. Commit `✨ feat(sp-view) [SPEC:changes/sp-changed-in-reporting]: mark the accepted fields that changed in Reporting`.

---

## T-2: OpenAPI model and e2e

| Field | Value |
|---|---|
| Status | [x] |
| Size | S (~10 prod LOC · ~60 test LOC) |
| Depends on | T-1 |
| Requirements | CIR-NFR-3, plus CIR-R-1 and R-3 over HTTP |
| Review | `checklist` |
| Skills | nestjs-feature, nestjs-testing |

**Scope.**
- `models/sp-view.model.ts`: `SpFieldModel.changedInReporting?` as `AssessmentReportingChangeModel` (`ApiPropertyOptional`).
- `test/sp-view.e2e-spec.ts` (or a new `test/sp-changed-in-reporting.e2e-spec.ts`), with the `RESULTS_FEED` fake set per test:
  - An accepted field whose value differs → 200, with `changedInReporting.detectedAt` as an ISO string and `value` present.
  - Feed down → 200, `{ detectedAt }` only.
  - No other field carries the key.
- Openapi spec: the schema of `SpFieldModel` lists `changedInReporting` (if the openapi spec pins models).

| Verification field | Value |
|---|---|
| Falsifier | Remove the model property → the openapi assertion fails (if pinned). Otherwise the e2e response assertion is the check |
| Red run | e2e on the T-1 code before the model change: shape assertions pass but the openapi check fails. If there is no openapi pin, the red is "predicted — model-only change" |
| Consumers | `test/openapi.e2e-spec.ts` |

**Done.** Full gate green. Commit `✨ feat(sp-view) [SPEC:changes/sp-changed-in-reporting]: document changedInReporting on the SP field`.

---

## T-3: Front contract, push and hand-off

| Field | Value |
|---|---|
| Status | [~] (contract, push and dev merge done; qatest walk pending) |
| Size | S (docs) |
| Depends on | T-2 |
| Review | `checklist` |

**Scope.**
- New `front-contract.md`:
  - The key and its shape.
  - When `value` is absent.
  - Its use: `pendingUpdate` can skip a field whose `changedInReporting` exists, and show "Now in Reporting: …" from `value`/`labels`, the same as the review mapper (`review.mapper.ts:590-595`).
  - The client `SpField` gains the optional key (Yeck's edit).
- Push `feat/sp-changed-in-reporting` with **no merge**. SendMessage to `onecgiar-qa-a1` with the branch and a request for the dev merge; there is no migration.
- After the dev deploy, the **qatest walk** with an SP session:
  1. Accept a comment.
  2. Edit that field in Reporting TEST.
  3. Open the result: the tag shows with the new value and its labels.
  4. Open it again: the date is the same.

**Done.** Walk recorded in `execution.md`.
