# Review evidence per complementary entry (QA-15 back) — Tasks

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-evidence-per-entry` |
| Depth | Lite |
| Budget (design § 11) | 2 tasks · ~260 LOC · 2 review rounds |
| Branch | `feat/review-evidence-per-entry` (from `origin/staging`) |
| PR strategy | Single branch, pushed only; no merge to dev/staging (coordinator merges) |

## Dependency graph

T-1 → T-2

## Coverage (scenario / clause → task)

| Requirement clause | Task |
|---|---|
| FR-1 · lists align → `entryElements` per index | T-1 (pure + view tests) |
| FR-1 · `value` byte-identical | T-1 (view test: deep-equal to snapshot value) |
| FR-1 · BUT not on any other field | T-1 (view test: other fields lack the key) |
| FR-1 · AND `label: null` when no label (incl. labels undefined, list missing, inherited key) | T-1 |
| FR-1 · AND `resultId` a number from a digit string | T-1 |
| FR-1 · AND both empty → `[]` | T-1 |
| FR-2 · bundle absent / not a list / length differs (shorter by one) / entry not object / bad `result` / complementary not a list → key absent | T-1 (one unit case each; length mismatch also at view level — coordinator condition 2) |
| FR-2 · BUT never partial | T-1 (mismatch case asserts no key, not a shorter list) |
| FR-3 · bundle Hidden → key still present; complementary Hidden → no field at all | T-1 (view test with config hiding the bundle) |
| NFR-1 · additive | T-1 (existing suites green unchanged) |
| NFR-2 · pure, deterministic | T-1 (pure function, no clock/store) |
| NFR-3 · OpenAPI | T-1 (model property) |
| Shape for the front | T-2 (`front-contract.md`) |

---

## T-1: Server — `entryElements` on the complementary field

- **Status:** [ ]
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-1, FR-2, FR-3, NFR-1..3
- **Design refs:** design § 6, § 7, DD-1..DD-5; Premise Ledger P-2, P-3, P-5, P-6, P-8
- **Scope:**
  - New `server/src/assessment/complementary-elements.ts`: constants for the two keys and the label list; pure `complementaryElementsOf(values, labels)` → list or null, rules 1-4 of design § 7.
  - `assessment-view.ts`: `ViewField.entryElements?`; set in `shape` for the complementary key only, when present and the function returns a list (both modes).
  - `models/assessment.model.ts`: optional `entryElements` property beside `reportedLevel`, with description.
  - Not touched: `values`, comment copies, `previousValuesOf`, `reportingNowOf`, any write route, `client/`, migrations.
  - Backend route: `nestjs-feature` (lead) · `nestjs-testing` · stack: `nestjs` (Skill Map)
- **Tests:**
  - New `complementary-elements.spec.ts`: align (numbers and digit strings), label null cases (no labels, no list, missing id, blank label, `__proto__`/`constructor` ids), empty/empty → `[]`, and null for: bundle absent, not a list, shorter by one, longer by one, entry not an object, `result` in `0`, `"0"`, `"007"`, `1.5`, `-3`, `" 12"`, `null`; complementary not a list.
  - `assessment-view.spec.ts`: view carries the key on the complementary field with `value` deep-equal to the snapshot's; no other field has the key; length mismatch → no key; bundle Hidden in config → key present; complementary in view mode → key present.
  - `sp-view/sp-view.service.spec.ts`: one case, the SP view field carries `entryElements`.
  - Round view: one assertion that `annotateForRound` keeps the key (spread).
- **Verification:** `cd server && npm test -- complementary-elements assessment-view sp-view` then full `npm test` and `npm run build`.
- **Falsifier:** in `complementaryElementsOf`, drop the length check (pair `min(length)` entries) → the "shorter by one" and view mismatch cases go red; in `shape`, add the key for every field → "no other field has the key" goes red; emit `result` unnormalized → digit-string case red (`expected 101, received "101"`).
- **Red run:** predicted — greenfield artifact (observed in T-1): new spec files fail first on the missing module / missing `entryElements` (`expected [...] received undefined`); the quoted assertion-level red goes in `execution.md` before the task closes.
- **Disqualifier:** a red caused by a TypeScript import error is not the assertion red — the falsifier mutations above must be run against the finished code and each named test seen failing on its assertion; a green obtained with the view tests using a hand-built field instead of `buildAssessmentView` is not evidence.
- **Consumers:** `rg "reportedLevel|buildAssessmentView" server/src server/test` (P-6): `assessment.service.ts:3352`, `sp-view.service.ts:404`, spreads `assessment-view.ts:804,831`, `sp-view.service.ts:421-424`; SP CSV `sp-view/sp-csv.ts` reads values only; strict pins in `server/test/assessment-view.e2e-spec.ts` and `sp-view.e2e-spec.ts` must stay green (their fixtures have no IPSR fields). Client `client/src/app/core/domain/complementary-innovations.ts:106` (read later by Yeck).
- **Review:** `checklist` — small, pure, additive back-end change with unit coverage.
- **Done criteria:** all listed tests green; full `npm test` and `npm run build` green in `server/`; falsifier mutations observed red and quoted in `execution.md`; diff limited to the scope files.
- **Skills:** `nestjs`, `nestjs-feature`, `nestjs-testing`, `tdd`

## T-2: `front-contract.md` for Yeck

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-1, FR-2 (communicated)
- **Design refs:** design § 6, § 8, § 9
- **Scope:** `docs/specs/changes/review-evidence-per-entry/front-contract.md`: endpoint(s), exact JSON example, absent cases, zip rule (pair `entryElements[i]` with `value[i]` before `complementaryEntries` filters and renumbers), fallback to today's numbering, `label: null` → show `resultId`, no change to `value`.
  - Backend route: n/a — documentation
- **Tests:** n/a — document.
- **Verification:** the JSON example is copied from a T-1 test fixture output (same keys, same types); manual read against design § 6-7.
- **Falsifier:** an example whose key names or types differ from `AssessmentFieldModel` / the T-1 fixture → mismatch on comparison.
- **Red run:** n/a — document.
- **Disqualifier:** an example written from the design text instead of the test output.
- **Consumers:** Yeck (front), `onecgiar-qa-a1`.
- **Review:** `skip-eligible` — documentation only; claim to prove at execute: the example matches the T-1 fixture byte for byte on keys and types.
- **Done criteria:** file exists, example matches T-1, linked from the coordinator message.
- **Skills:** `cognitive-doc-design`
