# Proposal — AI reason dialog reads the Reporting option id as the reported level

> **Answer first:** the Review page takes the raw Reporting value of IRL / IUL (an option id such as `13`) as the level. The API only accepts levels 0–9, so the reason POST always fails, and the field cannot be validated. Fix: compare and send the level the AI item already stores (`reportedValue`), which is what the server checks against.

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-reported-level` — argument was the bare slug `ai-reason-reported-level`; `bugfix/` used per the Bug-track taxonomy |
| Type | Bug |
| Deliverable | software |
| Approval Mode | gated |
| Stack (detected) | not evaluated — `stack-detection.md` not read; known stacks: Angular (`client/package.json`), NestJS (`server/package.json`) |
| Requirement source | Screenshot from Santi (2026-12-04), Review page, IRL field; no Jira ticket given |
| Origin feature | P2-3918 T-10 (`2be6d03`, `0c6a741`); live on `origin/main`, `origin/staging`, `origin/dev` |
| Author / date | Claude for Santi Sánchez, 2026-12-04 |
| Depends on | none |
| Parallel-safe | yes |

## 2. Intent

Let a reviewer validate IRL / IUL when an AI suggestion is available, and ask for the one-line reason only when the reported **level** is truly 2 or more above the AI level.

## 3. Problem / Current Behavior

- Validating IRL opens "Why does the reported level hold?" with "The reported level **13** is 2 or more above the level the AI found in the evidence (2)", while the same AI card says **Looks consistent** (screenshot, 2026-12-04).
- "Save and validate" fails with "The reason could not be saved, so nothing was validated. Try again." Retrying cannot succeed. Cited: `client/src/app/pages/workspace/review/review-view.ts:383-388`.
- The reported level comes from `levelOf(field.value)`: the raw Reporting value, parsed as an integer. Cited: `client/src/app/pages/workspace/review/ai/review-ai-hook.ts:128`, `client/src/app/pages/workspace/review/ai/ai-reason.ts:33-37`.
- The API rejects any `validatedLevel` outside 0–9 at the DTO (`@Max(9)`). Cited: `server/src/assessment/dto/ai-suggestion-event.body.ts:92-96`.
- Behind the DTO, the service requires `validatedLevel === item.reportedValue` (the level the AI worker stored). Cited: `server/src/assessment/ai-suggestions-rules.ts:331`.
- For list fields the view returns Reporting's ids, with labels when Reporting sent them. Cited: `server/src/assessment/assessment-view.ts:92, 109-126`.
- `13` is Reporting's option id for IRL level 2 — `UNVERIFIED — confirm at source before relying on it` (Santi, against the result's labels on TEST or in Reporting's IRL catalog).

## 4. Proposed Outcome

- The reason dialog opens only when the **reported level** (0–9) is 2+ above the AI level, and it shows that level.
- When it opens, "Save and validate" stores the reason and validates the field.
- When the levels are within 1 (as in the screenshot), the field validates directly with no dialog.

## 5. Scope

- Client: the reported level used by `reasonAsk` and sent as `validatedLevel` (IRL and IUL).
- Server: expose the stored level on the available suggestion view (read-only, additive), if Option A is approved.
- Regression tests, client and server.

## 6. Non-Goals

- No change to the 2-level threshold, the reason rules (1–200 chars, one line), or the FR-11 counts.
- No change to the AI worker or to how it fills `reportedValue`.
- No change to how the field value or its label is shown on the card.
- No backfill of reasons that failed in the past (none were stored).

## 7. Affected Users, Systems, And Specs

| Who / what | Impact today |
|---|---|
| Assessors and Lead Assessors (round 1 and 2) | Cannot validate IRL / IUL when an AI suggestion is available and the id is 2+ above the AI level. "Check all" also stops at this dialog (`review-view.ts:361-364`). |
| FR-11 "missing reasons" (Admin) | Counts every such validation as without a reason, because none could be stored. |
| Specs | P2-3918 AI suggestions (`assessment/ai-suggestions`), FR-8 / FR-10 / FR-11 |

## 8. Visual Reference

- Source: None (screenshot of the bug only).
- Notes: no UI change. The dialog keeps its design; only the number it shows is corrected.

## 9. Bug Diagnosis

### Observed Symptom

The reason dialog asks for a reason the AI itself does not call for ("Looks consistent"), shows level 13, and every save fails, so IRL cannot be validated.

### Reproduction Steps

1. Use any environment (`main`, `staging` or `dev`) as an Assessor on a result whose IRL has an available AI suggestion.
2. On the Review page, click **Approve** on IRL (or **Check all**).
3. Expected: the field validates, or the dialog shows a 0–9 level and saves.
4. Actual: the dialog shows "reported level 13", and "Save and validate" returns the failure line. The POST `/…/ai-suggestions/:id/events` gets a 400 from the DTO range check (`UNVERIFIED — confirm the 400 in the Network tab`).

### Root Cause (confirmed)

The client treats the Reporting value of a list field (an option id) as the level number:
`review-ai-hook.ts:128` → `levelOf(field.value)` = `13` → `needsReason(…, 13, ai=2)` = true → the dialog opens → `recordReason` → `AiSuggestionsStore.validatedAbove` sends `validatedLevel: 13` (`ai-suggestions-store.ts:172-185`) → the DTO `@Max(9)` rejects it → `catch` → `false` → the failure line.

Even an id ≤ 9 would fail at `checkAboveAi` (`reported_level_mismatch`), because the server compares with the stored level, not with the id.

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all --oneline -- client/src/app/pages/workspace/review/ai/ai-reason.ts client/src/app/pages/workspace/review/ai/review-ai-hook.ts server/src/assessment/ai-suggestions-rules.ts` and `git log --all -i --grep="reason\|validated_above\|reported level"` | Not fixed. `9117ffe` / `f1bd329` only changed the failure copy; `0c6a741` only changed the green check. |
| **Live path?** | `review-view.ts:356` (approve) / `:363` (check all) → `setGreen` `:366` → `ReviewAiHook.reasonAsk` `review-ai-hook.ts:128` → dialog → `saveReason` `review-view.ts:378` → `recordReason` `review-ai-hook.ts:137` → `validatedAbove` `ai-suggestions-store.ts:172` → DTO `ai-suggestion-event.body.ts:92-96` | On path. The screenshot shows the value `13` that this chain produces. |
| **Siblings on the same state** | IUL (`innovation_use.use_level.innovation_use_level`) uses the same `reasonAsk` code (`ai-config.ts:10-13`); the server `shown` event already uses the stored level (`ai-suggestions.service.ts:172-173`) | IUL: same bug if its value is also an id (`UNVERIFIED — confirm at source`). `shown`: not affected. |
| **Downstream consumers** | `levelOf` is used only in `review-ai-hook.ts:128`; tests `ai-reason.spec.ts`, `review-view.spec.ts:940`, `server/test/ai-suggestions.e2e-spec.ts` use plain numeric levels | Tests pass today because their fixtures use levels, not ids. That is why the bug was missed. |

