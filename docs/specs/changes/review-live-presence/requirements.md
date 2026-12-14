# Review presence — Requirements

## 1. Document Control

| Spec path | Status | PRD stories | Last updated |
|---|---|---|---|
| docs/specs/changes/review-live-presence | Draft | — (no ticket; team request) | 2026-12-11 |

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-11) and Santi's answers Q-1..Q-3 the same day |
| Depends on | `changes/round-one-shared-assessment` (on `staging`) |

## 2. Executive Summary

Two or more reviewers can work on the same result at once (shared round-1 assessment). Today each page is a snapshot taken when it opened: nobody knows the other one is there, and the other's approvals appear all at once on the next tap. This spec lets every reviewer on a result **see who else can write on it right now**, and in round 1 **see that someone else changed it** with a Refresh button. Nothing about writes, rules or last-write-wins changes.

## 3. Glossary

| Term | Meaning |
|---|---|
| Present reviewer | A user who has the review page of a result open, visible, and **can write** on it (assessor, Lead, TPB, PPU or an Admin acting as one of them) |
| Presence label | The way the review page already names a reviewer: the nickname, "Admin · <nickname>" (or "Admin") for an Admin acting as a reviewer, and "Assessor #<id>" when there is no nickname; a QA Admin viewer also sees the real name beside the alias ("First Last (alias)"), as on the rest of the page since F-055 (Santi, 12-Dec: the page rule wins). The server never sends a name or email; nobody but a QA Admin viewer ever sees a real name |
| Page read | The moment the review page last read the result from the server (opening it, Refresh, or one of the re-reads the page already does) |
| Change by another reviewer | A round-1 validation, Check all / Uncheck all, or a comment added or withdrawn by another user after the page read. A Lead's deletion of a round-1 comment does not count: the server does not record it as a reviewer change (accepted gap, `judgment.md` A-13) |

## 4. System Context & Scope

- **In scope:** the review page of a result (`/results/:code`), every round and every reviewer role; a server read that says who is present and what changed since the page read.
- **Out of scope:** push channels (WebSocket/SSE), locks, presence in the Results list or Overview, history or metrics of presence, the program (SP) view.
- **Current behavior (cited):**
  - The page reads the result once on opening and re-reads only after a replayed write, overlapping writes or an error (`client/src/app/pages/workspace/review/review-store.ts:324-385`, `:312-321`, `:502-506`).
  - A green/grey write answers with every validation of the result and the page paints them all (`server/src/assessment/assessment.service.ts:779`; `review-store.ts:998-1008`). This stays: it is the "tap brings everything" Santi described (Q-1).
  - Check all / Uncheck all sends `all: true` from what the page shows (`review-store.ts:426-434`).
  - The server records each round-1 reviewer's last change (`last_change_at`) per assessment; round 2 does not use that table (`assessment.service.ts:1310-1330`, `:3244-3247`).
  - Nothing records who has a result open (`grep -rn "presence" server/src client/src/app` → no hits at `906b7ce6`).
  - The API runs behind an Apache load balancer, one PM2 process per server, possibly several servers (`docs/sp-view/README.md:79`). So presence cannot live in one server's memory (Santi chose a database table, 2026-12-11).

## 5. Stakeholders / Personas

| Role | Scope | What they need |
|---|---|---|
| Assessor (round 1) | Results assigned to them in step 1 | Know another assessor is on the same result; know when that person changed it |
| Lead / TPB / PPU | Their round-2 step | Know another person who can write is on the same result |
| Admin acting as a reviewer | Any result | Same as the role it acts as; it appears to others as "Admin" |
| Admin read-only (not acting) | Any result | Can open the page; **never appears** to others (Q-2) |
| Program (SP) | Its program, inside Reporting | Nothing changes; never sees presence |

## 6. Functional Requirements

### FR-1: See who else can write on this result

While a user has a result's review page open and visible, the page SHALL show the presence labels of the **other** present reviewers of the same result and round.

