# Proposal — Who else is on this result (review presence)

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/review-live-presence` |
| Slug | `review-live-presence` — derived from free-text argument ("Cuando dos asesores entran a un resultado al mismo tiempo…") |
| Type | Change (the reported symptom is diagnosed in § 2; the server behaves as designed, the gap is that the screen is a snapshot) |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-data, nestjs-feature, nestjs-testing · Angular (`client/package.json`) → angular-developer, tailwind-design-system |
| Approval Mode | gated |
| Requirement source | Conversation with Santi, 2026-12-11. No Jira ticket named |
| Visual source | None yet (see § 7) |
| Author | Santi (business + back-end owner), 2026-12-11 |
| Proposal approved | Santi, 2026-12-11 — "si apruebo vamos con specify"; Q-1..Q-3 answered in § 11 |
| Branch | `feat/review-presence`, from `origin/staging` at `906b7ce6` (worktree `D:\PRMS\onecgiar_qa-presence`) |
| Depends on | `changes/round-one-shared-assessment` (on `staging` and `main`: several assessors per result, `assessment_reviewers`) |
| Parallel-safe | yes for the server part (new module + one table); no for the front part (`review-store.ts` and the review header, shared with every review spec) |

## 1. Intent

When two assessors open the same result at the same time, each one sees **who else is in it right now** and **when the other one changes something**, so nobody works on an outdated page or is surprised when every field suddenly flips.

## 2. Problem / Current Behavior

**What Santi saw:** assessor A approves every field. Assessor B, who opened the result before, still sees it unapproved. The moment B taps one field, every other field changes to A's state.

**Why it happens (confirmed in code):**

| # | Today | Evidence |
|---|---|---|
| 1 | The review page reads the result **once** when it opens. There is no polling, no push and no re-read on window focus; it re-reads only after a queued write is replayed, after two overlapping writes, or after an error | `client/src/app/pages/workspace/review/review-store.ts:324-385` (`load`), `:312-321`, `:502-506`; no `EventSource`/WebSocket/interval in `client/src/app/pages/workspace/review/` (grep, 2026-12-11) |
| 2 | Every green/grey write answers with **all** the validations the result holds, not only the field tapped | `server/src/assessment/assessment.service.ts:779` (`validations: this.validationRows(state)`); `client/src/app/core/api/assessment.models.ts:452-454` ("Every row the assessment holds") |
| 3 | The page paints that whole list at once, so A's earlier approvals appear on B's screen in one go | `review-store.ts:998-1008` (`applySummary` → `withMarks` on every Assessed field) |
| 4 | Validations are one shared set per result and step; last write wins | `round-one-shared-assessment/proposal.md` § 2 (`assessment-field-validations.ts:16-18`) |
| 5 | "Check all / Uncheck all" sends `all: true` from what B's (old) page shows, so B can grey out what A just approved without knowing | `review-store.ts:426-434` |
| 6 | The server already records **who last changed** a round-1 assessment and when (`last_change_at`, per reviewer) | `server/src/database/drizzle/schema/assessment-reviewers.ts` (on `origin/staging`, `lastChangeAt`); `assessment.store.ts:943` |
| 7 | Nothing records who has a result **open**; the API has no push channel (no `@nestjs/websockets`, no SSE) | `server/package.json:32-37`; `grep -rn "presence" server/src` → nothing |
| 8 | PROD API runs under PM2; whether it runs one process or several is not documented | `docs/infrastructure.md:20`, `:44` — `UNVERIFIED — confirm at source before relying on it` (owner: Cris) |

So the jump is not data loss: the server is right and B's page is stale. Showing who is inside (Santi's idea) tells B to be careful, but **alone it does not fix the stale page**: B would still see A's approvals only after tapping something. The proposal pairs presence with a "this result changed" notice.

## 3. Proposed Outcome

> **Superseded detail (2026-12-11):** the numbers, route, table columns and Check-all behavior in §§ 3, 4, 8 and 12 are the proposal-time sketch. `requirements.md` and `design.md` §§ 5-6 are the source of truth (appear ≤ 25 s, gone ≤ 70 s, `…/assessment/presence`, table keyed by membership with no nickname, Check all re-reads with a toast, no auto-refresh).

| Moment | What the assessor sees |
|---|---|
| Alone on the result | Nothing new |
| Another reviewer opens it | In the review header: "Also here: Assessor JD" (nickname, as everywhere else; "Admin" for an acting Admin). Disappears about a minute after they leave or close the tab |
| The other reviewer validates, checks all or comments | A notice: "Assessor JD changed this result 1 min ago." with a **Refresh** button that re-reads the page in place. Optional: refresh by itself when the user has nothing in progress (open comment draft, write on its way) |
| The user taps Check all / Uncheck all while the page is known to be out of date | The page re-reads first, then asks to confirm, so nobody overwrites work they did not see |

## 4. Scope

**In:**
- Server: a small presence module. `PUT …/results/:code/presence` (heartbeat every ~20 s while the review page is open and visible) answers with the other reviewers present and the newest `last_change_at` by someone else. `DELETE` on leaving (best effort; expiry covers closed tabs).
- Storage: one short-lived table (`review_presence`: timeline, result, step, user, nickname, as_admin, seen_at), migration **0021** (0019 and 0020 are taken; 0020 is `bugfix/open-in-reporting-ipsr`). Rows older than ~60 s count as gone.
- Front: heartbeat in `review-store.ts` (paused when the tab is hidden), "Also here" chip in the review header, "changed" notice with Refresh, re-read before Check all / Uncheck all when stale.
- Same scope check as the review read: only reviewers who can open that result see each other. The program (SP) view never shows or sends presence.

**Rounds:** every reviewer role that opens the review page (round 1 assessors, Lead, TPB, PPU, acting Admin). Round 1 is where the problem happens; the others get it for free.

## 5. Non-Goals

- Real-time push (WebSocket/SSE) or live field-by-field sync.
- Locking a result or a field so only one reviewer can write.
- Showing "being reviewed by" in the Results list or Overview.
- Changing last-write-wins or the shared-assessment rules.
- Storing presence history or using it in metrics.

## 6. Affected Users, Systems, And Specs

| Area | Impact |
|---|---|
| Assessors, Lead, TPB, PPU, acting Admin | See each other on the same result; see when it changed |
| `server/src/assessment/` | New presence controller/service/store; reuses `scope.ts` for access and `assessment_reviewers.last_change_at` |
| `server/drizzle/` | Migration 0021 (new table only) |
| `client/src/app/pages/workspace/review/` | `review-store.ts` (heartbeat, stale flag), review header (chip + notice) |
| Specs | `changes/round-one-shared-assessment` (read model it builds on); no requirement of it changes |

## 7. Visual Reference

- Source: None.
- Location: —
- Notes: two small UI pieces (a chip in the review header, a notice with a Refresh button) using existing spartan badge/alert and `qaBtn`. A quick HTML sketch can be made before `/akili-specify` if you want to show it to MG or Yeck.

## 8. Requirement Delta Preview

### ADDED Requirements
- While a reviewer has a result's review page open, other reviewers on that same result and step see their nickname within ~20 s, and stop seeing it within ~60 s after they leave.
- When another reviewer writes on the result after the page was read, the page shows who and when, and offers Refresh.
- Check all / Uncheck all on a page known to be out of date re-reads before writing.

### MODIFIED Requirements
- None. Writes, validation rules and last-write-wins stay as they are.

### REMOVED Requirements
- None.

## 9. Approach Options

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Heartbeat + DB table (recommended)** | Page sends a heartbeat every ~20 s; table with expiry; answer carries who is here + last change by others | Works with one or many API processes; no infra change; fits the existing HTTP + MySQL setup; also fixes the stale page | One migration; a few writes per open tab per minute (tens of reviewers → negligible) |
| B. Heartbeat + memory in the API process | Same, but kept in a `Map` in the server | No migration | Wrong if PROD PM2 or TEST run more than one process (unverified, row 8); lost on each deploy |
| C. Push (WebSocket / SSE) | Server pushes presence and changes | Instant | New dependency, proxy/CloudFront/PM2 checks with Infra, reconnection logic; too big for the problem |
| D. Only the stale notice, no presence | Poll the last change time | Smallest | Does not give what the team asked: knowing someone is inside *before* acting |

## 10. Recommended Approach

**Option A.** It is the smallest change that does both things the team needs: know who else is inside, and know the page is out of date. It stays inside today's stack (HTTP + MySQL + Drizzle migration run by the qatest pipeline) and does not depend on how many processes the API runs.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R-1 | Anonymity: reviewers are shown by nickname only (`docs/qa-context.md` § Platform roles). Presence must use the same nickname and never the email or real name | Spec |
| R-2 | Migration 0021 must not clash with other open branches; check `server/drizzle/` on `staging` and `dev` before writing it | Santi |
| R-3 | `review-store.ts` and the review header are touched by many open branches (`feat/review-*`); merge order matters | Yeck |
| R-4 | Heartbeat must stop when the tab is hidden and on sign-out, or it keeps sessions busy | Spec |
| Q-1 | **Answered (Santi, 2026-12-11):** no auto-refresh. The page updates on Refresh, or, as today, when the assessor taps an approve button, which brings the other assessor's whole set of approvals | — |
| Q-2 | **Answered (Santi, 2026-12-11):** no, a read-only Admin does not appear | — |
| Q-3 | **Answered (Santi, 2026-12-11):** PROD PM2 runs a single process. The design judgment then found that the API sits behind a load balancer with possibly several servers (`docs/sp-view/README.md:79`), so Santi kept **Option A** (MySQL table) on 2026-12-11 | — |

## 12. Success Criteria

- On qatest, two accounts open the same result: each sees the other within 20 s.
- A approves all fields: within 20 s B sees "Assessor A changed this result" and, after Refresh, every field green, before tapping anything.
- B closes the tab: A stops seeing B within ~60 s.
- B taps Check all on a stale page: the page re-reads first and nothing A did is overwritten without a prompt.
- The SP view shows nothing new; the build and existing review tests stay green.

## 13. Next Step

```text
/akili-specify changes/review-live-presence
```
