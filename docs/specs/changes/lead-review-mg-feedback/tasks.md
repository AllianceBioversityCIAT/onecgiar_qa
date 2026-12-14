# Lead review and program answers (MG, 2026-12-14) — Tasks

Back end only (`server/`). The front is Yeck's and already on the branch. Each task closes with its own tests and one commit. The push runs the whole gate:

```
cd server && pnpm lint && pnpm build && pnpm test && pnpm test:e2e
```

Every task touches `server/src/assessment/`, so they run **serially**:

```
T1 → T2 → T3 → T4 → T5
```

| Task | What | Req | Size |
|---|---|---|---|
| T1 | Rules + transitions: required / optional states, `isDecidable` on accepted, `undecidedCommentFields` on required only, `accepted*` → `escalated` | LRM-R-1, R-2, R-3 | M |
| T2 | View: `decisionRequired` per thread item + OpenAPI model / route texts for the Lead | LRM-R-4, R-1 (view), NFR-3, NFR-4 | S |
| T3 | SP response DTO: refuse `request_clarification`; OpenAPI texts; fix the route-sending e2e cases | LRM-R-5 | S |
| T4 | Optional agree body: DTO per decision, MySQL write seam `''`, read seam `NULLIF` (7 selects), store SQL specs | LRM-R-6 | M |
| T5 | Docs + contract + qatest walk plan: `front-contract.md`, round-2 contract note, `docs/qa-context.md`, `docs/ideas.md` (JD-4); settle P-9 on qatest after the `dev` deploy | NFR-3, NFR-5, P-9 | S |

Red runs: every falsifier target exists at specify time (no greenfield). The baseline readings below were read from the source at `93552cc5`; each task **executes** its new tests on the pre-change code first and quotes the observed red in `execution.md` before changing code (deviation from Falsifiability item 8, recorded: the tests do not exist yet, so the red cannot be executed at specify time without writing them).

---

## T1 — Rules and transitions (accepted comments are escalable, never required)

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈40 prod LOC, ≈90 test LOC) |
| Depends on | — |
| Requirements | LRM-R-1 (all scenarios), LRM-R-2 (all scenarios, incl. the Finish BUT), LRM-R-3 (all clauses incl. the BUT "never → `lead_sided_program`") |
| Design | § 7.1, § 7.2, DD-1, DD-2, DD-3; JD-4 sibling rule (§ 7.1) |
| Review | `full` — changes a shared rule read by the view, the decide service and the undecided helper (P-2, shared-state) |
| Skills | nestjs-feature, nestjs-testing, tdd |

