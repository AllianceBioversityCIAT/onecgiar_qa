# Proposal — Complementary innovations as a readiness / use table

> **In one line:** on the review page, show the *Complementary innovations / enablers / solutions* field as a numbered two-column table (readiness level + evidence · use level + evidence) instead of one long text line per entry. Client only, this one field only.

## 1. Document Control

| Item | Value |
|---|---|
| Spec Path | `changes/complementary-innovations-layout` |
| Slug | `complementary-innovations-layout` — derived from free-text argument ("podemos ajustar la interfaz de la siguiente manera? … por ahora solo en esta vista … complementary innovations / enablers / solutions") |
| Type | Change |
| Deliverable | software |
| Approval Mode | gated |
| Author / Date | Santi Sánchez (product) · 2026-12-10 |
| Requirement source | Santi's request in session + target screenshot (no Jira ticket given) |
| Stack (detected) | Angular (`client/package.json`) → `angular-developer` · Tailwind CSS (`client/package.json`) → `tailwind-design-system` · NestJS (`server/package.json`) → `nestjs-feature`, `nestjs`, … (not touched by this change) |
| Depends on | none |
| Parallel-safe | yes — touches only the review field rendering in `client/` |
| Parent Spec | none |

## 2. Intent

Let an assessor read each complementary innovation of an Innovation Package at a glance: its readiness level and its use level side by side, each with the evidence link and the note on where the proof sits, so they can judge whether the levels match the evidence without parsing a wall of text.

## 3. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| P-1 | The field is a catalog `list` field with nested subfields: `current_readiness_level`, `current_use_level`, `readiness_level`, `readiness_evidences[]`, `use_level`, `use_evidences[]` (each evidence: `evidence_source`, `link`, `file_url`, `is_public_file`, `description`, 6 `*_related` flags). | `server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json` (key `ipsr_step_3.complementary_components`, label "Complementary innovations/ enablers/ solutions", `result_types: ["innovation_package"]`) |
| P-2 | Every list field is flattened to text: one line per entry, subfields joined with ` · `, nested evidences joined with `; `, labels humanized from the key ("Readiness evidences: Evidence source: … ; Link: …"). | `client/src/app/pages/workspace/review/review.mapper.ts:337-379` (`entryText`, `formatValue`) |
| P-3 | Evidences already drop the flags and rename `description` to "Where to find it"; a private file reads "(Private)". The output is still one text run. | `client/src/app/core/domain/evidence-entry.ts:1-40` (F-022) |
| P-4 | The field card draws that text in one grey box; links are made clickable, nothing else is structured. | `client/src/app/pages/workspace/review/review-field-card.html:54` |
| P-5 | The card frame around the value — title, state chip ("Not validated" / "Validated" / "Commented"), Approve / Add comment — already exists and is shared by all fields. | `review.mapper.ts:460-467`, `review-field-card.html:83` |
| P-6 | Level labels (e.g. "Semi-Controlled Testing", "Partners") come from the snapshot's `readiness_levels` / `use_levels` control lists. Whether the label carries the number, the name or both is | `UNVERIFIED — confirm at source before relying on it` (check result 10212 on qatest) |

**Effect:** with 3 entries × 2 evidence sides the value becomes several hundred characters of `·`/`;` text; the levels — the thing the assessor checks — are buried.

## 4. Proposed Outcome

Inside the existing field card (frame unchanged), the value for this field becomes:

- An **entry count chip** beside the title (`3 entries`) and a one-line subtitle.
- A **table**: `#` · `READINESS LEVEL & EVIDENCE` · `USE LEVEL & EVIDENCE`, one row per entry, numbered `01`, `02`, …
- Each side shows: **level badge** `6 / 9`, **level name**, a **9-dot meter**, then each evidence as **link** (opens in a new tab) + **copy** button, and the **"where to find it"** note under it.
- Phones: the two sides stack (readiness above use) inside each numbered row.
- Everything else on the card (state chip, Approve, Add comment, AI note, comments, "Now in Reporting") keeps working as today.

## 5. Scope

- Review page (`pages/workspace/review`), field `ipsr_step_3.complementary_components` only.
- A pure mapper function: field value + labels → entry view-model (levels, names, evidences).
- A small presentational component for the table, used by the field card when the field key matches.
- Copy-to-clipboard on each evidence link (with an accessible "Copied" announcement).
- Unit tests for the mapper (entries, empty sides, private file, missing labels → falls back to ids, as today).

