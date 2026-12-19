# Round 1 Finish needs every field reviewed — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-one-finish-all-fields` |
| Approval Mode | gated |
| Branch | `feat/round-one-finish-all-fields` (spec committed at `1afff418`) |
| Leader | Claude Opus 5.5 (T1) |
| Implementer / Reviewer | `akili-implementer` (sonnet) / `akili-reviewer` (opus) |
| Started | 2026-12-19 |
| Persona drift | `akili doctor --agents` 2026-12-19: reviewer `audit-checklist` and leader `test-harness` OUTDATED (2.30.0). Reported to Santi; not fixed on this feature branch |

## Task Execution History

### T-1: Server — `drawnOnPage` pure rule and its parity table

- **Final status:** PASS
- **Date:** 2026-12-19
- **Attempts:** 1
- **Skills / effort:** nestjs, nestjs-testing, tdd (task list, no deviation) · effort `high` (deadlock guard)
- **Requirements covered:** RFA-R-1 (*A field the page hides does not block*; *Withdrawn or deleted comment does not count* — rule 1 keeps a withdrawn-only field drawn), RFA-NFR-1 (server side of the DD-5 table)

**Attempt 1**
- files changed: `server/src/assessment/assessment-rules.ts` (+123), `server/src/assessment/assessment-rules.spec.ts` (+423); additions only
- verification (Implementer): `npx vitest run src/assessment/assessment-rules.spec.ts` → 93 passed (44 existing + 49 new); `pnpm build` exit 0; oxlint `--type-aware` clean
- red run (observed): whole table against a stub returning `[]` → 49 failed | 44 passed. First behavioral red: row "whitespace string -> drawn" — `AssertionError: expected [] to deeply equal [ 'general.optional' ]` at `assessment-rules.spec.ts:362:65`
- falsifiers (observed, each reverted): M1 `[null]` non-empty → 4 red (`[null]`, `['']`, `[[]]`, `[{}, null]`); M2 falsy `required` → 1 red (required undefined); M3 rule 2 on ToC → 1 red (ToC field empty kept); M4 drop `changedInReporting` → 3 red
- evidence re-run (Leader inline): VERIFIED — 93/93, build exit 0
- Reviewer: **PASS** — every hide rule and empty branch traced to `field-state.ts:211-247` and `review.mapper.ts:362-372, 405-416, 432-481, 527-541, 1483-1491`; expected values derived from the page formatter; DD-5 rows all present
- runtime events: none
- spawns: implementer 41 calls, 133004 tokens, ended partial (assumptions only, no owed item); reviewer 10 calls, 56838 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- `readsAsDash` ports the branches design 6.2 enumerates. It does not model a scalar string or label that literally formats to `'—'`, such as a select label that is `'—'`. I judged that outside the DD-5 table.
- The page's `asContext` (auto-validated results) turns Assessed fields into view mode, so they have no marks. `drawnOnPage` follows the `mode` it receives. T-4 should pass the view the page would receive for an auto-validated result, or skip the sign-off check there.
- `allAssessedAsked` (page `:1483`, `:1490`) is the step-closed case. It is not ported, because the sign-off runs only when step 1 is not closed (§6.1).
- Fixtures use the full `RoundViewField` shape (`thread: []`, `comments: []`, `updated`, `actionable` and so on), per KZ-ingestion--timeline-sync-1. The rule reads `field.thread.length` directly, as the type declares `thread` required.
- The `[{ a: [null] }]` row expects "drawn" because `isBlankEntry(null)` is false (`:372`). That matches the DD-5 list but is subtle, so a reviewer may want to check that cite.

Leader: assumptions only, no owed item and no blocker → not a continuation. Reviewer accepted (b)–(e); (a) see ADVISORY 1.

**ADVISORY (Reviewer, not gating)**
1. RELIABILITY — parity edge on the deadlock side of RFA-NFR-1: `readsAsDash` decides on the raw value, the page compares the formatted text to `'—'`. A top-level string literally `'—'`, a select id whose label is `'—'` (`labelOf`, `:413`), or a one-item list of either: page hides, server asks. Unlikely; outside §6.2's enumerated branches. Raised to Santi at the T-1 gate as a possible spec amendment (not minted as a task).
2. RISK — auto-validated results (`asContext`, `:514`): **forward pointer to T-4** — confirm the sign-off branch cannot be reached for `auto_validated`, or return early.
3. RELIABILITY — the front copy of the DD-5 table: owned by T-5 (scope already lists it).
4. READABILITY — rows expecting `[]` pass against the stub; their proof is M1. A spec comment would keep the evidence next to the test.

**Decisions made:** at the T-1 gate Santi approved ADVISORY 1 as a spec amendment (2026-12-19): `design.md` §6.2 *Empty* gains the literal-`'—'` scalar / label / one-item-list cases; `tasks.md` T-4 scope (plus the ADVISORY 2 forward pointer) and T-5 tests carry them. Named conformance check for the T-4 and T-5 Reviewers: "conformance to `design.md` §6.2 as amended 2026-12-19". **Issues:** none.
**Budget running totals:** tasks 1/6 · LOC 546/~800 (all T-1: 123 prod, 423 test) · review rounds 1/9. LOC ahead of plan — test table larger than sized; watched at each gate.
