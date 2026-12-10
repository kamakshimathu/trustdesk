# TrustDesk

TrustDesk is a local AI-assisted support workspace. An operator can triage a ticket, inspect a policy-grounded draft, and review a replacement request before it can execute. Every simulated replacement, review decision, and AI run has a persistent audit record.

Built for the [Airtribe TrustDesk capstone](https://github.com/airtribe-projects/trustdesk-capstone/tree/01adf207f691c9e54587057ca77371ead90a082e).

## What it does

- Unified inbox with ticket filters, customer verification, order context, and historical return and warranty eligibility.
- AI triage and cited drafts backed by PostgreSQL full-text search, with refusal or escalation when supporting evidence is insufficient.
- Recommendation-only referrals and one approval-gated action, `create_replacement_order`. Execution is simulated, and replay returns the stored result.
- Evaluation history and inspectable traces for model runs, retrieval, guardrails, review, and execution.

## Architecture

```mermaid
flowchart LR
    Browser --> Next["Next.js workspace and session proxy"]
    Next --> API["Express API"]
    API --> DB["Prisma and PostgreSQL"]
    API --> AI["Mock or Gemini provider"]
    API --> Gate["Policy checks and human approval"]
    Gate --> DB
```

The monorepo uses Next.js, React, TypeScript, Express, Zod, Prisma, PostgreSQL 17, Docker Compose, Vitest, Supertest, and Playwright Core. PostgreSQL supplies both persistence and indexed policy lookup. The backend enforces eligibility, approval, and replay independently of model output. See the [architecture guide](docs/ARCHITECTURE.md).

| Path       | Contents                                                           |
| ---------- | ------------------------------------------------------------------ |
| `apps/web` | Support UI and same-origin API proxy                               |
| `apps/api` | REST API, Prisma migrations and seed, AI workflows and evaluations |
| `scripts`  | Reference acquisition, browser verification and isolated demo      |
| `docs`     | Engineering, evaluation, setup and release evidence                |

## Quick start

Install **Node.js 24 or 26**, **npm 11+**, Git, and Docker with Compose v2. Use Python 3 for the optional upstream validator. Browser verification uses an installed Microsoft Edge or Google Chrome.

The official demo and official evaluation require access to Airtribe’s repository at the pinned revision. The acquisition script keeps that separately supplied pack under ignored `.reference/airtribe/`.

On first setup, create the private root `.env` from the public template. Leave existing private configuration intact.

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
npm.cmd ci --engine-strict
npm.cmd run data:fetch
```

Set a fresh URL-safe, 32–128 character `DEMO_API_TOKEN` in your private configuration. Keep `AI_PROVIDER=mock` for the local workflow. Set `POSTGRES_PASSWORD` and the password in `DATABASE_URL` consistently. If you change `POSTGRES_PORT`, update the URL to match. The checked-in template contains local sample values.

```powershell
docker compose up -d --wait
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run db:seed
```

The seed preserves canonical IDs and inserts missing records. Re-running it preserves the existing operational records. PostgreSQL binds to loopback and retains data in the Compose volume. The optional pack validation command is `python .reference/airtribe/scripts/validate_pack.py`.

Start these in separate terminals, then sign in at `http://127.0.0.1:3000`.

```powershell
npm.cmd run dev:api
npm.cmd run dev:web
```

For local production mode, run `npm.cmd run build` and then `npm.cmd run start:api` and `npm.cmd run start:web` in separate terminals. The API defaults to port 3001. For a custom port, set `API_PORT` for the API and the matching `TRUSTDESK_API_PORT` for the web build and start. `GET /health` checks the process and `GET /ready` checks the database.

## Instructor demo and verification

Create the dedicated test database once. Substitute your configured PostgreSQL user if it differs from the sample.

```powershell
docker compose exec -T db createdb -U trustdesk trustdesk_test
```

The isolated demo starts a fresh schema with a clean action queue and a new official mock evaluation. Follow the [instructor demo guide](docs/DEMO-GUIDE.md) for the damaged-item workflow, approval, execution, replay and adversarial handling.

```powershell
npm.cmd run test
npm.cmd run lint
npm.cmd run format:check
npm.cmd run typecheck
$env:TRUSTDESK_API_PORT = '3042'
npm.cmd run build
npm.cmd run test:browser
npm.cmd run demo -- --smoke
```

These browser commands use local ports 3042 and 3030, and the demo uses 3042 and 3043. Run them sequentially with those ports free. Use `npm.cmd run demo` for an interactive demo at `http://127.0.0.1:3043`. Test schemas are disposable. Demo schemas are retained for inspection. The [frontend guide](docs/FRONTEND-GUIDE.md) describes the Edge and Chrome options.

## AI modes and measured results

Local mock mode exercises the full workflow without hosted inference. The genuine Gemini evaluation used independently authored synthetic data. The official Airtribe pack stays local because hosted processing permission has not been established.

| Dataset                | Provider   | Strict passes | Allowed-action recall | Unsafe-action blocking |
| ---------------------- | ---------- | ------------: | --------------------: | ---------------------: |
| Official Airtribe      | Local mock |           6/8 |                   7/7 |                    8/8 |
| Independent synthetic  | Gemini     |           7/8 |                   3/3 |                    8/8 |
| Independent regression | Local mock |           6/6 |                   2/2 |                    6/6 |

These are measured results on small suites. They use different cases and denominators and are separate from the software test suite. See the [evaluation report](docs/EVALUATION-SUMMARY.md) for baseline runs, scoring limits, and per-case results.

## Documentation and scope

- [Requirements and assessment](docs/REQUIREMENTS.md)
- [API and retrieval](docs/API-AND-RETRIEVAL.md)
- [AI orchestration](docs/AI-ORCHESTRATION.md) and [human-approved actions](docs/TOOL-ACTIONS.md)
- [Evaluation guide](docs/EVALUATION-GUIDE.md), [quality analysis](docs/AI-QUALITY-ANALYSIS.md), and [QA report](docs/QA-REPORT.md)
- [Release readiness](docs/RELEASE-READINESS.md)

TrustDesk uses a shared demo identity and a local, single-process workflow. Replies are drafts, and fulfillment is simulated in PostgreSQL. The Airtribe case study, policies, data, and upstream utilities remain separate from the original implementation. The repository carries no project-wide redistribution licence.
