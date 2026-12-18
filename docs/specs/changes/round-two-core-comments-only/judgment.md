# Judgment Day — design of `changes/round-two-core-comments-only`

| Field | Value |
|---|---|
| Target | `requirements.md` + `design.md` (intent `proposal.md`), branch `fix/round-two-core-comments-only` at `9adc331a`, 2026-12-18 |
| Judges | Two blind read-only `akili-reviewer` instances (A, B), same scope and criteria |
| Round | 1 (no fix round: no severe finding) |
| Counts | Confirmed severe 0 · corroborated warnings 5 · single-judge warnings 2 · suggestions 4 |

## Corroborated by both judges (warnings, `info`)

| ID | Finding | A | B |
|---|---|---|---|
| J-1 | The in-memory loads store holds no comments, assessments or config versions, so "the same rule over its in-memory data" has nothing to read. It needs a stated data source and a ledger row. The e2e then proves a TypeScript copy of the rule, not the SQL | A-3 | B-1 |
| J-2 | No gate runs the SQL: the store spec compares `toSQL()` text and the e2e use the in-memory store. A qatest read tests it only while the qatest timeline is in its Lead step. The PROD read is the real proof | A-1 | B-3 |
| J-3 | The 18/9 baseline came from **today's** Fields config, but the rule reads the **pinned** version. The baseline is ambiguous unless the pinned version equals today's, or the baseline is rebuilt per version | A-2 | B-3 |
| J-4 | The start gate (`judgeEarlyStart`, `loads.service.ts:879`) also goes through `countEarlyCells` and has no ledger row. It uses `nowInRome(now)`; the run uses `nowInRome(load.startedAt)` | A-6 | B-4 |
| J-5 | Were any non-core results **already moved** in PROD with today's button? Such results stay in round 2 and in `moved`, and nothing here takes them back. Check before the deploy | A-5 | B-6 |

## Single judge

| ID | Finding | Judge |
|---|---|---|
| J-6 | `waitingCodes` comes from `waiting`, which also counts not-listed, duplicated and held results. The "Not resubmitted yet" title over-claims (`loads.models.ts:153-156`) | A-4 (warning) |
| J-7 | The server view type `EarlyReadinessCellView` (`loads.service.ts:210-221`) is missing from the touched files | B-2 (warning) |
| J-8 | P-3 cites the Lead's version join; the round-1 join is at `assessment.store.ts:927-933` (same pattern) | A-7 |
| J-9 | P-11 is a PROD UI read but is marked verified at a commit | A-9 |
| J-10 | 27 returned results against 26 readiness candidates (SP03 17 against 16): one result unexplained | A-8, B-5 (suggestion) |
| J-11 | Q-2 is still open in the proposal but became a SHALL in RCC-R-1 without saying it is an unconfirmed default | A (holds) |

## Confirmed by both

- The join path is correct: one assessment per round-1 membership, a unique `(cycle_id, number)` per version, and the round-1 row's `result_type_key` is the right key.
- Liveness (not withdrawn, not deleted) matches the export default and the CHECK constraint.
- Moving `catchUp` before `keepEarlyCandidates` is safe: same `store()` call and failure path, and no reader in between.
- `totals.waiting` (the strip line) and `ready` narrow with the cells.

## Resolution

Applied to the design as an Adjust round (Santi to confirm at the gate): J-1, J-2, J-3, J-4, J-6, J-7, J-8, J-9, J-11 (doc and ledger changes); J-5 and J-10 become pre-deploy checks owned by the HITL.

JUDGMENT: APPROVED ✅ (no confirmed severe finding; warnings recorded as `info`)
