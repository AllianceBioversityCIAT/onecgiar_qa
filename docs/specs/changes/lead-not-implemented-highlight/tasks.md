# Lead "Accepted but not implemented" highlight → PPU (QA-02 a) — Tasks

Back end only (`server/`); the front is Yeck's and reads `front-contract.md`. Each task closes with its own tests and one commit. Gate per task (touched suites) and before every push (whole gate, KZ-auth--user-management--core-1, KZ-changes--sp-changed-in-reporting-1):

```
cd server && npm run lint && npx tsc --noEmit -p tsconfig.json && npm test && npx vitest run --config ./vitest.config.e2e.ts && npm run build && node -e "import('./dist/app.module.js')"
```

Known local noise (Windows): 7 unit failures in `ai-contract.spec.ts`, `no-qa-tokens.spec.ts`, `schema.spec.ts` (0019) and pre-existing `tsc` errors in untouched spec files. A task's gate is green when the failure set equals that baseline; CI (Linux) is the authority.

Every task touches `server/src/assessment/`, so they run **serially**:

```
T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8
```

| Task | What | Req | Size |
|---|---|---|---|
| T1 | Migration 0030 + schema enums + transitions + OpenAPI literals + Lead DTO | NFR-1, R-1 (DTO), R-8 (events column) | M |
| T2 | Pure rules: `isDecidable` (PPU-step input), `DecisionChoice`, `isPpuDecidable`, `tpbFieldGreen` (NI input) | R-1, R-2, R-4, R-5 | S |
| T3 | Lead decide path + view: `escalatedFieldKeys` with NI, green clearing, PPU-step plumbing, refusal without PPU step, `escalatedOn` | R-1, R-2, R-8 | M |
| T4 | Lead end routing: explicit NI move, `hasLiveEscalate`, step-5 row, `MembershipRecord.ppuAssessment` | R-2, R-3, R-8 | M |
| T5 | Coverage: `ppuStraight` TS fact, SQL twin, worklist record, in-memory twin, agreement spec; status and counts | R-3, R-7 | M |
| T6 | TPB: no green on an NI field, TPB end flag, mixed-route tests | R-2, R-4 | M |
| T7 | PPU: works without a TPB row, NI cases, reporting changes; straight-route e2e to QA | R-3, R-5 | M |
| T8 | Exports, program-side state, `front-contract.md`, `docs/qa-context.md`, qatest walk plan | R-6, R-9, R-10 | M |

**Red runs.** Every falsifier target exists at specify time (no greenfield), but the new tests do not. Each task **executes** its new tests on the pre-change code first and quotes the assertion-level red in `execution.md` before changing code. This is the same recorded deviation from Falsifiability item 8 as `changes/lead-review-mg-feedback`.

---

## T1 — Migration, enums, transitions, OpenAPI literals, DTO

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈60 prod LOC + migration files, ≈80 test LOC) |
| Depends on | — |
| Requirements | LNI-NFR-1 (all), LNI-R-1 "AND IT MUST refuse without a text" (DTO part), LNI-R-8 (event columns accept the value) |
| Design | §5, §6, §7.1 rows: transitions, `DecisionChoice` (type only), `models/assessment.model.ts:197, 295-301, 353`, `LEAD_DECISIONS`; DD-1, DD-8 |
| Review | `full` — migration on four enumerated columns of shared tables |
| Skills | nestjs-data, nestjs-feature, nestjs-testing |

**Scope.**
- Schema: append `not_implemented` **last** to `commentStates` and `commentDecisionKinds`.
- Migration: `drizzle-kit generate` → `0030_lead_not_implemented.sql`, `meta/0030_snapshot.json`, `_journal.json`. Check the tag, idx 30, a `when` above `1797389480792` and above every open branch's, that `prevId` equals the `id` of 0029, and that `from_state` stays nullable and `to_state` NOT NULL. Renumber if another migration lands first.
- Rollback: `server/drizzle/rollback/0030_lead_not_implemented.down.sql`, with a preflight comment carrying four `COUNT(*)` queries and the lossy-rollback note.
- Transitions: `accepted` and `accepted_with_comment` → `not_implemented` by `lead`; `not_implemented` → `done` by `ppu`.
- `decide-comment.body.ts`: add `not_implemented` to `LEAD_DECISIONS`, with the body required.
- `models/assessment.model.ts`: add the value to the literal lists and prose at :197, :295-301, :353.
- `COMMENT_STATE_LABELS` / `DECISION_LABELS`: add the entries the build requires (final text in T8).

