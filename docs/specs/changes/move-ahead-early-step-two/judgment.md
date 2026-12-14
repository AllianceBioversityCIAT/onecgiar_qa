# Judgment Day — move-ahead-early-step-two design

| Field | Value |
|---|---|
| Target | `design.md` at `eeef3c24`, judged against `requirements.md` and `proposal.md` |
| Mode | Blind dual review, two read-only `akili-reviewer` judges (Judge A, Judge B), same prompt |
| Round | 1 |
| Verdicts | A: CHANGES · B: CHANGES |

## Frozen ledger — round 1

### Confirmed severe (both judges)

| ID | Finding | Judges | Evidence (as cited by the judges) |
|---|---|---|---|
| C-1 | `applyEndCore` with an admin actor writes `end_*` audit rows, sets `finished_by` = admin and `ended_by_system` = 0, so it is not the close's end. DD-7 and § 7.2 rest on false behaviour; no premise row | A J-2, B J-1 | `assessment.service.ts:376-380, 425-435, 451-481`; `assessment.store.ts:1655-1658`; `release.service.ts:496-506` |
| C-2 | A round-1 withdraw stays allowed after the end while step 1 or 2 is in progress (OQ-8), so after a move an assessor can withdraw a comment the program already sees. P-14 refuted; MAS-R-3 withdraw has no design home | A J-1, B J-2 | `assessment.service.ts:2693-2694, 2815`; `role-steps.ts:202-203, 214-221`; `sp-view.store.ts:395` |
| C-3 | P-11 reader list incomplete: `sp-response.service.ts:179` (`stepState !== 'in_progress'`), `sp-view.service.ts:426-475` (`writable`/`readOnlyReason`), `scope.ts:353` (`clarificationOpen`), `role-steps.ts:221` (withdraw window), `sp-view.service.ts:233-236` (step strip); `worklist.service.ts:394` listed with no plan | A J-5, B J-3 | greps for `stepState`, `'programs'`, `in_progress` |
| C-4 | "In step 2 by move" requires all round-1 memberships ended and stamped: auto-validated/not-in-QA rows are never stamped (a KP cell with any auto-validated KP never chains), and `timeline_results.ended_at` is set only on Reporting's acknowledgement, not by the end | A J-3, B J-4 | `assessment.store.ts:1649-1667`; `release.service.ts:484-489`; `schema/timeline-results.ts:38-42`; requirements § 3 |

### Suspect severe (one judge)

| ID | Finding | Judge |
|---|---|---|
| S-1 | One `programsOpenFor` helper where `closed` never opens would hide comments on every result once step 2 closes: visibility today is `in_progress || closed`. Needs two predicates: visible = in progress, closed, or upcoming with the stamp; answerable = in progress, or upcoming with the stamp | A J-4 (`sp-thread.ts:77-78`; `sp-response.service.ts:160`; `sp-view.service.ts:260, 363`) |

### Warnings and suggestions (info)

| ID | Finding | Judges |
|---|---|---|
| W-1 | *Assessed* edge cases: acting-Admin rows are excluded (a result worked only by an acting Admin never becomes ready; an Admin change after a Finish is ignored), `as_admin` is overwritten on upsert, and same-second change vs Finish (existing "changed later by" uses strict `>`) | A J-9, B J-5 |
| W-2 | Interaction with `feat/reopen-step-one` (F-060) on moved memberships: no premise row | A J-7, B J-6 |
| W-3 | Step-3 readiness GET has no chosen cells: `available`/`reason`/open count stay timeline-wide while the timeline is in step 1 | A J-6 |
| W-4 | MAS-NFR-3 has no design home: no response exposes the stamp or the move id | B J-7 |
| W-5 | "19 verified" is false (P-11, P-14); citation drift P-9 (`:212`), P-12 (`:346-350`) | A J-8 |
| W-6 | DD-2 must name what stays in the close: locks, `markUnfinished` branch, `AssessmentFinishedError → skipped`, latest-version path; SP `step` field still upcoming → front-contract note | A J-10, B J-8 |

### No finding

Locking (a): timeline FOR UPDATE before every FOR SHARE writer, no deadlock cycle, all-or-nothing rollback, a second move gets 409, the close skips ended assessments, idempotent replay. Both judges.

## Status

Awaiting Santi's decision on round-one correction (C-1..C-4; S-1 and W-1 need a product decision or a confirmation).
