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


Round 1 correction approved by Santi ("si arregla todo", 2026-12-14). W-1 decided: Admin rows count, strict `>`. Fix delta `beebeef8`.

## Scoped re-judgment 1 (frozen ledger + delta `beebeef8`)

| Judge | Verdict | Round-1 items |
|---|---|---|
| A | CHANGES | C-1..C-4, S-1, W-1..W-6 resolved |
| B | CHANGES | C-1..C-4, S-1, W-1..W-6 resolved |

### New findings

| ID | Finding | Judges | Severity |
|---|---|---|---|
| N-1 | The by-move exception of the step-3 gate has no time bound: after the step-1 close a moved cell stays "in step 2 by move" forever, so the early step-3 move reopens with step 2 closed or step 3+ in force, which `earlyTimeGate` refuses on purpose (`early-readiness.ts:50-56, 80-83`) | A, B | **confirmed severe** |
| N-2 | MAS-R-3 said the withdraw is refused "as after the close"; after the close it is allowed (OQ-8) | A (warning), B (suggestion) | info |
| N-3 | DD-9 silent on an Admin acting as a role (withdraws at any time today, `assessment.service.ts:2774`) | A | info |
| N-4 | `sp-response.service.ts:158-163` visibility runs before `membershipFor` (`:164`), so the stamp is not loaded yet | A | info |

## Round 2 correction (final allowed)

N-1: by-move exception only while step 1 is in progress or step 2 is still upcoming; every other state answers exactly as today; readiness GET bounded the same way; test with step 3 in force + moved cell refused (design § 7.5, DD-6). N-2: MAS-R-3 reworded; DD-9 states it is stricter than after the close on purpose. N-3: the refusal also applies to an Admin acting as a role. N-4: § 7.3 first row loads the stamp before the check.
Fix delta `d01776ce`.

## Scoped re-judgment 2 (final, frozen ledger + delta `d01776ce`)

| Judge | Verdict | N-1..N-4 |
|---|---|---|
| A | APPROVE | resolved at source |
| B | APPROVE | resolved at source |

### Info (warnings, not auto-fixed)

| ID | Finding | Judges |
|---|---|---|
| I-1 (applied by Santi's choice after approval, design § 7.5) | In the by-move window a cell may mix moved (stamped) results with results a later step-1 load added and the step-1 close ended (unstamped). With no candidate left the cell counts as in step 2 by move, so the early step-3 move could take the unstamped ones before their program could answer. Suggested: require every round-1 result of the cell ended by the close or a move to carry the stamp (or show that MAE readiness covers it) | A, B (warning) |
| I-2 | DD-9 listed before DD-8 in § 10 | B (suggestion) |

JUDGMENT: APPROVED ✅
