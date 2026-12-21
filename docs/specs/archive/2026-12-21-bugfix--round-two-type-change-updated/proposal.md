# Proposal — Round-2 fields of a result that changed type read "not changed"

## Document Control

| Field | Value |
|-|-|
| Spec Path | `bugfix/round-two-type-change-updated` |
| Slug | `round-two-type-change-updated` — derived from free-text argument |
| Type | Bug |
| Deliverable | software |
| Approval Mode | gated |
| Owner | Santi (server + front) |
| Branch | `fix/round-two-type-change-updated` (from `origin/staging`) |
| Requirement source | Santi, 21-dic-2026: QA test round on qatest, result 10336 (timeline 63, round 2). No Jira ticket |
| Stack (detected) | Angular (`client/package.json`) → angular-developer, tailwind-design-system · NestJS (`server/package.json`) → nestjs, nestjs-data, nestjs-testing |
| Depends on | none |
| Parallel-safe | yes |
| Status | Proposed |

## Intent

When a program fixes a result in the Reporting Tool and the fix changes the result's type, the Lead must see in round 2 exactly which fields changed. Today the Lead sees "Not changed since round 1" on a field whose value did change.

## Problem / Current Behavior

- Result 10336 changed type between rounds: `policy_change` in round 1 → `other_output` in round 2. Source: qatest `GET /timelines/63/results/10336/assessment?round=1|2`, read 21-dic-2026 (`header.resultType`).
- Round 2 shows the new values: Result level Outcome (3) → Output (4), Result type 1 → 8, `toc.planned_result`, `toc.entries` and `toc.narrative` changed. Every field arrives with `updated: false`. Source: the same two reads, compared field by field.
- On a type change the loader stores `changed_fields = ['result_type_key']` and does not compare values (`server/src/ingestion/load-runner.ts:697-698`). This was a design decision: two types' keys could exceed the `0008` CHECK of 96 keys (`docs/specs/archive/2026-11-09-ingestion--timeline-sync/design.md:179`).
- The view marks a field `updated` only when its key is in `changed_fields` (`server/src/assessment/assessment-view.ts:748`, `:835`). `result_type_key` is never a field key, so no field is marked updated.
- The front shows "Not changed since round 1" when the program accepted the comment and `updated === false` (`client/src/app/pages/workspace/review/review.mapper.ts:709-710`). On 10336 the program accepted "This should be an output" and changed the field to Output, but the card still says it did not change.
- The same `changed_fields` feeds the carried round-1 green (`server/src/assessment/assessment.service.ts:912-918`, `effectiveGreen` in `round-two-rules.ts:115`). A core field that was green in round 1 and changed with the type is carried green in round 2, as if it were unchanged. `UNVERIFIED — confirm at source before relying on it`: no qatest result has been read yet with a round-1 green on a field that changed with the type (owner: Santi, at specify).
- The worklist still flags the result as updated, because it only checks that `changed_fields` is not empty (`server/src/assessment/worklist.store.ts:994`).

## Proposed Outcome

- A round-2 result that changed type marks as `updated` every field whose value differs from round 1. The card shows "Updated" and Before/Now (F-064), and never "Not changed since round 1" on those fields.
- A round-1 green field whose value changed with the type is no longer carried green.
- Results already loaded on qatest and PROD with `['result_type_key']` are repaired, without asking anyone to re-sync.
- Defense on the front: "Not changed since round 1" never shows when the value at comment time differs from the value now.

## Scope

