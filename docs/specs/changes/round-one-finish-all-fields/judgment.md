# Judgment Day — design of `changes/round-one-finish-all-fields`

| Field | Value |
|---|---|
| Target | `design.md` (v1) against `requirements.md`, `proposal.md`; code at `1e3a1f4d` |
| Mode | judgment_day, two blind read-only judges (akili-reviewer, sonnet), author on opus |
| Requested by | Santi, 2026-12-19 (Step 2.5 Review Design) |
| Round 1 decision | Santi: **Fix and Re-judge** |

## Round 1 — frozen ledger

| ID | Severity | Judges | Status | Finding |
|---|---|---|---|---|
| J-1 | severe | A-1, B-2 | confirmed | `shownAtSignOff` ignores `visible_when` and type applicability: `fieldOf` drops a non-core non-ToC field whose `visible_when` fails (`assessment-view.ts:349-361`), and the server's Assessed set is config-wide (`assessment.service.ts:2315-2319`) → deadlock |
| J-2 | severe | A-2, B-1 | confirmed | `staysOnPage` also keeps `changedInReporting` (and `thread`) fields (`field-state.ts:211-212`); round 1 carries the tag after a re-lock (`assessment.service.ts:3553-3565`, `assessment-view.ts:837-847`) → page names a field the server ignores |
| J-3 | severe | A-3, B-4 | confirmed | P-8 false: `finishAt` reads neither snapshot nor catalog; `open()` reads them outside the unit of work (`assessment.service.ts:3462-3466`) |
| J-4 | warning | A-4, B-5 | info | Acting Admin with unknown step: page takes step as closed and shows every Assessed field (`review-store.ts:243`); server applies the in-progress rule |
| J-5 | warning | A-6, B-6 | info | Consumer sweep incomplete (≈15 client/server spec files, `server/src/assessment/AGENTS.md`); `client/e2e` does not exist |
| J-6 | warning | A-5, B-7 | info | DD-3: gate the wider Finish scope on round 1 + assessor mode; `reader.scope` is read only by `blocksFinish` |
| J-7 | suggestion | B-3 | suspect | `required` undefined (no catalog row) must read as shown |
| J-8 | suggestion | A-7, A-8, B-8, B-9 | info | Count line wording, P-1 line numbers (`:1302`, `:1333`), parity table to include whitespace / `0` / `false` |

## Round 1 — correction (fix actor: author)

J-1, J-2, J-3 fixed by replacing DD-1: the sign-off builds the **same fields the page receives** (one extracted helper shared with `open()`) and applies only the page's own hide rules on those fields. J-4..J-8 folded in as design adjustments (DD-6, consumer list, gating, ledger rows). See `design.md` v2 §6, §7, §9, §11.

## Round 1 — scoped re-judgment (design v2)

J-1, J-2, J-3: **fixed** (both judges). J-5, J-7: fixed. New, from the fix:

| ID | Severity | Judges | Status | Finding |
|---|---|---|---|---|
| J-9 | severe | RB-2 (single) → settled by author re-run | confirmed at source | P-6 false: `findComments` = `buildCommentsQuery` (`assessment.store.ts:1105-1131`) filters only `deletedAt`; the view carries withdrawn comments. v2 cited the thread query |
| J-10 | warning | RA-2, RB-3 | confirmed | Helper placed before the unit of work runs on every finish path → new failure modes on round 2 / TPB / closed branch, against RFA-R-3 |
| J-11 | warning | RA-1, RB-6 | confirmed | "Empty" prose ≠ `formatValue === '—'` (`[null]`, `['']`, `[[]]` read `—`; `[null, null]` does not) |
| J-12 | severe | RB-1 (severe), RA-3 (warning) | confirmed | DD-6 "wait until step known" leaves Finish disabled for good when the step read fails or finds no step (`review-store.ts:501-516`) |
| J-13 | warning | RB-4, RA-4/RB-5 | confirmed | Role gate narrower than the server; P-9/P-10 named `checkReportingChanges` (PPU only) instead of the round-1 relock path |
| J-14 | suggestion | RA-5, RA-6, RA-7, RB-7, RB-8 | info | Narrow the helper to the round-1 slice; stale-read window; budget under-sized |

## Round 2 — correction (final fix round)

Design v3: §6.1 round-1 slice helper, run lazily inside the unit of work on the sign-off branch only (J-10, J-14); §6.2 exact `formatValue` empty port and withdrawn-only case (J-9, J-11); §7 DD-6 waits only while the step read is in flight, unknown falls back to the server's 409 (J-12); DD-3 gate without role (J-13); P-6, P-9 re-cited, P-10 removed (J-9, J-13); budget 6 tasks / ~700 LOC / 9 rounds (J-14).

## Round 2 — scoped re-judgment (design v3)

J-9, J-11, J-12, J-13: **fixed** (both judges). J-10, J-14: partially fixed; no severe finding from either judge.

| ID | Severity | Judges | Status | Finding |
|---|---|---|---|---|
| W-1 | warning | FA-1, FB-1, FB-2 | confirmed | In-tx reads under-specified: the write store lacks `findComments` / `findReportingChanges`, `hasTakenRelock` is pool-bound; pool reads inside `run()` risk starvation (pool 10) and hold locks during network reads |
| W-2 | warning | FA-2 | info | §2 Page row still said "assessor mode, step known" |
| W-3 | warning | FA-3, FB-4 | confirmed | DD-6 flag lifecycle (set before ready, clear in `finally`, reset on result change) and fallback refusal copy unspecified |
| W-4 | suggestion | FA-4, FB-3, FB-4 | info | Empty wording vs `notApplicable`; nested blank cases; tag set by `annotateForRound` |

Warnings are info under this protocol (no fix round left, none severe). They were folded into design v3 as plain edits, **not re-judged**: §6.1 split reads (pool/network before the unit of work, gated on the pre-lock step judgment; DB reads through the tx store; race case accepted), §2 row, §7 flag lifecycle and copy rule, §6.2 wording, DD-5 cases, §3 files, §10 budget, P-10.

**JUDGMENT: APPROVED ✅** — no severe finding remains after round 2; warnings W-1..W-4 applied as unreviewed edits (owner to check at the tasks gate and in T-2 review).