Backend route: data `nestjs-data`; DTO/OpenAPI `nestjs-feature`; suites `nestjs-testing`.

**Tests.**
- `schema.spec.ts`: 0030 is present and ordered after 0029, the members are last, and the nullability is kept.
- `comment-transitions.spec.ts`: the two new rows are allowed. `accepted → not_implemented` is refused for the `tpb` and `ppu` roles, and `not_implemented → lead_sided_program` is not declared.
- DTO spec: `not_implemented` without a body gives `VALIDATION_FAILED`; with a body it passes.
- The OpenAPI e2e passes with the new enum member.

| Verification field | Value |
|---|---|
| Falsifier | Insert the member in the middle of the enum list → the schema spec "members appended last" fails. Drop the `ppu` transition → the transitions spec fails. Drop the body rule → the DTO spec accepts a bodiless `not_implemented` |
| Red run | Execute the new specs on the pre-change code: `not_implemented` is not in `commentDecisionKinds` (`comment-decisions.ts:22-28`), so the DTO spec fails with `isIn`. Quote the red |
| Disqualifier | Do not accept a passing schema spec that never reads the generated SQL. Do not accept a migration whose journal `when` is below 0029's: it is silently skipped (0029 header) |
| Consumers | `schema.spec.ts`, `comment-transitions.spec.ts`, `test/openapi*.e2e-spec.ts`, `comments-export.rows.spec.ts` (header and labels), `sp-export.rows.spec.ts` |

**Done.** New tests red then green. Whole gate at baseline. Falsifiers executed. One commit `✨ feat(review-page) [SPEC:changes/lead-not-implemented-highlight]: add the not-implemented decision and comment state`.

---

## T2 — Pure rules

| Field | Value |
|---|---|
| Status | [x] |
| Size | S (≈30 prod LOC, ≈90 test LOC) |
| Depends on | T1 |
| Requirements | LNI-R-1 "Offered", "Not offered" (rule side); LNI-R-2 (green false); LNI-R-4 "the TPB must NOT be offered a decision on the NI case"; LNI-R-5 (PPU decidable) |
| Design | §7.1 rows `isDecidable`, `DecisionChoice`, `isTpbDecidable` (unchanged), `tpbFieldGreen`, `isPpuDecidable`; DD-4, DD-6 |
| Review | `full` — shared rules read by the view, decide, TPB and PPU paths |
| Skills | nestjs-testing, tdd |

**Scope.** In `round-two-rules.ts`:
- `isDecidable` takes a `timelineHasPpuStep` input. For an accepted round-1 comment on a core field it returns `['escalate','not_implemented']` when the flag is true and `['escalate']` when false.
- Every other branch is unchanged. That includes a disagreed comment, an open comment, a non-core field, the Lead's own comment, a deleted comment, and any role that is not the Lead.
- `isPpuDecidable` accepts `not_implemented`.
- `tpbFieldGreen(items, hasLiveNi)` returns `false` when `hasLiveNi` is true, even with no items.
- `isTpbDecidable` is unchanged.

Backend route: rules `none — project conventions`; suites `nestjs-testing`; `test-first` (tdd).

**Tests.** `round-two-rules.spec.ts`, a table over: states (accepted, accepted_with_comment, disagreed, open, clarification_requested) × core / non-core × origin (round_one / lead_round_two) × deleted × role (Lead, TPB, PPU, null) × `timelineHasPpuStep`. Also: `isPpuDecidable` for `not_implemented`, `tpb_sided_assessor` and `escalated`; `tpbFieldGreen` for ([], true) → false, ([], false) → null, and agreed items with true → false; `isTpbDecidable` for `not_implemented` → `[]`.

