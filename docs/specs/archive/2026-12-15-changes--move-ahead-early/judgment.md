# Judgment Day — `changes/move-ahead-early` design

| Field | Value |
|---|---|
| Target | `proposal.md`, `requirements.md`, `design.md` (draft, Phase 2), against `origin/staging` `a5045fd2` |
| Mode | judgment_day, two blind read-only judges (Sonnet; author Opus) |
| Round | 1 (judgment) — fix pending the user's go-ahead |
| Result so far | Both judges: `needs-fix` |

## Confirmed by both judges

| ID | Severity | Finding | Judges | Orchestrator check |
|---|---|---|---|---|
| J-1 | **severe** | An early load is a completed round-2 load. That fires the end-of-load `checkReportingState` (`load-runner.ts:287`) and puts the timeline in the reporting-state sweep (`loads.store.ts:1100-1126`, `exists(timeline_loads round=2, completed)`). Both act on **every** returned, not-resubmitted round-1 result of the timeline. They mark not-resubmitted ones `not_submitted`, and `isRemovedInReporting` then makes the SP view read-only for them (`sp-response.service.ts:178`). **SP01/SP06 could no longer respond during step 2.** Breaks MAE-R-5 and the hard constraint | A-1, B-1 | Re-read at `a5045fd2`: confirmed |
| J-2 | **severe** | Premise Ledger missing depended-on rows: the reporting-state check and sweep; how the runner reads `load.scope`/`load.round`; `unitOfWork.end` counting `returnedNotResubmitted` timeline-wide; the carried end path; migration ordering | A-2, B-4 | — |
| J-3 | severe (B) / warning (A) | Requirements say a cell outside the timeline's scope is 400; the design says 409 | A-4, B-2 | Confirmed by reading both docs |
| J-4 | warning | Migration `0022` assumes `0021_review_presence`, which is not on staging yet. Merge order or journal `when` must be stated | A-8, B-4b | — |
| J-5 | warning | P-13 can be settled now: release and round-2 end paths read no step dates | A-3, B (ledger) | — |
| J-6 | warning | The early load's summary still stores `returnedNotResubmitted` for the whole timeline; DD-4 overstates the scoping. The run filter should keep only candidate codes | A-9, B-7 | — |
| J-7 | warning | No rule when the timeline has no `lead_assessors` step | A-12, B-8a | — |

## Reported by one judge (suspect, not auto-fixed)

| ID | Severity | Finding | Judge | Orchestrator note |
|---|---|---|---|---|
| S-1 | severe | `error.cells` is not forwarded: the exception filter whitelists extra keys per code (`http-exception.filter.ts:195-215`); `common/error-codes.ts` and the filter are missing from §4 | B-3 | Re-read: **true**. Proposed for the fix round |
| S-2 | warning | Readiness `carried` ignores that the load drops the mark when the step-1 assessment already ended (`loads.store.ts:573-579`) | B-5 | Fold into J-6: reuse the load's own definitions |
| S-3 | warning | Withdraw window: between step 2 closing and step 3 opening, a Lead can write but not withdraw | B-6 | Proposed for the fix round |
| S-4 | warning | Step 3 already in progress alongside step 2; a removed result blocks its cell forever; a late round-1 load blocks the next move | B-8b-d | Document as limits |
| S-5 | warning | Proposal/MAE-R-8 mention the preview, but the design does not extend it | A-5 | Align the wording |
| S-6 | warning | `writable` is a page field; the timeline option's `roleSteps` still read `upcoming` | A-6 | Name it in the contract |
| S-7 | warning | Citation drift: DD-8 `:500` → `:498`; P-7's pattern also hits the private `writeDecision` | A-7, B-8b | Fix the citations |
| S-8 | suggestion | `programClarisaId` vs `programId` naming; new key after a refused start; P-8 misses `sp-view.service.ts:225` | A-10, A-11, B-9 | Fix in the docs |

## Counts

Confirmed: 7 (2 severe, 1 severe/warning split, 4 warning) · Suspect: 8 (1 severe verified true) · Contradictions: 0 · Info: B-10, B-11 (counts consistent; no-cells path upheld).

## Fix round 1 (Santi chose "Fix and re-judge", 2026-12-14)

| Finding | Fix (where) |
|---|---|
| J-1 | DD-9: an early load skips `checkReportingState`; the sweep ignores timelines with only early loads (design §2, §7.3, P-14, P-15). New MAE-R-5 scenario "Waiting results of other cells stay untouched"; new defect-class row |
| J-2 | Ledger rows P-14…P-21 added, all with citations as run |
| J-3 | 400 = shape only; any data-dependent refusal (outside scope, no candidate, waiting) = 409 `EARLY_CELLS_NOT_READY` (requirements MAE-R-2 "Bad request", design §6.2) |
| J-4 | Design §5 merge rule for 0021/0022; P-20 |
| J-5 | P-13 verified with the search as run |
| J-6 | DD-4 and §7.3: the run keeps only **candidate** codes; §6.3 documents the timeline-wide `returnedNotResubmitted` (P-17) |
| J-7 | `EARLY_NO_LEAD_STEP` 409 and readiness reason `NO_LEAD_STEP`; requirements scenario "No Lead step" |
| S-1 | §4 adds `common/error-codes.ts` and `common/http-exception.filter.ts`; P-19; defect-class row |
| S-2 | §7.1: readiness reuses `findMemberships` + `skipVerdict` (P-18) |
| S-3 | §7.4 withdraw window reads the stamp; P-12 rewritten; MAE-R-3 scenario "Withdraw before step 3 opens" |
| S-4 | Step 3 in force → `EARLY_STEP_NOT_PROGRAMS` (§6.2); removed results and late round-1 loads in "Accepted limits" |
| S-5 | Proposal §8 now says only the start takes a filter; preview unchanged |
| S-6 | Page `writable` named; timeline option `earlyOpen` (§7.4, §8) |
| S-7 | DD-8 → `:498`; P-7 command rewritten as run |
| S-8 | `programId` = CLARISA id everywhere (§5, §6); fresh key after a refusal (§6.2, P-21); P-8 adds `sp-view.service.ts:225,428` |

Budget raised to 8 tasks · ~800 LOC · ~12 review rounds.

## Scoped re-judgment round 1

| Judge | Result | Remaining |
|---|---|---|
| A | needs-fix (minor) | S-2 partial / F-A-1 warning: §7.1 misdescribed `findMemberships` (keyed by codes). S-5 partial: `proposal.md:47`. F-A-3 suggestion: missing key not in §6.2's 400 list |
| B | approve | S-5 partial: `proposal.md:47`. F-B-2 suggestion: order of refusals at the start undefined |

No severe finding remains. Every J-1…J-7 is fixed per both judges. All re-run citations reproduce (P-7, P-8, P-12…P-21). Note: `\|` in the P-8 and P-13 commands is the Markdown escape of `|` inside a table cell; the command as run uses `|`.

Editorial edits after the re-judgment (warning/suggestion level, not re-judged): §7.1 steps 1–2 (scoped candidate read, then `findMemberships`), §7.2 step 2 (time gate before readiness), §6.2 (missing `Idempotency-Key` in the 400 list), `proposal.md:47` (preview unchanged).

## Terminal

Confirmed severe: 2 (J-1, J-2), fixed in round 1 and confirmed fixed by both judges. Contradictions: 0. Fix rounds used: 1 of 2.

JUDGMENT: APPROVED ✅