- Data integrity: no wrong data is written. Validations are blocked, and FR-11 over-counts missing reasons. No security impact.

### Fix Strategy

Smallest safe correction: the client takes the reported level from the AI suggestion (the stored `reportedValue`, the value the server checks), not from `field.value`. Route: `/akili-specify` (Lite) in **Bug Mode**, with a regression test that uses an id-shaped value (red before the fix, green after).

## 10. Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Server exposes `reportedLevel` on the available view; client uses it** | Add `reportedLevel: levelOrNull(item.reportedValue)` to the AI view model; `reasonAsk` and `validatedAbove` use it | Matches the server check by construction; one source of truth; additive API field | Touches server + client (small) |
| B. Client parses the level from the field's label ("Level 2 …") | Read `labels` in the client | Client only | Depends on label wording; breaks if Reporting changes text; still can disagree with the stored level |
| C. Server maps option id → level from a catalog | New catalog lookup | Values stay "pure" | Needs Reporting's catalog; more code; still a second source of truth |

## 11. Recommended Approach

> **Superseded at specify (Santi, 2026-12-04):** the AI view is the AI worker's vendored contract (`server/src/ai-suggestions/contract/manifest.json`, hash-checked by `ai-contract.spec.ts:37-43`), so Option A needs a change in another repository. Chosen instead: client only. Read the level from the option label (Option B), and when no 0–9 level can be read, do not ask for a reason (hotfix). See `requirements.md`.

~~**Option A.**~~ (original text kept for history) The server already keeps and checks the level the AI compared against. Exposing it (read-only) and using it on the client removes the mismatch at its root. If the item has no level (`null`), no dialog is shown, as today for a field without a level.

## 12. Risks, Dependencies, And Open Questions

- **Open:** confirm in the Network tab that the POST returns 400 with a `validatedLevel` error (expected by code).
- **Open:** confirm IUL also carries an option id (same fix covers it either way).
- **Open:** is `reportedValue` always the 0–9 level for IRL/IUL? It is written by the external AI worker (contract `ai-suggestion-item.schema.json` allows integer or string). If it can be a string, `levelOrNull` must parse it. Owner: Santi (back end).
- Risk: low. The change is additive on the API and narrows when the dialog appears.
- Production impact today: reviewers are blocked on IRL/IUL validation with AI. Consider a hotfix path to `main` once Yeck approves.

## 13. Success Criteria

- With reported id `13` (level 2) and AI level 2: Approve validates IRL with no dialog.
- With reported level 5 and AI level 2: the dialog shows "reported level 5"; Save stores the reason (201/204) and validates.
- "Check all" no longer stops on a false dialog.
- Regression tests with id-shaped field values pass on client and server.

## 14. Next Step

```text
/akili-specify bugfix/ai-reason-reported-level   (Bug Mode, Lite)
```
