# qatest walk: Lead "Not implemented" highlight (QA-02 a)

Human check (HITL) after the `dev` deploy. **This walk gates the merge to `staging`** unless Santi waives it by name (KZ-assessment--step-1-assessment-1): run it, or write "waived: <reason>" in `execution.md`.

## At a glance

| | |
|---|---|
| Who | Santi, with a Lead test account and a PPU test account (held by Santi). Credentials are never written here |
| Where | qatest (TEST), after the branch is merged to `dev` through its `-dev` copy |
| Data | Result 10214, or a copy of it in a test timeline that has a PPU step |
| What it leaves behind | One *Not implemented* decision, one step-5 row and one `qaed` QA release in TEST |
| Baseline for "unchanged" | Today's `staging` behaviour (a result escalated to the TPB reads *Pending for TPB review*; the TPB lists and decides it) |

## 0. Before the walk (deploy checks)

- [ ] The `dev` pipeline finished and applied migration `0030_lead_not_implemented` on TEST (the pipeline runs `drizzle migrate`; nobody migrates by hand). Check: `assessment_comments.state`, `comment_decisions.decision` and both `comment_events` state columns list `not_implemented` as their last member.
- [ ] MySQL-only checks owed from T4 and T5 (the unit fakes cannot settle them):
  - [ ] **T4** `ppuStepSql` LEFT JOIN (`assessment.store.ts:918-924`, `worklist.store.ts:463-467`): open a round-2 result of a timeline **with** a PPU step and one **without**. Expect no duplicate rows and no error; the step-5 row is null when the timeline has no PPU step. Baseline: staging opens both.
  - [ ] **T5** `ppuStraightSql` (`worklist.store.ts:392-394`) in the listings and counts: the same result is listed for the PPU and **not** for the TPB, and the TPB counts do not include it. Baseline: staging lists an escalated result for the TPB and counts it *Pending for TPB review*.

## 1. The walk

Follow the order. Each row says what to do, then what to expect.

