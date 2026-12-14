# Review presence — Judgment Day (design)

| Field | Value |
|---|---|
| Target | `design.md` (draft) against `requirements.md` + `proposal.md`, worktree at `906b7ce6` + spec files |
| Mode | Blind dual review, two read-only judges (akili-reviewer, model sonnet; author model opus) |
| Round | 1 — judged, fixed (Santi chose Option A and the fix round, 2026-12-11), scoped re-judgment by both judges |
| Status | Closed — approved |

## Confirmed by both judges — severe

| ID | Judges | Finding | Evidence (as run by the judges; C-3 re-run by the architect) | Fix |
|---|---|---|---|---|
| C-1 | A-1, B-2 | `writeDecision` does not know a review is finished, so finished reviewers would appear (FR-1 "Who never appears") | `scope.ts:396-428` reads no status; `open` adds `finished` at `assessment.service.ts:3319`, `:3370`, `:3383-3389` | `writable = decision.writable && !finished` (own assessment for the caller's role); unit case; ledger row |
| C-2 | A-2, B-3 | A PUT/DELETE beat is a write to the request-safety interceptor: counted in `WriteEvents.inFlight`, waits behind queued writes, may replay them, carries an `Idempotency-Key`; `NO_QUEUE` only stops `offer` (FR-5) | `request-context.ts:25-29`; `request-safety.interceptor.ts:56-64`, `:76-77`, `:95`; `write-events.ts:33-46`, `:86-90`; `review-store.ts:1072` | New request-context token that makes the interceptor treat the beat as a read; `core/http` in scope; interceptor test |
| C-3 | A-3, B-1 | P-1 is contradicted in part: the API sits behind an Apache load balancer, "PM2 runs one process per server … N servers behind the balancer". One PM2 process does not mean one server | `docs/sp-view/README.md:79` (re-run 2026-12-11); `docs/specs/auth/cognito-native-session/execution.md:1059` | Decision for the user: confirm one server in TEST and PROD before T-1, or go back to Option A (MySQL table) |
| C-4 | A-4, B-4 | The beat's `round` is unspecified and leave fires only on result change; the round switch and Act-as switch change the membership under the same target (FR-1 rounds, FR-4) | `review-store.ts:942-961`, `:1069`; `assessment.store.ts:699-706` | Key = (timeline, result, `view().round`); always send `round`; leave the previous key on any key change and on a switch to read-only |
| C-5 | A-5, B-6 | No guard for a beat answer landing after a key change; a stale `changes` would block the next result's Check all | `review-store.ts:297`, `:987-989` (`seq`, `still`) | Tag each beat with its key; drop mismatched answers; clear state on key change; client test |
| C-6 | A-6, B-7 | P-10's grep does not reproduce ("only sp-access") | `Throttle` hits in `auth.controller.ts`, `auth-throttle.ts`, `auth.module.ts`, `assessment.module.ts`, `sp-access.controller.ts` | Re-cite as `APP_GUARD` → `app.module.ts:38-39` (no throttler guard); `@AuthThrottle()` opt-in (`auth-throttle.ts:65`) |

## Both judges — warning (info, fixed with the round if cheap)

| ID | Judges | Finding | Fix |
|---|---|---|---|
| W-1 | A-7, B-5 | `target()` and `reload()` are private in `ReviewStore` | Watch public `timelineId`/`resultCode`/`view`; add public `refresh()` + `refreshing` |
| W-2 | A-8, B-9 | `readAt` stamp point unspecified; a write committing after the read can carry an earlier `at` | Stamp `readAt` before the first read, minus a small margin; accept a repeated same-second notice |
| W-3 | A-9, B-11 | Label rule conflict: `reviewerLabel` gives "Admin · nick" and "—" for a null nickname; requirements say "Admin" / default | Align requirements to the page's existing label (`reviewerLabel`) and pass the fallback "Assessor" |
| W-4 | A-12, B-10 | A beat that becomes non-writable keeps the entry up to 45 s | `drop` when not writable |
| W-5 | A-11, B-13, B-8 | NFR-2 is exactly 5 req/s before the extra immediate beats; statement count disputed (A: 5, B: 4) and excludes the auth guard | Minimum 5 s between immediate beats; NFR-2 restated; count measured by a statement-counting fake |
| W-6 | A-14, B-14 | Sweeper must follow the module pattern (self-rescheduling `setTimeout`, `unref`, shutdown hook, clock factory); controller needs `@ReadAccess()` / `@ApiActingRole()` | State it in §7 |

## One judge only — suspect (not auto-fixed)

| ID | Finding |
|---|---|
| A-10 | Test points 59/61/71 s do not match the 45 s TTL (requirements gate row) |
| A-13 | A round-1 Lead comment delete does not move `last_change_at`, so it never raises the notice |
| A-15 | `review-view.html:81-93` cite should be `:81-91`; multi-changer wording unspecified |
| B-12 | Tab close / sign-out leave: TTL only unless `pagehide` + `keepalive` |
| B-15 | SSR not a defect (`app.routes.server.ts:8` renders review client-side); add a row |
| B-16 | Same user in two tabs: one tab's leave hides the user up to 20 s |

## Counts

Confirmed severe 6 · warnings (both) 6 · suspect 6 · contradictions 0.

## Round 1 — scoped re-judgment (both judges, blind)

| Item | Judge A | Judge B |
|---|---|---|
| C-1..C-6 | all fixed | all fixed |
| W-1..W-6 | fixed (W-2 partial → RA-1) | fixed |
| New severe | none | none |
| Verdict | PASS | PASS |

New warnings and suggestions, applied by the architect after the re-judgment (doc-only, no severe finding, so no second round):

| ID | Finding | Applied in |
|---|---|---|
| RA-1 / RB-3 | `readAt − 2 s` can re-raise the notice once after a re-read; FR-2/FR-3 did not say so; hidden-tab beat could be held by the 5 s gap | requirements FR-2 (AND IT MUST), FR-3; design § 6, § 8 (visibility beat exempt from the gap) |
| RA-2 / RB-1 | Migration also needs `meta/_journal.json`, `meta/0021_snapshot.json` and the `schema.spec.ts` count bump; journal conflicts textually with 0020 | design § 4 |
| RA-3 | `ON DELETE CASCADE` breaks the repo's FK convention (`no action`) | design § 5 |
| RA-4 / RB-5 | `proposal.md` numbers, route and columns stale | proposal § 3 superseded note |
| RA-5 / RB-4 | Upsert must be one statement, `arrived_at` assigned before `seen_at`; server clock skew > 2 s not covered | design § 5, § 6 |
| RA-6 | Budget carried over from the in-memory design; ledger row ID collides with judgment C-1; `AssessmentView` count 21 vs 22 | design § 10 budget (~650 + ~700 LOC), § 11 row renamed K-1, count tool noted |
| RB-2 | `view().round` may be undefined for round 1 | design § 6, § 8 (`?? 1`) |

Unverified by the re-judges (no shell): remote-branch part of P-12; re-run by the architect with `git ls-tree` over every `origin/*` branch on 2026-12-11.

JUDGMENT: APPROVED ✅
