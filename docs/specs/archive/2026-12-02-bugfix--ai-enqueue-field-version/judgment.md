# Judgment Day — bugfix/ai-enqueue-field-version (design)

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md` at base `0043749` (draft, 2026-12-02) |
| Mode | judgment_day, two blind read-only judges (Sonnet; author Opus) |
| Round | 2 (scoped re-judgment done) |
| State | approved |

## Frozen ledger (round 1)

| ID | Judges | Severity | Finding | Settled |
|---|---|---|---|---|
| J-1 | B (B-1 severe); A states the same fact as a check ("an Assessed field on either side keeps the pinned item") | **severe** | `withLiveVisibility` never moves an Assessed field (`live-visibility.ts:35-40`). The FR-1 scenario *Live overlay removes a field* cannot happen, and the overlay plus the `latestVersionItems` read change nothing about eligibility: `versionItems(pinned)` alone gives the same set. | Architect re-ran `live-visibility.ts:28-50` → confirmed |
| J-2 | A-1, B-4 | warning | The read route picks the caller's current step row (round 2: the highest existing step among 3–5), not the lowest. DD-3 agrees for round 1 only, so the FR-1 *AND IT MUST* ("same rule as the read route") overclaims for round-2 TPB/PPU. | both |
| J-3 | A-2, B-5 | warning | The tally caches `null` and recounts on every hit (`ai-enqueue.service.ts:225-228`). The cache entry must keep the skip **reason**, or later lots log no reason. DD-4's "one map" also conflicts with the per-type latest cache in § 7.1 (moot after J-1). | both |
| J-4 | A-3, B-3 | warning | `pinnedVersionId` null conflates "no row" with "row whose pinned number has no version row". The read route answers 409 for the second (`assessment.service.ts:3169-3171`); the design would silently use the latest. | both |
| J-5 | A-4, B-7 | warning | P-9's grep returns 4 files; `server/src/ingestion/AGENTS.md:58` is missing. `AiTally` is also built in `load-runner.ts`. | both |
| J-6 | A-8, B-8 | warning | The proposal says `reason=no_version`; requirements and design say `skipReasons` `no_version=<n>`. The proposal also cites KZ "no new suite" while the design adds `loads.store.ai-jobs.spec.ts`. | both |
| J-7 | B-6 | warning | `skippedTypes` unit drifts on re-enqueue; NFR-3 omits the `currentFor` reads and miscounts the latest read (2 statements). | suspect (one judge) |
| J-8 | A-5 | warning | Design § 1 says the requirements were approved by Santi, but `requirements.md` Status is Draft. | suspect (one judge) |
| J-9 | A-6, A-7, B-9, B-10 | suggestion | Line drift: P-11 comment `:652-655`; P-3/P-4 call sites `:128` / `:180` / `:247`; requirements log range `:129-144`. Lot-route race with a first write unstated; round-2 insert also has no rows. | info |
| J-10 | A-9 | suggestion | `FakeFieldConfigEffective.versionItems()` returns `[]`: a pinned-path e2e needs the fake extended. | info |
| J-11 | A-10 | suggestion | Stale comments still say the view uses `effectiveFor` (`assessment.service.ts:2682`, `assessment.store.ts:305`). | info |

Counts: severe 1 (source-settled), confirmed warnings 5, suspect 2, info 3, contradictions 0.
Premise rows confirmed by both: P-1..P-8, P-10, P-13; P-11 for round 1 (re-derived: `scope.ts:211`, `role-steps.ts:37-79`, `assessment.service.ts:966-977`); P-9 not reproduced as stated (J-5); P-12 not re-run (prod).

## Round 1 correction (user chose "Fix and Re-judge", 2026-12-02)

Fixed J-1..J-8 in `requirements.md`, `design.md`, `proposal.md` (J-1: pinned path reads `versionItems` only, overlay scenario replaced; J-2: MUST scoped, round-2 divergence accepted; J-3: cache keeps reasons; J-4: `pinned_version_missing`; J-5: P-9 grep; J-6: proposal wording; J-7: NFR-3 and `skippedTypes` unit; J-8: Status). Ledger P-6 withdrawn, P-14 and P-15 added.

## Round 2 — scoped re-judgment (two blind judges, Sonnet)

| J-ID | Judge A | Judge B |
|---|---|---|
| J-1..J-8 | CLOSED | CLOSED |

New findings: suggestions only. RA-1 (count unit wording in the FR-1 missing-pin scenario), RA-2 / RB-2 (stale open question in the proposal), RA-3 (proposal line drift `:273-275`) were applied. RB-1 (this header) was updated. No severe finding, no warning, no contradiction. Rows re-run and reproduced by both: P-2, P-3, P-4, P-5, P-9, P-10, P-11, P-14, P-15. P-12 is still `UNVERIFIED` (prod; owner T-3).

JUDGMENT: APPROVED ✅