| Verification field | Value |
|---|---|
| Falsifier | Return `['escalate','not_implemented']` on a disagreed comment → the row "disagreed core → `['agree_program','escalate']`" fails. Ignore `hasLiveNi` → the `tpbFieldGreen([], true)` row reads `null` |
| Red run | Execute on the pre-change code: `isDecidable` returns `['escalate']` for accepted core (`round-two-rules.ts:174-177`); quote it |
| Disqualifier | A table that never sets `timelineHasPpuStep=false` cannot see DD-6 |
| Consumers | `assessment-view.spec.ts`, `assessment-decisions.service.spec.ts`, `assessment-lead-scope.service.spec.ts`, `round-two-tpb-rules.spec.ts`, `round-two-ppu-rules.spec.ts` (callers updated for the new parameters) |

**Done.** As in T1. Commit `✨ feat(review-page) [SPEC:changes/lead-not-implemented-highlight]: offer the not-implemented highlight on accepted core comments`.

---

## T3 — Lead decide path and view

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈60 prod LOC, ≈120 test LOC) |
| Depends on | T2 |
| Requirements | LNI-R-1 (all scenarios, incl. "BUT must NOT be stored" and "Changed before the end"); LNI-R-2 (green cleared on mark); LNI-R-8 (audit on decide and clear) |
| Design | §7.1 rows `escalatedFieldKeys` (6 callers), decide path (green clearing, refusal without PPU step), `isDecidable` call sites `assessment-view.ts:629, 800`, `assessment.service.ts:2609`, `addEscalator` → `escalatedOn`; DD-5, DD-6; P-8 |
| Review | `full` — the guards are shared by Check all, decide and the withdraw re-end |
| Skills | nestjs-feature, nestjs-testing |

**Scope.**
- `escalatedFieldKeys` (`assessment.service.ts:402-410`) includes live `not_implemented`. Callers 728, 802, 1233, 2631, 2688 and 3130 keep their code.
- Decide path:
  - `not_implemented` clears the field's green, as `escalate` does.
  - With no PPU step on the timeline, the decide path refuses through `isDecidable` (`ASSESSMENT_DECISION_INVALID`).
  - The audit row carries the decision.
- View: pass `timelineHasPpuStep` at :629 and :800. A live NI decision feeds `escalatedOn`, which hides `agree_program` beside it.

Backend route: service `nestjs-feature`; suites `nestjs-testing`.

**Tests.**
- `assessment-round-two-writes.service.spec.ts`:
  - NI on accepted core → 200, the field is grey, and one audit row.
  - NI without a body → 400.
  - NI on a disagreed comment → 409.
  - NI on a timeline with no PPU step → 409.
  - `agree_program` on a sibling disagreed comment of an NI field → 409 `ASSESSMENT_FIELD_ESCALATED`.
  - Check all is refused while an NI field exists.
  - Changing NI to `escalate`, then clearing it → only the last one counts.
- `assessment-view.spec.ts`: choices on accepted core with and without a PPU step; `agree_program` hidden beside a live NI.
- Role e2e: a TPB, PPU, assessor or non-acting admin posting NI → refused.

| Verification field | Value |
|---|---|
| Falsifier | Leave `escalatedFieldKeys` unchanged → "agree beside NI → 409" fails with 200. Do not clear the green → "field grey after NI" fails |
| Red run | Execute on the pre-change code: posting `not_implemented` gives 400 at the DTO before T1; after T1 and before T3, `isDecidable` makes it 409. Quote the post-T1 baseline |
| Disqualifier | A fixture whose accepted comment is on a non-core field proves nothing. Neither does a timeline fixture without a PPU step used for the positive case |
| Consumers | `assessment-round-two-writes.service.spec.ts`, `assessment-view.spec.ts`, `test/assessment-round-two-decisions.e2e-spec.ts`, `assessment-round-two-view.e2e-spec.ts`, `assessment-round-two-effective-role.e2e-spec.ts`, `assessment-admin-acting.e2e-spec.ts` |

**Done.** As in T1. Commit `✨ feat(review-page) [SPEC:changes/lead-not-implemented-highlight]: let the Lead mark an accepted core comment not implemented`.

---

