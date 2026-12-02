# Sign-out leaves an empty shell — Requirements

## 1. Document Control
| Spec path | Type | Deliverable | Depth | Mode | Approval Mode | Status | Last updated |
|---|---|---|---|---|---|---|---|
| docs/specs/bugfix/sign-out-stuck-shell | Bug | software | Lite | Bug Mode | gated | Approved | 2026-12-01 |

Source: `proposal.md` (approved by Santi, 2026-12-01, Approach B + A). Angular router `22.2.1` (`client/node_modules/@angular/router/package.json`).

## 2. Executive Summary
Sign-out clears the session, then navigates to `/login`. In a tab opened before a deploy, the login page code no longer exists on the server, the navigation fails silently, and the user stays on an empty shell. This spec makes every failed page-code load fall back to a full page load (once), and makes sign-out and session expiry always reach `/login`.

## 3. Glossary
| Term | Meaning |
|---|---|
| Page code (chunk) | The JS file of a lazy page (`loadComponent`), with a hash that changes on every build |
| Old tab | A tab whose app was loaded before the current deploy |
| Full page load | The browser loads the URL from the server (`location.assign`), getting the current build |
| Empty shell | The workspace frame shown with no signed-in user (blank avatar, empty menu header) |

## 4. System Context & Scope
- **In scope:** navigation failures caused by page code that cannot be loaded; the end of `signOut()` and `expire()`.
- **Out of scope:** server logout / refresh cookie / Cognito; a "new version available" banner; how deploys keep old chunks; errors thrown by guards or resolvers (not page-code loads).
- **Current behavior:**
  - `signOut()` and `expire()` clear the local session and then call `navigateByUrl('/login')`, with no handling if it fails (`client/src/app/core/auth/auth-session.ts:265-289`).
  - All pages except the shell routes' guards are lazy (`loadComponent`) (`client/src/app/app.routes.ts:36-120`).
  - No navigation error handler is registered (`client/src/app/app.config.ts:25`, `provideRouter(routes)` only).
  - qatest answers a missing chunk with `302 → /` (`curl -sD - https://qatest.ciat.cgiar.org/chunk-DOESNOTEXIST.js`, run 2026-12-01).

## 5. Stakeholders / Personas
| Role | What they need |
|---|---|
| Any signed-in user (Admin, assessor…) | Sign-out and expiry always end on the login screen |
| Anyone with an old tab after a deploy | Menu links open the page instead of doing nothing |
| Santi (QA product) | Reported the bug, validates on qatest |

## 6. Functional Requirements

### FR-1: Sign-out always ends on the login screen
After **Sign out**, the app SHALL show `/login`, even when the login page code cannot be loaded in the running app.

#### Scenario: Old tab signs out after a deploy (the reproduction)
- GIVEN a signed-in tab that never loaded the login page
- AND the login page code can no longer be loaded
- WHEN the user clicks **Sign out**
- THEN the browser does a full page load of `/login`
- AND the login screen is shown
- BUT it must NOT stay on a workspace URL with an empty user
- AND IT MUST still call the server logout before leaving (unchanged)

#### Scenario: Normal sign-out
- GIVEN the login page code loads fine
- WHEN the user clicks **Sign out**
- THEN the app goes to `/login` in-app, with no full page load

### FR-2: Session expiry always ends on the login screen
When the session ends (refresh refused, token rejected), the app SHALL show `/login` with the same fallback as FR-1, keeping the deep link already saved.

#### Scenario: Session expires in an old tab
- GIVEN a signed-in old tab whose login page code cannot be loaded
- WHEN the session is expired by the server
- THEN the browser does a full page load of `/login`
- AND the deep link to the page the user was on is kept (opened after sign-in)

### FR-3: A page that cannot be loaded is opened with a full page load, once
When an in-app navigation fails because the page code cannot be loaded, the app SHALL do a full page load of the target URL — at most once per URL in a row.

#### Scenario: Old tab opens another page after a deploy
- GIVEN a signed-in old tab
- WHEN the user clicks a menu link (e.g. **Results**) whose page code cannot be loaded
- THEN the browser does a full page load of that URL
- AND the page opens with the current build

#### Scenario: Page code still missing after the full load
- GIVEN a full page load for URL X was just done because of a load failure
- WHEN the navigation to X fails again for the same reason
- THEN the app does NOT reload again (no loop)
- AND the user stays on a usable screen

#### Scenario: Other navigation errors
- GIVEN a navigation fails for a reason other than loading page code (a guard or resolver error)
- THEN the app behaves as today
- BUT it must NOT trigger a full page load

#### Scenario: Unsaved work
- GIVEN a form with unsaved changes on a workspace page
- WHEN the user navigates away while signed in
- THEN the "unsaved changes" confirmation runs before any full page load
- AND it also runs when the page fails before its guards (e.g. `/sp`, loaded with `loadChildren`)
- BUT it must NOT discard work without a confirmation (a second confirm in a rare case is acceptable)

## 7. Non-Functional Requirements
| ID | Attribute | Requirement |
|---|---|---|
| NFR-1 | Reliability | No reload loop: at most one forced full load per target URL in a row |
| NFR-2 | SSR safety | Nothing runs `location` on the server render |
| NFR-3 | Footprint | No new library, no server change |

### Defect classes → gate
| Defect class | Gate |
|---|---|
| Logic: fallback not triggered / triggered on wrong errors | Unit tests (`npx ng test`) with a page loader that fails |
| Reload loop | Unit test: two failures for the same URL → one full load |
| Compile / typing | `npx ng build` |
| Real deploy behavior (hashed chunk gone, server 302) | **No automated check.** Substitute: human check at the HITL pause — DevTools → Network → block the login chunk → Sign out lands on `/login`; then on qatest after a deploy with an old tab |

## 8. Requirement ID Index
| ID | Title | Tasks |
|---|---|---|
| FR-1 | Sign-out always ends on login | T-2 |
| FR-2 | Expiry always ends on login | T-2 |
| FR-3 | Failed page load → one full load | T-1 |
| NFR-1..3 | Reliability, SSR, footprint | T-1, T-2 |
