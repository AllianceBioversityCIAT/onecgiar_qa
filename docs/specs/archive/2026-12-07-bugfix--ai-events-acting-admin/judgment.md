# Judgment Day — `bugfix/ai-events-acting-admin` design

| Field | Value |
|---|---|
| Target | `design.md` (with `requirements.md`, `proposal.md`) frozen at `09ec19b` |
| Mode | judgment_day · round 1 · two blind read-only judges (Explore, sonnet; author opus) |
| Date | 2026-12-07 |
| Result | 0 severe confirmed · 0 suspect severe · 0 contradictions · INFO below |

## Premise Ledger attack

| Row | Judge A | Judge B |
|---|---|---|
| P-1 | confirmed path; throw is at `ai-suggestions.service.ts:140`, not `:142` | same |
| P-2 | confirmed | confirmed |
| P-3 | confirmed | confirmed |
| P-4 | confirmed; off-round branch missing | confirmed; off-round branch missing |
| P-5 | confirmed | confirmed |
| P-6 | **contradicted**: the server grep also hits `assessment-round-two-effective-role`, `-ppu`, `-tpb`, `-view`, `openapi`, `ingestion-ai-jobs` e2e (all unaffected — no acting header / headers not pinned) | confirmed (noted `openapi` unaffected) |

## Findings (INFO — no severe; both judges unless marked)

| ID | Finding | Judges |
|---|---|---|
| J-1 | Wrong line cite `service:142` → `:140` (design P-1, requirements §4, proposal §3, §9) | A, B |
| J-2 | Missing premise: `effectiveRow` returns `undefined` off-round (`scope.ts:309-318`) → audience `admin` → 403 `ASSESSMENT_READ_ONLY`; an off-round acting PPU gets `ASSESSMENT_READ_ONLY`, not `AI_SUGGESTIONS_FORBIDDEN`. FR-2's TPB/PPU wording holds on-round only; e2e fixtures must pick the round | A, B |
| J-3 | Test plan short of the scenarios: no case for acting `list` reviewer view (FR-1 sc.3), `shown`/`copied`/`comment_saved` (sc.2), acting PPU, the stored `roleCode`; proposal's server unit test dropped | A, B |
| J-4 | Ledger cites tasks `T-1`, `T-2` before `tasks.md` exists | A, B |
| J-5 | `@ActingRole()` adds 400 `VALIDATION_FAILED` for an unknown header value (already in both routes' documented 400s); NFR-1 / §6 should say so | A, B |
| J-6 | P-6 consumer list incomplete (server e2e files above) | A |
| J-7 | Stale docs after the change: `acting-role.ts:7-15, 62-65`, `server/src/assessment/AGENTS.md:131`, `list` Swagger description (`ai-suggestions.controller.ts:52`) | B |
| J-8 | Missing premise: the chip list reloads after the pick (`review-store.ts:313-343`, `review-ai-hook.ts:80-92`) — both judges read it as fine | A (security note), B |
| J-9 | "IRL field is validated" is client behaviour with only the HITL check; `Base commit` stale | A |

Security: both judges found no path for a plain Admin, a non-Admin or another result to write usage.

## Verdict

No severe finding confirmed → nothing to auto-fix. **JUDGMENT: APPROVED ✅** (INFO rows J-1..J-9 left to the user's choice at the design gate).

## INFO applied (user choice "corregir", 2026-12-07)

J-1 cite fixed in all three documents · J-2 new P-7 + FR-2 "off its round" scenario · J-3 test plan widened (budget) and owned by tasks · J-4 `tasks.md` written · J-5 NFR-1 and design § 6 · J-6 P-6 lists every e2e hit · J-7 design § 3 row 4 · J-8 new P-8 · J-9 design § 4 and Base commit. The APPROVED verdict above stands (no severe finding was fixed).
