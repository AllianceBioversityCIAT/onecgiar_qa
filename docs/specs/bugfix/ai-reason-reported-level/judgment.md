# Judgment Day — design.md (bugfix/ai-reason-reported-level)

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md` at HEAD `9459374` |
| Mode | judgment_day · round 1 · two blind read-only judges (Sonnet, author was Opus) |
| Skills passed | `angular-developer` context (client/CLAUDE.md) |

## Counts

| Confirmed severe (both judges) | Suspect severe (one judge severe, other warning) | Corroborated warnings | Single-judge info |
|---|---|---|---|
| 0 | 2 | 4 | 4 |

## Frozen ledger

| ID | Judges | Severity | Finding | Status |
|---|---|---|---|---|
| J-1 | B-1 severe · A-1 warning | suspect severe | P-1 has no hard gate. No IRL/IUL label text (or proof that the field carries labels and an id value) exists in the repo. Test fixtures must copy the real captured text. | open |
| J-2 | B-2 severe · A-5 warning | suspect severe | P-2 (label level == worker `reportedValue`) has no rule for when it turns out false. If false, DD-3 silently drops every reason. Needs a "stop and reopen the approach" rule. | open |
| J-3 | A-2 · B-3 · A-7 | warning | DD-1 does not specify: scan all lists, treat a `null`/empty label as unreadable, treat conflicting levels across lists as unreadable, treat a null/undefined/non-scalar value as unreadable. | open |
| J-4 | A-3 · B-5 | warning | The P-8 consumer grep missed `reportedLevel` and `*.html`: `ai-reason-dialog.ts:89,103`, `review-view.html:140,265`. | open |
| J-5 | A-6 · B-9 | warning | DD-2 vs the Directory table contradict each other on where the 0–9 bound lives. It should live only in `reportedLevelOf`; `levelOf` and its tests stay as they are. | open |
| J-6 | B-4 | warning | The residual case (no labels plus an old id ≤ 9) is not stated as accepted. | info |
| J-7 | B-6 | suggestion | P-6 / DD-3 cite `ai-reason.ts:19`; the null guard is at `:18` (verified by the parent). | info |
| J-8 | A-4 | warning | P-7 schema path lacks `schema/`: `server/src/ai-suggestions/contract/schema/ai-suggestion-view.schema.json`. | info |
| J-9 | B-7 | warning | No row for round 2: `reasonAsk` reads the same `fields()` map (`review-ai-hook.ts:59,127`), so the value and labels are the current ones. | info |
| J-10 | B-8 | suggestion | DD-3: a future label wording change would silently turn off reason collection; leave a note. | info |

## Contradictions

None. Both judges found the same P-1/P-2 gap and differed only on severity.

## Correction (round 1)

Santi chose **Fix and Re-judge**. Every J-1…J-10 was fixed in `design.md`: Gates G-1/G-2, DD-1…DD-4 rewritten, accepted residual risks, Premise Ledger P-1…P-10, budget ~80 LOC.

## Scoped re-judgment (round 1)

| Judge | J-1…J-10 | New findings | Verdict |
|---|---|---|---|
| A | all resolved; changed citations reproduce | RA-1 suggestion (P-1 note named a judge) → fixed | clean |
| B | all resolved; P-8 grep reproduces exactly | none | clean |

Open by design (not defects): P-1 and P-2 stay `UNVERIFIED` and are owned by G-1 (T-1 step 1) and G-2 (HITL after T-2).

JUDGMENT: APPROVED ✅
