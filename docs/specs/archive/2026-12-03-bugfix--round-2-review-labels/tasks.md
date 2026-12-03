# Round 2 review: wrong counts, labels and headings — Tasks

> Lite, Bug Mode. Every task adds a regression test written **first**, run on today's code and quoted red in `execution.md`, then green after the fix. `Red run` below is the expected failure; the observed one is quoted by the task (Falsifiability item 8, executed not predicted).
> Back (T-1, T-2, T-5): Santi, branch `fix/review-round2-uat-findings` or a `fix/` branch from `staging`. Front (T-3, T-4, T-6): Yeck, branch `fix/review-round2-labels-front` from `staging`.

## Dependency graph

```
T-1 (FR-2 back)            ─┐
T-2 (FR-5 back)            ─┼─ independent, serial only inside server/src/assessment/assessment.service.ts (T-2 → T-5)
T-5 (FR-7 back)  ── T-6 (FR-7 front, needs the widened type)
T-3 (FR-1, FR-6 front)     ─┐
T-4 (FR-3, FR-4 front)     ─┘ independent
```

## T-1: Count "answered by SP" by the program-side state

- **Status:** [x] — code PASS + qatest HITL 2026-12-03: 10199 reads 3 answered in the QA list and the SP list (see execution.md)
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-2 (Scenario: Count survives round 2; BUT clarification / withdrawn / deleted not counted; AND IT MUST equal the SP list), NFR-1
- **Design refs:** design.md § 6, § 7 FR-2, DD-1, P-1, P-2, P-8, P-9, P-10
- **Scope:** new `server/src/assessment/program-side-state.sql.ts` (the `programState` expression moved verbatim from `sp-view.store.ts:271-289`); `sp-view.store.ts` calls it; `worklist.store.ts` `answeredCount` (`:540-548`) filters `chainComments` by program-side state in `ANSWERED_STATES`. Docs: `docs/sp-view/README.md:60`, LRL-R-2 in `docs/specs/escalation/round-2-live-result-list/requirements.md:87`. Not touched: `commentCount`, the SP view's results.
  Backend route: nestjs-data (query inside existing repositories) · test-first
