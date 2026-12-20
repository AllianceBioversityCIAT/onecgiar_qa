# Judgment Day — design of `changes/round-two-bring-in-choices`

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md` at `2845acac` |
| Judges | A and B, blind, read-only (`akili-reviewer`, sonnet; author opus) |
| Round | 1 — findings merged; correction pending Santi's OK |
| Status | open |

## Frozen ledger (round 1)

| ID | Sev | Source | Finding | Settled |
|---|---|---|---|---|
| J-1 | severe | A-2 + B-5 | Hand-off choice → target drawer: "focus returns to the strip button as today" has no row; the opener of the target becomes a card button being destroyed → focus may fall to `<body>` (RBC-N-2) | both judges |
| J-2 | severe | A (P-8) + B (P-8) | P-8 grep does not reproduce: case-sensitive hits are `:220, 235, 250, 271, 350, 358, 364, 369, 402`; `:227-236` is a title match | both judges |
| J-3 | severe | A-1 | Card style citations wrong: tinted hero is `load-drawer.ts:105` (branch `:103`), neutral card `:130`, not `:96` / `:126` | architect re-run confirms |
| J-4 | severe | B-1 | `cycle-view.spec.ts:98-99, 252-253, 404-405, 462-463` override `CycleView` providers with `set` → a new view-provided `RoundTwoChoice` is missing → NullInjector; not in § 8 nor RBC-R-8's allowlist | architect re-run confirms |
| J-5 | warning | A-4 + B-8 | Card A has no "nothing left" state (all moved); the none-ready text would be false there | both |
| J-6 | warning | A-5 + B-6 | No precedence among disabled reasons; no reason text for "cycle not writable" | both |
| J-7 | warning | A-6 + B-9 | Card A fresh read: stale count with enabled button until the read lands; extra read on hand-off | both |
| J-8 | warning | A-3 + B-7 | Strip pin list incomplete (`:250, 358-359, 364, 369`); `:236, :351` stay green only via the fallback | both |
| J-9 | warning | A-12 + B-2 | Card B hand-off needs the view `t.id`, not `apiId`; output wiring unspecified | both |
| J-10 | info | A-P3 + B-P3, A-P2 + B-P2, B-10, B-12, A-P5 | Citation drift (strip `read` `:203`; `kind` `:150`; helper `movableKeys` `early-groups.ts:94-97` + `cellBack` `:22`; `cycle-loads.ts:167-182`; header SHA) | both / one |
| J-11 | suspect | B-3 | Card B not gated on `loadTargets` → load drawer falls back to another timeline | one judge |
| J-12 | suspect | B-4 | Preview `rxResource` params must be gated on `open()` (re-read per open) | one judge |
| J-13 | suspect | A-7 | Strip template: button reused in three sub-branches needs a shared template | one judge |
| J-14 | suspect | A-9 | Card B shows `new − carried`, load drawer shows raw `new` → visible mismatch | one judge |
| J-15 | suspect | A-10 | Budget ~650 LOC likely low (900+) | one judge |
| J-16 | suspect | A-11 | No spec planned for `way` on resume / poll paths | one judge |
| J-17 | suspect | B-11 | No singular for card B total 1 | one judge |
| J-18 | info | A-8 | `isEarlyLoad(detail)` holds (`LoadDetail extends LoadItem`, `loads.models.ts:127`) — add a row | one judge, confirmed by B |

Counts: 4 severe confirmed (J-1..J-4), 5 warning confirmed, 7 suspect, 2 info.