| # | Do | Expect |
|---|---|---|
| 1 | As the Lead, open result 10214 in round 2. Find a **core** field whose round-1 comment the program **accepted** | The comment offers *Escalate to TPB* and *Not implemented*; neither is required (LNI-R-1: "the comment offers the choices *Escalate to TPB* and *Not implemented*, and neither is required"). A comment the program disagreed with offers *Agree with the program* and *Escalate to TPB* only, as on staging |
| 2 | Mark *Not implemented* with **no** text | Refused: `VALIDATION_FAILED` (LNI-R-1: "IT MUST refuse *Not implemented* without a text (`VALIDATION_FAILED`)") |
| 3 | Mark *Not implemented* with a text. Validate every other core field | The field turns grey and its green is cleared (LNI-R-2: "When the Lead marks *Not implemented*, a green mark on that field is cleared, as *Escalate* clears it today."). No *Agree with the program* beside it (from the contract, not the spec). Baseline: *Escalate* does the same on staging |
| 4 | Click *Finish review* | The review ends and the result does not become Quality Assessed (LNI-R-2: "the review ends and the result does **not** become Quality Assessed"). It reads *Pending PPU*, not *Pending for TPB review* (LNI-R-3: "IT MUST NOT read *Pending for TPB review* at any point") |
| 5 | Check the Lead round-2 counts of the timeline | The result is in **Escalated** (LNI-R-7: "The Lead round-2 counts (`changes/lead-round-two-counts`) SHALL count a result whose Lead review ended with a not-implemented case in the **Escalated** bucket."). Baseline: an escalated result counted Escalated on staging |
| 6 | As the TPB, open the TPB list, its counts and the Overview lane. Open the result by its URL | The TPB never sees it (LNI-R-3: "it must NOT appear in any TPB list, count or Overview lane, and a TPB opening it by URL gets the same 404 as any result out of scope") |
| 7 | As the PPU, open the PPU list | The result is listed and opens (LNI-R-3: "the PPU of the result's scope lists it and can open it"), reading *Pending PPU*. Open it: the comment is a case. From the contract and the tests, not the spec: *Done* is its only choice (`choices: ['ppu_done']`) and the view has no read-only reason |
| 8 | As the PPU, mark the case **Done** | The field turns green, the result ends Quality Assessed and one `qaed` release is queued (LNI-R-5: "the field turns green, the result ends Quality Assessed and one release is queued"). The un-Done check needs two cases, so it is in the mixed copies below |
| 9 | As the program (SP view), open the result | The comment reads *Accepted*, as before the Lead's review (LNI-R-6: "the comment reads *Accepted*, as before the Lead's review"); no *Not implemented* anywhere |
| 10 | In the SP view, read the answered count of the timeline (the one the program's filters use) | The not-implemented comment is counted as answered, like an accepted one. The spec clause behind it is LNI-R-6: "the comment reads *Accepted*, as before the Lead's review". The count itself comes from the code (`ANSWERED_STATES`, `sp-view.store.ts:59-64`, read through the program-side state), not the spec. The unit tests check only that the SQL carries the value; this row is the real MySQL check. Compare with the count before the Lead's *Finish review* |
| 11 | Download both exports (admin comments export; SP export) | See section 2 |

### Mixed copies (optional, two more copies of the result)

Copy A and copy B: on each, the Lead marks one accepted core comment *Escalate to TPB* and another *Not implemented*, then clicks *Finish review*. Quoted line from LNI-R-4: "The TPB SHALL see and decide only the TPB cases."

| # | Do | Expect |
|---|---|---|
| A1 | Copy A. As the TPB, open the result. Side with the program on the escalated comment and finish | The result reads *Pending PPU* (LNI-R-4: "THEN the result reads *Pending PPU*, with the not-implemented case as its only PPU case"). It does not end Quality Assessed (LNI-R-4: "BUT it must NOT end Quality Assessed") |
| A2 | Copy A. As the TPB, before finishing, look at the not-implemented comment | It is in the thread as context only; no choice is offered (LNI-R-4: "AND the TPB must NOT be offered a decision on the not-implemented case at any point") |
| B1 | Copy B. As the TPB, side with the assessor on the escalated comment and finish. As the PPU, open the result | The PPU lists two cases (LNI-R-4: "THEN the PPU sees two cases: the TPB one and the not-implemented one") |
| B2 | Copy B. As the PPU, mark one case **Done**, then clear that Done | The result is still not Quality Assessed. Clause: LNI-R-5: "BUT a clear (un-Done) never ends the result". The result also did not end on the first Done, because the other case is open |
| B3 | Copy B. As the PPU, mark both cases **Done** | The last Done ends the result Quality Assessed with one release (LNI-R-5: "The result SHALL end Quality Assessed, with one `qaed` release, on the Done that leaves no case open while every core field is green."). Copy B also feeds the admin export row in section 2 |

## 2. Export checks

| Export | Expect |
|---|---|
| Admin comments export | Run it on mixed copy B, before B3, so one row is escalated and one is not implemented. LNI-R-9: "THEN the two rows read `Escalated to TPB` and `Not implemented (PPU)` in *Highlight*". From the contract, not the spec: 29 columns; **Highlight** right after *Lead assessor comment*; other rows empty; *Lead assessor decision* reads `Not implemented (to PPU)`; *Comment state* reads `Not implemented` until the PPU's Done, then `Done`. Baseline: staging has 28 columns and no Highlight |
| SP export | LNI-R-9: "BUT the SP export must NOT name any reviewer"; LNI-NFR-5: "No reviewer name, nickname or email in the SP export". Look in every cell; the *Role* column names only the role. From the contract, not the spec: *Lead assessor decision* reads `Not implemented (to PPU)` and *Comment state* reads `Accepted` |

## 3. Pass and fail

- **Pass:** every row of section 1 and 2 matches (the mixed copies too, unless Santi waives them by name in `execution.md`), and section 0 is ticked.
- **Fail:** note the row, the result code and what the screen showed in `execution.md`; the branch does not go to `staging`.
- **Cleanup:** the walk leaves its data in TEST (one decision, one step-5 row, one QA release). Do not clean by hand; the next qatest reload resets it.

## 4. Rollback note

Migration `0030` rolls back with `server/drizzle/rollback/0030_lead_not_implemented.down.sql`, and the rollback is **lossy once a not-implemented value is stored** (`comment_events` is append-only). Run the preflight counts in that script's header first, and roll the code back before the schema.