#### Scenario: Two assessors on the same result
- GIVEN assessor A has result 8605 (round 1) open
- WHEN assessor B opens result 8605 (round 1)
- THEN within 25 s A's page shows "Also here: <B's label>"
- AND within 25 s B's page shows "Also here: <A's label>"
- BUT it must NOT show the user their own label
- AND IT MUST use the same label the page uses for that reviewer elsewhere (nickname, "Assessor #<id>", or for a QA Admin viewer the real name beside the alias, as since F-055 — amended by Santi on 12-Dec), never an email, and never a real name for anyone but a QA Admin viewer; the presence answer itself carries labels only

#### Scenario: Several reviewers
- GIVEN A, B and C are present on the same result and round
- THEN each page lists the other two, in the order they arrived, in one line

#### Scenario: Someone leaves
- GIVEN A and B are present
- WHEN B goes to another page, opens another result, signs out, or closes the tab
- THEN A's page stops showing B within 70 s (sooner, at A's next beat, when B's page could say it left; closing the tab and signing out rely on the 70 s limit)
- AND with nobody else present, the "Also here" line is not shown at all

#### Scenario: Hidden tab
- GIVEN B has the result open in a tab that is not visible
- THEN B stops counting as present within 70 s
- AND when B's tab becomes visible again, B counts as present again within 5 s

#### Scenario: Who never appears
- GIVEN an Admin opens a result **without** acting as a reviewer (read only)
- THEN that Admin does not appear on anyone's page
- AND IT MUST be the same for any user whose page is read only (step closed, review finished, out of their step)
- BUT a read-only user MAY still see who else is present

#### Scenario: Different rounds or results are separate
- GIVEN A is on result 8605 round 1 and a Lead is on result 8605 round 2
- THEN neither sees the other
- BUT it must NOT mix results or timelines either

#### Scenario: Access
- GIVEN a user who cannot open result 8605 (out of scope)
- WHEN they ask the server who is present on it
- THEN the answer is the same 404 the review read gives
- AND IT MUST NOT reveal any label

UI states: the line is absent when nobody else is present; no loading state (it appears when the first answer lands); a failed presence read shows nothing and no error toast (FR-5). Responsive: one line that wraps under 390 px; announced politely to screen readers only when the list changes.

### FR-2: Know the result changed (round 1)

On a round-1 page, when another reviewer changed the result after the page read, the page SHALL show who and how long ago, with a **Refresh** button that reads the result again in place.

#### Scenario: A approves everything while B looks
- GIVEN B read result 8605 (round 1) at 10:00:00
- WHEN A approves every field at 10:01:30
- THEN within 25 s B sees "<A's label> changed this result 1 min ago." and a Refresh button
- AND tapping Refresh re-reads the page in place: every field A approved is green, and the notice goes away
- BUT the page must NOT re-read by itself (Q-1)
- AND IT MUST accept one known edge: a change made in the ~2 s before the re-read raises the notice again once, until a read lands more than 2 s after the last change (design DD-4)