| # | Area | What |
|-|-|-|
| S-1 | Loader (`load-runner.ts` `compareWithPrevious`) | On a type change, read the earlier snapshot and store the real changed keys. Count only the keys of the **current** snapshot (a key the new type no longer has is not a round-2 field). Keep `result_type_key` in the list so the type change stays recorded |
| S-2 | Existing rows | One-time repair of the memberships whose `changed_fields` is exactly `['result_type_key']`: recompute from both snapshots. Follows the title-backfill precedent (`server/src/ingestion/AGENTS.md:53`) |
| S-3 | Front (`review.mapper.ts` `acceptedButSame`) | "Not changed" also requires that the raw value at comment time equals the value now (a copy cut for size keeps today's rule; see design DD-5) |
| S-4 | Tests | Regression red → green: loader with a type change; view of a type-changed result (`updated` true, `previous` present); carried green not carried on a changed key; front mapper guard. Update the pins of the old `['result_type_key']` rule (`load-runner.spec.ts:1382`, `:1411`), per KZ-ingestion--timeline-sync-2 |
| S-5 | Docs | Amend the rule in `server/src/ingestion/AGENTS.md` and `server/src/assessment/AGENTS.md` (`changed_fields`, carried green) |

## Non-Goals

- No change to which results enter round 2 or to the "Bring results into round 2" dialog. On 10336, "Nothing to bring back" is correct: the result is already in round 2.
- No change to the 96-key CHECK or the schema.
- No new UI copy or design.
- The PPU "Changed in Reporting Tool" check and the relock check compare snapshot keys themselves (`assessment.service.ts:3890`, `relock.service.ts:332`) and are not touched.

## Affected Users, Systems, And Specs

| Who / what | Effect |
|-|-|
| Lead assessor (step 3), TPB (step 4), PPU (step 5) | See the right "Updated" fields and Before/Now on type-changed results |
| `timeline_results.changed_fields` | Holds field keys (+ `result_type_key`) on a type change |
| Specs | Amends `archive/2026-11-09-ingestion--timeline-sync` (design § 7.3 step 5) and F-064 (`previousValues` now has keys to show) |

## Visual Reference

- Source: None
- Notes: no new UI. The existing "Updated" chip and Before/Now block appear where they should; one condition on the existing "Not changed since round 1" note.

## Bug Diagnosis

### Observed Symptom
On a round-2 result whose type changed, the Lead sees "Not changed since round 1" on an accepted comment whose field did change (Result level Outcome → Output), and no field shows "Updated".

### Reproduction Steps
1. qatest, timeline 63 ("QA Test walkthrough 21 Dec"), result 10336, as Lead or Admin: `/results/10336?timeline=63&round=2`.
2. Round 1: type Policy change, Result level Outcome, assessor comment "This should be an output.", accepted by the program.
3. The program changed the result in the Reporting Tool to Other output / Output; the round-2 load brought it in (`previousMembershipId` 802).
4. Expected: Result level shows "Updated", Before Outcome / Now Output. Actual: `updated: false` on every field; the thread says "Not changed since round 1".

### Root Cause (confirmed)
`compareWithPrevious` stores `['result_type_key']` on a type change, with no per-field comparison (`load-runner.ts:697-698`). Every reader matches field keys against `changed_fields` (`assessment-view.ts:835`, `assessment.service.ts:912`), so a type change reads as "nothing changed" field by field. Confirmed by the round-1 vs round-2 read of 10336: 5 fields differ and all carry `updated: false`.

### Blast Radius

| Check | Recorded as | Result |
|-|-|-|
| **Already fixed?** | `git fetch origin; git log --all --oneline --since=30.days -i --grep="type change\|result_type_key\|changed type\|changed_fields"` → only F-064 commits (`a6b03a3e`, `c6f8fae2`, previous value on updated fields); `git log --all -5 -- server/src/ingestion/load-runner.ts` → no change to the type rule. No ticket ID | Not fixed on any branch |
| **Live path?** | Round-2 load → `LoadRunner.compareWithPrevious` (`load-runner.ts:681`), branch `previous.resultTypeKey !== snapshot.resultTypeKey` (`:697`) → `changed_fields` → `AssessmentService.open` → `annotateForRound` `changed.has(field.key)` (`assessment-view.ts:835`) → front `acceptedButSame` (`review.mapper.ts:709`). The 10336 read shows round-2 type `other_output` vs round-1 `policy_change`, so it took the `:697` branch | On the live path |
| **Siblings on the same state** | `effectiveOf` carried green (`assessment.service.ts:912-918`, used by sign-off and decisions at `:775`, `:1312`, `:1864`, `:2106`, `:2781`, `:3303`, `:3349`); F-064 `previousValuesOf` (`:3646-3653`) and `earlierSnapshotOf` (`:4204`); worklist `updated` (`worklist.store.ts:994`); SP view `updated` (`sp-view.store.ts:385`); worklist lead-pending classes (`lead-pending.sql.ts:93`) | Carried green and F-064 are wrong today; worklist and SP view only test "not empty" and stay right. Carried green is used by write paths that never read DynamoDB, which is why the fix belongs in the stored data, not on read |
| **Downstream consumers** | `load-runner.spec.ts:1382`, `:1411` pin `['result_type_key']`; front `review.mapper.ts:709-715` (`acceptedButSame`, `acceptedUnchangedOf`), `review-lead-thread.html:62`, `review-toc-section.html:36`, `review-field-card.html:21`; specs `review-view.spec.ts:1832`, `review.accepted-unchanged.spec.ts` | Specs to update in S-4; templates unchanged |

- Data integrity: no data is lost. The round-1 and round-2 snapshots both exist; only the stored diff is incomplete, so S-2 can rebuild it.
- Security: none.

### Fix Strategy
Store the real changed keys on a type change (S-1), repair the existing rows once (S-2), and guard the front note (S-3). It changes logic and data → `/akili-specify` (Lite) in Bug Mode, with regression tests red before the fix.

## Approach Options

| Option | What | Pros | Cons |
|-|-|-|-|
| A — compute on read | When `changed_fields` is `['result_type_key']`, the view computes the diff from both snapshots (it already reads the earlier one) | No migration; fixes existing rows at once | Only the view. Carried green and the sign-off/decision paths keep the wrong state, so the card says "Updated" while the write treats the field as unchanged green |
| **B — store real keys + one-time repair** (recommended) | Loader stores the current-type keys that changed (+ `result_type_key`); a one-time repair recomputes rows holding only `['result_type_key']`; front guard | One source of truth for every reader (view, carried green, F-064, writes); writes keep never reading DynamoDB | A repair step to run on qatest and PROD; need to confirm one type stays ≤ 96 keys |
| C — front only | Hide "Not changed" when the values differ | Minutes | Hides the symptom; no "Updated", no Before/Now, carried green still wrong |

## Recommended Approach

**B**, with C's front guard as a second line. It fixes the cause where it is stored, so every reader agrees, and the repair covers results already loaded on qatest and PROD.

## Risks, Dependencies, And Open Questions

| # | Item | Owner |
|-|-|-|
| R-1 | The 96-key CHECK: a type's current keys must fit. Measure the largest type's snapshot key count at specify; if one can pass 96, keep the closest safe rule (for example, only the keys the field configuration knows) | Santi, at specify |
| R-2 | The repair on PROD changes stored data. It only rewrites rows whose `changed_fields` is exactly `["result_type_key"]` and is idempotent. How it runs (startup backfill or a migration script through the pipeline) is decided at specify. On TEST it runs through the qatest pipeline (memory: pipeline runs migrations) | Santi; PROD run with Cris |
| R-3 | After the repair, a round-1 green field that changed with the type turns not-green in an open round 2. This is the correct state, but a Lead may see a field go back to pending. Worth a heads-up to the Leads if any PROD row is affected | Santi decides |
| R-4 | KZ-ingestion--timeline-sync-2: the task that changes the rule owns the specs that pin it (`load-runner.spec.ts:1382`, `:1411`) | Implementer |
| R-5 | KZ-assessment--step-1-assessment-1: the qatest walk on 10336 is a HITL task and gates the merge to `staging` | Santi |
| Q-1 | How many PROD round-2 memberships hold `["result_type_key"]` today? (Count at specify through the qatest/PROD read paths; no local DB) | Santi / Cris |

## Success Criteria

- On qatest, after the deploy and repair, result 10336 round 2: Result level, Result type and the changed ToC fields read "Updated" with Before/Now; the Result level thread no longer says "Not changed since round 1".
- A new round-2 load of a type-changed result stores the changed field keys plus `result_type_key`.
- Regression tests fail before the fix and pass after; `server` and `client` lint, tests and build are green.

## Next Step

```text
/akili-specify bugfix/round-two-type-change-updated
```

Bug Mode (Lite): it converts the confirmed root cause into the fix plan and a mandatory regression test.
