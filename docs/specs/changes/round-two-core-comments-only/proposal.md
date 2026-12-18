# Round-2 catch-up: only results with round-1 core comments — Proposal

| Field | Value |
|---|---|
| Spec Path | `docs/specs/changes/round-two-core-comments-only` |
| Type | Change (business rule correction on a shipped feature) |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → nestjs, nestjs-data, nestjs-testing · Angular 22 (`client/package.json`) → angular-developer |
| Approval Mode | gated |
| Branch | `fix/round-two-core-comments-only` (from `origin/staging`, which contains `changes/round-two-move-existing-only`) |
| Owner | Santi (back and front; Yeck on holiday) |
| Source | Mariagiulia, QA - GROUP (Teams), 2026-12-18 09:07 and 09:44; PROD check by Claude 09:30–09:48 (comments export of timeline 2 plus Fields config) |
| Deadline | Step 3 of the December testing batch closes **19 Dec 2026, 14:59 CET**; the batch will not be extended (Santi, QA - GROUP) |
| Related | `changes/round-two-move-existing-only` (in PROD, PR #29) |

## 1. Intent

The round-2 catch-up ("Bring into round 2") must take **only results that received round-1 comments on core fields**. A result whose round-1 comments are all on non-core fields never goes to round 2. This is Mariagiulia's rule: "solo tengo que ver pending en ronda 2 los que recibieron comentarios en core fields".

## 2. Problem / current behavior

- **How a candidate is chosen today.** A candidate is the round-1 row of the timeline that ended `returned`, or that is still open with the step-1 close's not-finished mark, and that has no round-2 row (`server/src/ingestion/early-readiness.ts:233-248` `earlyCandidateRoundOne`).
- **Returned means any comment.** A round-1 result ends `returned` with ANY non-withdrawn comment, core or not (`server/src/assessment/assessment-rules.ts:44-48`).
- **Only resubmitted results are taken.** A returned result is taken only when the feed shows it submitted again after the return (`server/src/ingestion/load-rules.ts:198-221`, `RETURNED_NOT_RESUBMITTED`). The run only keeps items the Reporting feed lists (`server/src/ingestion/load-runner.ts:344-380` `keepEarlyCandidates`).
- **PROD evidence.** In the December testing batch (timeline 2) there are 27 returned results:

| Kind of round-1 comments | SP03 | SP09 | Total |
|---|---|---|---|
| At least one core field | 8 | 10 | 18 |
| Non-core fields only | 9 | 0 | 9 |

  - Core fields come from PROD Fields config, 2026-12-18: Result level, Result type and Evidence for all types; readiness for Innovation development; the five innovation-use fields plus Level number for Innovation package; Stage for Policy change; none for Other output and Capacity sharing.
  - The readiness shows SP03 with 10 resubmitted and 6 waiting, and SP09 with 4 resubmitted and 6 waiting.
  - **Risk 1:** the button can bring SP03 results with no core comment.
  - **Risk 2:** it leaves out 6 SP09 results with core comments that were not resubmitted.

## 3. Proposed outcome

- **Who is a candidate.** A catch-up candidate must also have at least one non-withdrawn, non-deleted round-1 comment on a field that is core in the round-1 assessment's pinned field-config version for its result type.
- **What every count reads.** The readiness counts, the "N not resubmitted" line, and the run all read that same definition (one function, as today, S-2/DD-4).
- **Per-result answer.** The Admin, and Mariagiulia, can see **which** candidates are back and which are waiting, by result code, not only counts.

## 4. Scope

| In | Out |
|---|---|
| The candidate definition (store query plus `earlyCandidateRoundOne` callers) gains the core-comment condition, **in the Lead window only** (catch-up) | The step-2 → 3 and step-1 → 2 early moves (unchanged) |
| The readiness answers per-result lists (codes back and waiting) | A normal round-2 load (unchanged) |
| The drawer shows those codes (front, small) | The round-1 end rule (`returned` on any comment stays) |
| Specs and e2e for the new rule | Relabelling the load history |

## 5. Non-goals

- Changing what "returned" means in round 1.
- Building a review screen for non-resubmitted results.

## 6. Affected users, systems, specs

Admin (Cycle view, Lead card strip and drawer), the Lead assessors (what they receive), `server/src/ingestion` (readiness, runner, store), `client/.../cycle` (drawer list). Spec `changes/round-two-move-existing-only` (RTM-R-2, RTM-R-6) is amended by this one.

## 7. Visual reference

None. The change reuses the existing drawer; it adds a list of codes, with no new layout.

## 8. Requirement delta preview

**MODIFIED**
- RTM-R-2 / RTM-R-6: in the Lead window, a candidate needs a round-1 comment on a core field; results with only non-core comments are not candidates (not counted, not moved).

**ADDED**
- Readiness lists the candidate codes per cell, split into back and waiting, so the Admin sees which results are not resubmitted.

**OPEN (decides Option B)**
- Do core-commented results that the program did **not** resubmit go to round 2 too? Asked to Mariagiulia at 09:49; pending.

## 9. Approach options

| Option | What | Effort | Risk |
|---|---|---|---|
| **A: core filter + per-result list** | Add the core-comment condition to the candidate definition (Lead window only). Resubmission is still required. The readiness returns codes. | ~2–3 h with review + PR | Low: narrows an existing rule; same run path |
| **B: A + bring non-resubmitted core results** | Also create round-2 rows for core-commented results the program did not resubmit | ~1–2 days | **High.** These results are not in the Reporting feed (the run only keeps listed items), so there is no fresh snapshot. The round-2 row would reuse round-1 data the program never changed, and `RETURNED_NOT_RESUBMITTED` would be bypassed. It also touches the Reporting state check. It does not fit before 19 Dec 14:59 safely |
| C: no code; the Admin picks cells by hand | Use "Program and type" to avoid cells with non-core results | 0 | Does not work: cells mix core and non-core results (e.g. SP03 Innovation development) |

## 10. Recommended approach

**Option A now**, before the deadline.
- It removes the 9 non-core results from the catch-up and shows Mariagiulia exactly which core results are still waiting for the program.
- If she answers that non-resubmitted core results must also go (Option B), it becomes its own spec after the deadline. Meanwhile the program can still resubmit them, and they then move with the button.

## 11. Risks, dependencies, open questions

- **Q-1 (Mariagiulia):** do non-resubmitted core results go? Decides whether Option B is needed later.
- **Q-2:** carried results (not finished at the step-1 close) may have no comment at all. Do they need a core comment too? Recommendation: keep them as candidates; MG's rule speaks of returned results with comments. Confirm.
- **Pinned config:** the round-1 assessment pins its field-config version (`assessment.service.ts:2297-2307`). Core is read from that version, not today's config, so a later config edit cannot change who qualifies.
- **Deadline:** the merge to PROD needs Cris and a deploy before 19 Dec 14:59 CET.
- KZ-ingestion--timeline-sync-2: every test pinning the old candidate rule (readiness, runner, chain specs, e2e) is owned by this change.
- KZ-ingestion--timeline-sync-1: fixtures for comments and config versions carry the stored shape.

## 12. Success criteria

- In timeline 2 on PROD, the drawer counts only the 18 core-commented results: back plus waiting adds up to at most 18, and none of the 9 is counted or moved.
- The drawer lists the waiting codes.
- The step-2 → 3 and step-1 → 2 moves are unchanged (existing specs green).

## 13. Next step

```text
/akili-specify changes/round-two-core-comments-only
```