- **Tests:** `worklist.store.spec.ts` — the `ANSWERED` SQL constant (`:350`) and the `answered` sort test now expect the program-side expression; a new case asserts the expression contains the review-state branch (`escalated`, `lead_sided_program`, …) reading the latest `sp_comment_responses.kind`. Existing sp-view store specs stay green unchanged (behavior proof for the SP view).
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`; HITL on qatest: timeline 52, result 10199 reads **3** answered by SP in the QA list and in the SP list.
- **Falsifier:** revert `answeredCount` to `inArray(state, [accepted, accepted_with_comment, disagreed])` → the new review-state assertion goes red. Fixture: the page SQL of `criteria()`; correct code contains the `REVIEW_STATES` branch, mutated code does not.
- **Red run:** expected on today's code: `expected <ANSWERED SQL> to contain "lead_sided_program"` (the review-state branch is absent). Quote the observed line in `execution.md`.
- **Disqualifier:** an SQL-text test proves the expression, not the number: green tests with a wrong count on real data are possible → the qatest check (3 = 3) is mandatory before Done. A green that came from editing the expected constant to match whatever the code emits, without the review-state assertion, is not evidence.
- **Consumers:** `server/src/assessment/worklist.store.spec.ts` (`ANSWERED` `:350`, sort test), sp-view store specs (`server/src/assessment/sp-view/*.spec.ts`), `worklist.service.spec.ts`; client readers of `answeredBySp`: `results-table.ts`, `results.mapper.ts`, `results.mapper.spec.ts`, `results-view.spec.ts`, `overview-view.spec.ts` (values only, no change expected)
- **Review:** full — shared SQL builder used by two stores; a wrong move changes what programs see
- **Done when:** tests green; sp-view specs untouched and green; qatest 10199 shows 3 answered in both lists; both docs amended; sorting by "answered" orders by the new count.
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd

## T-2: Header shows the TPB/PPU reader's own step

- **Status:** [x] — code PASS + qatest HITL 2026-12-03 (see execution.md)
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-5 (Scenario: TPB before first write; AND PPU step 5; AND Admin acting as TPB/PPU; BUT Lead/assessor/Admin-without-acting unchanged; AND IT MUST NOT change writes, status, worklist)
- **Design refs:** design.md § 6, § 7 FR-5, DD-2, P-3, P-4, P-5
- **Scope:** `server/src/assessment/assessment.service.ts` view build: `header.step` = `stepOfRole(findRoleStep(role), timeline.steps)` when `membership.round !== 1` and role ∈ {TPB, PPU}; else today's `stepPosition`. Not touched: `resolveMembership` (`:3171-3174`), `currentStepPosition`, status, writes.
  Backend route: nestjs (service logic) · test-first
- **Tests:** `assessment.service.spec.ts` role matrix on a round-2 membership with only the step-3 assessment: TPB → step 4; PPU → step 5; Lead → step 3; Admin without acting role → step 3; Admin acting as TPB → step 4. Same fixture asserts `header.status` unchanged.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`; HITL: TPB/PPU open a result on qatest, header reads "Step 4 · Third-Party Broker review" / "Step 5 · PPU review".
- **Falsifier:** remove the role branch → TPB case red (`expected 4, got 3`). Fixture must hold **no** step-4 assessment row, otherwise DD-3 already returns 4 and the test cannot diverge.
- **Red run:** expected on today's code: TPB case `expected position 4, received 3`. Quote observed.
- **Disqualifier:** a fixture with a TPB assessment row (both codes return 4); a matrix that checks only TPB (Admin-acting and unchanged roles are the BUT clauses).
- **Consumers:** `assessment.service.spec.ts`, `worklist.service.spec.ts` (header step); client `review.mapper.ts:411` branch (`position !== 1`, unaffected), labels `:802-803`, `:840`
- **Review:** checklist — one branch, role matrix test
- **Done when:** matrix green, status assertion green, qatest check done.
- **Skills:** nestjs, nestjs-testing, tdd

## T-5: `changedInReporting` carries the current Reporting value

- **Status:** [x] — reopened 2026-12-03 for the `labels` of the same Reporting read (design § 9, DD-5 amended); PASS (see execution.md)
- **Size:** S
- **Depends on:** T-2 (same file, serial)
- **Requirements:** FR-7 (Scenario: PPU corrected climate — back part; BUT value absent when not read; AND IT MUST NOT store the value or change snapshot, validation, case)
- **Design refs:** design.md § 9 FR-7 back, DD-5, P-11, P-12
- **Scope:** `assessment.service.ts` `checkReportingChanges` (`:3075-3113`) returns the picked current values and the read's `labels`; the view build passes them to `assessment-view.ts` (`:688-699`) to set `changedInReporting.value` and `changedInReporting.labels` (cut to the field's control lists with `labelsForField`); widen `assessment-view.ts:391` and `models/assessment.model.ts:296-304` (`value` optional, raw; `labels` optional, field-labels shape). Not touched: `recordReportingChanges`, schema, the field's `value`.
  Backend route: nestjs (service + view model) · test-first
- **Tests:** service spec: PPU reader, case field changed in a stubbed feed (`Not Targeted` → `Significant`) → field's `changedInReporting` = `{ detectedAt, value: <raw Significant> }` and field `value` still the snapshot; feed throws → `changedInReporting` without `value`; TPB reader with a stored date → no `value`.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`; `cd server && pnpm test:e2e --reporter=dot` (response shape).
- **Falsifier:** drop the pass-through → the PPU case's `value` is `undefined` (red). Fixture: snapshot ≠ feed value for a `tpb_sided_assessor` field, else no change is detected and both codes agree.
- **Red run:** expected on today's code: `expected changedInReporting to have property "value"`. Quote observed.
- **Disqualifier:** a stub feed equal to the snapshot (nothing changes, nothing to show); asserting only `detectedAt`.
- **Consumers:** `assessment-view.ts` readers of `changedInReporting`; client `assessment.models.ts` (mirrored in T-6); e2e response snapshots under `server/test/` (grep `changedInReporting` at execute time)
- **Review:** checklist — additive optional field, read already happening
- **Done when:** unit + e2e green; no new DB write in the diff.
- **Skills:** nestjs, nestjs-testing, tdd

## T-3: Lead finish count and per-field thread titles (front)

- **Status:** [x] — front `fix/review-round2-labels-front` (7b3ac9b, 1b11ec7); qatest dev 2026-12-03: 10200 as TPB "Escalated comments" / "Comments", as PPU "Cases" / "Comments"; Lead finish footer covered by specs (no result at step 3 on TEST)
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-1 (Scenarios: One escalated comment; No escalation; BUT not "0 with comments"; AND round-1 and TPB/PPU texts unchanged), FR-6 (Scenario: Accepted title comment; BUT badges count cases only)
- **Design refs:** design.md § 8 FR-1, FR-6, DD-3, DD-4, P-5, P-6
- **Scope:** `review.mapper.ts` (`page.escalated` for round 2 + mode `lead`, core fields with `isEscalated`; per-field thread title using `isCase`), field VM type, `review-footer.{ts,html}` (new input + text), `review-view.html:128,150`, `review-toc-section.{ts:38,html:83}`.
  Design route: none — text and counts on existing components, no new visual element or token · platform: web
- **Tests:** `review.mapper.spec.ts` / `review.mapper.judge.spec.ts`: Lead round 2 with 1 escalated core field → `escalated = 1`; with 0 → footer text "N fields reviewed."; assessor round 1 → "with comments" unchanged; TPB fixture (Title accepted+approved, Climate escalated) → Title "Comments", Climate "Escalated comments"; PPU → "Comments" / "Cases"; badges count only cases. `review-view.judge.spec.ts` updated for the moved title.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; HITL on qatest with 10200 (TPB/PPU views) at 1440 and 390 px.
- **Falsifier:** restore `threadTitle: THREAD_TITLES[mode]` at page level → Title-case assertion red. Fixture must hold a non-case field next to a case field in the same view.
- **Red run:** expected: `expected "Escalated comments" to be "Comments"` for Title; footer: `expected "… 0 with comments." to contain "1 escalated to the TPB"`. Quote observed.
- **Disqualifier:** a fixture whose only field is a case (titles coincide); asserting the page-level title instead of the field's.
- **Consumers:** `review-view.judge.spec.ts`, `review.mapper.judge.spec.ts`, `review.mapper.spec.ts`, `review-view.spec.ts`, `review-store.spec.ts`; templates `review-view.html`, `review-toc-section.html`
- **Review:** full — page-to-field VM move across three templates
- **Done when:** build + tests green; qatest views read as FR-1/FR-6 scenarios.
- **Skills:** angular-developer, tailwind-design-system, impeccable-bridge, tdd

## T-4: Remove "open" and "highlight" from user-visible texts (front)

- **Status:** [x] — front `fix/review-round2-labels-front` (50f8ed0, cce2739, 8d7ecf5); qatest dev 2026-12-03: Results "3 comments", sort "Comments (most first)", no "open"/"highlight" in the bundle
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-3 (Scenario: Quality Assessed result; BUT no "open" in column, empty text, sort labels), FR-4 (Scenario: Help text; AND Overview/Assessors texts; BUT no reachable "highlight")
- **Design refs:** design.md § 8 FR-3, FR-4, FR-4 (out), P-7
- **Scope:** `results-table.ts:21,69-70,179,185`; `timeline-people.logic.ts:19-20`; `overview-live.ts:69`; `overview-view.ts:691,699`; `assessors.models.ts:73-74`; `assessor-drawer.ts:48`. Not touched: unreachable old-design texts (`review-card-actions.ts`, `review-comments-drawer.html`, `review-model.ts` chips).
  Design route: none — copy only · platform: web
- **Tests:** `results.mapper.spec.ts` / `results-view.spec.ts` expect "3 comments", "No comments", "Comments (most first)"; a spec over `timeline-people.logic` asserts the new hints; a guard test reads the 8 live strings' source files and asserts none matches `/highlight/i`.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; `grep -rniE highlight client/src/app --include=*.ts --include=*.html` → only the unreachable files listed in design § 8.
- **Falsifier:** leave `overview-view.ts:699` unchanged → guard test red. Fixture: the real source files, not strings copied into the test (real-artifact lock).
- **Red run:** expected: guard test lists 8 hits; results spec `expected "3 open comments" to be "3 comments"`. Quote observed.
- **Disqualifier:** a guard over copied strings; a grep that excludes `assessors/`.
- **Consumers:** `results.mapper.spec.ts`, `results-view.spec.ts`, `overview-view.spec.ts`, assessors specs (grep at execute time)
- **Review:** checklist — copy, with a guard
- **Done when:** tests green; grep shows no reachable "highlight"; list reads without "open" at 390 px.
- **Skills:** angular-developer, impeccable-bridge

## T-6: Show "Now in Reporting" under the changed tag (front)

- **Status:** [x] — front `fix/review-round2-labels-front` (6bc7602, 93e4145, 4d5ee57, cf36928); qatest dev 2026-12-03 as the real PPU on 10200: changedInReporting { value "2", labels Significant } reads "Now in Reporting: Significant" at 1440, 390 and 390 with 200 % text
- **Size:** S
- **Depends on:** T-5 (widened `changedInReporting`)
- **Requirements:** FR-7 (Scenario: PPU corrected climate — front part; BUT no empty/wrong line without `value`)
- **Design refs:** design.md § 9 FR-7 front, DD-5, P-12
- **Scope:** `client/src/app/core/api/assessment.models.ts` (mirror `value?: unknown` and `labels?`); the component that renders the "Changed in Reporting Tool on …" tag: add "Now in Reporting: <text>" formatted with the same formatter as the field's main value, over the field's `labels` merged with `changedInReporting.labels` (DD-5 amended 2026-12-03).
  Design route: none — one text line under an existing tag, existing tokens · platform: web
- **Tests:** mapper/component spec: `value` = raw Significant with climate `labels` → "Now in Reporting: Significant"; no `value` → no line; field main value stays "Not Targeted".
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; HITL on qatest: PPU on a case changed in Reporting.
- **Falsifier:** render the raw value without the formatter → expected "Significant", got the raw code. Fixture: a control-list field whose raw value differs from its label.
- **Red run:** expected: `expected line "Now in Reporting: Significant" to exist`. Quote observed.
- **Disqualifier:** a fixture where raw value equals its label (formatter untested).
- **Consumers:** specs that pin the changed tag text (grep "Changed in Reporting" at execute time)
- **Review:** checklist — one line, formatter reuse
- **Done when:** tests green; qatest shows the line for the PPU and nothing for other readers.
- **Skills:** angular-developer, impeccable-bridge, tdd

## Coverage

| Clause | Task |
|---|---|
| FR-1 One escalated / No escalation / BUT "0 with comments" / AND other texts unchanged | T-3 |
| FR-2 Count survives / BUT clarification-withdrawn-deleted / AND equals SP list | T-1 |
| FR-3 "3 comments", "No comments", sort labels / BUT no "open" | T-4 |
| FR-4 hints / AND Overview, Assessors / BUT no reachable "highlight" | T-4 |
| FR-5 TPB / PPU / Admin acting / BUT others unchanged / AND IT MUST NOT change writes-status-worklist | T-2 |
| FR-6 Title "Comments", Climate "Escalated comments"/"Cases" / BUT badges | T-3 |
| FR-7 value shown / BUT absent → tag only / AND IT MUST NOT store | T-5 (back), T-6 (front) |
| NFR-1 query time | T-1 (HITL) |