#### Scenario: A tap still brings everything (as today)
- GIVEN the notice is showing on B's page
- WHEN B greens one field
- THEN, as today, every validation the server holds is painted (A's approvals included)
- AND the notice stays until the page reads the result again, because comments and sign-offs of A are not in that answer

#### Scenario: Several changers
- GIVEN A and C both changed the result after B's page read
- THEN the notice names both, most recent first, with the time of the most recent

#### Scenario: Own changes
- GIVEN only B wrote since the page read
- THEN no notice is shown
- BUT it must NOT treat a sign-off alone (Finish) as a change, as the "changed later by" rule already does

#### Scenario: Rounds without the change record
- GIVEN a round-2 page (Lead, TPB, PPU)
- THEN FR-1 applies and no change notice is shown

### FR-3: Check all / Uncheck all on an out-of-date page

When the change notice of FR-2 is showing, Check all and Uncheck all SHALL read the result again instead of writing.

#### Scenario: B taps Uncheck all after A approved
- GIVEN the change notice is showing on B's page
- WHEN B taps Uncheck all (or Check all)
- THEN the page re-reads the result, no validation is written, and B sees "This result changed. Look at the fields again, then try again."
- AND a second tap after the re-read writes as today, unless the notice came back (another change in the ~2 s before the re-read, FR-2), in which case it re-reads again
- BUT it must NOT write anything on the first tap

### FR-4: Leaving ends presence

The page SHALL stop telling the server it is present when the user leaves the result (another route, another result, another round, sign-out) and SHALL say it left when it can.

#### Scenario: Switch result
- GIVEN A is present on 8605
- WHEN A opens 8568 from the list
- THEN A counts as present on 8568 and, within 70 s at most, no longer on 8605

### FR-5: Presence never gets in the way

A failure of the presence read SHALL never block, slow or interrupt the review.

#### Scenario: Server error
- GIVEN the presence read answers 500 or times out
- THEN the review page works as today, shows no toast, and tries again on the next beat
- AND the last known "Also here" line and change notice are cleared after two failed beats in a row, so stale names do not stay

#### Scenario: Offline write queue
- BUT presence beats must NOT go into the unsent-writes queue or count as unsent work

## 7. Non-Functional Requirements

| ID | Attribute | Scenario (source → stimulus → response) | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Performance | Open review page → one beat every 20 s while visible → server answers | ≤ 6 DB statements per beat, not counting the auth guard's cached user read; no Reporting or AI call; p95 ≤ 300 ms on qatest | new |
| NFR-2 | Load | 100 reviewers with a page open | 5 beats/s at steady state (100 ÷ 20 s); extra immediate beats at most one per page every 5 s; presence rows bounded (idle rows deleted after 10 min) | new |
| NFR-3 | Privacy | Any presence answer or log line | Labels only (nickname/default/"Admin"); no email, name or token; logs carry ids and fixed words only (module rule, `server/src/assessment/AGENTS.md`) | QAS privacy |
| NFR-4 | Accessibility | Screen reader, keyboard | "Also here" and the notice are live regions announced politely only on change; Refresh is a focusable button; WCAG AA contrast with existing tokens | UX AA rule |

### Defect classes and their gates

| Defect class this spec can produce | Gate (command or check) | Substitute / accepted risk |
|---|---|---|
| Wrong people shown (self, read-only Admin, other round/result, out-of-scope 404) | Server unit tests on the presence service with a fake clock (`cd server && pnpm test --reporter=dot`) + e2e for the 404 (`pnpm test:e2e`) | — |
| Expiry wrong (ghost stays, live user vanishes) | Unit tests with a fake clock: live at 44 s, gone at 46 s after the last beat; page-level gone by 65 s, never later than 70 s | — |
| Change notice wrong (own change, sign-off counted, round 2) | Unit tests over `last_change_at` rows vs the page-read time | — |
| Page re-reads by itself / Check all writes on stale page | Client store tests (`cd client && npx ng test --watch=false`) | — |
| Beats keep running after leaving / while hidden | Client store tests with fake timers and `document.visibilityState` | — |
| Type drift between server answer and client model | `cd client && npx ng build`; `cd server && pnpm build` | — |
| Two real browsers on qatest | No automated check | Human check at the HITL pause: two accounts on qatest, success criteria of `proposal.md` § 12 |
| Beats treated as writes on the client (queued, counted, replaying the queue) | Interceptor test with `NOT_A_WRITE` (`cd client && npx ng test --watch=false`) | — |
| Stale beat answer painted after a result or round switch | Client presence-service test with deferred answers | — |
| Migration wrong or not reversible | `cd server && pnpm build && pnpm test` (schema spec); applied by the qatest pipeline on deploy (no local DB, team rule) | Down script reviewed; checked on qatest at T-6 |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | See who else can write | 7 | T-1, T-2, T-3, T-5, T-6, T-7 |
| FR-2 | Know the result changed (round 1) | 5 | T-1, T-3, T-5, T-6, T-7 |
| FR-3 | Check all on an out-of-date page | 1 | T-5, T-7 |
| FR-4 | Leaving ends presence | 1 | T-3, T-5 |
| FR-5 | Presence never gets in the way | 2 | T-4, T-5 |
| NFR-1..4 | Performance, load, privacy, accessibility | — | T-1, T-2, T-3, T-5, T-6, T-7 |
