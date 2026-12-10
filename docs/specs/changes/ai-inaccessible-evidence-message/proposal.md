# Proposal — Clear message when the AI cannot open the evidence

> **In one line:** when the AI gives no suggestion because the evidence document cannot be opened (private link, login needed), the AI card on the review page says **"No accessible document to be validated with AI"** instead of the generic "Suggestion not available". Client copy only. No server or worker change.

## 1. Document Control

| Item | Value |
|---|---|
| Spec Path | `changes/ai-inaccessible-evidence-message` |
| Slug | `ai-inaccessible-evidence-message` — derived from free-text argument ("evidencias que no puede leer la IA por temas de acceso … No Accessible Document to be validated with AI") |
| Type | Change (copy only; see § 10 for the route to `/akili-quick`) |
| Deliverable | software |
| Approval Mode | gated |
| Author / Date | Santi Sánchez (product) · 2026-12-10 |
| Requirement source | Santi's request in session (no Jira ticket). Wording proposed by Santi: "No Accessible Document to be validated with AI" |
| Stack (detected) | Angular (`client/package.json`) → `angular-developer` · Tailwind CSS (`client/package.json`) → `tailwind-design-system` · NestJS (`server/package.json`) → `nestjs-feature`, `nestjs`, … (not touched) |
| Depends on | none |
| Parallel-safe | **no, not tonight.** `client/src/app/pages/workspace/review/**` is on Yeck's "do not touch" list for 2026-12-10. Build it after his review branches land, or let Yeck build it |
| Owner to build | Yeck (front) |

## 2. Intent

An assessor who sees no AI suggestion should know at a glance **why**: here, the document is not reachable by the AI, so they must open it and judge it themselves. Today the headline is the same for every failure.

## 3. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| P-1 | Every unavailable suggestion shows the same headline, **"Suggestion not available"**, with a smaller reason line under it | `client/src/app/pages/workspace/review/ai/ai-chip.vm.ts:112,133-139`; reason drawn at `ai-chip.ts:237-238` |
| P-2 | The worker sends one of 8 reason codes. Two are about the document: `private_link` → "The evidence links are private or need a login." and `no_readable_evidence` → "None of the evidence links could be read." | `ai-chip.vm.ts:117-126`; codes `server/src/assessment/ai-suggestions-rules.ts:64-73` |
| P-3 | The server only passes the code through. The labels live in the client | `server/src/assessment/ai-suggestions-rules.ts:294`; `client/src/app/core/api/ai-suggestions.models.ts:41-49` |
| P-4 | Which code the worker returns for a private SharePoint link (`private_link` or `no_readable_evidence`) is | `UNVERIFIED — confirm at source before relying on it` (Cris / Hector, AI worker) |
| P-5 | `no_readable_evidence` is also returned when a result has **no evidence at all** (empty `evidence.items`), not only an unreachable one | Memory note from the 2026-12-10 qatest walk (load 48), `UNVERIFIED — confirm at source before relying on it` |

## 4. Proposed Outcome

On the AI card of a field:

| Reason code | Headline (new) | Reason line (new) |
|---|---|---|
| `private_link` | **No accessible document to be validated with AI** | "The evidence is private or needs a login. Open it and assess the field yourself." |
| `no_readable_evidence` | see OQ-1 | see OQ-1 |
| every other code | "Suggestion not available" (unchanged) | unchanged |

The field stays fully assessable, as today.

## 5. Scope

- `ai-chip.vm.ts`: a headline per reason code (today one constant `AI_NOT_AVAILABLE`), plus the new texts.
- Unit tests for the mapping (`ai-chip.vm` spec, and the `ai-suggestions-store` spec if it asserts the label).
- The AI suggestions spec (`docs/specs/assessment/ai-suggestions/requirements.md` FR-6 / AC8) gains the new headline.

## 6. Non-Goals

- Making the AI read private documents (needs access rights; out of QA's hands).
- New reason codes from the worker, or any server change.
- Any change to the "Suggestion in progress" or failed-request states.
- Flagging private links elsewhere (results list, export).

## 7. Affected Users, Systems, And Specs

| Who / what | Impact |
|---|---|
| Assessors, Lead assessors (full AI view); TPB, Admin (read-only AI view) | New headline on affected fields |
| `client/src/app/pages/workspace/review/ai/ai-chip.vm.ts`, `ai-suggestions-store.ts` | Copy and mapping |
| `docs/specs/assessment/ai-suggestions` | FR-6 / AC8 wording |
| Server, AI worker, Reporting | None |

## 8. Visual Reference

- Source: None. Same AI card, new text. No layout change.
- Notes: the headline is longer than today (24 → 46 characters). It must wrap cleanly at phone width (360 px).

## 9. Requirement Delta Preview

### ADDED Requirements

- An unavailable suggestion whose reason is about access to the document shows the headline "No accessible document to be validated with AI".

### MODIFIED Requirements

- FR-6 / AC8 (AI suggestions): "Suggestion not available" stays the headline for every **other** reason code.
- The `private_link` reason line becomes action-oriented ("Open it and assess the field yourself").

### REMOVED Requirements

- none.

## 10. Approach Options

| Option | What | Effort | Risk |
|---|---|---|---|
| **A. `private_link` only** | New headline only for the code that means "private or login" | ~1 h | Low. But if the worker sends `no_readable_evidence` for private SharePoint links (P-4), assessors won't see the new text |
| **B. `private_link` + `no_readable_evidence`** | Same headline for both | ~1 h | Medium. A result with **no** evidence (P-5) would also read "No accessible document", which is technically true but less precise |
| C. New worker code | The worker separates "private" from "empty" from "broken link" | Days, worker team | Depends on Hector / Cris |

## 11. Recommended Approach

**Confirm P-4 first (one question to Cris), then:**
- if private links come as `private_link` → **Option A**;
- if they come as `no_readable_evidence` → **Option B**, with the reason line still telling the two cases apart where the code allows it.

Either way it is a copy-only change of about an hour. Once OQ-1 is settled, it fits `/akili-quick` better than a full spec (see § 14).

## 12. Risks, Dependencies, And Open Questions

| # | Item |
|---|---|
| OQ-1 | **Does `no_readable_evidence` also get the new headline?** Depends on P-4 and P-5. → Santi, after asking Cris |
| OQ-2 | Final wording. Proposed: "No accessible document to be validated with AI" (sentence case, like the other app labels). OK? → Santi |
| R-1 | Tonight's file split: the review front belongs to Yeck until his branches merge. Hand it to him, or build it after |
| R-2 | 2026-12-10 note: many qatest `no_readable_evidence` rows were test results with empty evidence. Validation must use a real private link (e.g. a private SharePoint file), not those |

## 13. Success Criteria

- A field whose evidence is a private link shows "No accessible document to be validated with AI" on its AI card.
- Every other unavailable reason still shows "Suggestion not available".
- The headline wraps cleanly at 360 px; existing AI specs stay green; `npx ng build` green.

## 14. Next Step

After OQ-1 and OQ-2 are answered, this is copy only, so the lighter route fits:

```text
/akili-quick ai-inaccessible-evidence-message
```

If the answer to OQ-1 needs a new worker code (Option C): `/akili-specify changes/ai-inaccessible-evidence-message`.