## T4 — Lead end routing

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈70 prod LOC, ≈140 test LOC) |
| Depends on | T3 |
| Requirements | LNI-R-2 "Lead finishes" (incl. "AND IT MUST NOT be refused as `core_undecided`"); LNI-R-3 (step-5 row, status side in T5); LNI-R-8 (events at the end) |
| Design | §7.1 rows `applyLeadDecisions`, `hasLiveEscalate`, `MembershipRecord.ppuAssessment`; §7.2 Lead end; DD-2, DD-3, DD-6; P-3, P-9, P-11 |
| Review | `full` — writes a new step row inside the end transaction |
| Skills | nestjs-data, nestjs-testing |

**Scope.**
- `applyLeadDecisions`: an explicit move `not_implemented` → state `not_implemented`, with one event.
- New pure `hasLiveEscalate(decisions)`.
- In `applyEnd`, when the outcome is `escalated` and `!hasLiveEscalate`: `ensureAssessment` for the PPU step (role PPU, `created_by` = actor, version = Lead `context.version`) plus one audit row. With no PPU step, refuse with a named error and roll back.
- `MembershipRecord.ppuAssessment` (store select and builder `assessment.store.ts:217, 831, 983`, plus the in-memory twin).

Backend route: data `nestjs-data`; suites `nestjs-testing`.

**Tests.** `assessment-round-two-end.service.spec.ts`:
- NI only → outcome `escalated`, comment `not_implemented`, one event, step-5 row `pending` with role PPU and the Lead's version.
- NI plus escalate → `escalated` and no step-5 row.
- Every core field green except the NI one → not QA.
- A Finish with an NI-only grey field is not refused.
- The PPU step is removed before Finish → named error, nothing written.
- A second end attempt creates no second row.

Store spec: the select carries the step-5 row.

| Verification field | Value |
|---|---|
| Falsifier | Remove the `hasLiveEscalate` check → the "NI plus escalate → no step-5 row" case fails. Use the default fallback in `applyLeadDecisions` → the comment stays `accepted` (the fallback targets `lead_sided_program`, refused from an accepted state by the transition table) |
| Red run | Execute on the pre-T4 code: the Lead end leaves the NI comment `accepted` (the fallback at `assessment.service.ts:1535-1536` targets `lead_sided_program`, which the transition table refuses) and no step-5 row. Quote it |
| Disqualifier | An end test without a PPU step in the timeline fixture cannot see the creation |
| Consumers | `assessment-round-two-end.service.spec.ts`, `assessment.store*.spec.ts`, `test/support/in-memory-assessment.ts`, round-2 flow e2e |

**Done.** As in T1. Commit `✨ feat(cycle) [SPEC:changes/lead-not-implemented-highlight]: send a result straight to the PPU when the Lead only marked not-implemented comments`.

---

## T5 — Coverage, status and counts

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈60 prod LOC, ≈140 test LOC) |
| Depends on | T4 |
| Requirements | LNI-R-3 (all clauses: listed for the PPU; not in any TPB list, count or lane; TPB 404; never *Pending for TPB review*); LNI-R-7 (statuses, Lead counts) |
| Design | §7.2 `ppuStraight` (TS, SQL, in-memory), coverage rule; §7.1 rows `leadBucketSumSql`, `STATUS_RULES`; DD-2; P-5, P-6 |
| Review | `full` — scope SQL twins (KZ-escalation--round-2-1) |
| Skills | nestjs-data, nestjs-testing |

**Scope.**
- Add `ppuStraight` to `MembershipFacts` (`scope.ts`) and to `membershipFacts` (`assessment.service.ts:174-186`).
- `rowCovers`: TPB requires `leadEscalated && !ppuStraight`; PPU requires `tpbEscalated || ppuStraight`.
- SQL twin `ppuStraightSql` beside `leadEscalatedSql`, used in `reviewerRowCondition` (`worklist.store.ts:472-473`) and selected at :852-853 / mapped at :1044-1045 and in the record type (:195-197).
- `toRow` (`worklist.service.ts:760-775`) reads it.
- In-memory twin (`in-memory-assessment.ts:417-422`).