## 6. Non-Goals

- Other list fields (science programs, partners, evidences of other steps) — "por ahora solo en esta vista". A generic renderer can come later if this one works.
- Any server, API, catalog or database change.
- The "before" / "Now in Reporting" diff text, export, AI preview and the comments drawer — they keep the flat text.
- Changing which fields are assessed, or the Approve / comment flow.

## 7. Affected Users, Systems, And Specs

| Who / what | Impact |
|---|---|
| Assessors, Lead, Admin acting as Assessor | Read the field as a table on Innovation Package results |
| `client/src/app/pages/workspace/review/review-field-card.*` | Branches to the new renderer for this key |
| `client/src/app/pages/workspace/review/review.mapper.ts` | `formatValue` stays (used by "quietly empty", AI, export); new mapper beside it |
| `docs/specs/assessment/step-1-assessment` | Field display requirement gains a delta (see § 9) |
| Server, Reporting, PRMS | None |

## 8. Visual Reference

- Source: screenshot supplied by Santi (target layout, result 10212 on qatest).
- Location: `docs/specs/changes/complementary-innovations-layout/mockup/target-layout.png`
- Notes: desktop only. Phone layout to be derived (stacked sides) and checked in `/akili-validate`. Colors and type from existing tokens (`--accent`, `--surface-5`, mono for the link).

## 9. Requirement Delta Preview

### ADDED Requirements

- The *Complementary innovations / enablers / solutions* field shows an entry count and a numbered table with a readiness side and a use side per entry.
- Each side shows the level as `n / 9`, the level name and a 9-step meter.
- Each evidence shows its link (new tab) with a copy button and its "where to find it" note; a private file keeps its "(Private)" mark.
- On narrow screens the two sides stack within each entry.

### MODIFIED Requirements

- Field value display (step-1 assessment): list values are flat text **except** this field, which uses the table.

### REMOVED Requirements

- none.

## 10. Approach Options

| Option | What | Effort | Risk |
|---|---|---|---|
| **A. Dedicated renderer for this key (client)** | Pure mapper + one presentational component; field card switches on `ipsr_step_3.complementary_components` | ~1 day | Low — isolated, flat text stays as fallback |
| B. Generic "paired list" renderer | Config-driven layout any list field can opt into | 3–4 days | Medium — touches every list field, more testing |
| C. Server shapes the entries | API sends a typed structure for this field | 2–3 days + back | Medium — needs a back-end change and a deploy for a display concern |

## 11. Recommended Approach

**Option A.** It matches the request ("solo en esta vista"), keeps every other field and every other consumer of `formatValue` untouched, and needs no back end. If the value does not have the expected shape (older snapshot, empty list), the card falls back to today's text, so nothing can go blank.

## 12. Risks, Dependencies, And Open Questions

| # | Item |
|---|---|
| OQ-1 | **Which level goes in the badge?** The catalog has two per side: `current_readiness_level` ("Current situation (now)") and `readiness_level` ("evidence-based"); same for use. The screenshot shows one. Proposed: the evidence-based one, with the "current" one as a small secondary line when it differs. → Santi to confirm. |
| OQ-2 | Readiness/use scales run **0–9** in IPSR. How is level 0 shown (`0 / 9`, empty meter)? |
| OQ-3 | Several evidences on one side: list them all (proposed) or only the first? |
| OQ-4 | Level name source (P-6): if the label is "Level 6 – Semi-controlled testing", the mapper must split number and name. Confirm on qatest before design. |
| R-1 | The AI note and "Now in Reporting" still quote the flat text — acceptable for this slice (non-goal). |
| R-2 | Clipboard API needs a secure context; qatest and prod are HTTPS, local `localhost` is fine. |
| R-3 | Accessibility: the meter must be decorative (`aria-hidden`) with the `n / 9` text read; table semantics must survive the phone stack. |

## 13. Success Criteria

- On result 10212 (qatest) the field reads as in the screenshot: 3 numbered rows, levels and evidence side by side.
- Approve and Add comment on that card work exactly as before.
- No other field's display changes (existing review specs stay green).
- Readable on a phone (sides stacked, no horizontal scroll); `npx ng build` green.

## 14. Next Step

```text
/akili-specify changes/complementary-innovations-layout
```
