# Judgment Day — `changes/round-one-second-assessment` design

| Field | Value |
|---|---|
| Target | `design.md` (Phase 2 draft) against `requirements.md` and `proposal.md`, HEAD `026d883` |
| Judges | Two blind read-only judges (A, B), same scope and criteria, run in parallel 2026-12-07 |
| Round | 1 — findings merged; correction waits for the user's OK |
| Status | Open |

## Confirmed by both judges (severe)

| ID | Finding | Judge A | Judge B | Evidence |
|---|---|---|---|---|
| S-1 | DD-4 compares the pre-lock `held` record with the locked row, but neither `held` (`MembershipRecord.assessment`) nor `buildAssessmentLock` carries the first-end columns; the file and the premise are missing from § 4 / § 11 | F-2 (severe) | J-1 (severe) | `assessment.service.ts:290-303`, `assessment.store.ts:118-160, 1213-1232` |
| S-2 | `release-single` skips `lockForWrite`, so it never checks `membershipEnded`, round 1, or the timeline share lock; a first-ended marked result can also have its membership ended `timeline_closed` by a later load (`endExpired`) and then never release; the summary would name the admin, not A | F-1, F-4 | J-3 | `assessment.service.ts:1006, 1078`; `ingestion/loads.unit-of-work.ts:469-482` (re-read by the parent) |
| S-3 | FR-2 says the first end records its outcome ("with outcome returned"); the design stores and returns none | F-6 (warning) | J-2 (severe) | `design.md` § 5, § 6 — severity disputed, defect agreed |

## Agreed warnings (info, not auto-fixed)

| ID | Finding | A | B |
|---|---|---|---|
| W-1 | After a first end, A may still withdraw (and, via `lockForWrite`, not delete) own comments; withdraw changes the outcome B confirms | F-3 | J-6 |
| W-2 | B's first validation after a `quality_assessed` first end (even on a non-core field) is a silent final end | F-9 | J-5 |
| W-3 | FR-8 surfaces Overview (`overview-live.ts`) and the round-2 view's embedded round-1 assessment have no design or file entry | F-7 | J-9 |
| W-4 | Budget cites T-1…T-6 that do not exist yet | F-11 | J-12 |
| W-5 | `release_sent` audit actor becomes A after an admin release | F-5 | J-14 |
| W-6 | Garbled "all 409 except none" | F-10 | J-11 |

## Single-judge findings (suspect, info)

F-8 view `canWrite` / read-only reason for A · J-4 flag route error order (`FLAG_LOCKED` vs `SECOND_REVIEWER_REQUIRED`) · J-7 P-3/P-4 call-site labels · J-8 § 9 compatibility direction reversed; old client reads first-end `pending` after Finish as locked (`review-store.ts:910`) · J-10 Drizzle journal/snapshot, `.down.sql` naming, FK drop order · J-11 error lists and idempotency per route · F-5 `admin/acts-as-reviewer` not listed in Modifies.

## Premise Ledger

- Both judges reproduced P-1…P-10 at `026d883` (P-4 labels corrected by J-7).
- P-11 and P-12 settled by both: P-11 true (`ai-suggestions.service.ts:121-180` never calls `lockForWrite`; A can still log AI usage after a first end); P-12 true for jobs, but see S-2 for `endExpired`.
- Missing rows: `held` contents (S-1), admin write model (S-2), `membershipEnded` / `endExpired` (S-2), release actor (W-5), sort on `assessedBy` (`worklist.store.ts:574`).

## Contradictions

None.

## Round 1 — correction and scoped re-judgment

- Correction (user OK "1", 2026-12-07): S-1, S-2, S-3, W-1, W-2 applied to `requirements.md` (FR-2, FR-3, FR-5, FR-7, FR-11) and `design.md` (§§ 3–11).
- Scoped re-judgment (both judges, blind): **S-1, S-2, S-3, W-1, W-2 resolved**; no severe new defect; P-4, P-8, P-11..P-17 reproduce.
- New non-severe items, folded in as info:

| ID | Finding | A | B | Applied |
|---|---|---|---|---|
| NEW-1 | Expiry guard is not race-free (`endExpired` takes no lock) | warning | warning | Window accepted; Admin release accepts a `timeline_closed` membership with a first-ended pending assessment (repair path) + concurrency test; guard scoped to `timeline_closed`; P-18 added (UNVERIFIED, Low, owner T-3) |
| NEW-2 | How `releaseSingleAt` builds its context | warning | suggestion | Own minimal context; finisher override on `applyEnd` / `endAssessment` |
| NEW-3 | Flag route error order contradicts `lockForWrite` | warning | — | `lockForWrite` option skips 1(a) for the flag route |
| NEW-4 | Check 1(b) would hit validate-first | suggestion | — | 1(b) limited to Finish and validations |

JUDGMENT: APPROVED ✅ — round 1, 2026-12-07 (severe findings resolved and re-judged; remaining items are info, applied without a second round).
