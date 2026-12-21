# OneCGIAR QA — Technical Requirements Document

| | |
|---|---|
| Status | Draft v0.1 |
| Last updated | 2026-10-15 |
| Inputs | `docs/prd.md` (business drivers), `docs/ux-ui/design.md`, current repo (`client/`, `server/`) |
| Tier | **LITE** — modular monolith ([ADR-001](#adr-001--modular-monolith-lite-tier)) with one evidenced escalation: polyglot persistence ([ADR-002](#adr-002--mysql-for-workflow-state-dynamodb-for-snapshots)) |

> **In one line:** one NestJS API (modular monolith) and one Angular SSR front; MySQL via Drizzle holds configuration and the assessment workflow, DynamoDB via ElectroDB holds immutable Reporting snapshots, AI predictions and ingestion runs; Cognito tokens are verified locally on every request; Reporting is reached only through its HTTP API.

---

## 1. System Overview

| Part | Path | Stack (as of 2026-10-13) |
|---|---|---|
| Front | `client/` | Angular 22 (standalone, signals, zoneless-ready), SSR (`@angular/ssr` + Express), Tailwind 4, spartan/ui, Vitest — **npm** |
| Back | `server/` | NestJS 12 (ESM), TypeScript 6 strict, `@nestjs/config`, Drizzle ORM + `mysql2`, ElectroDB + `@aws-sdk/client-dynamodb`, `exceljs` (streamed `.xlsx` for the comments export, `server/src/assessment/comments-export/`), Vitest + Supertest, oxlint, Prettier — **pnpm** |
| Relational DB | — | MySQL 8.0 (dev: shared `qadb` on the internal network) |
| NoSQL | — | DynamoDB, single table `cgiar-qa-{env}`, us-east-1 |
| Identity | — | AWS Cognito (user pool + Hosted UI), called directly with QA's own app client |
| Upstream | — | Reporting Tool (PRMS) QA API |

Repository: monorepo, two independent packages (no root workspace). Each package keeps its own package manager.

## 2. Architecture Overview & Decisions

### 2.1 C4 — Context

```mermaid
flowchart LR
  subgraph Users
    A[Admin / Assessor / Lead / TPB / PPU / Program / Guest]
  end
  QA[[OneCGIAR QA]]
  RT[(Reporting Tool PRMS<br/>QA API)]
  COG[(AWS Cognito<br/>user pool + Hosted UI)]
  AI[(LLM provider<br/>TBD)]
  A -->|HTTPS browser| QA
  QA -->|catalog, results, control lists, QA passed| RT
  QA -->|login, SSO code exchange, refresh, revoke| COG
  QA -->|JWKS| COG
  QA -->|suggestions| AI
```

Legend: `[[ ]]` system in scope · `[( )]` external system · arrows = synchronous HTTPS calls, labeled by purpose.

### 2.2 C4 — Container

```mermaid
flowchart LR
  B[Browser] --> FE[client: Angular SSR<br/>Node/Express]
  B -->|REST + Bearer access token<br/>refresh cookie httpOnly| API[server: NestJS API<br/>modular monolith]
  API --> MY[(MySQL 8<br/>Drizzle)]
  API --> DY[(DynamoDB cgiar-qa-env<br/>ElectroDB)]
  API --> RT[(Reporting QA API)]
  API --> COG[(Cognito<br/>user pool + Hosted UI)]
  API --> AI[(LLM provider)]
```

Legend: rectangles = deployable containers owned by this repo · cylinders = data stores or external APIs · labels = protocol/payload.

### 2.3 Style and tier

- **Style:** modular monolith with hexagonal edges per module: controllers (in) → application services → ports; adapters for Drizzle repositories, ElectroDB entities, and the Reporting/AI/auth HTTP clients.
- **Tier:** LITE on structure, compute and async; one escalation on data (two stores), justified by QAS-PERF-2 and QAS-MOD-1.

### 2.4 ADR index

| ADR | Decision | Status |
|---|---|---|
| ADR-001 | Modular monolith (LITE tier) | Accepted |
| ADR-002 | MySQL for workflow state, DynamoDB for snapshots | Accepted |
| ADR-003 | Cognito-native auth, local JWKS verification, refresh token in httpOnly cookie | Accepted (pending infra: pool, domains) |
| ADR-004 | Reporting only through its HTTP API, behind an anti-corruption layer | Accepted |
| ADR-005 | Ingestion as in-process background runs, recorded in DynamoDB | Superseded by ADR-012 |
| ADR-006 | Explicit comment state machine in the domain layer | Accepted |
| ADR-007 | Monorepo with per-package package managers (client npm, server pnpm) | Accepted — revisit |
| ADR-008 | Where SSR runs in PROD | **Open** |
| ADR-009 | LLM provider for AI suggestions | **Open** |
| ADR-010 | An active ADMIN is never blocked by a conflict-of-interest exclusion | Accepted |
| ADR-011 | Admin mutations: one READ COMMITTED transaction with a fixed lock order | Accepted |
| ADR-012 | Step-1 loads: manual, in-process, run record in MySQL (supersedes ADR-005) | Accepted |

#### ADR-001 — Modular monolith (LITE tier)
- **Issue:** one small team (front lead, back lead, designer, business owner); one product; no module with a divergent availability or scaling target.
- **Decision:** one NestJS deployable with feature modules (§ 4); no microservices.
- **Alternatives:** microservices per domain — rejected, no escalation trigger (team count < deployables, no independent hot path).
- **Implications:** module boundaries are enforced by code review and imports (a module talks to another only through its exported service), so a later split stays possible.

#### ADR-002 — MySQL for workflow state, DynamoDB for snapshots
- **Issue:** the workflow (cycles, roles, comments, decisions) is relational and transactional; Reporting snapshots are large, immutable, schemaless JSON payloads written once and read by key, with field-level AI predictions per snapshot.
- **Decision:** MySQL 8 via Drizzle for configuration, results index, evaluations, comments, decisions, users/roles, AI usage. DynamoDB (single table `cgiar-qa-{env}`) via ElectroDB for `Snapshot`, `Prediction`, `IngestionRun`.
- **Alternatives:** MySQL JSON columns for snapshots — viable, rejected because snapshot volume grows per batch and per sync, and DynamoDB gives cheap immutable append with conditional writes (hash dedupe) without bloating the transactional DB. PostgreSQL — rejected; MySQL is already provisioned and connected.
- **Implications:** no cross-store transactions. MySQL rows reference snapshots by `snapshot_id` (ULID) + hash; a snapshot is written **before** the MySQL row that points to it, so a dangling reference cannot occur (an orphan snapshot is harmless).

#### ADR-003 — Cognito-native auth
- **Decision:** login, new-password, SSO code exchange, refresh and logout revocation go **directly to Cognito** with QA's own app client (user-pool API + Hosted UI). QA holds the app client secret only as the env var `COGNITO_CLIENT_SECRET` (never in code or logs). The API verifies the Cognito **access token** locally against the pool's JWKS on every request (signature, `iss`, `exp`, `token_use=access`, `client_id`). Access token lives in front memory; the refresh token lives in the httpOnly, Secure, `SameSite=Lax` cookie `qa_rt`, plus `qa_ru` (`cognito:username`, needed for `SECRET_HASH` on refresh), both on `Path=/api/v1/auth/session` of the API subdomain (front and API are same-site: `qa.cgiar.org` / `api.qa.cgiar.org`, `qatest.ciat.cgiar.org` / `qatest-serv.ciat.cgiar.org`).
- **Supersedes** the earlier decision "login and refresh through the CGIAR auth microservice" (2026-10-14, spec `auth/cognito-native-session` DD-11). Reason: the microservice used different app clients for custom login and for refresh, so a custom refresh token could never refresh; its SSO tokens also carried a different `aud` than custom tokens.
- **Issuer formats:** two Cognito URLs are in play and must not be mixed. The JWT `iss` is `https://cognito-idp.<region>.amazonaws.com/<poolId>` (what the verifier checks). The Hosted UI domain `https://<domain>.auth.<region>.amazoncognito.com` (`COGNITO_URL`) is used for `/oauth2/authorize` and `/oauth2/token`, never as issuer.
- **Alternatives:** QA-issued tokens (today's model) — rejected (P4). Calling Cognito per request — rejected for latency.
- **Implications:** roles are QA data (MySQL), not Cognito groups; the token gives identity only. CORS allow-list per environment with credentials.

#### ADR-004 — Reporting through HTTP only
- **Decision:** a `reporting` adapter module owns every call to the Reporting QA API and maps payloads to QA's domain types keyed by catalog `field_key`. No module reads Reporting tables.
- **Implications:** contract tests against recorded fixtures; catalog version stored with every field configuration and snapshot.

#### ADR-005 — Ingestion as in-process background runs
- **Decision:** opening a batch creates an `IngestionRun`; a background job in the API process pages the results list, fetches details in lots, validates against the catalog, and writes snapshots (dedupe by hash). Runs are resumable by cursor and idempotent.
- **Revisit when:** a batch cannot finish within the M2 target, or the back moves to Lambda — then move the job to SQS + worker.

#### ADR-006 — Explicit comment state machine
- **Decision:** comment states and transitions (§ 7.3) live in one domain service with a transition table; every transition writes an append-only `comment_events` row (actor, role, from, to, reason).
- **Implications:** the 27 business rules map to transition guards and are tested as a table.

#### ADR-007 — Per-package package managers
- **Decision:** `client/` stays on npm (existing lockfile, CI and deploy scripts), `server/` uses pnpm.
- **Revisit:** a root pnpm workspace if shared packages (e.g. API contract types) appear.

#### ADR-008 — SSR hosting in PROD (open)
- Options: Docker host (as TEST) or Lambda + Lambda Web Adapter + CloudFront (tested on `feature/qa-ssr-lambda`). Today PROD front is static S3 + CloudFront. Owner: infrastructure + front lead.

#### ADR-009 — LLM provider (open)
- Needed by `ai-assist`. Constraint: suggestions are stored per snapshot and field with model id and prompt version.

#### ADR-010 — An active ADMIN is never blocked by a conflict-of-interest exclusion
- **Decision:** `canReview` skips program scope and exclusions for a live ADMIN grant; exclusions stay stored and apply again if ADMIN is revoked. Source: user-management/core DD-13 (back lead, 2026-10-19).

#### ADR-011 — Admin mutations: one READ COMMITTED transaction with a fixed lock order
- **Decision:** lock the target `users` row, then the ADMIN `roles` row when admins can decrease, then a plain-read admin count (a locking count deadlocks); uniqueness pre-checks are plain reads with the unique index catching races. Source: user-management/core DD-14, DD-15 (3).

#### ADR-012 — Step-1 loads: manual, in-process, run record in MySQL
- **Decision:** step-1 loads are manual, per timeline step, and run in-process in the background. The run record is `timeline_loads` in MySQL (one running load per cycle by a unique key, heartbeat lease of 5 min), not an `IngestionRun` item in DynamoDB. DynamoDB keeps only `ResultSnapshot` (pk `RESULT#{result_code}`, sk `SNAP#{phase_year}#{cycle:06}#{timeline:08}#{load:010}`, no GSI). No automatic load when a batch opens. At most one active membership per `(cycle, result_code)` (D-2).
- **Supersedes:** ADR-005. **Evidence:** step-1-loads design DD-1, § 5.

## 3. Quality Attribute Scenarios (NFRs)

| ID | Attribute | Source → Stimulus | Artifact / Environment | Response | Measure | Tactics |
|---|---|---|---|---|---|---|
| QAS-SEC-1 | Security | Attacker → forged, expired or wrong-client token | API, normal | Request rejected before any handler | 100 % → 401; covered by e2e tests | Local JWKS verification, global guard, deny-by-default |
| QAS-SEC-2 | Security | Authenticated user → action outside their scoped roles | API, normal | Rejected | 100 % → 403; role/scope matrix tested per endpoint | Policy guard per route (role + scope), server-side only |
| QAS-SEC-3 | Security | Any user → malformed input | API | Rejected with field errors | 100 % of DTOs validated; no unvalidated body reaches a service | Validation pipe, whitelist, forbid unknown |
| QAS-PERF-1 | Performance | Assessor → opens a result review page | API + MySQL + DynamoDB, normal load | Page data returned | p95 ≤ 800 ms for a result with ≤ 150 fields | One snapshot `get` by key, indexed MySQL queries, no N+1 |
| QAS-PERF-2 | Performance | Admin → opens a batch | Ingestion, Reporting healthy | Results ready to evaluate | ≤ `[M2 target]` for `[batch size]` (PRD OQ-6) | Batched detail fetch, bounded concurrency, hash dedupe |
| QAS-PERF-3 | Performance | Step 1 closes → 2,000 results end and their releases queue | Release outbox, Reporting healthy | Releases sent paced | ≤ 40 calls of ≤ 50 items, pause `RELEASE_BATCH_PAUSE_MS` (default 3 s), all sent within 5 min; proven by a simulation test against a fake Reporting (round-one-shared-assessment NFR-1) | One pacing gate per API process, batched sends |
| QAS-TIME-1 | Timeliness | Step 1 closing minute (Rome) passes | Step-close sweeper | Every open round-1 result ended | Within 15 min of the closing time (round-one-shared-assessment NFR-3) | `STEP_CLOSE_SWEEP_INTERVAL_MS` sweep, DB marker + conditional writes |
| QAS-AVL-1 | Availability | Reporting → down or 5xx mid-ingestion | Ingestion run | Run pauses as `FAILED_RETRYABLE`, no partial result marked ready; resume continues from cursor | 0 results in an inconsistent state; resume needs no manual SQL | Retry with backoff, idempotent writes, run cursor |
| QAS-AVL-2 | Availability | Users → normal working hours | API | Service up | ≥ 99.5 % monthly while a timeline is live (proposed) | Health checks, graceful shutdown, restart policy |
| QAS-MOD-1 | Modifiability | Reporting → adds a field to the catalog | Admin config | Admin can show/configure it | No code change or deploy | Catalog-driven config by `field_key`, schemaless snapshots |
| QAS-MOD-2 | Modifiability | Business → changes a comment rule | Comments module | Change isolated | One transition-table edit + its tests | State machine (ADR-006) |
| QAS-OBS-1 | Observability | Admin/dev → "why is result X not in batch Y?" | Ingestion | Answer from the run record | Every run stores counts, rejected results with reasons, timings | Structured logs with `runId`, `IngestionRun` entity |
| QAS-SCL-1 | Scalability | Cycle volume → 2× results | All | No redesign | Linear cost; DynamoDB on-demand, MySQL indexes | On-demand capacity, pagination everywhere |
| QAS-COST-1 | Cost | Idle periods between cycles | Infra | Low baseline | DynamoDB on-demand; no always-on extra infra beyond API/front hosts | Pay-per-request |

## 4. Domain Modules & Responsibilities

One NestJS module per row under `server/src/<module>/`; spec folders under `docs/specs/` mirror the names.

| Module | Responsibility | Owns (store) | Depends on |
|---|---|---|---|
| `auth` | Token verification guard, current user, Cognito client (login, new-password, SSO code exchange, refresh, revoke), session cookies, Origin check | — | users |
| `users` | Users, roles and role assignments with scope (result type / program) | MySQL | — |
| `admin-config` | Cycles (one active at a time), timelines (one official + additional per cycle) with scope, dated steps and assigned users; field configuration per cycle: a draft with a revision, immutable published versions (one row per applicable field, the catalog version stored) and one audit record per publication (spec `admin-config/field-configuration`). Admin only; step boundaries are `Europe/Rome` wall-clock minutes (`QA_TIME_ZONE`); cycle spans stay calendar days (spec `admin-config/timeline-step-times`) | MySQL | users (permissions, catalogs → reporting, CLARISA) |
| `reporting` | Anti-corruption client for the Reporting QA API (catalog, results, control lists, QA passed) | — | — |
| `ingestion` | Ingestion runs, validation against catalog, snapshot writing, sync | DynamoDB (`ResultSnapshot`), MySQL (`timeline_loads`, `timeline_results`) | reporting, admin-config |
| `evaluation` | Field reviews (approve / comment) per result and batch | MySQL | ingestion, admin-config |
| `comments` | Comment threads and the state machine | MySQL | evaluation |
| `escalation` | Lead escalation, TPB decisions, PPU done | MySQL | comments |
| `ai-assist` | Predictions per snapshot and field; usage tracking | DynamoDB (`Prediction`), MySQL (`ai_suggestion_usage`) | ingestion |
| `history` | Entry/exit snapshots and diffs per result | reads DynamoDB + MySQL | ingestion |
| `dashboards` | Read models for progress | reads MySQL | all (read-only) |

Patterns, each bound to a problem:
- **Repository** (Drizzle/ElectroDB behind ports) — keeps services testable without a DB.
- **Adapter / Anti-corruption layer** (`reporting`) — isolates QA from Reporting's payload shapes (ADR-004).
- **State** (transition table) — comment lifecycle (ADR-006); simpler than scattered `if` checks.
- **Strategy** — field validation per catalog type (text, number, list, hierarchical list, `required_when`/`visible_when`).

## 5. Data Model & Entities

### 5.1 MySQL (Drizzle, `server/src/database/drizzle/schema/`)

| Entity | Key fields |
|---|---|
| `users` | id, cognito_sub (unique, null until first login), cognito_username (set at login; needed for refresh), email (unique, lowercase), first_name, last_name, auth_source (`sso`, `custom`), is_active, last_login_at, created_by |
| `roles` | id, code (ADMIN, ASSESSOR, LEAD_ASSESSOR, TPB, PPU, PROGRAM; unique), name, scope_type (global, result_type, program), is_active |
| `role_assignments` | id, user_id, role_id, result_type_key, program_id (at most one set, matching the role's scope_type), is_active, created_at/by, revoked_at/by (active or revoked, history kept; no duplicate active assignment per user, role and scope) |
| `users` additions · `user_programs` · `user_program_exclusions` · `user_audit_events` | `users` gains `nickname` (nullable, unique, case-insensitive by collation), `invitation` (NOT NULL, default `none`), `invited_at`; new tables `user_programs` (no rows = all programs), `user_program_exclusions` (origin/status/history, stored `active_key`, CHECKs; `ended_by` NULL = system end of a reporting exclusion), `user_audit_events` (append-only); `role_assignments.result_type_key = '*'` = all result types. Migration `0001_user_management` |
| `cycles` | id, year (unique, 2020-2100), status (`draft`, `active`, `closed`), active_key (generated: 1 while `active`, unique → at most one active cycle), created_at/by, activated_at/by, closed_at/by (lifecycle CHECK: draft has none set, active has activated set, closed has closed set) |
| `timelines` | id, cycle_id, name (varchar 120, case-insensitive collation, unique per cycle), kind (`official`, `additional`), official_key (generated: cycle_id while `official`, unique → one official per cycle), all_programs, all_result_types, created_at/by, version (unsigned int, starts at 1, +1 per applied edit), updated_at, updated_by (both set or both null) |
| `timeline_audit_events` | id, timeline_id, actor_id, action (`update`, `load_start`, `load_end`), changes (json `{ field: { before, after } }`), request_id, created_at. Append-only (migration `0004_timeline_edit`) |
| `timeline_programs` | timeline_id, program_id (CLARISA id); PK (timeline_id, program_id). Rows only while `all_programs` is false |
| `timeline_result_types` | timeline_id, result_type_key; PK (timeline_id, result_type_key). Rows only while `all_result_types` is false |
| `timeline_steps` | id, timeline_id, position (1-5), name, audience (`assessors`, `programs`, `lead_assessors`, `tpb`, `ppu`), opens_at, closes_at (`datetime`, Rome wall-clock minute, migration `0006`), round (≥ 1), requires_load; unique (timeline_id, position) and (timeline_id, audience); CHECKs: closes_at > opens_at, first step requires a load |
| `timeline_users` | id, timeline_id, user_id, role_id, assigned_at/by, removed_at/by (both set or both null; history kept), active_key (generated `timeline:user:role` while not removed, unique → no second active row) |
| `timeline_loads` · `timeline_results` | Created by `0007` (step-1 loads, ADR-012): one `timeline_loads` row per load (one running load per cycle by a unique key, heartbeat lease of 5 min) and one `timeline_results` membership per timeline and result (at most one active per `(cycle, result_code)`) |
| `field_config_drafts` | cycle_id (PK), revision (optimistic guard), updated_at/by (both set or both null). One draft per cycle, created by the first draft write (field-configuration) |
| `field_config_draft_items` | cycle_id, result_type_key, field_key (PK), visibility (`hidden`, `view_only`, `assessed`), is_core, is_ai_input; CHECK: core or AI input only on `assessed` |
| `field_config_versions` | id, cycle_id, number (unique per cycle: the backstop for two concurrent publications), catalog_version, published_at/by, request_id. Append-only |
| `field_config_version_items` | version_id, result_type_key, field_key (PK), visibility, is_core, is_ai_input (same CHECK). One row per applicable field at publish; unclassified stored `hidden`. Append-only |
| `field_config_audit_events` | id, cycle_id, version_id (unique: one record per publication), actor_id, action (`publish`), changes, timelines (`{ receive, keep }`), request_id, created_at. Append-only |
| `idempotency_keys` | Migration `0002_idempotency_keys`, `idem_key` binary collation: one row per admin and key, request fingerprint, stored answer, lease owner token, `expires_at` (24 h) |
| `result_assessments` · `assessment_field_validations` · `assessment_comments` · `comment_events` · `quick_comments` · `assessment_audit_events` · `assessment_releases` | Migration `0009_assessment`; `assessment_releases` is the release outbox (one live release per assessment through the stored `live_key`; `cancelled` and superseded rows allowed, migration 0029). `assessment_relocks` (re-lock outbox) and `timeline_reopens` (reopen record) come with 0029. `timeline_results` adds `title` and the end reason `released_qaed` |
| `timeline_loads.early_cells` · `timeline_results.moved_early_at` | `early_cells` (json, nullable) and `moved_early_at` (datetime, nullable), migration `0023_move_ahead_early` (changes/move-ahead-early) |
| `results` | id, reporting_result_id, code, result_type, program_id, batch_id, entry_snapshot_id, latest_snapshot_id, exit_snapshot_id, status, quality_assessed_at |
| `field_reviews` | id, result_id, batch_id, field_key, assessor_id, decision (APPROVED, COMMENTED), snapshot_id |
| `comments` | id, field_review_id, author_id, body, state, is_core |
| `comment_events` | id, comment_id, actor_id, actor_role, from_state, to_state, body, created_at (append-only) |
| `ai_suggestion_usage` | id, prediction_id, user_id, field_review_id, prompt_version, copied_at |

> **Superseded (cycle-timelines, DD-1):** the earlier `cycles → windows → batches` model is replaced by `cycles → timelines → timeline_steps`; the old window and batch tables are not built and are no longer part of this model. Where `results`, `field_reviews` and §§ 5.2, 7 still say `batch_id` / batch, the load specs (P2-3905 / P2-3906) rebind them to the reserved `timeline_loads`; those rows are unchanged until then.

### 5.2 DynamoDB single table `cgiar-qa-{env}` (ElectroDB, service `qa`)

| Entity | pk | sk | Notes |
|---|---|---|---|
| `Snapshot` | `RESULT#<reportingResultId>` | `SNAP#<capturedAt>#<hash>` | Full Reporting payload, catalog version, batch id, source (ENTRY, SYNC, EXIT). Conditional put on hash → no duplicates. Immutable. |
| `Prediction` | `SNAP#<snapshotId>` | `FIELD#<fieldKey>` | Suggestion text, model id, prompt version, created_at |
| `ResultSnapshot` | `RESULT#{result_code}` | `SNAP#{phase_year}#{cycle:06}#{timeline:08}#{load:010}` | No GSI. Replaces the planned `IngestionRun`: the run record is MySQL `timeline_loads` (ADR-012) |

GSI candidates (decided in the ingestion spec): runs by status; snapshots by batch.

## 6. API Surface & Contracts

- REST, JSON, prefix `/api`, URI versioning `/api/v1/...`.
- Every route authenticated by default; public routes opt out explicitly (`GET /api/v1/health`, login, complete-new-password, provider-url, callback, session refresh and logout).
- **Response standard (every endpoint):** success `{ success: true, data, meta }`; error `{ success: false, error: { status, code, message, fields?, count?, retryAfter? }, meta }`; `meta = { requestId, timestamp }` (the request id is also the `x-request-id` header; pagination will add `meta.page`). A 204 has no body.
- Error `code` comes from one closed catalog (`server/src/common/error-codes.ts`) with its status and a user-facing English message; the front branches on `code` and may show `message` as is. Only catalog text reaches the client: never an exception's own message, a validation or database text, or an upstream body. Validation errors list `fields: [{ field, code, message }]` in our words (`REQUIRED`, `INVALID_TYPE`, `INVALID_EMAIL`, `TOO_LONG`, `UNKNOWN_FIELD`, `INVALID`). A failed login never says whether the email exists.
- Pagination: cursor-based (`?cursor=&limit=`) for lists that can grow (results, history).
- Contract types are owned by `server/` DTOs; the front mirrors them until a shared package exists (ADR-007).

Auth routes (`/api/v1/auth/*`): `POST login`, `POST complete-new-password`, `GET provider-url`, `POST callback` (public, throttled), `POST session/refresh` and `POST session/logout` (public, **Origin-checked**, cookie-only: no body, no bearer token), `GET me` (authenticated). Every POST under `/auth/*` requires `application/json`. `GET /api/v1/health` is public and returns 200 `{ "status": "ok" }`.

Users admin: 12 `/users` and 3 `/catalogs` routes behind `ADMIN_ACCESS`, `USERS_*` error codes, field-error paths with brackets for array items (`roles[0].role`), list paging in `meta.page.nextCursor`.

Idempotency: writes marked `@Idempotent()` accept `Idempotency-Key`; a replay answers with the first response and the `Idempotency-Replayed` header; 409 `IDEMPOTENCY_IN_PROGRESS` (120 s lease) is transient; 422 `IDEMPOTENCY_KEY_REUSED` for a different request; `PUT /users/:id` is the aggregate edit.

API documentation: an OpenAPI 3 document generated from the controllers (`@nestjs/swagger`) is the single reference for every endpoint. Swagger UI at `/api/v1/docs`, JSON at `/api/v1/docs/openapi.json` (YAML at `/api/v1/docs/openapi.yaml`); served outside the auth guards, on by default outside production and toggled with `OPENAPI_ENABLED` (off in PROD unless enabled on purpose). Every route declares its summary, success and error responses (shared error-envelope schema) and its security scheme (`access-token` bearer, or `session-cookie` for `/auth/session/*`); an e2e test keeps the document in step with the router.

Initial resource map: `/auth/*`, `/users`, `/role-assignments`, `/cycles`, `/cycles/:id/activate`, `/cycles/:id/timelines`, `/timeline-defaults`, `/timelines/:id` (`PATCH`: ADMIN, idempotent, version-checked partial edit; 409 `TIMELINES_VERSION_STALE`, `TIMELINES_IN_PROGRESS_UNCONFIRMED`; timeline status `waiting_for_load`), `/timelines/:id/users`, `/timelines/:id/users/:assignmentId`, `/batches/:id/ingestion-runs` (to be rebound to timeline loads), `/cycles/:id/field-config` (`GET`; `PATCH` and `DELETE …/draft`; `GET …/publish-preview`; `POST …/publish`), `/results`, `/results/:id/fields`, `/field-reviews`, `/comments`, `/comments/:id/events`, `/results/:id/history`, `/dashboards/*`.

## 7. Backend Workflows & Business Rules

### 7.1 Batch open → ingestion
1. Admin starts a step-1 load for a timeline step → `timeline_loads` row, running (ADR-012). No automatic load when a batch opens.
2. Page Reporting results list (eligible for the cycle/batch) → fetch details in lots.
3. Validate each payload against the catalog version (types, control lists, `required_when`/`visible_when`, `$result_type`).
4. Hash payload → conditional put `Snapshot` (ENTRY) → upsert `results` row.
5. Rejected results recorded on the run with reasons. Run → COMPLETED / FAILED_RETRYABLE.

### 7.2 Sync during evaluation
Scheduled per open batch: re-fetch details; new hash → new `Snapshot` (SYNC) and `latest_snapshot_id` moves; field reviews keep the snapshot they were made on.

### 7.3 Comment state machine (proposed — the 27-rule document is authoritative, PRD OQ-1)

```
OPEN ──program──▶ ACCEPTED | ACCEPTED_WITH_COMMENT        (closed)
OPEN ──program──▶ CLARIFICATION_REQUESTED ──assessor──▶ OPEN
OPEN ──program──▶ DISAGREED
OPEN ──author, no SP answer, step 1 or 2 open──▶ WITHDRAWN
DISAGREED ──lead, core field only──▶ ESCALATED
ESCALATED ──TPB──▶ TPB_SIDED_PROGRAM                       (closed)
ESCALATED ──TPB──▶ TPB_SIDED_ASSESSOR ──PPU──▶ DONE        (closed)
```

### 7.4 Closure
A result is **Quality Assessed** when it has field reviews for all shown fields and no comment in a non-closed state; then `exit_snapshot_id` is set and Reporting is notified through `POST /api/qa/results/release` by an after-commit outbox (`assessment_releases`) retried with leases; `not_in_qa` counts as released; `not_found` / `other_phase` / `not_submitted` are final.

Round 1 also closes on a timer: once step 1's closing minute passes, the step-close sweeper ends every still-open round-1 result (Returned, Quality Assessed or Not finished) and its releases go out paced by `RELEASE_BATCH_PAUSE_MS` (QAS-PERF-3, QAS-TIME-1).

### 7.5 AI
Predictions are generated per snapshot and AI-input field (async after ingestion). AI output is never written to `field_reviews` or `comments`; only a user's explicit copy creates content, recorded in `ai_suggestion_usage`.

## 8. Frontend Architecture & State Boundaries

- Standalone components, signals for state, `computed`/`linkedSignal` for derived state, lazy routes per workspace section (`client/CLAUDE.md`).
- **Server state** via `httpResource`/services per feature; **UI state** in component signals; no global store unless a spec justifies it.
- Access token kept in memory in an auth service; an HTTP interceptor attaches it and refreshes on 401 once (refresh cookie sent with `withCredentials`).
- SSR: `/login` prerendered; authenticated routes render client-side (current setting on `feature/qa-ssr-lambda`). `NG_ALLOWED_HOSTS` and `NG_TRUST_PROXY_HEADERS` set per environment.
- Mock data in `*.mock.ts` files next to the page until the API exists.

## 9. Integration Points

| Integration | Direction | Status | Notes |
|---|---|---|---|
| Reporting `GET /api/qa/catalog?phase_year=` | QA → Reporting | Available (v2026.30) | Sections, fields, types, control lists, `required_when`/`visible_when`, `$result_type` |
| Reporting results (list + batched detail) | QA → Reporting | TBD | Values keyed by `field_key` |
| Reporting control lists | QA → Reporting | TBD | `level`, `parent_id` for hierarchical lists |
| Reporting "QA passed" | QA → Reporting | TBD | Idempotent, retried |
| Cognito user pool + Hosted UI | API → Cognito | Available (callback `http://localhost:4200/auth/callback` registered 2026-10-14; TEST/PROD https callbacks pending with the pool owner) | Login, new-password, SSO code exchange, refresh, `RevokeToken` (ADR-003) |
| Cognito JWKS | API → Cognito | Pending pool | Cached keys, refresh on unknown `kid` |
| LLM provider | API → provider | TBD (ADR-009) | |

## 10. Security & Authorization Model

- **Authentication:** ADR-003. A global guard verifies the access token; `@Public()` opts out.
- **Authorization:** policy guard resolves the user's active `role_assignments` and checks role + scope against the resource (result type of the result, program of the result). GUEST = authenticated user without grants → read-only routes.
- **Transport & browser:** HTTPS only; CORS allow-list per env with credentials; refresh cookie httpOnly + Secure + SameSite=Lax; Helmet headers; rate limiting on auth routes.
- **Secrets:** env vars in dev (`server/.env`, git-ignored); a secrets manager in TEST/PROD (see `docs/infrastructure.md`). Never in the repo.
- **Audit:** `role_assignments` keeps created/revoked history; `comment_events` is append-only.

## 11. Error Handling & Observability

- Domain errors as typed exceptions that declare a catalog code, mapped by one global exception filter to the response standard (§ 6); any other error → its status's generic code (5xx → `INTERNAL_ERROR`) without internals.
- Async jobs (ingestion, sync, AI, Reporting notify) never swallow errors: status on the run record + structured log.
- Structured JSON logs with `requestId`, `userId`, `runId`; health endpoint for the host's checks.
- Request log lines carry an `idempotency` field; the interceptor writes `event:idempotency` lines with ids only, never the stored body.
- Graceful shutdown closes the MySQL pool and DynamoDB client (already wired in `server/`).

## 12. Testing Strategy

| Level | Tool | Scope | Gate |
|---|---|---|---|
| Back unit | Vitest + `@nestjs/testing` | Services, state machine (table tests), validators | Every task |
| Back e2e | Vitest + Supertest | HTTP surface, auth/roles matrix, error envelope | Tasks that change routes |
| Contract | Recorded Reporting fixtures | `reporting` adapter | Ingestion specs |
| Front unit | Vitest (`@angular/build:unit-test`) | Components, services | Every front task |
| E2E | Not chosen (Playwright proposed) | Critical flows | Before first release |
| Accessibility | AXE in front tests | Every screen | Front tasks |

Commands (failure-only output) are listed in `AGENTS.md` § Verification commands.

## 13. Technical Constraints & Assumptions

- `field_key`s are permanent; snapshots are immutable; AI never acts on its own; no manual SQL to operate a cycle (PRD § 8).
- Migrations via drizzle-kit (`pnpm db:generate` / `db:migrate`), committed under `server/drizzle/`; never hand-edited in shared DBs.
- Env vars (server): `DATABASE_URL`, `DATABASE_POOL_SIZE`, `AWS_REGION`, `DYNAMODB_TABLE_NAME`, `DYNAMODB_ENDPOINT` (local only), `DYNAMODB_ACCESS_KEY_ID` + `DYNAMODB_SECRET_ACCESS_KEY` (local only, both or neither; TEST/PROD use the host's IAM role), plus auth and Reporting settings added by their specs.
- **Pending (field-configuration):** the draft upsert uses `VALUES()`, deprecated since MySQL 8.0.20 (`field-config.store.ts`); rewrite it with a row alias on a MySQL upgrade. Reporting's per-field "new" flag (`is_new`, boolean) is not sent yet, so `isNew` is always `false`.
- **Revisit conditions:** ingestion exceeds the M2 target → queue + worker (ADR-005); shared types between client and server → root workspace (ADR-007); back moves to Lambda → revisit pool sizing and in-process jobs.
