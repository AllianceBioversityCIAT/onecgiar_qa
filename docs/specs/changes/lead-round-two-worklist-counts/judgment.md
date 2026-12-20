# Judgment Day — design of `changes/lead-round-two-worklist-counts`

| Field | Value |
|---|---|
| Target | `proposal.md`, `requirements.md`, `design.md` at commit `407808ca` (code at `origin/staging` `6335ef01`) |
| Mode | judgment_day, two blind read-only judges (Sonnet; author Opus) |
| Round | 1 |
| Skills passed | akili-specify Premise Ledger rules; nestjs-data, angular-developer (context) |

## Round 1 — merged ledger

### Confirmed by both judges — severe

| ID | Judges | Finding | Evidence (as read by the judges) | Proposed fix |
|---|---|---|---|---|
| S-1 | A-1, B-2 | "In scope / decided" uses the stored comment `state`, but the Lead's end rewrites it (`lead_sided_program`, `escalated`, `not_implemented`; later TPB/PPU states). After Finish the comments leave the scope: `decided` and `total` go **down** (progress goes backwards), Q-6 "all decided" cannot be produced | `assessment.service.ts:1687-1722` (`applyLeadDecisions`), `1740-1790`; P-5 only holds while the review is open | Classify every comment on the **program-side state** (`programStateSql()`, `program-side-state.sql.ts:11-29`, already maps review states back through the latest response kind); add parity rows "Lead ended, comment now escalated / lead_sided_program / not_implemented" |
| S-2 | A-2, B-3 | Core-only breaks parity when the Lead scope is `all` (previous membership ended `not_finished`): the page then makes every **assessed** field actionable and a disagreed non-core comment "to decide" (Agree only) | `round-two-rules.ts:34-47, 184-186`; `assessment-view.ts:689-693, 831-834`; `assessment.service.ts:557-561` | **Business choice** (see below). Recommended: disagreed pending counts on the Lead's actionable fields (core, or every assessed field when scope = `all`); accepted unchanged stays core-only (the ⚠️ is core-only, `review.mapper.ts:716`) |
| S-3 | A-3, B-1 | The "ended review" predicate is narrower than the page's `ended = !decision.writable || finished`: step 3 upcoming (not moved early) or closed by date, `auto_validated`, `no_step` give 0 on the page but > 0 in the worklist. `returned` Lead row: ended in the design, open in the ring's `not_yet` | `assessment.service.ts:3658`; `scope.ts:426-467`; `assessment-view.ts:614, 689-693`; `worklist.store.ts:458`; `result-assessments.ts:20-26` | One predicate "decisions possible": Lead step open by date (or moved early and not closed) — passed as a literal from the service like `ppuStepClosed` / `programsStepStarted` — AND membership open/pending AND Lead row absent or `pending` (`returned` = finished). Parity rows for upcoming, closed, auto_validated, no_step |

### Confirmed by both — warning / info (no auto-fix; folded in the same edit for accuracy)

| ID | Judges | Finding | Fix |
|---|---|---|---|
| W-1 | A-4, B-4 | An Admin with no acting role reads a read-only page (0 "to decide"); parity is with the **Lead's** page, not the Admin's | Parity row "Admin, no acting role"; LWC-R-8 says "the Lead's page" |
| W-2 | A-5, B-5 | P-4 **confirmed**: pinned Lead row `field_config_version` (number) + `cycle_id` → `field_config_versions` (unique cycle, number) → items (`is_core`); no row → cycle's latest (`MAX(number)`); live overlay never changes Core; no timeline override | Mark P-4 verified with this route |
| W-3 | A-6, B-6 | P-5 **confirmed** while the review is open (SP writer, clarification → `open`, end moves, withdraw are the only writers) | Mark P-5 verified, bounded; S-1 covers the ended case |
| W-4 | A-7, B-7 | Citation drift: `buildPageQuery` 882-939, `buildCountQuery` 964-994; P-6 cite is the TPB path (Lead greens at `assessment.service.ts:4294`); `leadRowStatusSql` is not exported | Correct cites; T1 exports or duplicates it |
| W-5 | A-9, B-10 | Missing premise: a comment counts only on a field that is assessed in the config **and** present in the catalog/view for the type; the page also joins `prevA` with no step or timeline filter (previous membership may be on another timeline) | New premise rows + parity rows; SQL joins `visibility = 'assessed'`; catalog absence noted as a known gap (not checkable in SQL) |
| W-6 | A-8, B-13 | Correlated subqueries repeated in SELECT, ORDER BY, keyset and filter; counters sum them over the whole scope | Build once (derived table) where Drizzle allows; EXPLAIN threshold on qatest in T-gate |

### Reported by one judge — suspect / info

| ID | Judge | Finding | Disposition |
|---|---|---|---|
| I-1 | B-8 | API uses separate `sort` and `dir`; `worklist-cursor.ts` needs no edit (keys live in `worklist.store.ts:57-77`) | Accept (factual): fix § 6, § 4 |
| I-2 | B-9 | `requirements.md` header still says the Q defaults block execute | Accept: update header |
| I-3 | B-12 | Front signal for "Admin with no acting role" not named (`results-view.ts:415, 437`) | Accept: name the signal |
| I-4 | A-10 | After the review ends the ⚠️ is still drawn; row 16 / LWC-R-8 wording | Accept: row 16 "differs by Q-6" like row 9 |

### Contradictions between judges

None.

## Status

Round 1 findings recorded. Correction awaits the owner's go-ahead (protocol: ask before round-one correction) and the S-2 business choice.
