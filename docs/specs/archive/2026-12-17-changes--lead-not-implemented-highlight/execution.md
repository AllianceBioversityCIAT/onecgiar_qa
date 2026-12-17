# Lead "Accepted but not implemented" highlight → PPU (QA-02 a) — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `changes/lead-not-implemented-highlight` |
| Approval mode | gated |
| Branch | `feat/lead-not-implemented-highlight` (staging merged in at `2ced737b` before T1; brings `feat/sp-export-all-rounds`, DD-7) |
| Leader | Claude Code, `opus` (T1 tier) |
| Implementer / Reviewer | `akili-implementer` (`sonnet`) / `akili-reviewer` (`opus`) wrappers |
| Persona drift | `akili doctor --agents` (v2.47.0) reports leader `test-harness`, reviewer `audit-checklist`, tester `context-alignment`/`prove-behavior` outdated; implementer current. Not fixed: a `--fix` run at 09:19 today was reverted (backups in `.agents/.backup/`); reported to Santi |
| Started | 2026-12-16 |

## Task Execution History

### T1 — Migration, enums, transitions, OpenAPI literals, DTO

- **Status:** PASS · 2026-12-16 · attempts: 1
- **Skills / effort:** nestjs-data, nestjs-feature, nestjs-testing · medium (as listed)
- **Attempt 1**
  - Files changed: `server/drizzle/0030_lead_not_implemented.sql` (new), `server/drizzle/meta/0030_snapshot.json` (new), `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0030_lead_not_implemented.down.sql` (new), `server/src/database/drizzle/schema/{assessment-comments,comment-decisions,schema.spec}.ts`, `server/src/assessment/{comment-transitions,comment-transitions.spec,round-two-rules}.ts`, `server/src/assessment/dto/decide-comment.body{,.spec}.ts`, `server/src/assessment/models/assessment.model.ts`, `server/src/assessment/comments-export/comments-export.rows.ts`
  - Migration: four `MODIFY COLUMN` with `not_implemented` last; `from_state` nullable, `to_state` NOT NULL. Journal idx 30, `when` 1797440907842 (> 0029's 1797389480792); snapshot `prevId` b145d1b7-4437-4428-b045-2415623a141a = 0029 `id`. drizzle-kit's reformat of journal idx 24/25 was reverted; only idx 30 appended.
  - Red run (pre-change): DTO spec `AssertionError: {"decision":"not_implemented"}: expected [ 'decision', 'body' ] to deeply equal [ 'body' ]` (`isIn`); transitions `expected [ …(34) ] to have a length of 37 but got 34`.
  - Falsifiers executed: member mid-list → `expected 'lead_sided_program' to be 'not_implemented'`; ppu transition dropped → `expected [ …(36) ] to have a length of 37 but got 36`; body rule dropped → `expected [] to deeply equal [ 'body' ]`.
  - Implementer gate: lint 0 errors; unit 7 failed (baseline: ai-contract 1, no-qa-tokens 5, schema 0019 `node:sqlite` 1) | 6256 passed; e2e 65 files / 1899 passed; build OK; IMPORT OK then expected env-validation error. `tsc` errors only in untouched spec files (baseline noise, not diffed).
  - Evidence re-run (Leader inline, non-author): **VERIFIED** — schema, transitions, DTO, comments-export, sp-export.rows specs: 1 failed (0019 baseline) | 447 passed; `test/openapi` e2e 22 passed; migration SQL and journal inspected.
  - Reviewer: **PASS** — scope matched; disqualifiers checked (spec reads committed SQL; `when` ordering vs every entry); falsifiers trace correctly.
- **spawns:** implementer 42 calls, 177242 tokens, ended partial (assumptions only, no owed item); reviewer 13 calls, 64393 tokens, ended complete
- **ADVISORY (4R, not gating):**
  - `AssessmentOwnCommentModel.choices` enum (`assessment.model.ts:354`) lists `not_implemented` though LNI-R-1 never offers it on the Lead's own comment → forward pointer to T8 (`front-contract.md` states it never appears on own comments).
  - `choices` prose (`assessment.model.ts:302`) omits the DD-6 "when the timeline has a PPU step" clause → forward pointer to T2/T3 `[advisory-grade]`.
  - Migration `when` checked against this branch only → re-check before merge to `dev`/`staging` (design §5, W-5).
- **Not Done / Assumptions (verbatim summary):** labels interim `Not implemented` / `Not implemented (to PPU)` (T8 owns final text); existing specs pinning the old state were edited to keep the gate green — transition count 34 → 37 with refusal rows, schema migration-file count → 29, "last journal entry is 0029" tests now pin 0030 or look up idx 29; `DecisionChoice` gained the value (no runtime path emits it yet); CRLF kept in edited files; no MySQL run.
- **Decisions:** the two edited inventory pins (transition count, 0029 "ends the journal") are deliberate edits under LNI-NFR-2 — intent kept, 0030 block takes over the "greatest when" check.
- **Requirements covered:** LNI-NFR-1; LNI-R-1 (DTO text refusal); LNI-R-8 (event columns accept the value).
- **Running totals vs budget:** tasks 1/8 (tripwire 10) · diff +228/−22 tracked + 3 new files (tripwire ~1,800 LOC) · review rounds 1 (tripwire 15).
- **Final verification:** VERIFIED + Reviewer PASS.

#### Forward pointers
- T2/T3: add the DD-6 PPU-step clause to the `choices` prose at `assessment.model.ts:302` `[advisory-grade]`.
- T8: `front-contract.md` states `not_implemented` never appears in own-comment `choices`.
- Before push to `dev`/`staging`: re-check migration 0030 `when` against any branch that landed a migration first.

### T2 — Pure rules

- **Status:** PASS · 2026-12-16 · attempts: 1
- **Skills / effort:** nestjs-testing, tdd · medium (as listed)
- **Attempt 1**
  - Files changed: `server/src/assessment/{round-two-rules,round-two-rules.spec,round-two-tpb-rules.spec,round-two-ppu-rules.spec,assessment-lead-scope.service.spec,assessment-view,assessment.service}.ts`, `server/src/assessment/models/assessment.model.ts` (+171/−21)
  - `isDecidable` gains a required 5th parameter `timelineHasPpuStep`; accepted-core round-1 → `['escalate','not_implemented']` / `['escalate']`. `isPpuDecidable` accepts `not_implemented`. `tpbFieldGreen(items, hasLiveNi)` returns `false` before the empty-items check. `isTpbDecidable` untouched.
  - Placeholder call-site values (behavior-preserving; real values wired later): `assessment-view.ts` ~634 and ~810 → `false` (T3); `assessment.service.ts:2624` decide → `false` (T3); `assessment.service.ts:2055` `tpbFieldGreen` → `false` (T6); `undecidedCommentFields` → `'core', false` (required states only, flag never matters).
  - Red run (pre-change): 6 failed — `AssertionError: expected [ 'escalate' ] to deeply equal [ 'escalate', 'not_implemented' ]` (×3); `expected [] to deeply equal [ 'ppu_done' ]`; `expected null to be false`; `expected true to be false`.
  - Falsifiers executed: flag ignored → `expected [ 'escalate', 'not_implemented' ] to deeply equal [ 'escalate' ]`; disagreed gets NI → `expected [ 'agree_program', 'escalate', …(1) ] to deeply equal [ 'agree_program', 'escalate' ]`; `hasLiveNi` ignored → `expected null to be false`.
  - Implementer gate: lint clean (pre-existing warning `schema.spec.ts:4052`); tsc 55 errors before / 55 after, none in touched files; unit 7 failed (baseline set) | 6584 passed; e2e 65 files / 1899 pass; build OK; IMPORT OK.
  - Evidence re-run (Leader inline): **VERIFIED** — `vitest run src/assessment`: 112 files, 2749 passed, 0 failed.
  - Reviewer: **PASS** — only the accepted-core branch changed; disqualifier satisfied (flag looped true/false); placeholders correct for T2 scope; every direct caller updated.
- **spawns:** implementer 37 calls, 144782 tokens, ended complete; reviewer reported on completion
- **ADVISORY (4R, not gating):** `scope: LeadScope = 'core'` default now precedes a required parameter (dead default); a few spec lines exceed Prettier width; `tpbFieldGreen`'s `hasLiveNi` must be the **per-field** flag (T6), not per-result, or every core field of a mixed result reads grey.
- **Decisions:** `round-two-ppu-rules.spec.ts` "offers nothing on a not_implemented comment" narrowed — it encoded the behavior LNI-R-5 replaces (deliberate edit under LNI-NFR-2). T1 forward pointer (DD-6 clause in `assessment.model.ts:302` prose) closed here.
- **Requirements covered:** LNI-R-1 Offered / Not offered (rule side); LNI-R-2 (green false); LNI-R-4 (TPB not offered); LNI-R-5 (PPU decidable).
- **Running totals vs budget:** tasks 2/8 · diff T1+T2 ≈ +399/−43 plus 3 new files · review rounds 2/15.
- **Final verification:** VERIFIED + Reviewer PASS.

#### Forward pointers
- T3: replace the `false` placeholders at `assessment-view.ts` ~634/~810 and `assessment.service.ts:2624` with the real `timelineHasPpuStep`.
- T6: replace the `false` at `assessment.service.ts:2055` with the **per-field** live-NI flag.

### T3 — Lead decide path and view

- **Status:** PASS · 2026-12-16 · attempts: 1 · gate auto-approved (Santi, 2026-12-16: "continua hasta que termines todas las tareas" — routine gates only; HALT, Pivot, tripwire, FATAL_FAIL, destructive actions and the T8 HITL still stop)
- **Skills / effort:** nestjs-feature, nestjs-testing · medium (as listed)
- **Attempt 1**
  - Files changed: `server/src/assessment/{assessment.service,assessment-view,assessment-decisions.service.spec,assessment-view.spec}.ts`, `server/test/assessment-round-two-decisions.e2e-spec.ts` (+377/−11)
  - `escalatedFieldKeys` counts live `not_implemented` (6 callers untouched). New `timelineHasPpuStep(steps)` = `stepOfRole(findRoleStep(RoleCode.PPU)!, timeline.steps) !== undefined` (helpers the PPU write path already uses); wired at view `:638`, `:819`, `toThreadItems` `:792`, decide `:2645`, `annotateForRound` input `:3490`. `addEscalator` fed by live NI (thread rows and own decisions). Green clearing: the existing `else if (green(...))` branch already greys on any non-agree decision (comment only). Audit: existing `decision_set` / `decision_clear`.
  - Red run (post-T2, pre-T3): 5/10 new service tests failed `AssessmentDecisionInvalidError: This decision cannot be set on this comment. ❯ src/assessment/assessment.service.ts:2627:17` (positive, green-clear, agree-beside-NI, Check all, NI→escalate→clear); the 5 refusal tests already passed via T2.
  - Falsifiers executed: `escalatedFieldKeys` escalate-only → `Error: expected a refusal` on "agree_program beside NI → 409 ASSESSMENT_FIELD_ESCALATED" and "Check all refused"; green clearing disabled → "marking it greys a field the Lead had validated" fails (`validated` stayed true).
  - Implementer gate: lint clean; tsc 55 (baseline count); unit 7 failed (baseline set) | 6599 passed; e2e 65 files / 1907 pass; build OK; IMPORT OK.
  - Evidence re-run (Leader inline): **VERIFIED** — `assessment-decisions.service.spec.ts` + `assessment-view.spec.ts` 175 passed; e2e `assessment-round-two-decisions`, `-view`, `-effective-role`, `assessment-admin-acting` 75 passed.
  - Reviewer: **PASS** — LNI-R-1 scenario by scenario, LNI-R-2, LNI-R-8; disqualifier passes (core field + PPU-step timeline in every positive fixture); amended LNI-R-1 line conforms.
- **spawns:** implementer 52 calls, 185609 tokens, ended partial (assumptions only, no owed item); reviewer reported on completion
- **ADVISORY (4R, not gating):** non-core service refusal test asserts only `409` (could pin `ASSESSMENT_DECISION_INVALID`); `findRoleStep(RoleCode.PPU)!` non-null assertion on a static table; until T4 lands an NI-only Lead end goes to the TPB step — **do not deploy this branch to qatest before T4**.
- **Not Done / Assumptions (verbatim summary):** tests placed in `assessment-decisions.service.spec.ts` (the writes spec named by the task has no decide harness); NI-without-body 400 is an e2e (DTO); role refusals are TPB/PPU/assessor → 404 (Lead-only route), non-acting admin → 403, nothing stored; view-spec non-core half is vacuous (non-core has no thread) — non-core refusal proven at service level.
- **Decisions:** execute-time spec edit — `requirements.md` LNI-R-1 "Not offered elsewhere", "BUT it must NOT be stored": `ASSESSMENT_DECISION_NOT_ALLOWED` → `ASSESSMENT_DECISION_INVALID`. Reason: the former code does not exist in `server/src`; the clause's parenthetical ("as an undecidable choice is today") names the existing `AssessmentDecisionInvalidError` (`assessment.errors.ts:253`). Meaning unchanged; correction sweep: no other occurrence in the spec folder. Carried to the T3 Reviewer (conforms) and to the T4 Reviewer brief. T2 forward pointer (`timelineHasPpuStep` placeholders) closed.
- **Requirements covered:** LNI-R-1 (all); LNI-R-2 (green cleared on mark); LNI-R-8 (decide, clear).
- **Running totals vs budget:** tasks 3/8 · diff T1–T3 ≈ +776/−54 plus 3 new files · review rounds 3/15.
- **Final verification:** VERIFIED + Reviewer PASS.

### T4 — Lead end routing

- **Status:** PASS · 2026-12-16 · attempts: 1 · gate auto-approved (Santi's run-to-end instruction)
- **Skills / effort:** nestjs-data, nestjs-testing · high (deviation from default medium: writes a new row inside the end transaction)
- **Attempt 1**
  - Files changed: `server/src/assessment/{assessment.service,assessment.store,worklist.store,assessment.errors,assessment.controller,assessment-round-two-end.service.spec,assessment.store-ppu.spec,assessment.store.spec}.ts`, `server/src/common/{error-codes,error-codes.spec}.ts`, `server/test/support/in-memory-assessment.ts`, `server/test/openapi.e2e-spec.ts` (+376/−13)
  - `applyLeadDecisions` maps explicitly (escalate → escalated, not_implemented → not_implemented, agree_program → lead_sided_program; no fallback). New pure `hasLiveEscalate`. In `applyEnd` (Lead end transaction): when `escalated`, round ≠ 1, role Lead and `!hasLiveEscalate`, the PPU step is resolved before any write (missing → new `AssessmentPpuStepMissingError`, `ASSESSMENT_PPU_STEP_MISSING` 409, catalog + `finish` OpenAPI list); after `applyEndCore`, `ensureAssessment` (role PPU, `created_by` Lead, version `context.version`), `lockAssessment`, one audit row (`end_escalated` on the PPU assessment, fieldKeys = live NI keys). `MembershipRecord.ppuAssessment` via new `ppuStepSql()` LEFT JOIN + in-memory twin. Re-end callers pass only `quality_assessed` → never create the row.
  - Red run (pre-T4): 5 failed — `AssertionError: expected 'accepted' to be 'not_implemented'`; `expected [ 'accepted', 'escalated' ] to deeply equal [ 'not_implemented', 'escalated' ]`; `expected { status: 200, … } to match object { status: 409, … }`; `expected [] to have a length of 1 but got +0`; `TypeError: hasLiveEscalate is not a function`.
  - Falsifiers executed: no `hasLiveEscalate` → "NI plus escalate … no step-5 row" fails (`expected [ { id: 1001, membershipId: 2, …(5) } ] to deeply equal []`); default fallback → comment stays `accepted` (2 failures).
  - Implementer gate: lint 0 errors; tsc 55 (baseline); build OK; IMPORT OK. Full unit/e2e not re-run by the Implementer after its last spec fixes.
  - Evidence re-run (Leader inline): **VERIFIED** — full unit 7 failed (exact baseline set) | 6608 passed; full e2e 65 files / 1907 passed.
  - Reviewer: **PASS** — every `applyEnd`/`applyEndCore` caller checked; "nothing written" proven by before/after serialization; audit row ruled conforming to LNI-R-8 / §7.2 (only action reader `buildLastEndActor` always sees a newer end row first).
- **spawns:** implementer 98 calls, 230572 tokens, ended complete (ran past the persona's 60-call checkpoint bound without a checkpoint — noted); reviewer reported on completion
- **ADVISORY (4R, not gating):** step-5 `ensureAssessment`/`lockAssessment` run after the Lead row's children (documented lock order puts assessment rows first; no inversion possible today, 1213 retry covers it) — comment overstates; `end_escalated` on the PPU row reads as "ended" though only opened (dedicated action needs an enum migration — follow-up candidate); a Lead step reopen after a straight end leaves the step-5 row and a later escalate re-end would leave both routes (reopen spec / `ppuStraight`, not T4); `findDecisions` read twice; in-memory twin `fieldConfigVersion ?? 1` drift.
- **Not Done / Assumptions (verbatim summary):** no new audit action enum value (uses `end_escalated`); NI + escalate on a timeline without a PPU step is not refused at the Lead end (T3 blocks offering NI there); Prettier collapsed T3's `timelineHasPpuStep` signature to one line (harmless); no MySQL — the LEFT JOIN and insert are checked through the qatest walk.
- **Decisions:** execute-time spec edit — `design.md` §7.1 row `applyLeadDecisions` and `tasks.md` T4 Falsifier / Red run: "the fallback would write `lead_sided_program`" → "the fallback targets `lead_sided_program`, which the transition table refuses from an accepted state, so the comment stays `accepted`". Reason: observed red. Meaning of every requirement unchanged; `requirements.md:50` (today's behaviour for `agree_program`) and P-3 stay accurate. Carried to the T4 Reviewer (conforms) and to the T5 Reviewer brief.
- **Requirements covered:** LNI-R-2 "Lead finishes" (incl. not `core_undecided`); LNI-R-3 (step-5 row); LNI-R-8 (end).
- **Running totals vs budget:** tasks 4/8 · diff T1–T4 ≈ +1,152/−67 plus 3 new files (prod share well under the ~1,800 tripwire) · review rounds 4/15.
- **Final verification:** VERIFIED + Reviewer PASS.

#### Forward pointers
- T5 `[advisory-grade]`: `ppuStraight` is defined by row existence (no step-4 row AND a step-5 row); note in the T5 report how a reopened Lead step followed by an escalate re-end would read (both rows) — record, do not widen.

### T5 — Coverage, status and counts

- **Status:** PASS · 2026-12-16 · attempts: 1 · gate auto-approved (Santi's run-to-end instruction)
- **Skills / effort:** nestjs-data, nestjs-testing · medium (as listed)
- **Attempt 1**
  - Files changed: `server/src/assessment/{scope,assessment.service,worklist.store,worklist.service,qa-status.spec}.ts`, `server/src/assessment/scope-ppu-straight.spec.ts` (new), `server/test/support/in-memory-assessment.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/assessment-round-two-straight-ppu.e2e-spec.ts` (new) (+98/−5 tracked plus 2 new files)
  - `ppuStraight` = no step-4 row AND a step-5 row: TS `membershipFacts` (`tpbAssessment === null && ppuAssessment !== null`), SQL `ppuStraightSql` (NOT EXISTS / EXISTS, literals only), in-memory `world.ppuStraight`. `rowCovers` and `reviewerRowCondition`: TPB `leadEscalated && !ppuStraight`, PPU `tpbEscalated || ppuStraight`. Record type, select, mapper, `toRow` carry it. `leadBucketSumSql` and `STATUS_RULES` unchanged (P-6).
  - Red run (post-T4, pre-T5): unit 7 failed (e.g. `AssertionError: expected undefined to be true` on "straight route: the Lead escalated, only a PPU row"); e2e `expected [ { membershipId: 2, …(14) } ] to deeply equal []` (TPB lists it) and `expected [] to deeply equal [ [ 2, 'pending_ppu', null ] ]`.
  - Falsifier executed (drop `NOT ppuStraightSql` in the TPB SQL branch): agreement spec red — `expected '(\`timeline_results\`.\`entry_round\` = ?…' to contain 'NOT (NOT EXISTS (SELECT 1 FROM \`resul…'`; e2e stayed green (in-memory store — see Decisions).
  - Implementer gate (final full runs): lint 0 errors; tsc 55; unit 7 failed (baseline) | 6618 passed; e2e 66 files / 1912 passed; build OK; IMPORT OK.
  - Evidence re-run (Leader inline): **VERIFIED** — scope/qa-status/worklist unit 18 files / 454 passed; straight-ppu + worklist e2e 88 passed.
  - Reviewer: **PASS** — three twins compute the same row-existence form; LNI-R-3 (minus T7's open/write), LNI-R-7, DD-2; e2e wiring claim verified (`server/test/support/assessment-app.ts:264-270` swaps in the in-memory stores); structural SQL check adequate given the T8 qatest walk gates the merge.
- **spawns:** implementer 40 calls, 172402 tokens, ended partial (assumptions only, no owed item); reviewer reported on completion
- **ADVISORY (4R, not gating):** `ppuAssessment !== null` treats an `undefined` field as straight (`!= null` would match the TPB side; one test literal at `assessment-moved-early.service.spec.ts:194-206` builds that shape harmlessly); `buildCountQuery` → `scopeWhere` inferred, not opened, to go through `scopeCondition` (T8 walk checks TPB counts on MySQL); agreement regex is greedy and does not pin the correlation.
- **Known limit (recorded, not widened):** a result that went straight (step-5 row, no step-4) and is then reopened at the Lead step and re-ended with an `escalate` gets a step-4 row too → `ppuStraight` false, TPB covers, PPU only via `tpbEscalated`. `ppuStraight` is not a lifetime property; T6/T7 must not assume it is.
- **Not Done / Assumptions (verbatim summary):** PPU "writable" asserted as `readOnlyReason: null` (coverage + step window); PPU open/write on a straight result is T7. "TPB Overview lane" read as the TPB worklist counters (server has no lane concept; the client Overview builds from rows and counters — Reviewer accepted). LNI-R-7 counts and qa-status rows are regression pins (green pre-T5). SQL twin verified structurally only (no DB).
- **Decisions:** execute-time spec edit — `tasks.md` T5 Falsifier: "and the TPB list e2e shows the result" → the e2e app uses the in-memory worklist store, so only the structural agreement spec guards the SQL branch. Reason: observed falsifier run; verified by the Reviewer. Carried to the T6 Reviewer brief.
- **Requirements covered:** LNI-R-3 (listing, TPB exclusion, 404, status); LNI-R-7.
- **Running totals vs budget:** tasks 5/8 · diff T1–T5 ≈ +1,250/−72 plus 5 new files · review rounds 5/15.
- **Final verification:** VERIFIED + Reviewer PASS.

## Constitution Impact: T5
- Module reshaped: `server/src/assessment/` scope rule — TPB coverage is now `leadEscalated && !ppuStraight`, PPU coverage `tpbEscalated || ppuStraight`.
- Stale child guide: `server/src/assessment/AGENTS.md` scope rows (about :93 and :112) still describe TPB = `leadEscalated`, PPU = `tpbEscalated`. Pending item for `/akili-archive` (shared-file write discipline: not edited on this spec branch).
- Parent `## Module Guides` index: no change.
- CodeGraph: not initialized — no re-index.

### T6 — TPB with NI cases (mixed route)

- **Status:** PASS · 2026-12-16 · attempts: 1 · gate auto-approved (Santi's run-to-end instruction)
- **Skills / effort:** nestjs-testing · medium (as listed)
- **Attempt 1**
  - Files changed: `server/src/assessment/assessment.service.ts` (+53/−5), `server/test/assessment-round-two-tpb-ni.e2e-spec.ts` (new)
  - New private `tpbNotImplementedFields` → per-field set of fieldKeys with a live `not_implemented` comment over `[previousAssessmentId, lead.id]` (same sources as `tpbItems`). TPB end flag `withAssessor.has(key) || ni.has(key)`; TPB decide write `tpbFieldGreen(items, ni.has(target.fieldKey))` (T2 placeholder gone); `tpbEffectiveOf` optional `notImplemented` set → never reads green on those keys. `findEscalationThread` and `tpbItems` unchanged (NI listed as context, no choices).
  - Red run (pre-T6): case (b) Finish `AssertionError: expected 409 to be 200` (`ASSESSMENT_CORE_UNDECIDED`); case (a) `expected [ { fieldKey: 'general.title', validated: true } ] to not deep equally contain …`; case (c) 409.
  - Falsifiers executed: end flag without `ni.has(key)` → (a)(b)(c) `expected 409 to be 200` (CORE_UNDECIDED); `tpbFieldGreen(items, false)` → (a) step-4 green written; NI also removed from `tpbEffectiveOf` → (a) fails.
  - Implementer gate (final full runs): lint 0 errors; tsc 55; unit 7 failed (baseline) | 6618 passed; e2e 67 files / 1916 passed; build OK; IMPORT OK.
  - Evidence re-run (Leader inline): **VERIFIED** — TPB e2e (3 files) 23 passed; `assessment-view-tpb`, `assessment.store-tpb`, `round-two-tpb-rules` 43 passed.
  - Reviewer: **PASS** — LNI-R-4 both scenarios, LNI-R-2 at step 4 (no step-4 green written or read); disqualifier met (cases a and b); corrected falsifier still bites (a stored step-4 green would read green and feed `tpbMarks` at step 5). TPB read view needs no change: it reads the step-4 mark else the Lead mark, T6 never writes one and T3 clears the Lead's; not in T6 scope.
- **spawns:** implementer 50 calls, 139947 tokens, ended complete; reviewer reported on completion
- **ADVISORY (4R, not gating):** no e2e asserts a TPB reader's `effectiveValidated === false` for the NI field; `findLiveCommentStates` read twice per id (tpbItems + NI set); `ppuEffectiveOf` still calls `tpbEffectiveOf` without the NI set (T7 note); `server/src/assessment/AGENTS.md:99` "Field green (DD-T8)" row lacks the NI override → archive pending item (shared-file discipline).
- **Not Done / Assumptions (verbatim summary):** PPU paths untouched (`ppuEffectiveOf` without NI is T7's call); TPB read path in `assessment-view.ts` not touched (Reviewer: no change needed).
- **Decisions:** tests deviate from "TPB end and decide service specs plus one e2e" — no service-spec harness exists for the TPB end/decide; the e2e drives the real service (accepted by the Reviewer). Execute-time spec edit — `tasks.md` T6 Falsifier second clause: "→ case (a) ends `quality_assessed`" → "→ case (a) writes a step-4 green on F (the end flag and `tpbEffectiveOf` still carry the NI set, so the end stays `escalated`)". Reason: observed falsifier. Carried to the T7 Reviewer brief. T2 forward pointer (per-field `hasLiveNi`) closed.
- **Requirements covered:** LNI-R-4 (both scenarios); LNI-R-2 (grey at step 4).
- **Running totals vs budget:** tasks 6/8 · diff T1–T6 ≈ +1,300/−77 plus 6 new files · review rounds 6/15.
- **Final verification:** VERIFIED + Reviewer PASS.

#### Forward pointers
- T7 `[advisory-grade]`: `ppuEffectiveOf` calls `tpbEffectiveOf` without the NI set; with a nullable `tpb` (T7 scope) make sure an NI field reads green at step 5 only through the PPU's own Done-driven mark.

## Constitution Impact: T6
- `server/src/assessment/AGENTS.md` conventions row "Field green (DD-T8)" (about :99) lacks the NI override (a field with a live NI case never reads or writes a step-4 green). Pending item for `/akili-archive`.

### T7 — PPU without a TPB row, NI cases, reporting changes

- **Attempt 1 — Reviewer FAIL** (2026-12-16). Production code conformant; one issue: no test drives the straight route end to end (the new e2e and T5's listing e2e plant the post-Lead-end world). Violated: `tasks.md` § T7 Tests last bullet ("e2e covering the straight route end to end: Lead NI → Finish → the PPU lists it → Done → *Quality Assessed*"); coverage row R-3. Remediation: one chained case — `buildAssessmentApp(IN_LEAD_STEP)` + `seedRoundTwoWorld`, Lead PUTs `not_implemented` + Finish, assert Lead `escalated` + step-5 row + no step-4 row, `setClock(IN_PPU_STEP)`, PPU lists Pending PPU, opens (choices `['ppu_done']`), Done → `quality_assessed`, one `qaed` release, comment `done`; nothing pushed into `a.world` after seeding. Evidence re-run attempt 1: VERIFIED (33 e2e + 152 unit). Retry at effort high.
- **Status:** PASS · 2026-12-16 · attempts: 2 · gate auto-approved (Santi's run-to-end instruction)
- **Skills / effort:** nestjs-testing · attempt 1 medium, attempt 2 high (rework bump)
- **Attempt 1** (FAIL above)
  - Files changed: `server/src/assessment/assessment.service.ts` (+43/−15), `server/test/assessment-round-two-straight-ppu-decide.e2e-spec.ts` (new)
  - `escalatedTpb` → TPB row or `null` (no TPB row requires a step-5 row, else 404; keys on row presence, so a reopened-then-escalated result keeps the strict path). `ppuCases` `tpb_sided_assessor | not_implemented`. `ppuEffectiveOf` nullable `tpb` and passes `tpbNotImplementedFields(...)` into `tpbEffectiveOf` (T6 forward pointer closed: an NI field reads green at step 5 only through the PPU's Done mark). `ppuDecideAt` pins with `tpb ?? membership.leadAssessment`. Reporting gate `tpbAssessment !== null || ppuAssessment !== null`; `checkReportingChanges` includes `not_implemented`.
  - Red run (pre-T7): 4 failed — Done `AssertionError: expected 404 to be 200` (`AssessmentNotFoundError` from `escalatedTpb`); reporting test (filter lacked NI); the read-only open already passed.
  - Falsifiers executed: strict `escalatedTpb` → 2 failed `expected 404 to be 200`; `ppuCases` TPB-only → 3 failed `expected { status: 'pending', …(4) } to match object { status: 'quality_assessed', …(1) }`.
  - Gate: lint 0 errors; tsc 55; unit 7 failed (baseline) | 6618 passed; e2e 68 files / 1921 passed; build OK; IMPORT OK. Re-run: VERIFIED (34 e2e incl. PPU suites → 33 at that time; 152 unit).
- **Attempt 2**
  - Files changed: `server/test/assessment-round-two-straight-ppu-decide.e2e-spec.ts` (chained case), `server/src/assessment/assessment.service.ts` (comment at :1872 only). A stray line-ending-only change to `server/test/support/in-memory-assessment.ts` (no content diff) was restored by the Leader.
  - Chained case: `buildAssessmentApp(IN_LEAD_STEP)` + `seedRoundTwoWorld`, accepted core comment 7005; timeline steps with TPB + PPU positions and PPU user assigned before the Lead acts (config/actors, copies `seedPpuWorld`); Lead PUT `not_implemented` + body → Finish `escalated`; step-5 row `pending` role PPU, no step-4 row, no release; `setClock(IN_PPU_STEP)`; PPU worklist `[[roundTwoId,'pending_ppu']]`; open 200 writable, choices `['ppu_done']`; Done → `quality_assessed`, one `qaed` release, comment `done`; `comment_events` 7005 `not_implemented → done` by the PPU (LNI-R-8).
  - Red: strict `escalatedTpb` → chained case `AssertionError: expected 404 to be 200`, 3 failed | 3 passed. No production fix needed — T4's real output is consumed by T7 as is.
  - Implementer gate: lint 0 errors; tsc 55; unit 7 failed (baseline) | 6618 passed; e2e 68 files / 1922 passed; build clean; IMPORT OK.
  - Evidence re-run (Leader inline): **VERIFIED** — straight-ppu-decide + PPU e2e (4 files) 34 passed.
  - Reviewer: **PASS** — attempt-1 issue closed; setup before the first HTTP call is config/actors/pre-Lead inputs only; red split explained; named checks (T6, T7 edits) still conformant.
- **spawns:** implementer A1 37 calls, 142297 tokens, ended complete; reviewer A1 19 calls, 62374 tokens, ended fail; implementer A2 22 calls, 112212 tokens, ended complete; reviewer A2 reported on completion
- **ADVISORY (4R, not gating):** chained-case PPU setup duplicates `seedPpuWorld` (an `assignPpuStep` helper would share it); chained case reads `thread[0]` (use `.find` by commentId); `escalatedTpb` rebuilds `ppuStraight` inline.
- **Not Done / Assumptions (verbatim summary):** service-spec items folded into the e2e (the PPU view spec is pure); straight-route mixed `ppuCases` reads round-1 and Lead assessments as before; PPU actor/config set in the test before the Lead acts.
- **Decisions:** execute-time spec edit — `tasks.md` T7 Falsifier and Red run: "PPU open returns 404" → "PPU Done returns 404 (the read-only open already passes)"; "Done on NI returns 409 and the result never ends" → "Done on NI is stored (200, `isPpuDecidable` accepts it since T2) but the result never ends (stays `pending`)". Reason: observed red and falsifier. Carried to both T7 Reviewer briefs (conforms) and to the T8 Reviewer brief.
- **Requirements covered:** LNI-R-3 (PPU opens); LNI-R-5 (all); LNI-R-8 (PPU Done).
- **Running totals vs budget:** tasks 7/8 · diff T1–T7 ≈ +1,450/−92 plus 7 new files · review rounds 8/15.
- **Final verification:** VERIFIED + Reviewer PASS (attempt 2).

### T8 — Exports, program side, contract, docs, qatest walk

- **Review intensity:** task field `checklist`; Leader applied overrides (b) export shape and (c) derived evidence (contract + walk plan) → full conformance review.
- **Attempt 1 — Reviewer FAIL** (2026-12-16). Code and tests conformant (Highlight index 25, header literal, SP label only, no reviewer data); ~20 contract file:line claims spot-checked and hold. Issues: (1) `front-contract.md` choices row "Non-core field … → `[]`" is false when the Lead scope is `all` (`round-two-rules.ts:34-35, 46, 184-186`: disagreed/open/clarification on an assessed non-core field get `['agree_program']`; only accepted non-core → `[]`, `:181`) — violates LNI-R-10, KZ-auth--user-management--core-3. (2) `qatest-walk.md` rows 5, 7, 8, the mixed round and §2 paraphrase or cite no clause; row 8's un-Done check cannot run on a one-case result — violates `.agents/leader.md:31` (walk scripts quote the clause verbatim). Evidence re-run attempt 1: VERIFIED (full e2e 68 / 1922 clean; consumers 193 passed). Retry at effort high.
- **Status:** code and docs PASS · 2026-12-16 · attempts: 2 · task stays `[~]`: its Done requires the qatest walk recorded here (HITL, KZ-assessment--step-1-assessment-1)
- **Skills / effort:** nestjs-testing, cognitive-doc-design · attempt 1 medium, attempt 2 high (rework bump)
- **Attempt 1** (FAIL above)
  - Files changed: `server/src/assessment/sp-view/{sp-state,sp-state.spec,sp-export.rows.spec,sp-view.store.spec}.ts`, `server/src/assessment/comments-export/comments-export.rows{,.spec}.ts`, `server/src/assessment/worklist.store.spec.ts`, `server/test/comments-export.e2e-spec.ts`, `docs/qa-context.md`, `front-contract.md` (new), `qatest-walk.md` (new)
  - `REVIEW_STATES` + `not_implemented`; admin export *Highlight* column after *Lead assessor comment* (28 → 29; `Escalated to TPB` / `Not implemented (PPU)` / empty); labels kept at the T1 values (`Not implemented` / `Not implemented (to PPU)`); SP export label only; `program-side-state.sql.ts` unchanged. Store specs' review-state placeholder count 5 → 6 (mechanical).
  - Red run: `sp-state.spec.ts` `AssertionError: expected 'not_implemented' to be 'accepted'`.
  - Falsifiers executed: `REVIEW_STATES` unchanged → sp-state, sp-export.rows (`expected [ 'Not implemented', 'Accepted' ] to deeply equal [ 'Accepted', 'Accepted' ]`) and the sp-view.store SQL twin red; Highlight after *TPB comment* → header spec red (29-column header written literally).
  - Implementer gate: lint 0 errors; tsc 55; unit 7 failed (baseline) | 6627 passed; e2e flaky timeouts in untouched files (`admin-config-timelines`, `users-admin-idempotency`).
  - Evidence re-run (Leader inline, no agent active): **VERIFIED** — full e2e 68 files / 1922 passed (clean); sp-view + comments-export + worklist.store specs 193 passed.
- **Attempt 2**
  - Files changed: `front-contract.md`, `qatest-walk.md`, `docs/qa-context.md` (docs only; server unchanged).
  - Contract choices table split per Reviewer with code citations; walk rows quote the clause verbatim (20 quotes, each found in `requirements.md`); un-Done check moved to a two-case mixed copy (B2); admin export check tied to copy B; new walk row 10 (SP answered count, code-derived, MySQL); qa-context SP-export line sourced to SVF-R-8 / `feat/sp-export-all-rounds`; `assessment.model.ts:263-275` citation fixed.
  - Evidence re-run (Leader inline): **VERIFIED** — comments-export + sp-view specs 145 passed; 4 walk quotes spot-checked (one hit each in requirements and walk).
  - Reviewer: **PASS** — both attempt-1 issues closed; every quote verbatim; contract rows match `round-two-rules.ts`; named checks (T3–T7 edits) not contradicted; no credentials.
- **spawns:** implementer A1 89 calls, 209362 tokens, ended complete (past the 60-call bound without a checkpoint — noted); reviewer A1 31 calls, 92412 tokens, ended fail; implementer A2 24 calls, 114193 tokens, ended complete; reviewer A2 25 calls, 78004 tokens, ended complete
- **ADVISORY (4R, not gating):** contract "Review ended" row should cite `assessment-view.ts:614-615` (thread items), not `:807-808`; "Any reader other than the Lead → `[]`" row reads better as "Any other reader during the Lead's review"; a mixed Finish on a timeline with no PPU step is not refused at the Lead end (settled in T4). Earlier, out of scope: `assessment.controller.ts:193` decide-route prose still names only `agree_program` / `escalate`.
- **Not Done / Assumptions (verbatim summary):** qatest walk not executed (human step); walk row 10 expectation is code-derived, labelled; mixed copies A/B optional unless waived; no new qa-context entries beyond the NI rule and the SP-export source fix.
- **Decisions:** Review intensity raised from the task's `checklist` to a full conformance review (overrides b, c). `docs/qa-context.md` stale SP-export line corrected in the same change (root `CLAUDE.md` §5).
- **Requirements covered:** LNI-R-6; LNI-R-9; LNI-R-10; LNI-NFR-5. HITL walk owed.
- **Running totals vs budget — TRIPWIRE EXCEEDED:** tasks 8/8 (tripwire 10) · review rounds 10 (tripwire 15) · LOC measured `git diff --shortstat 2ced737b`: production `server/src` non-spec 17 files +389/−46; tests (`*.spec.ts` + `server/test`) 28 files +1,775/−44 → ≈2,164 inserted lines against the ~1,800 tripwire (design budget ~550 prod + ~900 test). Production is under budget (≈389 vs ~550); tests are ≈2× budget (≈1,775 vs ~900). Earlier per-task running totals in this log undercounted (they excluded new files). Cause: per-task red-run + falsifier suites, the 160-row rules table (T2), new e2e files for the straight route, TPB-NI, straight decide + chained case (T5–T7), and agreement specs. Escalated to Santi — not auto-approved.
- **Final verification:** VERIFIED + Reviewer PASS (attempt 2); HITL pending.

## Budget tripwire: 2026-12-16 (after T8)
- The design budget (`design.md` §10): 8 tasks · ~550 production LOC + ~900 test LOC · 12 review rounds; the tripwire is 10 tasks / ~1,800 LOC / 15 rounds.
- Actual: 8 tasks · ≈389 production + ≈1,775 test inserted lines (≈2,164) · 10 review rounds.
- Delta: LOC +~360 over the tripwire, entirely in tests; production and rounds within budget.
- Status: execution stopped for Santi's decision; no push, no deploy.
- **Decision (Santi, 2026-12-16):** option 1 — accept the overrun as is (production within budget; the extra lines are the red-run, falsifier and end-to-end tests). Execution resumes at the HITL step; no test trimming.

## qatest walk (T8 HITL), 2026-12-17

Run by the Leader in Chrome on qatest as `admin` (Act as Lead / TPB / PPU), at Santi's request ("arranca la prueba tú mismo"). Dev deploy: `6d6bcae4` (dev copy rebuilt on Yeck's 0029 merge `ec1a9802`); deploy run 50066826867 failed on an ECR Public 429 (infra), and run 50068695022 (Yeck's later merge, which carries it) went green. Result **10217** on timeline 58 ("Full Test with Cami"), not 10214: 10214 had already been escalated to the TPB, so its Lead review was over.

| # | Result | Evidence |
|---|---|---|
| 0 Migration 0030 on TEST | ✅ (indirect) | Saving a `not_implemented` decision succeeded; the enum member must exist. Jenkins log not read |
| 1 Choices | ✅ | Accepted core comment (Result level): *Escalate to TPB* + *Not implemented*. Unanswered core comment (Result type): *Agree with the program* + *Escalate to TPB* only |
| 2 No text | ✅ (front) | "Write a comment before saving the decision."; no request sent. Server `VALIDATION_FAILED` covered by e2e only |
| 3 With text | ✅ | Reads *Not implemented (to PPU)*; the field is grey and has no *Approve*; footer "11 of 12 approved · 1 not implemented — ready to finish". The agree on Result type did not end the review |
| 4 Finish | ✅ | Confirm text "The result becomes Pending PPU"; toast "Assessment finished: Pending PPU."; step label "Step 5 · PPU review" |
| 5 Lead counts | ✅ | Escalated 2 → 3; list line gains "1 pending PPU"; "1 pending for TPB review" unchanged (10214 only) |
| 6 TPB | partial | Admin acting as TPB: view only, "No fields to assess in this result". A real TPB account (list, counts, 404 by URL) was not run |
| 7 PPU | ✅ | Case "Not implemented · Sent by the Lead. The TPB did not review it."; *Mark as done* is the only action |
| 8 Done | ✅ | Toast "Every case is done: the result is now Quality Assessed."; list reads Quality Assessed; Escalated stays 3. The `qaed` release was not checked on screen |
| 9–10 SP view | waived | **Santi, 2026-12-17:** "lo del programa dalo por cubierto" (covered by `sp-state.spec.ts` and the SP e2e). This also covers the SP export row |
| 11 Admin comments export | ✅ | `qa-comments-timeline-58-2026-12-17.xlsx` (download approved by Santi): 29 columns, *Highlight* right after *Lead assessor comment*; Highlight values in the file: empty, `Escalated to TPB`, `Not implemented (PPU)`. 10217 row: Lead assessor decision `Not implemented (to PPU)`, Highlight `Not implemented (PPU)`, Comment state `Done`, PPU `Done` |
| Mixed copies A/B | not run | Optional rows; not waived by name. Covered by `assessment-round-two-tpb-ni.e2e-spec.ts` and `assessment-round-two-straight-ppu-decide.e2e-spec.ts` (in-memory stores); flagged to Santi |

Observation for Yeck (cosmetic, admin only): acting as TPB on a straight-to-PPU result, the round tab reads "In review" and the header "Step 4 · Third-Party Broker review" while the status reads *Pending PPU*.

**Walk verdict:** pass on the main path (rows 0–8 and 11; row 6 with the admin acting as TPB). T8 marked [x]. Next: merge to `staging` with Yeck's OK.
