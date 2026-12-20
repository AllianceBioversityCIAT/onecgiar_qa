# OneCGIAR QA — Infrastructure

| | |
|---|---|
| Status | Draft v0.1 |
| Last updated | 2026-11-26 |
| Derives from | `docs/trd/trd.md` — **LITE tier** (ADR-001) with polyglot persistence (ADR-002) |
| Source | Infrastructure team answer (2026-10-13), `feature/qa-ssr-lambda` branch |

> **In one line:** keep today's hosts and domains — Docker in TEST, S3 + CloudFront (front) and PM2 (API) in PROD — with front and API on the same site so the refresh cookie and CORS work; data in MySQL 8 and DynamoDB (us-east-1); where SSR runs in PROD is still open.

---

## 1. Target Environment

| Env | Front | API | Notes |
|---|---|---|---|
| Local | `ng serve` (4200) | `pnpm start:dev` (3000) | See § 6 |
| TEST | Docker → `https://qatest.ciat.cgiar.org` | Docker → `https://qatest-serv.ciat.cgiar.org` | Same site (`ciat.cgiar.org`) |
| PROD | S3 + CloudFront → `https://qa.cgiar.org` (static today) | PM2 → `https://api.qa.cgiar.org/api` | Same site (`qa.cgiar.org`); **SSR host open (ADR-008)** |

Cloud region: AWS **us-east-1**. The API stays on its own subdomain; no extra proxy.

## 2. Core Cloud Components

| Component | Use | Status |
|---|---|---|
| MySQL 8.0 | Workflow DB (Drizzle). Dev: shared `qadb` on the internal network (VPN needed) | Dev available; TEST/PROD instances to confirm |
| DynamoDB | Single table `cgiar-qa-{env}`, on-demand capacity. TEST: `cgiar-qa-test` exists (`pk` HASH / `sk` RANGE, `PAY_PER_REQUEST`, no GSI), verified 2026-11-04 (step-1-loads P-3). `cgiar-qa-dev` and `cgiar-qa-prod` are not reachable with the local credentials (`AccessDeniedException`); IAM of the TEST/PROD hosts is unverified (P-6) | `cgiar-qa-test` active; others to create/confirm |
| Cognito | User pool + app client, called directly by the API (ADR-003). Callbacks: `http://localhost:4200/auth/callback` registered (2026-10-14); https callbacks for TEST/PROD pending with the pool owner | Pool available; TEST/PROD callbacks pending |
| Secrets store | Server secrets in TEST/PROD (DB URL, `COGNITO_CLIENT_SECRET`, Reporting/AI keys) | To choose (AWS Secrets Manager or SSM Parameter Store proposed) |
| ECR + Lambda + CloudFront | Option for SSR (tested on `feature/qa-ssr-lambda`, SAM templates in `client/infrastructure/`) | Candidate for ADR-008 |

## 3. Deployment Strategy

- **CI/CD:** GitHub → Jenkins (a GitHub workflow triggers the Jenkins job, as on `feature/qa-ssr-lambda`). Jenkinsfiles are kept local to the deploy host today. The GitHub run turns green once Jenkins is triggered, before qatest serves the new build: before a walk, check that the `main-*.js` named in `https://qatest.ciat.cgiar.org/` changed. (KZ-quick--remove-stale-clarification-labels-1)
- **Front in PROD = static on S3 + CloudFront** (Cristian, 2026-11-26: PROD has no containers; SSR there would need a Lambda and a redirect from the infrastructure team). TEST keeps the SSR Docker image.
  - Build: `npx ng build --configuration production,static` → upload `dist/onecgiar-qa/browser/` to the bucket. The `static` configuration only sets `outputMode: static`; the default `ng build` (used by the TEST pipelines) is unchanged.
  - The build writes `index.csr.html` (the app shell for every route) and `login/index.html` (prerendered). There is no `index.html`.
  - CloudFront: default root object `index.csr.html`; custom error responses 403 and 404 → `/index.csr.html` with status 200, so a reload on any inner route boots the app.
  - Headers the Node server sets today (`client/src/server.ts`) move to a CloudFront response-headers policy: `/sp*` → `Content-Security-Policy: frame-ancestors <Reporting origins>`; every other path → `frame-ancestors 'none'` + `X-Frame-Options: DENY`.
  - `src/environments/environment.ts` is written by the PROD job from Secrets Manager (`prod/app/frontend/onecgiar/qa`) before the build.
