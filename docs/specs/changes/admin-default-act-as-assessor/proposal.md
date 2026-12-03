# Proposal — Admin opens results acting as Assessor by default

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/admin-default-act-as-assessor` |
| Slug | `admin-default-act-as-assessor` — derived from free-text argument |
| Type | Change (UAT row marked "Improvement"; QA answered "Not a bug") |
| Deliverable | software |
| Stack (detected) | Angular (`client/package.json`) → angular-developer, tailwind-design-system · NestJS (`server/package.json`) → nestjs (not touched) |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-03 — Option A (all QA Admins; R1 accepted; R2 round 2 → Lead Assessor as proposed) |
| Requirement source | UAT spreadsheet row (screenshot shared by Santi, 2026-12-03): *"in my case, per default, I see 'Read only' mode … It should be 'assessor'. It should be selected by default, I dont want to change this for every result."* — Mariagiulia (QA Admin) |
| Visual source | None — no UI change; the existing "Act as" picker is reused |
| Related spec | `docs/specs/admin/acts-as-reviewer/` · F-035 (commit `0f9ab0a`, Yeck, 2026-12-02) |
| Depends on | none · Parallel-safe: yes |

## 1. Intent

A QA Admin should land on a result already acting as the reviewer role of the round (Assessor in round 1), instead of "Read only", so they do not pick "Act as" on every result.

## 2. Problem / Current Behavior

- With no pick, the Admin reads only; the picker shows "Read only" first (`client/src/app/pages/workspace/review/admin-role-picker.ts:52-55`).
- F-035 already auto-picks a role on open, **but only if the Admin also holds that role by grant** for the result type (`client/src/app/pages/workspace/review/review-store.ts:1036-1049`, `ownActingRole`, `holds(role)`). It is in `origin/main` (`git merge-base --is-ancestor 0f9ab0a origin/main` → yes).
- Mariagiulia still sees "Read only", so she most likely has **no** Assessor grant (pure Admin). `UNVERIFIED — confirm at source before relying on it` (Santi: check her assignments in Users).
- A pick never travels to the next result (`acting-role.ts:48-52`, `keepOnly`), so a pure Admin re-picks every time.

## 3. Proposed Outcome

On open, a QA Admin who the server reads as `admin_read_only` gets the round's reviewer role picked automatically when the server offers it: round 1 → Assessor, round 2 → Lead Assessor. "Read only" stays one click away and keeps working for that result.

## 4. Scope

- Front only: relax `ownActingRole` so the grant check (`holds`) is no longer required — any offered role in round order.
- Update the unit tests in `review-store.acting.spec.ts` (pure Admin now opens as Assessor / Lead Assessor).

## 5. Non-Goals

- Remembering the Admin's last pick across results or sessions.
- Changing which roles the server offers (`actingRoles`) or any backend rule.
- TPB / PPU as defaults (they keep being manual picks).

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| QA Admins (Mariagiulia and any Admin) | Open as Assessor/Lead Assessor instead of Read only |
| `admin/acts-as-reviewer` FR (Admin reads by default) | Default flips: Admin **acts** by default, reads on request |
| Server | No change — it already accepts `X-Acting-Role` |

## 7. Visual Reference

- Source: None. Location: n/a. Notes: same "Act as" segmented control; only the preselected option changes.

## 8. Requirement Delta Preview

### MODIFIED Requirements

- `admin/acts-as-reviewer`: "Admin reads by default and writes as a chosen role" → "Admin opens a result acting as the round's reviewer role (R1 Assessor, R2 Lead Assessor) when offered; Read only is a choice".
- F-035: the grant condition is dropped; it applies to every Admin.

## 9. Approach Options

| Option | What | Trade-off |
|---|---|---|
| **A. Drop the grant check (recommended)** | `ownActingRole` picks the first offered role in round order | ~5 lines + tests; same mechanism already in production |
| B. Remember the last pick per Admin | Store the pick (localStorage) and reapply | Honors "Read only" choices, but more state and a pick can land on a result where it is not offered |
| C. Per-user setting "Default Act as" | New preference in Users / backend | Most flexible; needs Juanda + DB — too big for a UAT ask |

## 10. Recommended Approach

**Option A.** Smallest safe change, reuses the F-035 path (pick → re-read view before showing it, so no "Read only" flash).

## 11. Risks, Dependencies, And Open Questions

| # | Risk / question | Owner |
|---|---|---|
| R1 | **Accidental writes**: acting as a role, the Admin's edits are real reviewer actions and **step dates do not stop them** (`admin-role-picker.ts:38`). Today Read only protects against that by default. | Santi / Mariagiulia — confirm they accept it |
| R2 | Round 2: is Lead Assessor the right default, or Assessor too? (the UAT row only says "assessor") | Santi |
| R3 | Do all QA Admins want this, or only Mariagiulia? (if only her, giving her an Assessor grant already works today via F-035, with zero code) | Santi |
| R4 | One extra view read per open for every Admin (already the case under F-035) | — |

## 12. Success Criteria

- A pure Admin opening a round-1 result sees "Act as: Assessor" selected and editable controls, no "Read only" flash.
- Round 2 → Lead Assessor selected.
- Choosing "Read only" switches to read-only for that result.
- Non-Admins unchanged; existing acting tests stay green.

## 13. Next Step

```text
/akili-specify changes/admin-default-act-as-assessor
```

(Lite depth. Not `/akili-quick`: it changes behavior/logic, not copy or style.) Alternative with zero code: give Mariagiulia an Assessor grant (R3).