Backend route: data `nestjs-data`; suites `nestjs-testing`.

**Tests.**
- An agreement spec runs the same fixtures through the TS fact, the SQL twin (`toSQL` and the fake) and the in-memory twin. Fixtures: TPB route, straight route, mixed after TPB, and no Lead end.
- `qa-status` table: the straight route reads *Pending PPU*, and *Unresolved* when the PPU step is closed.
- Worklist e2e:
  - The PPU lists the straight result and it is writable; the TPB does not list it.
  - A TPB GET by URL → 404.
  - Admin Lead counts read 1 validated · 2 escalated · 0 not yet (LNI-R-7 scenario).
  - The TPB Overview lane does not count it.

| Verification field | Value |
|---|---|
| Falsifier | Leave out `!ppuStraight` in the TPB SQL branch only → the agreement spec fails (TS ≠ SQL). The TPB list e2e cannot see this branch: the e2e app uses the in-memory worklist store, which applies `rowCovers`, never the SQL (corrected at execute T5, 2026-12-16); a TS-side omission is what the e2e catches |
| Red run | Execute on the pre-T5 code after T4: the TPB lists the straight result (`leadEscalated` true, `scope.ts:242`); quote it |
| Disqualifier | An agreement spec whose fixtures never include a straight result is inert |
| Consumers | `scope*.spec.ts`, `scope-tpb.spec.ts`, `scope-ppu.spec.ts`, `worklist.store*.spec.ts`, `worklist.store-round-two-lead.spec.ts`, `qa-status*.spec.ts`, worklist and Overview e2e, `test/support/in-memory-assessment.ts` |

**Done.** As in T1. Commit `✨ feat(results) [SPEC:changes/lead-not-implemented-highlight]: list a straight-to-PPU result for the PPU only`.

---

## T6 — TPB with NI cases (mixed route)

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈40 prod LOC, ≈120 test LOC) |
| Depends on | T5 |
| Requirements | LNI-R-4 (both scenarios, incl. "BUT must NOT end QA" and "TPB must NOT be offered a decision on the NI case"); LNI-R-2 (grey at step 4) |
| Design | §7.1 rows `tpbFieldGreen`, TPB decide write and `tpbEffectiveOf`, TPB end (`withAssessor` or live NI), `tpbItems`, `findEscalationThread`; DD-4; P-10 |
| Review | `full` — end rule (judgment C-1, N-1) |
| Skills | nestjs-testing |

**Scope.**
- Compute the set of fields with a live NI case (comment state `not_implemented`, chain of the result).
- Pass it to `tpbFieldGreen`, the TPB decide write (never write a step-4 green on such a field) and `tpbEffectiveOf`.
- TPB end flag: `withAssessor.has(key) || ni.has(key)`.

Backend route: service `none — project conventions`; suites `nestjs-testing`.

**Tests.** TPB end and decide service specs plus one e2e:
- (a) Field F has escalate A and NI B. The TPB agrees with the program on A → F stays grey. Finish → `escalated`. The PPU sees B.
- (b) Field F escalated with the TPB agreeing, plus a **separate** NI field G (judge A suggestion) → F green, G grey. Finish → `escalated`. The PPU sees G.
- (c) The TPB sides with the assessor → the PPU sees both.
- (d) The TPB thread lists B with no choices.
- (e) Before the fix, case (b) Finish is refused `core_undecided` (the red).

| Verification field | Value |
|---|---|
| Falsifier | Drop `ni.has(key)` from the end flag → case (b) gets 409 `ASSESSMENT_CORE_UNDECIDED`. Drop the NI input to `tpbFieldGreen` → case (a) writes a step-4 green on F (the end flag and `tpbEffectiveOf` still carry the NI set, so the end stays `escalated`; corrected at execute T6, 2026-12-16) |
| Red run | Execute case (b) on the pre-T6 code; quote the 409 (judges A and B, round 1, `assessment.service.ts:1203-1216`) |
| Disqualifier | A mixed fixture where the NI field also carries an escalate item cannot tell cases (a) and (b) apart; both are required |
| Consumers | `assessment-view-tpb.spec.ts`, `assessment.store-tpb.spec.ts`, `round-two-tpb-rules.spec.ts`, TPB e2e |