- **Front SSR (Lambda option):** Docker image → ECR → SAM stack (Lambda Web Adapter + Function URL + CloudFront), `client/scripts/deploy-ecr.sh`.
- **API:** Docker image in TEST; PM2 process in PROD. Build with `pnpm build`, run `node dist/main`.
- **DB schema:** drizzle-kit migrations committed in `server/drizzle/`, applied by the pipeline before the new API version starts. Never hand-run SQL against shared DBs.
- **DynamoDB:** table defined as IaC (CloudFormation/SAM) with the same template per env.
- Branches (team rules): `main` = production, `staging` = approved work, `dev` = testing. Which branch deploys to the TEST environment is not defined yet (open question).

## 4. Network & Security Architecture

- HTTPS everywhere; front and API on the same site per env → refresh cookie `httpOnly; Secure; SameSite=Lax` on the API domain.
- CORS allow-list per env (`ALLOWED_ORIGINS`: exact origins, comma-separated; https only, except `http://localhost:<port>`): TEST `https://qatest.ciat.cgiar.org`, PROD `https://qa.cgiar.org`, with credentials. The same list backs the Origin check on session refresh/logout.
- Angular SSR: `NG_ALLOWED_HOSTS` must list the real hosts (else every SSR route returns 400); `NG_TRUST_PROXY_HEADERS=x-forwarded-for,x-forwarded-proto,x-forwarded-port` behind CloudFront/proxies.
- MySQL reachable only from the API hosts and the internal network.
- IAM for the API: DynamoDB access limited to `cgiar-qa-{env}` and its indexes.

## 5. Infrastructure Rules & Constraints

- Agents never deploy, create cloud resources, or change TEST/PROD settings. Deployments follow §§ 1–4 and are run by the repo owners.
- No secrets in the repo; `.env` files are git-ignored.
- One DynamoDB table per env; never share tables between envs.
- Every AWS resource carries the project tags used on `feature/qa-ssr-lambda`.
- Re-testing a step on TEST: moving `timeline_steps` dates reopens the step, but does not undo the step-close job (finished reviewers, returned results, `timeline_step_jobs` marker). Use a result no one has finished, or a new timeline.

## 6. Local Environment

The local stack is **disposable**: agents may start, seed, and reset it to verify work. Cloud/PROD is **governed** (§§ 1–5) and never improvised by agents.

