# Judgment Day — design.md (front, T-2 catch-up)

| Field | Value |
|---|---|
| Target | `design.md` front part (§1-3, 6-10) against `requirements.md` RTM-R-5..7, at `b3e433c6` + uncommitted spec docs |
| Mode | judgment_day, round 1 |
| Judges | 2 blind read-only (`akili-reviewer`, model sonnet; author model opus) |
| Verdicts | Judge A: REJECT · Judge B: REJECT |
| State | **approved** (round 2) |

## Premise Ledger attack

Both judges re-derived P-1..P-9: every citation reproduces; both greps return the same file lists; 9 rows correct. Gaps: P-7 cites the per-step state but not the non-overlap rule (`server/src/admin-config/timelines/timeline-rules.ts:231` `OVERLAPS_PREVIOUS_STEP`, judge B); missing rows for the drawer's hard-coded copy, the error copy, the readiness cache over time, and the drawer-side threading.

## Frozen ledger

| ID | Finding | A | B | Status |
|---|---|---|---|---|
| F-1 | Drawer hero and buttons are hard-coded step-3 text (`early-move-drawer.ts:193, 210-211, 227, 249, 254`; toast `early-move.ts:143`): catch-up would say "before their step opens… stay in step 2", forbidden by RTM-R-7 | SEVERE | SEVERE | **confirmed severe** |
| F-2 | Refusal / unavailable copy (`load.copy.ts:75-76, 100-103`, `early-copy.ts:108-112`): "only while the programs step…", "Use a normal load", "waiting again", wrong for catch-up; `load.copy.ts` not in the file list | SEVERE | SEVERE | **confirmed severe** |
| F-3 | Whole-group rule left implicit: `groupReady` (`early-groups.ts:101-103`) blocks a program/type group with any waiting-only cell, contradicting the catch-up `groupHint` and RTM-R-6 "groups follow the same rule" | SEVERE | WARNING | confirmed, severity split |
| F-4 | `allowWaiting` threading not enumerated (group(), programGroups, typeGroups, readyCounts, movableKeys, selectedCells; drawer mode, movableCells, matrix, groups, selected, submit): a miss makes a pickable cell drop at submit | WARNING | WARNING | confirmed info |
| F-5 | `catchUp` signal hygiene: signature unspecified, must be set on every open (also `openDrawer`), the strip's union call `mover.openDrawerFor` needs both signatures | WARNING | SUGGESTION | confirmed info |
| F-6 | `from`/`to`/`matrixCaption` and the existing kinds' `title`/`action` values not specified | WARNING | SUGGESTION | confirmed info |
| F-7 | Budget (~90 prod LOC, 2 rounds) understated; spec files not listed; RTM-R-5 BUT cases without named tests | WARNING | SUGGESTION | confirmed info |
| F-8 | P-7 citation incomplete (non-overlap rule) | — | WARNING | suspect |
| F-9 | Readiness cache (`early-reads.ts:41-43`) read once per timeline: a page open across the step-2 → 3 change shows the stale step-2 answer on the Lead strip | WARNING | — | suspect |
| F-10 | A pickable cell shows only `back`, hiding its not-resubmitted count (`early-move-drawer.ts:108-112`) | WARNING | — | suspect |
| F-11 | Focus after a move that empties the strip has no target | SUGGESTION | — | suspect |
| F-12 | §7 cites P-8 for the copy consumers (should be P-9) | WARNING | — | suspect |
| F-13 | A Lead step `in_progress` while the gate refuses (round one open) shows available then errors: existing behaviour of the other strips | — | WARNING | suspect |

## Round 1 correction (Santi: "Fix and Re-judge", 2026-12-18)

Fixed in `design.md`: F-1 (DD-6 copy table), F-2 (refusal rows), F-3 (DD-7 + RTM-R-6 scenario), F-4 (§6.3 threading), F-5 (DD-3), F-6 (§6.2 fields), F-7 (budget, spec list), F-8 (P-7 citation), F-9 (DD-8), F-10 (DD-9), F-12 (§7). F-11, F-13 accepted (existing behaviour, checked by hand).

## Scoped re-judgment 1

Both REJECT on small items: catch-up reasons still saying "move early" (A J-A / B N-2, confirmed), stale cached readiness under the fresh read (A F-9 partial / B N-3, confirmed), hero emphasis lost (B N-1 / A J-C, confirmed), whole-programs line (A J-B), group-row cue (A J-D), moved literal (A J-E), refusal kind after close (B N-4).

## Round 2 correction (final bounded round)

Fixed: DD-10 (hero parts), DD-11 (a catch-up row for every reason and code), DD-8 skeleton until the fresh read lands (P-13), whole-programs line hidden, group-row tag (DD-9), moved literal kept with reason, DD-12.

## Scoped re-judgment 2

Judge A: **APPROVE**. Judge B: **APPROVE**. Non-gating items applied afterwards (info): P-12 line ranges (73-90, 98-118), `LOADS_WINDOW_CLOSED` / `CYCLES_CLOSED` catch-up rows, `ROUND_ONE_OPEN` without count, `move()` snapshots the kind (DD-12).

JUDGMENT: APPROVED ✅
