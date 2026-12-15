# Judgment Day — design of `changes/lead-review-mg-feedback`

| Field | Value |
|---|---|
| Target | `design.md` against `requirements.md`, `proposal.md`, `front-contract.md` — commit `61f5d1ee` (frozen) |
| Mode | judgment_day, `/akili-specify` Step 2.5 *Review Design* (Santi, 2026-12-14) |
| Judges | A and B, blind, read-only, `akili-reviewer` on Sonnet (author: Opus) |
| Skills passed | none beyond the reviewer persona (design review, no code) |
| Round | 1 |

## Premise Ledger attack (both judges)

| Row | Result |
|---|---|
| P-1 … P-6, P-8, P-11 | Confirmed by both (P-1 range loose; P-2 says "three readers" beside five sites — cosmetic) |
| P-7 | Claim holds; citation wrong (`sp-response.service.ts:190` is the body; the kind is written at `:227`, `insertResponse`) — both |
| P-9 (UNVERIFIED) | Not refutable from the repo; both reason MySQL accepts `''` under `IS NOT NULL` (no `sql_mode` in repo). Kept UNVERIFIED until the qatest walk; Impact may drop to Low |
| P-10 | **Contradicted** — both. Misses `assessment.store.ts:1201` (`tpbDecision.body`) and `assessment-view.ts:673`; `assessment.service.ts:309` is a comment body, not a decision body |
| P-12 | Claim holds; `isPendingItem` lives in `client/src/app/core/domain/field-state.ts:54-55` (B) |
| P-13 | Not re-runnable (no DB) — both |

## Findings ledger

| ID | Severity | Status | Finding | Judges |
|---|---|---|---|---|
| JD-1 | severe | **confirmed** | P-10 read-site list incomplete (1201 `tpbDecision.body`; view 673; service 309 wrong) → `NULLIF` coverage rests on a wrong enumeration | A-1, B-1 |
| JD-2 | severe | **confirmed** (A severe, B warning — same defect; breaks LRM-R-6 BUT) | § 7.4 "empty after trim → absent on an optional decision" relaxes `ppu_done` `body: ''` from 400 to 200 | A-2, B-3 |
| JD-3 | warning | info (both) | `front-contract.md:26` says `ASSESSMENT_CORE_UNDECIDED` counts only `decisionRequired`; Finish is field-level (grey core field without escalate), so a grey accepted-only field still 409s | A-4, B-2 |
| JD-4 | warning | info (both) | An optional escalate on accepted A makes a sibling required D escalate-only and drops D's agree (existing rule, `assessment.service.ts:2646-2657`, view `blocked` filter); not stated | A-3, B-7 |
| JD-5 | suggestion | info (both) | Write/read seam has no automated coverage beyond SQL-text store specs (`assessment.store.spec`, `store-tpb.spec`, `store-ppu.spec`) — name them in tasks | A-8, B-8 |
| JD-6 | warning | suspect (A only) | Check all is refused whole (409 `ASSESSMENT_FIELD_ESCALATED`) when any targeted field is escalated; with routine optional escalates this bites more often | A-5 |
| JD-7 | warning | suspect (B only) | § 3 omits three OpenAPI texts stating old rules: `assessment.controller.ts:193`, `assessment.model.ts:290`, `sp-view.controller.ts:151` | B-4 |
| JD-8 | warning | suspect (B only) | Design edits `comments-export.store.ts` although requirements § 4 puts the export out of scope | B-5 |
| JD-9 | suggestion | suspect | Citation fixes: P-6 range (A-7), P-12 location (B-6); idempotency of the SP route has no row (B-9, safe: no `@Idempotent`) | A-7, B-6, B-9 |

Contradictions between judges: none.

## Round 1 — correction


Santi, 2026-12-14: **Fix and Re-judge**. JD-4: recommended option "a" (keep the rule) applied as default.

| Finding | Fix (design / requirements / contract) |
|---|---|
| JD-1 | P-10 re-run case-insensitively: 5 store selects (`:1056, 1114, 1195, 1198, 1201`) + 2 export selects; § 3 store row lists them; `service:309` removed |
| JD-2 | § 3 DTO row and § 7.4 table: only `agree_program` turns empty into absent; `ppu_done` `''` stays 400 |
| JD-3 | `front-contract.md` Finish sentence corrected (field-level, unchanged); § 7.1 and § 9 state it |
| JD-4 | Kept (option "a"); stated in § 7.1, requirements § 4, contract; `docs/ideas.md` in T5 |
| JD-5 | § 7.4 names the SQL-text store specs and the qatest substitute |
| JD-6 | Stated in § 7.1 and contract (unchanged rule) |
| JD-7 | § 3 adds the OpenAPI text row (controller `:193`, model `:290`, SP controller `:151`, DTO `:39`) |
| JD-8 | Requirements § 4 scope amended for the export's body read |
| JD-9 | P-2, P-6, P-7, P-12 re-cited; P-14 added (idempotency) |

## Round 1 — scoped re-judgment

| Judge | JD-1 … JD-9 | New defects | Verdict |
|---|---|---|---|
| A | all resolved; P-10 re-run → 7 selects, matches | none (notes: requirements § 2 summary wording; P-10 verified-at SHA differs — cosmetic) | RESOLVED |
| B | all resolved; P-10 re-run → 7 selects, matches | none (cosmetic: P-14 row order, verified-at SHA) | RESOLVED |

Follow-up nit applied (not a finding): requirements § 2 summary now says an accepted comment never blocks validation, and Finish stays field-level.

Fix rounds used: 1 of 2. Re-judgments used: 1 of 2.

JUDGMENT: APPROVED ✅