**Done.** As in T1. Commit `🐛 fix(review-page) [SPEC:changes/lead-not-implemented-highlight]: keep a not-implemented field grey through the TPB step`.

---

## T7 — PPU without a TPB row, NI cases, reporting changes

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈50 prod LOC, ≈140 test LOC) |
| Depends on | T6 |
| Requirements | LNI-R-3 "the PPU … can open it"; LNI-R-5 (all, incl. "BUT a clear never ends the result") |
| Design | §7.1 rows `ppuCases`, `escalatedTpb` / `ppuDecideAt`, `ppuEffectiveOf` / `assessedOf`, reporting-change gate :3384, `checkReportingChanges` :3670; DD-3 |
| Review | `full` — end and release path |
| Skills | nestjs-testing |

**Scope.**
- `ppuCases`: `tpb_sided_assessor` or `not_implemented`.
- `escalatedTpb` and `ppuDecideAt` accept `ppuStraight` with no TPB row.
- `ppuEffectiveOf` and `assessedOf` take a nullable `tpb`, with `pinnedBy` = the Lead row.
- Gate at :3384: `tpbAssessment !== null || ppuAssessment !== null`.
- `checkReportingChanges` includes `not_implemented`.

Backend route: service `none — project conventions`; suites `nestjs-testing`.

**Tests.**
- PPU service spec:
  - Straight result: open; Done on NI → green → QA plus one `qaed` release.
  - Clear before the end → not QA.
  - Mixed: two cases, both needed.
  - Reporting-change dates present on the straight route.
- e2e covering the straight route end to end: Lead NI → Finish → the PPU lists it → Done → *Quality Assessed*.

| Verification field | Value |
|---|---|
| Falsifier | Keep `escalatedTpb` strict → the straight-route PPU Done returns 404 (the read-only open already passes; corrected at execute T7, 2026-12-16). Keep `ppuCases` on `tpb_sided_assessor` only → Done on NI is stored (200, `isPpuDecidable` accepts it since T2) but the result never ends (stays `pending`) |
| Red run | Execute the straight-route PPU Done on the pre-T7 code; quote the 404 (the open itself already returns 200) (`assessment.service.ts:1628-1637`) |
| Disqualifier | A PPU test that seeds a TPB row cannot see the straight route |
| Consumers | `assessment-view-ppu.spec.ts`, `assessment.store-ppu.spec.ts`, `round-two-ppu-rules.spec.ts`, PPU e2e, releases specs |

**Done.** As in T1. Commit `✨ feat(review-page) [SPEC:changes/lead-not-implemented-highlight]: let the PPU close not-implemented cases with or without a TPB step`.

---

## T8 — Exports, program side, contract, docs, qatest walk

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈40 prod LOC, ≈80 test LOC, docs) |
| Depends on | T7; the SP export part also depends on `feat/sp-export-all-rounds` being in `staging` (DD-7) |
| Requirements | LNI-R-6 (program reads Accepted); LNI-R-9 (all, incl. "BUT the SP export must NOT name any reviewer"); LNI-R-10; LNI-NFR-5 |
| Design | §7.1 rows `REVIEW_STATES`, `program-side-state.sql.ts` (no edit), labels; §7.3; §8; DD-7 |
| Review | `checklist` — labels and an additive column over existing row builders |
| Skills | nestjs-testing, cognitive-doc-design |

**Scope.**
- Add `not_implemented` to `REVIEW_STATES`.
- Labels: `COMMENT_STATE_LABELS` reads `Not implemented`; `DECISION_LABELS` reads `Not implemented (to PPU)`.
- Admin export: a *Highlight* column after *Lead assessor comment*; the header goes from 28 to 29.
- SP export: the label only (after rebasing onto staging with `feat/sp-export-all-rounds`).
- `front-contract.md`: the choice, the text rule, where the choice is offered, and the PPU-step condition. It also covers:
  - how the Lead, TPB (context only, I-3), PPU, admin and program each see the NI case;
  - the Lead counts reading Escalated (I-1);
  - the export columns.