| Element | Contract |
|---|---|
| Primary route | Native (no Docker — chosen by the team, 2026-10-06): `cd server && pnpm install && pnpm start:dev` · `cd client && npm ci && npm start` |
| Fallback route | Docker Compose is not set up; propose it in a spec if needed (MySQL + DynamoDB Local) |
| Pre-check | `node -v` (22.x) · `pnpm -v` · `server/.env` exists (copy from `server/.env.example`) · VPN/internal network for the shared MySQL. On failure, report which check failed and stop — never guess credentials |
| Databases | MySQL: shared dev `qadb` via `DATABASE_URL`. DynamoDB: AWS dev table, or DynamoDB Local with `DYNAMODB_ENDPOINT=http://localhost:8000` |
| Seed / reset data | Schema: `cd server && pnpm db:migrate`. Seed scripts: none yet (to add with the first schema spec). **Never reset the shared `qadb`** — it is shared by the team |
| Health check | API: `curl -s localhost:3000/api/v1/health` returns 200 `{ "success": true, "data": { "status": "ok" }, "meta": { … } }`. Front: open `http://localhost:4200` |
| API env vars (DynamoDB) | `AWS_REGION`, `DYNAMODB_TABLE_NAME` (dev: `cgiar-qa-test`, keys `pk`/`sk`, on-demand, us-east-1); optional `DYNAMODB_ENDPOINT` (DynamoDB Local). Local credentials: `DYNAMODB_ACCESS_KEY_ID` + `DYNAMODB_SECRET_ACCESS_KEY` (both or neither; IAM user `cgiar-qa-dynamodb-dev` scoped to the QA table and its indexes; **secret**, local `.env` only). TEST/PROD: no keys, the host's IAM role |
| Startup log | `API listening on port <PORT>`, then `[StartupChecks] MySQL connected: <host>:<port>/<db>` and `DynamoDB connected: table=<name> status=ACTIVE keys=pk,sk`, or a `WARN … unreachable … reason=<code>` (`ETIMEDOUT`: VPN/network; `ER_ACCESS_DENIED_ERROR`: DB credentials; `UnrecognizedClientException`/`AccessDeniedException`: AWS keys or IAM scope; `ResourceNotFoundException`: table name) |
| API docs | Swagger UI at `http://localhost:3000/api/v1/docs` (OpenAPI JSON at `/api/v1/docs/openapi.json`); on by default outside production, `OPENAPI_ENABLED=true\|false` overrides. To call the cookie-based session routes from Swagger UI, add its origin to `ALLOWED_ORIGINS` locally (e.g. `http://localhost:4200,http://localhost:3000`) |
| URLs / ports | Front 4200 · API 3000 · MySQL `192.168.20.210:3306` (shared dev) · DynamoDB Local 8000 (optional) |
| API env vars (auth) | Defined in `server/.env.example`: `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_CLIENT_SECRET` (**secret**: local `.env` or the secrets store only, never the repo), `COGNITO_URL` (Hosted UI domain, `https://<domain>.auth.<region>.amazoncognito.com`), optional `COGNITO_USER_POOL_URL` (defaults to `https://cognito-idp.<region>.amazonaws.com/`), `ALLOWED_ORIGINS` (default `http://localhost:4200`). The app client must list the callback `http://localhost:4200/auth/callback` (registered 2026-10-14); https callbacks for TEST/PROD are pending with the pool owner |
| API env vars (user management) | `REPORTING_API_URL` and `CLARISA_API_URL` (base URLs with the `/api` path, `https://` only; catalog sources — result types from Reporting, Science Programs from CLARISA); `CLARISA_API_KEY` (**secret**, required: local `.env` or the secrets store only; the same key is sent to Reporting as header `x-api-key` and to the One CGIAR Notification Microservice as `X-API-Key`; CLARISA `by-portfolio` needs none); email (optional): `NOTIFICATION_API_URL` (`https://`, default `https://reports.prms.cgiar.org/api/email`), `NOTIFICATION_EMAIL_ENABLED` (`false` turns sending off), `APP_URL` (QA web origin linked from the emails; default the first `https://` entry of `ALLOWED_ORIGINS`); `RELEASE_SWEEP_INTERVAL_MS` (optional: whole milliseconds between two sweeps of the release outbox, default 60000, `0` = off or 1000 to 86400000; e2e sets `0`); `STEP_CLOSE_SWEEP_INTERVAL_MS` (optional: whole milliseconds between two sweeps that close step 1 of a timeline once its closing minute (Rome) has passed, ending every still-open round-1 result by the FR-6 table, default 60000, `0` = off or 1000 to 86400000; e2e sets `0`; every instance may run it, a database marker and conditional writes keep a result from ending twice; each sweep logs one `step_close` line per timeline with the counts per outcome, `skipped`, `failed` and `duration_ms`; results are ended within about one interval of the closing minute, so a program opening its view in the first minutes of step 2 may briefly see no comments); `RELEASE_BATCH_PAUSE_MS` (optional: whole milliseconds between the end of one release send to Reporting and the start of the next, default 3000, `0` = no pause or up to 60000; e2e sets `0`; one gate per API process paces every path (the sweeper, the Admin retry and the dispatch after an end), at most 50 results per call, so 2,000 queued releases go out in about 40 calls, each starting at least the pause after the previous send ended (the wait is exact, never jittered; the retry of a refused call keeps its own back-off, and no pause follows the last, short batch); the pace is per API instance, so a second instance doubles the rate; shutdown stops queued sends and waits for at most the one send in flight); `REPORTING_STATE_SWEEP_INTERVAL_MS` (optional: whole milliseconds between two sweeps that check returned results against Reporting, default 3600000, `0` = off or 1000 to 86400000; e2e sets `0`); `COGNITO_ADMIN_ACCESS_KEY_ID` + `COGNITO_ADMIN_SECRET_ACCESS_KEY` (**secret**, local only, both or neither; TEST/PROD use the host's IAM role); `COGNITO_USERNAME_MODE` (optional, `email` or `generated`, default `email`: how QA names the Cognito accounts it creates. `email` = the email is the `Username` (pools with `UsernameAttributes=[email]`: DEV, TEST, local). `generated` = a random UUID is the `Username` and the email a verified attribute; the real username is looked up by email (`AdminGetUser`) for an invitation resend and the first-login new password. **PROD must set `COGNITO_USERNAME_MODE=generated` in the API secret**: its shared pool uses the email as an alias and refuses an email `Username` (P2-4258). Any other value stops the API at startup; the startup log shows `cognito_admin username_mode=…`). Placeholders live in `server/.env.example`; the e2e config uses dummy values |
| API env vars (SP view, P2-3911) | Both optional. `SP_ACCESS_API_KEY` (**secret**, at least 32 characters; local `.env` or the secrets store only; the same value as Reporting's `QA_SP_ACCESS_API_KEY`; the Reporting back sends it as `x-api-key` to `POST /api/v1/sp-access/codes`; unset = SP access off, that route answers 503 `SP_ACCESS_DISABLED`). `SP_REPORTING_RESULT_URL` (`https://` template containing `{resultCode}`, e.g. `https://reporting.cgiar.org/result/result-detail/{resultCode}/general-information`; unset = no "Open in Reporting" link). `SP_REPORTING_IPSR_RESULT_URL` (same rules, used for Innovation Packages only, e.g. `https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information`; unset = packages use the `SP_REPORTING_RESULT_URL` link). Contract: `docs/sp-view/reporting-integration.md` |
| Web SSR env vars (SP view, P2-3911) | Optional. `SP_FRAME_ANCESTORS`: space-separated exact Reporting origins (`https://host[:port]`, no path; invalid entries are ignored), e.g. `https://reporting.cgiar.org http://localhost:4200`. The SSR server (`client/src/server.ts`, helper `client/src/sp-frame-ancestors.ts`) sends `Content-Security-Policy: frame-ancestors <origins>` on `/sp` and `/sp/*` only; unset or empty = `'none'` (`/sp` cannot be framed). If CloudFront serves `/sp` HTML from cache, set the same header in a response-headers policy for `/sp*` |
| Cognito admin access (IAM) | IAM user `qa-cognito-service` (local) with `cognito-idp:AdminGetUser` and `cognito-idp:AdminCreateUser` on the shared user pool ARN, used to create and invite `custom` users. TEST/PROD: an IAM role on the host with the same two actions — **pending** (owner: Cris). QA's sessions use the **QA-only App Client**; the admin calls use IAM, not an app client |
| Migration `0001_user_management` | Additive, no data rewrite: `users` gains `nickname` and `invited_at` (nullable) and `invitation` (`NOT NULL`, default `none`); new tables `user_programs`, `user_program_exclusions`, `user_audit_events`. The branch `feat/auth-user-management` must have it applied to `qadb` (human step, `pnpm db:migrate`) **before** the API runs against that database; `qadb` must not use `binlog_format=STATEMENT` (the admin transaction is `READ COMMITTED`) |
