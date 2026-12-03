# Judgment Day — design.md

| Field | Value |
|---|---|
| Target | `design.md` draft + `requirements.md` + `proposal.md` (2026-12-01) |
| Judges | 2 blind read-only judges (Sonnet; author Opus) |
| Round | 1 of 2 |
| Status | Waiting on Santi's decision before the round-one fix |

## Confirmed by both judges

| ID | Severity | Finding | Fix |
|---|---|---|---|
| JD-1 | severe | The loop guard also blocks the sign-out/expiry fallback: with storage blocked, or the key already `/login`, `reload('/login')` returns false and the user stays on the empty shell. FR-1/FR-2 are not met (DD-3 contradicts "always") | `AuthSession` uses a forced load that skips the guard (sign-out/expiry cannot loop: the next load starts anonymous); the guard stays only on the router handler |
| JD-2 | severe | P-4 is true only for `loadComponent`. `loadChildren` (`/sp`, `app.routes.ts:116-117`) loads during recognition (`_router-chunk.mjs:3219-3235`), before `checkGuards` (`:3922`), so a forced load could skip the unsaved-changes confirm | Narrow P-4, add a `loadChildren` row; the handler asks `UnsavedChanges.confirmLeave()` before a forced load (or skips `loadChildren` routes) |
| JD-3 | warning | Line citations drift: `signOut` `:272`, design branch `:273`, `clearLocal`/`navigateByUrl` `:286/:287`, timer `expire()` `:372`, login `loadComponent` `app.routes.ts:36`; proposal: interceptor `:53,:66`, `clearLocal` `:348-359` | Re-cite with `grep -n` |
| JD-4 | warning | P-7: the texts come from browsers, not node_modules; `ChunkLoadError` is webpack-only (dead with esbuild); Firefox's MIME wording may differ | Drop `ChunkLoadError`; also accept a `TypeError` raised while a route load is pending; raise Impact; settle with the DevTools block test |
| JD-5 | warning | Ledger is missing rows: `navigateByUrl` rejects by default (no `resolveNavigationPromiseOnError`), the deep link survives the full load (sessionStorage), bootstrap after the load lands on login; P-5 is env-dated, not commit-bound | Add the rows; mark P-5 env-dated |

## Suspect (one judge only — info)

| ID | Judge | Note |
|---|---|---|
| JD-6 | A | Offline: a forced load during a network outage shows the browser offline page; note it, `pendingLogout` stays set |
| JD-7 | A | Use the post-redirect URL if exposed (`e.url` is pre-redirect) |
| JD-8 | B | Initial navigation that fails permanently after a full load → blank app; document or out of scope |
| JD-9 | B | In-memory "reloading" flag stays stuck if `location.assign` is cancelled (beforeunload) |
| JD-10 | A | Proposal says root cause "confirmed" but also "not reproduced end to end" → word it "derived" |
| JD-11 | A, B | Bounded extra reload when the key is cleared by a NavigationEnd of another URL — document |

Confirmed correct by both: the handler receives the raw import `TypeError`, runs before `navigateByUrl` rejects; FR-2 deep link survives; pending-logout interplay is safe; SSR needs the platform check inside handler and service.

## Round 1 fix (Santi chose "Fix and Re-judge", 2026-12-01)
Delta: `design.md` rewritten (forced vs guarded load, handler confirm, `release()`, P-8..P-12, citations at `2caabc0`), `requirements.md` FR-3 "Unsaved work", `proposal.md` citations and wording.

## Scoped re-judgment (round 2, both judges)
| ID | Result |
|---|---|
| JD-1..JD-5 | **Resolved** — both judges; every cited line re-read at `2caabc0` reproduces |

New, non-severe (info — not auto-fixed):
| ID | Severity | Judges | Note |
|---|---|---|---|
| N-1 | warning | A, B | `TypeError` fallback on `import`/`module` substrings can catch guard bugs ("important", "modules") → restrict to `dynamically imported` / `module script` |
| N-2 | suggestion | A, B | Loop-guard reset wording: any `NavigationEnd` clears the key; safer to clear only when the ended URL equals the key |
| N-3 | suggestion | A, B | `release()` / "load under way" stay set if the load is aborted; a confirm can precede a refused `reload()` — document |
| N-4 | suggestion | A, B | `proposal.md` still says the guard runs before the load and "returns false or throws" — align with design § 8 |
| N-5 | suggestion | A, B | ES-module import cycle `auth-session` → `page-load-recovery` → `unsaved-changes` → `auth-session`: keep all uses lazy (`inject` at call time) |
| N-6 | suggestion | B | P-4 range ends at `:3974`, not `:3973` |

JUDGMENT: APPROVED ✅ (0 severe open; N-1..N-6 info)
