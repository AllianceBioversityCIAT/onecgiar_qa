# An optional second assessment in round 1 — Proposal

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/round-one-second-assessment` |
| Slug | `round-one-second-assessment` — derived from free-text argument (Teams screenshot + "validate whether this was in the legacy QA repo") |
| Status | **Approved** — Santi, 2026-12-07 ("con esto validamos la propuesta … luego pasamos al specify"), after the two business answers below |
| Type | Change (the system does what its spec says; the spec dropped a legacy behaviour) |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-testing, nestjs-data · Angular (`client/package.json`) → angular-developer |
| Approval Mode | gated |
| Source | Teams chat with Mariagiulia (QA process owner), 2026-12-07 07:20–07:22 · legacy repo `AllianceBioversityCIAT/QA` (branch `master-v2`, read 2026-12-07) · business answers by Santi, 2026-12-07 (§ 3.1) |
| Visual source | None supplied |
| Depends on | none. Modifies `assessment/step-1-assessment` FR-17 / FR-18 and touches the round-2 hand-off of `escalation/round-2` |
| Semaphore (CLAUDE.md § 4) | 🔴 — changes the QA flow (round 1); business decision taken by Santi, Nicoleta asked to confirm the legacy flow |
| Author | Claude, run by Santi (owns `server/`) |
| Last updated | 2026-12-07 |

## 2. Intent

In round 1, any result can get a **second assessment**, but it is **optional**. A reviewer marks the result for **Further assessment**; a marked result waits for a second reviewer, who either **validates the first assessment** or leaves their own comments, and only then goes to the program. An unmarked result behaves exactly as today. Both reviewers appear in "Assessed by".

## 3. Problem / Current Behavior

**What Mariagiulia reports (Teams, 2026-12-07):** neither she nor Lea can save a second assessment; only one is saved. When the Lead assessor reviews the result a second time, there is no place to say "validate first assessment" or to leave a different comment.

**Why, in today's code:**

- Every reviewer works on **one shared assessment** per membership and step, and **exactly one end succeeds**; every later write gets 409 `ASSESSMENT_FINISHED` (`docs/specs/assessment/step-1-assessment/requirements.md:342-345`, FR-17; design DD-3, `design.md:296`).
- The end can be **automatic**: once every core field is green and the result has no round-1 comment, the first validation write ends it `quality_assessed` (`server/src/assessment/assessment-rules.ts:34-42`).
- The end queues the release to Reporting right after the commit (FR-18, `requirements.md:349-359`), so the program gets the result after one check.
- A field validation is **one row per assessment and field, last write wins**, with one `updated_by` (`server/src/database/drizzle/schema/assessment-field-validations.ts:16-37`).
- "Assessed by" is a single person, the one who ended it (`server/src/assessment/assessment.service.ts:1078`).
- This was deliberate: OQ-6 was closed as **"One finish wins; Assessed by is that person"**, citing P2-3910 comment 44785 (`docs/specs/assessment/step-1-assessment/execution.md:611`). The mockup still names the stage **"Assessed by 2 assessors"** (`docs/ideas.md:26`, `docs/overview-admin-requirements-2026-11-17.md:109`).

### 3.1 Business answers (Santi, 2026-12-07)

| # | Answer |
|---|---|
| B-1 | **Every result type** can have a second assessment (not only innovations). |
| B-2 | The second assessment is **not mandatory**. |
| B-3 | A result goes to the program after one assessment **unless it is marked "Further assessment"**; a marked result waits for the second one (legacy behaviour). |

## 4. What the legacy QA did (validated, `AllianceBioversityCIAT/QA`)

| Legacy behaviour | Where |
|---|---|
| **Many assessors per result and round.** "Assessed by" is a many-to-many table; anyone who validates or comments is added. Round 1 and round 2 keep separate lists ("Assessed by R1 / R2") | `CGIAR-QA-back-deprecated/src/migrations_runned/1617808381246-addAssessedByColumn2Evaluations.ts`, `1622988719686-addAssessedSecondRound.ts` · `server/src/api/comments/comments.service.ts:237-260` · `server/src/api/evaluations/evaluations.service.ts:998-999` |
| **Each reviewer's own comments**, tagged with the cycle (round) | `server/src/api/comments/comments.service.ts:262-272` |
| **"Approved without comments" per field and round**, written by whoever approves | `CGIAR-QA-back-deprecated/src/controllers/CommentController.ts:1198-1270` |
| **"Further assessment" flag** (`require_second_assessment`) per result, toggled from the result page; the list shows the tag; while it is set the result stays "in progress" for the program | migration `1633987142841-addRequireSecondAssessmentToEvals.ts` · `server/src/api/evaluations/evaluations.controller.ts:443-462` · `client/src/app/components/results-table/results-table.component.html:200-202` · `CGIAR-QA-back-deprecated/src/_helpers/Util.ts:904-906` |

`UNVERIFIED — Nicoleta to confirm`: who could set the flag and who did the second check in practice (a second assessor or the Lead). Message sent through Santi, 2026-12-07.

## 5. Proposed Outcome

| Who | Today | After |
|---|---|---|
| Reviewer in scope, round 1, any result type | No way to ask for a second check | Can **mark / unmark "Further assessment"** while the assessment is open |
| 1st assessor, **unmarked** result | Their end releases the result | **Unchanged** |
| 1st assessor, **marked** result | Their end releases the result | Their finish leaves it **"Assessed by 1 assessor"**; nothing goes to the program; the auto-end on all-green does not release either |
| 2nd reviewer, marked result | 409, nothing saved | Sees the first assessment; **Validate first assessment** (agrees, no comment needed) or adds their own comments / validations; their finish is the real end and releases |
| Program | Gets the result after one check | Same for unmarked results; for marked ones, after the second check, with both reviewers' comments |
| Admin, Results list, export | One "Assessed by" | "Assessed by" lists both; the list shows the **Further assessment** tag; the stage reads "Assessed by 1 / 2 assessors" |

## 6. Scope

- `further_assessment` flag on the round-1 assessment: set / clear by a reviewer in scope while it is open; audited.
- Round-1 end rule: a marked result's first end is intermediate (no release, no visibility to the program); the second end is the real one (FR-18 release unchanged).
- "Validate first assessment" action for the second reviewer, and their own comments and validations on the same shared assessment.
- "Assessed by" as an ordered list (1st, 2nd) per round.
- Client: flag toggle and tag, second-reviewer banner and action, "Assessed by" list.

## 7. Non-Goals

- Making the second assessment mandatory or per result type.
- Two independent, blind assessments merged later.
- Round 2 (Lead / TPB / PPU) rules, beyond receiving a result with two assessors.
- Changing the AI suggestions or their metrics.

## 8. Affected Users, Systems, And Specs

- Assessors, Lead assessors (if they do the second check — OQ-2), Admin, Program (timing).
- `server/src/assessment/` (rules, service, store, controller), `result_assessments` schema + migration, release outbox trigger.
- Client review page and results list.
- Specs: `assessment/step-1-assessment` (FR-14, FR-15, FR-17, FR-18), `escalation/round-2` (hand-off), Overview stages, export P2-3914 ("Assessed by").

## 9. Visual Reference

- Source: None. The mockup already names the stages "Assessed by 1 assessor / Assessed by 2 assessors"; the legacy "Further assessment" tag is the reference for the flag.

## 10. Requirement Delta Preview

### ADDED
- A round-1 result can be marked "Further assessment" (optional, any result type).
- On a marked result, a second reviewer can **validate the first assessment** or add their own comments; both are recorded.

### MODIFIED
- FR-17: one end, **or two when the result is marked**; the release goes after the last one.
- Auto-end on all-green: on a marked result it closes the first assessment only.
- "Assessed by": a list instead of one person.

### REMOVED
- None.

## 11. Approach Options

| Option | What | Trade-off |
|---|---|---|
| **A. "Further assessment" flag (chosen, B-3)** | Optional flag; marked results wait for a second check on the same shared assessment | Matches the legacy flow; unmarked results keep today's timing |
| B. Hold every result until the step closes | No release on the first end; release on a 2nd end or at window close | Delays every program; needs a new step-close release job |
| C. Release, then add | Release as today; a later second check sends the result back | Two round-trips with Reporting per result |

## 12. Recommended Approach

Option A. It adds one flag and one intermediate end state to today's shared assessment, keeps the FR-18 release untouched for unmarked results, and reproduces the legacy `require_second_assessment` behaviour.

## 13. Risks, Dependencies, And Open Questions

| # | Question | Default for `/akili-specify` (unless the owner says otherwise) | Owner |
|---|---|---|---|
| OQ-1 | Who may set / clear the flag? | Any ASSESSOR or LEAD_ASSESSOR in scope, and an Admin acting as one, while the round-1 assessment is open (before its first end) | Nicoleta / Mariagiulia |
| OQ-2 | Who does the second check? | Any reviewer in scope **other than** the first one; a Lead assessor of that result type may do it in round 1 (MG: "the Lead assessor validates the result a second time") | Nicoleta / Mariagiulia |
| OQ-3 | Can the second reviewer turn a green field grey? | Yes — same shared assessment, same write rules | Mariagiulia |
| OQ-4 | Is there a deadline for the second check? | No automatic release; the Admin sees marked results waiting and can clear the flag to release with one check | Santi |
| OQ-5 | Results already released this cycle with one check | Left as they are; no reopening | Santi |

- **Risk:** reverses a Jira-backed rule (P2-3910 AC21); the ticket needs a comment so specs and Jira agree.
- **Risk:** a marked result with no second reviewer stalls; OQ-4 covers it.
- **Workaround until it ships:** a second person can still comment **before** the first one finishes; once finished it is closed.

## 14. Success Criteria

- An unmarked result behaves exactly as today (all current step-1 tests stay green).
- A marked result is not released at the first end (manual or automatic); the second end releases it once.
- The second reviewer can save "Validate first assessment" or their own comments, and both names appear in "Assessed by".
- The flag and the "Assessed by" list are visible in the Results list and the export.

## 15. Next Step

```text
/akili-specify changes/round-one-second-assessment
```
