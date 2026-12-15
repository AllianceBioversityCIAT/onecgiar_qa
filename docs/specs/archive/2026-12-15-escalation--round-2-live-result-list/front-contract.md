# Front contract: round 2 live result list (T1)

Spec: `escalation/round-2-live-result-list`. Requirement: LRL-R-6. Audience: the front-end work (T6). Read only; no endpoint changes in T1.

## New status values

`QaStatus` (server `QA_STATUSES`) gains two values. The key is what the API sends and what the `status` filter accepts; the label is what the UI shows.

| Key (API value and filter value) | Label |
|---|---|
| `removed` | Removed |
| `removed_not_submitted` | Removed from QA process (Not submitted) |

Full list after the change, in API order: `pending`, `returned_to_program`, `clarification_requested`, `pending_tpb_review`, `pending_ppu`, `unresolved`, `quality_assessed`, `auto_validated`, `removed`, `removed_not_submitted`.

## Where they appear

- `status` of a worklist row and of the assessment payload (`QaStatus | null`).
- `byStatus` of the worklist counters: one more key per new status (the key set is `QA_STATUSES`, so it grows by itself).
- `statuses` of the filter options (`{ key, label }`), and the `status` query filter (`IsIn(QA_STATUSES)`): both values are valid filter options and each has its own chip (LRL-R-6).

## When a row reads them

A round-1 membership that ended `returned` and whose stored Reporting state is `removed` reads `removed`; state `not_submitted` reads `removed_not_submitted`. This wins over *Returned to program* and *Clarification requested*, also when a clarification thread exists. State NULL (served as submitted, or never checked) keeps today's statuses. The state is stored on the membership and can change back (D-3), so the status can change on a later read.

## Finished folding

Both new statuses count as **finished** in the header counters (D-2, LRL-R-6), like `quality_assessed`. Counting and the exact counter fields are done by T2; the front reads the counters as the API sends them and does not fold statuses itself.

## Read only

A row in either status opens read only, with its comments. The API refuses assessment writes on it (T2/T3); the front hides or disables the write controls when `status` is `removed` or `removed_not_submitted`.