- `docs/qa-context.md` § Lead / PPU: the rule, with source "Santi, 2026-12-16".
- qatest walk plan for the HITL check after the `dev` deploy.

Backend route: export rows `none — project conventions`; suites `nestjs-testing`.

**Tests.**
- `sp-state.spec.ts`: NI with latest `accept` → `accepted`.
- SP list / SQL twin: an NI comment counts as answered.
- `comments-export.rows.spec.ts`: header 29; Highlight values for escalate, NI and none; labels.
- `sp-export.rows.spec.ts`: the label, and no reviewer value.

| Verification field | Value |
|---|---|
| Falsifier | Leave `REVIEW_STATES` unchanged → the SP reads `not_implemented` instead of `accepted`. Put the Highlight column after *TPB comment* → the header spec fails |
| Red run | Execute the `sp-state` row on the pre-T8 code; quote `not_implemented` |
| Disqualifier | Do not accept an export spec that builds its expected header from the constant under test |
| Consumers | `comments-export.rows.spec.ts`, `comments-export.service.spec.ts`, `test/comments-export.e2e-spec.ts` (28 → 29), `sp-export.rows.spec.ts`, `sp-state.spec.ts`, `sp-view.store*.spec.ts`, `program-side-state` SQL specs |

**HITL (qatest, after `dev` deploy).**
- Who: Santi, with a Lead test account and a PPU test account.
- Data: result 10214 or a copy in a test timeline that has a PPU step.
- What it leaves behind: one NI decision, a step-5 row and a QA release in TEST.
- Steps: Lead marks NI → Finish → the TPB does not see it → the PPU sees it → Done → Quality Assessed → both exports.

This walk gates the merge to `staging` unless Santi waives it by name (KZ-assessment--step-1-assessment-1).

**Done.** As in T1, plus the walk recorded in `execution.md`. Commit `✨ feat(results) [SPEC:changes/lead-not-implemented-highlight]: name the two highlights apart in the comment exports`.

---

## Coverage (scenario and clause level)

| Requirement clause | Task |
|---|---|
| R-1 Offered; AND IT MUST refuse without text | T2, T3 (T1 DTO) |
| R-1 Not offered; BUT must NOT be stored; role refusal | T2, T3 |
| R-1 Changed before the end | T3 |
| R-2 grey until Done; mark clears green | T3, T6, T7 |
| R-2 Lead finishes; not QA; AND IT MUST NOT be `core_undecided` | T4 |
| R-3 straight route; PPU lists and opens it | T4, T5, T7 |
| R-3 BUT not in any TPB list, count or lane; TPB 404; AND IT MUST NOT read *Pending for TPB review* | T5 |
| R-4 TPB sides with the program; BUT must NOT end QA; TPB not offered NI | T2, T6 |
| R-4 TPB sides with the assessor → both cases | T6 |
| R-5 Done ends QA plus one release; BUT a clear never ends it | T7 |
| R-6 program reads Accepted | T8 |
| R-7 *Pending PPU* / *Unresolved*; counts 1 · 2 · 0; NI counted as decided (vacuous, I-2) | T5 (T2 for "decided") |
| R-8 audit and events | T3 (decide, clear), T4 (end), T7 (Done) |
| R-9 Highlight column, labels; BUT the SP export names no reviewer | T8 |
| R-10 front contract | T8 |
| NFR-1 migration | T1 |
| NFR-2 no regression | every task (whole gate) |
| NFR-3 boot order | every push (gate line) |
| NFR-4 reader completeness | design §7.1; T1–T8 consumers fields |
| NFR-5 privacy | T8 |

**Estimate.** ≈410 production LOC plus migration files, ≈910 test LOC; 8 tasks. That is within the design budget (≈550 + ≈900; tripwire 10 tasks / 1,800 LOC / 15 rounds).

**PR strategy.** One branch and one merge to `staging`. Over 400 production LOC, so the review is split into two reading chunks in the merge description: (1) T1–T5, data and routing; (2) T6–T8, TPB, PPU and exports. T8's SP-export part waits for `feat/sp-export-all-rounds` in `staging`.
