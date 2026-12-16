# Archive Summary — AI suggestions on AI-input fields

## 1. Document Control

| Field | Value |
|---|---|
| Spec | AI suggestions (P2-3918), FR-1…FR-11, NFR-1…NFR-4 |
| Branch | back on `dev` / `staging-center`; client wiring on Yeck's `feat/assessment-review-actions` and `feat/P2-3918-ai-reason-before-validate` |
| In production | `main` = `e27e415c` |
| Archived by | archive agent, `/akili-archive`, docs branch `docs/archive-done-specs-2026-12-15` |

## 2. Original Spec Path

`docs/specs/assessment/ai-suggestions/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production, archived with open HITL checks.** T-2 to T-6 and T-8 to T-10 are `[x]`. T-7 (`[~]`) and T-12 were never recorded. T-11 (PROD readiness) is done in practice, but its record still says blocked. Santi accepted the archive on 2026-12-15. See `execution.md` § Archive Reconciliation.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-1…FR-5 | Eligible fields, enqueue on load, GET suggestions | T-3, T-4, T-5 (`88facb0`, `655f7cf`, `03cae5a`) |
| FR-6 | Chip on the Review page | T-6 (`ee22a19`) |
| FR-7…FR-9, FR-11 | Copy to comment, usage events, migration `0010` | T-8, T-9 |
| FR-10 | Reason before validating IRL/IUL above the AI | T-10 (`3168433`) |
| NFR-1…NFR-4 | Contract, privacy, no user column | T-2, T-8 |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migrations | `0010_ai_suggestion_usage`, `0012_ai_usage_indicative` |
| Server | AI contract (`production.json` / `.ts`), enqueue publisher, suggestions read, usage store and events |
| Client | `ai-suggestions-api.ts`, `ai-suggestions-store.ts`, `ai-chip.ts`, reason dialog, Plan B preview (build flag) |

## 7. Test Evidence Summary

No `test-report.md`. `execution.md` records server unit 3812, e2e 1184 and client 504 green (contract 2.0.0). The absence is accepted: the code is in production.

## 8. Validation Summary

No `validation-report.md`. Santi accepted the absence on 2026-12-15: the code is in production.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | T-7 API HITL in TEST: manual check never recorded. Accepted by Santi 2026-12-15; code in production. Owed: one real sync → `ai-jobs` `complete` with `failed: 0` → GET as assessor; DLQ empty. Later fixes `32bbc947` and `ab482fef` show the TEST pipeline ran | Santi |
| 2 | T-11 PROD readiness: delivered in practice (AI runs in PROD; PROD snapshot evidence backfill done 10-dic). Follow-up: confirm the PROD worker, queue and table names in the execution record (`execution.md:67` still says blocked) | Santi / Cris |
| 3 | The PROD re-enqueue result is blank in `archive/2026-12-02-bugfix--ai-enqueue-field-version/execution.md:172`. Follow-up: record it (that archived file was not edited here) | Santi |
| 4 | T-12 UI HITL: manual check never recorded. Accepted by Santi 2026-12-15; code in production (`4141b257`, `65e52f82`). Owed: chip, copy and reason at 360 / 768 / 1440 px, contrast in light and dark, keyboard path; DD-7 sign-off | Yeck / Juanpa |
| 5 | Still open in `execution.md`: FR-5b Lead/TPB/PPU end to end; AI error codes in the front contract; delete Plan B (`ai-preview/**`) | later spec |
| 6 | Known defect in the worker contract (use-numbers example in `KNOWN_DEFECTS`) | worker owner |

## 10. Historical Notes

- The tasks ran with a single executor and gate checks, not the Implementer/Reviewer triad. No Reviewer verdicts are recorded.
- The `sqs:SendMessage` grant first went to the wrong IAM user (`execution.md` § Infra checks).
- The eligibility rule changed on 17-nov (the Fields screen lost its AI column).
