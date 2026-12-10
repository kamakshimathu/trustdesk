# TrustDesk

npm.cmd run test:browser
TrustDesk is an AI support operations workspace for triaging tickets, drafting policy-grounded replies, reviewing simulated replacements and inspecting evaluation evidence.

The Next.js dashboard connects to the Express API for the complete demo workflow, including policy search, AI triage and grounded drafts, persistent approval and replay, and evaluation and trace inspection. Follow the [frontend guide](docs/FRONTEND-GUIDE.md) for an instructor walkthrough and browser verification.

Use the [isolated demonstration guide](docs/DEMO-GUIDE.md) for a clean local rehearsal and the [QA report](docs/QA-REPORT.md) for the release verification.

## Prerequisites

- Node.js 24 or 26, npm 11 or newer, and Git. The local foundation was checked on Node.js 26.15.0 and npm 11.21.3.
- Docker with Compose v2 or newer and the `postgres:17` image. Run `docker pull postgres:17` if you need the image.
- Python 3 for the optional upstream validator.

The commands below use PowerShell. Use `npm` in other shells and `cp .env.example .env` in POSIX shells.

## Local setup

```powershell
Copy-Item .env.example .env
npm.cmd ci --engine-strict
npm.cmd run data:fetch
python .reference/airtribe/scripts/validate_pack.py
docker compose up -d --pull never --wait
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run db:seed
```

Run `Copy-Item` on first setup. The example credentials are for local development. To use a different host port, set `POSTGRES_PORT` and update the port in `DATABASE_URL`. The database binds to localhost and keeps its data in the `trustdesk_postgres-data` named volume. Use `docker compose ps` to view readiness and `docker compose stop` to stop the service and keep the volume.

The acquisition script retrieves the audited Airtribe revision under the ignored `.reference/airtribe` directory. A seed validates the complete source pack before making database changes and inserts missing rows keyed by canonical IDs. Re-running it preserves existing rows and reports table counts. To import a changed upstream release, review the diff and plan any updates or deletions explicitly.

## Run locally

Set `DEMO_API_TOKEN` to a randomly generated 32–128 character URL-safe token in the ignored root `.env`. The following command prints a random value for your local configuration. `DEMO_ACTOR_ID` defaults to `demo-support-agent`.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
```

For an existing Milestone 1 setup, keep the current `.env` and data volume. Add the token, generate the client, deploy the migration, and rerun the seed.

Run each command in its own terminal.

```powershell
npm.cmd run dev:api
npm.cmd run dev:web
```

The frontend is at `http://127.0.0.1:3000`. Sign in with the configured demo token. The API is at `http://127.0.0.1:3001` by default. If you change `API_PORT`, set the same port as `TRUSTDESK_API_PORT` in the web process environment before web development or the production build.

| Endpoint      | Response                                                               |
| ------------- | ---------------------------------------------------------------------- |
| `GET /health` | HTTP 200 when the API is serving requests                              |
| `GET /ready`  | HTTP 200 after a PostgreSQL query succeeds, or HTTP 503 if unavailable |

Protected ticket and knowledge routes and the session endpoint accept `Authorization: Bearer <token>`. See the [API and retrieval guide](docs/API-AND-RETRIEVAL.md) for request examples, response shapes, demo authentication limits, and quarantine behavior.

For production-mode local smoke tests, run `npm.cmd run build`, then `npm.cmd run start:api` and `npm.cmd run start:web` in separate terminals.

## AI orchestration

The default `AI_PROVIDER=mock` runs the API without a hosted credential. For a synthetic connectivity check, configure `GEMINI_API_KEY` in your private environment and run `npm.cmd run ai:verify`. The [AI orchestration guide](docs/AI-ORCHESTRATION.md) describes credentials, endpoints, request limits, and the hosted-data boundary.

## Operational actions

The API supports `create_replacement_order` for eligible damaged items. A request enters `approval_required`. A reviewer approves or rejects it in a separate operation. An approved action can then execute and return a simulated replacement. See the [tool actions guide](docs/TOOL-ACTIONS.md) for API examples, policy boundaries, and an isolated workflow test.

## Evaluation

Run `npm.cmd run eval` to execute the official Airtribe cases locally with the mock provider. Run `npm.cmd run eval -- --dataset synthetic --provider gemini` only with a configured Gemini key and the independent synthetic dataset. The [evaluation guide](docs/EVALUATION-GUIDE.md) covers metrics, APIs, and exports. See the [measured evaluation summary](docs/EVALUATION-SUMMARY.md).

The [AI quality analysis](docs/AI-QUALITY-ANALYSIS.md) compares the baseline and updated runs and explains the recommendation-only referrals and safety citation boundary.

## Verification

Create the dedicated integration-test database once when using the sample Compose credentials. Substitute your configured `POSTGRES_USER` if you changed it.

```powershell
docker compose exec -T db createdb -U trustdesk trustdesk_test
npm.cmd run test
npm.cmd run lint
npm.cmd run format:check
npm.cmd run typecheck
npm.cmd run build
```

The integration tests deploy the checked-in migrations to randomly named schemas inside `trustdesk_test` and remove those schemas afterward. The development database is outside that cleanup. Use `npm.cmd run test:unit` for the suite that does not require PostgreSQL.

## Repository layout

| Path                       | Purpose                                                            |
| -------------------------- | ------------------------------------------------------------------ |
| `apps/api`                 | Express app, Prisma schema and migrations, seed command, and tests |
| `apps/web`                 | Next.js App Router application                                     |
| `docs`                     | Requirements audit, architecture, and implementation plan          |
| `scripts`                  | Acquisition script for the official data pack                      |
| `.reference/airtribe/data` | Local, ignored Airtribe fixtures and knowledge documents           |

See [requirements](docs/REQUIREMENTS.md), [architecture](docs/ARCHITECTURE.md), and the [implementation plan](docs/IMPLEMENTATION-PLAN.md).

TrustDesk is based on Airtribe’s [TrustDesk capstone case study](https://github.com/airtribe-projects/trustdesk-capstone). The case study, datasets, policies, and upstream scripts are obtained from Airtribe for local use.