**Scope.** `server/src/assessment/round-two-rules.ts`: required list (today's three) and optional list (`accepted`, `accepted_with_comment`); `isDecidable` returns `['escalate']` for an optional-state round-1 comment on a core actionable field, `[]` on a non-core field in any scope; `undecidedCommentFields` checks state ∈ required (signature unchanged); export a pure `isDecisionRequired(state)` for T2. `server/src/assessment/comment-transitions.ts`: add `accepted` / `accepted_with_comment` → `escalated` by `lead`, reachable. No change to `applyLeadDecisions`, Finish or the decide service logic.
Backend route: rules `nestjs-feature`; suites `nestjs-testing`; `test-first` (tdd).

**Tests.**
- `round-two-rules.spec.ts` (unit table): accepted / accepted_with_comment × core / non-core × scope core / all × deleted → choices; Lead only (TPB, PPU, null role → `[]`); required states unchanged; `undecidedCommentFields` ignores an undecided accepted comment and still reports an undecided disagreed one; `isDecisionRequired` per state.
- `comment-transitions.spec.ts`: `accepted*` → `escalated` by `lead` allowed; `accepted*` → `lead_sided_program` **not** declared.
- `assessment-round-two-writes.service.spec.ts`: validate a field whose only comment is accepted → green, no 409; `agree_program` on disagreed D greens F while accepted A is undecided; `escalate` on accepted → 200, field grey; `agree_program` on accepted → 409 `ASSESSMENT_DECISION_INVALID`; JD-4: after escalating A, `agree_program` on D → 409 `ASSESSMENT_FIELD_ESCALATED`.
- `assessment-round-two-end.service.spec.ts`: finish with escalated accepted A → `escalated` end, A `escalated`, one event `accepted → escalated`; finish with a grey accepted-only field and no escalate → 409 `ASSESSMENT_CORE_UNDECIDED` naming it.
- `server/test/assessment-round-two-decisions.e2e-spec.ts`: one HTTP case — escalate an accepted core comment, finish, TPB view lists it decidable (if the in-memory world supports the TPB step; otherwise note it for the T5 walk).

| Verification field | Value |
|---|---|
| Falsifier | Remove `accepted` from the optional list → the unit row "accepted, core → `['escalate']`" fails (`[]`). Make `undecidedCommentFields` call `isDecidable` again → "validate accepted-only field" fails with 409 `ASSESSMENT_CORE_COMMENT_UNDECIDED`. Drop the new transition rows → end spec fails (state stays `accepted`, 0 events) |
| Red run | Baseline read at `93552cc5`: `isDecidable` returns `[]` for `accepted` (`round-two-rules.ts:161`, state not in `ROUND_ONE_DECIDABLE_STATES`); `findTransition('accepted','escalated','lead')` is `undefined` (table `comment-transitions.ts:42-82`). Execute the new unit and end tests on the pre-change code first; quote the assertion-level reds in `execution.md` |
| Disqualifier | A red from setup (fixture missing the previous assessment, wrong role) is not the red; a green service test using a fixture whose accepted comment is on a non-core field proves nothing about core |
| Consumers | Tests pinning the decidable set / errors (P-11): `assessment-view.spec.ts`, `assessment-decisions.service.spec.ts`, `assessment-lead-scope.service.spec.ts`, `server/test/assessment-round-two-decisions.e2e-spec.ts`, `assessment-round-two-flow.e2e-spec.ts`, `assessment-round-two-view.e2e-spec.ts`, `assessment-round-two-effective-role.e2e-spec.ts`, `assessment-admin-acting.e2e-spec.ts`, TPB / PPU e2e (unchanged expected). Run all; any expectation that pinned "accepted → `[]`" changes and is named in `execution.md` |

**Done.** New tests red on the pre-change code at the assertion, green after; full `pnpm test` + `pnpm test:e2e` green; `pnpm build` green; the falsifiers above executed against the post-change code and observed red; one commit `✨ feat(review-page) [SPEC:changes/lead-review-mg-feedback]: let the Lead escalate an accepted core comment without making it required`.

---

## T2 — `decisionRequired` in the view

| Field | Value |
|---|---|
| Status | [x] |
| Size | S (≈15 prod LOC, ≈40 test LOC) |
| Depends on | T1 |
| Requirements | LRM-R-4 (table, both AND IT MUST clauses), LRM-R-1 "Not offered" (view side), LRM-NFR-3, LRM-NFR-4 |
| Design | § 6, § 7.1, § 3 OpenAPI row (model `:290`, controller `:193`) |
| Review | `checklist` — additive response field computed from values already in hand |
| Skills | nestjs-feature, nestjs-testing |

**Scope.** `server/src/assessment/assessment-view.ts`: each `thread[]` item gets `decisionRequired = decidable && isDecisionRequired(state)`; false for TPB / PPU / ADMIN-read items; own comments (`comments[]`) unchanged. `server/src/assessment/models/assessment.model.ts`: add the property, update the `choices` description (`:290`). `server/src/assessment/assessment.controller.ts:193`: decide-route description lists the accepted states (escalate only) and the optional agree comment.
Backend route: `nestjs-feature`; suites `nestjs-testing`.

**Tests.** `assessment-view.spec.ts`: one row per table line of LRM-R-4 (disagreed core, accepted core, accepted non-core, withdrawn, ended review, read-only view) + TPB and PPU readers → false. `assessment-round-two-view.e2e-spec.ts`: the JSON carries `decisionRequired` and the OpenAPI e2e stays green. Statement-count e2e (NFR-1) unchanged.

| Verification field | Value |
|---|---|
| Falsifier | Set `decisionRequired = decidable` → the accepted-core row fails (`true` instead of `false`); set it `true` for every role → TPB row fails |
| Red run | Baseline read: the thread item has no `decisionRequired` key (`assessment-view.ts:606-680`). New view tests on pre-change code fail on `expected false, got undefined`; quote in `execution.md` |
| Disqualifier | A test that only checks the key exists does not prove the value; each row asserts the boolean |
| Consumers | `client/src/app/core/domain/field-state.ts:54-55` (`isPendingItem`, Yeck) reads it; OpenAPI e2e; `assessment-view*.spec.ts` |

**Done.** Reds observed then green; `pnpm build` green (typed model); OpenAPI e2e green; one commit `✨ feat(review-page) [SPEC:…]: tell the front which Lead decisions are required`.

---

## T3 — Programs can no longer send *Request clarification*

| Field | Value |
|---|---|
| Status | [x] |
| Size | S (≈5 prod LOC, ≈40 test LOC) |
| Depends on | T2 (serial only: shared OpenAPI e2e) |
| Requirements | LRM-R-5 (both scenarios, incl. BUT "no migration, no stored row change") |
| Design | § 7.3, DD-4, reversion challenge, P-7, P-14 |
| Review | `full` — removes delivered behavior (reversion) |
| Skills | nestjs-feature, nestjs-testing |

**Scope.** `server/src/assessment/sp-view/dto/sp-response.body.ts`: `@IsIn` over `accept`, `accept_with_comment`, `disagree` (a local constant of sendable kinds); description `:39`. `server/src/assessment/sp-view/sp-view.controller.ts:151`: route description. No change to the schema enum, `STATE_OF_KIND`, `programSideState`, the thread builder, CSV labels or the clarification-answer route.
Backend route: `nestjs-feature`; suites `nestjs-testing`.

**Tests.** `server/test/sp-respond.e2e-spec.ts`: the route-sending cases at lines 67, 129–130, 299, 334, 397, 499 change — the kind list case expects 400 for `request_clarification`; cases that needed a stored clarification plant it through the store instead of the route; add: stored clarification still shows, the assessor still answers it, the program can still `accept` / `disagree` on that comment. Unchanged and run: `sp-view.e2e-spec.ts`, `comments-export.e2e-spec.ts`, `assessment-round-two-view.e2e-spec.ts` (they plant rows), `sp-state.spec.ts`, `sp-thread.spec.ts`.

| Verification field | Value |
|---|---|
| Falsifier | Put `request_clarification` back in the `@IsIn` list → the new 400 case fails (200) |
| Red run | Baseline read: `@IsIn(spResponseKinds)` accepts it (`sp-response.body.ts:41`); the new 400 case on pre-change code gets 200; quote in `execution.md` |
| Disqualifier | A 400 caused by a missing body is not the red: the case sends a valid 1–2,000 body |
| Consumers | P-11 list (10 files); only `sp-respond.e2e-spec.ts` sends through the route |

**Done.** Red observed then green; all SP suites green; one commit `🔧 fix(sp-view) [SPEC:…]: stop accepting new clarification requests from programs`.

---

## T4 — Optional comment on *Agree with the program* (option A)

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (≈30 prod LOC, ≈60 test LOC) |
| Depends on | T3 |
| Requirements | LRM-R-6 (all scenarios incl. the BUT on other decisions and "Real database") |
| Design | § 5, § 7.4 table, DD-5, P-8, P-9, P-10 |
| Review | `full` — write/read seam on a constrained column with no automated MySQL coverage |
| Skills | nestjs-data, nestjs-feature, nestjs-testing |

**Scope.** `server/src/assessment/dto/decide-comment.body.ts`: per-decision body rule of § 7.4 (only `agree_program` turns empty-after-trim into absent; `ppu_done` unchanged; others required). `server/src/assessment/assessment.store.ts`: `buildUpsertDecision` writes `''` when decision `agree_program` and body `null`; `NULLIF(…, '')` at `:1056, 1114, 1195, 1198, 1201`. `server/src/assessment/comments-export/comments-export.store.ts`: `NULLIF` at `:120, 122`. In-memory store unchanged.
Backend route: persistence `nestjs-data`; DTO `nestjs-feature`; suites `nestjs-testing`.

**Tests.** New `server/src/assessment/dto/decide-comment.body.spec.ts` (none exists): the § 7.4 table, one row per cell (agree omitted / null / `''` / `'  '` / text / 2,001; ppu_done `''` → error; escalate missing / `''` → error; tpb decisions missing → error). `assessment.store.spec.ts` and the TPB / PPU store SQL specs: assert the `''` insert value for an empty agree and `NULLIF` in the select text. `server/test/assessment-round-two-decisions.e2e-spec.ts`: empty agree → 200, `body: null` in the answer and on reload; escalate without body → 400.

| Verification field | Value |
|---|---|
| Falsifier | Let the empty-to-absent rule apply to `ppu_done` too → DTO row "ppu_done `''` → 400" fails. Remove the write-seam `''` → store spec fails (insert value `null`; on MySQL the CHECK would refuse). Remove one `NULLIF` → its select-text assertion fails |
| Red run | Baseline read: `ValidateIf` requires a body for `agree_program` (`decide-comment.body.ts:58-63`) → empty agree is 400 today; new DTO and e2e cases on pre-change code fail at the status / validation assertion; quote in `execution.md` |
| Disqualifier | The in-memory e2e cannot see the MySQL CHECK: a green e2e does **not** prove P-9. P-9 is settled only by the T5 qatest walk |
| Consumers | Readers of the 7 selects (P-10): `assessment-view.ts:648, 661, 673`, `assessment.service.ts:3425`, comments export rows; specs `assessment.store.spec.ts`, TPB / PPU store specs, `comments-export.e2e-spec.ts`, `assessment-round-two-tpb.e2e-spec.ts:266` (TPB blank body stays 400) |

**Done.** Reds observed then green; `pnpm build` green; all suites green; one commit `✨ feat(review-page) [SPEC:…]: let the Lead agree with the program without a comment`.

---

## T5 — Docs, contract and the qatest walk

| Field | Value |
|---|---|
| Status | [~] |
| Size | S (docs) + walk |
| Depends on | T4 |
| Requirements | LRM-NFR-3, LRM-NFR-5; settles P-9 (High) |
| Design | § 9, § 11 P-9, JD-4 |
| Review | `checklist` — docs; the walk is the HITL check |
| Skills | cognitive-doc-design |

**Scope.** `front-contract.md`: `decisionRequired` false for TPB / PPU / ADMIN-read; empty agree answers `body: null`. `docs/specs/escalation/round-2/front-contract.md` § 3.1: one note pointing to this spec (accepted states, `decisionRequired`). `docs/qa-context.md` line 15 (§ Lead): the Lead may also escalate accepted core comments (optional); *Agree* comment optional; programs no longer request clarification — source *"Mariagiulia, 14-dic-2026; spec `changes/lead-review-mg-feedback`"*. `docs/ideas.md`: JD-4 (escalate-only sibling rule, Check all) to review with MG. Then merge the branch to `dev` (CLAUDE.md § 2), and after the qatest deploy walk:
1. Lead: escalate an accepted, unchanged core comment; finish → Pending for TPB review; TPB sees the case.
2. Lead: validate a field whose only comment is accepted, without deciding it.
3. Lead: *Agree with the program* with an empty comment → saves; reload shows no comment (**settles P-9**).
4. Program: no *Request clarification*; an old clarification still shows.

| Verification field | Value |
|---|---|
| Falsifier | Walk step 3 returns 500 / `ER_CHECK_CONSTRAINT_VIOLATED` → P-9 refuted → Pivot to the migration option (B) |
| Red run | n/a — docs and a manual walk |
| Disqualifier | A walk on a result whose field is not core, or on a comment that is not accepted, does not exercise R-1 / R-2 |
| Consumers | Yeck (front contract); team (`qa-context.md`) |

**Done.** Docs committed (`📝 docs(review-page) [SPEC:…]: …`); merged to `dev`; walk results (pass / fail per step, P-9 outcome) recorded in `execution.md`; report to Santi and qa-41. Staging only with Yeck's OK.

---

## Coverage (scenario and clause level)

| Clause | Task |
|---|---|
| R-1 Accepted not changed (THEN, AND 200 grey, BUT agree 409) | T1 (service + e2e), T2 (view `choices`) |
| R-1 Accepted with comment | T1 unit table |
| R-1 Not offered (non-core any scope, withdrawn / deleted, finished, read only; AND IT MUST existing errors) | T1 unit + service; T2 view rows |
| R-1 Only the Lead | T1 unit (roles), T2 (TPB / PPU rows) |
| R-2 Validate without deciding (+ AND QA end) | T1 service |
| R-2 Agree on a sibling | T1 service |
| R-2 Finish (THEN escalated; BUT grey accepted-only → 409) | T1 end spec |
| R-3 Scenario (state, event, TPB lists it, program reads Accepted, BUT never `lead_sided_program`) | T1 transitions + end spec + e2e; program side unchanged (existing `sp-view` e2e); TPB in T5 walk if not in e2e |
| R-4 Table + AND IT MUST false for TPB / PPU / ADMIN + own comments unchanged | T2 |
| R-5 Refused (THEN 400; AND other kinds work) | T3 |
| R-5 Stored clarifications (show, answer, respond, Lead decides, BUT no migration / row change) | T3 e2e; Lead side T1 (required state kept) |
| R-6 Empty agree / Agree with text / Escalate still needs a comment / BUT other decisions | T4 |
| R-6 Real database | T5 walk step 3 |
| NFR-1 regression | every task runs the full suites |
| NFR-2 privacy | T1–T4 review checklist (no new log field) |
| NFR-3 contract | T2, T3 (OpenAPI), T5 |
| NFR-4 performance | T2 (statement-count e2e unchanged) |
| NFR-5 delivery | T5 |

## Estimate

≈90 prod LOC + ≈230 test LOC + docs ≈ **320 LOC**. Budget (design § 10): 5 tasks / ~300 LOC / 6 rounds — within the tripwire (7 / 450 / 9).

PR strategy: **one branch, no extra PR** — back-end commits sit beside Yeck's front commits on `feat/lead-review-mg-feedback`; it travels to `dev`, then `staging` (merge `--no-ff` with Yeck's OK), then the `staging → main` PR by Santi / Cris.

`skip-eligible` tasks: **none**.
