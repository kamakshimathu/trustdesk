# TrustDesk

TrustDesk is a local AI-assisted support workspace. An operator can triage a ticket, inspect a policy-grounded draft, and review a replacement request before it can execute. Every simulated replacement, review decision, and AI run has a persistent audit record.

Built for the [Airtribe TrustDesk capstone](https://github.com/airtribe-projects/trustdesk-capstone/tree/01adf207f691c9e54587057ca77371ead90a082e).

<a name="quick-start"></a>

## Instructor quick start

The isolated demo runs entirely in local mock mode. **No paid AI service, Gemini API key, Claude subscription, or ChatGPT subscription is required.**

Install **Node.js 24.x or 26.x**, **npm 11+**, Git, and a running Docker Engine with **Docker Compose v2** that supports `up --wait`. Compose starts PostgreSQL 17. Use either shell below from a parent directory where you want the clone.

### Windows PowerShell

```powershell
git clone --branch feat/trustdesk-capstone --single-branch https://github.com/kamakshimathu/trustdesk.git
Set-Location trustdesk
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
node -p "require('node:crypto').randomBytes(32).toString('base64url')" | Set-Clipboard
```

Paste the generated token into `DEMO_API_TOKEN` in the private root `.env`. Set `AI_PROVIDER=mock`, leave `GEMINI_API_KEY` blank, and keep the PostgreSQL values consistent with `DATABASE_URL`. The local template defaults already match. Keep the token private and use it to sign in.

```powershell
npm.cmd ci --engine-strict
npm.cmd run data:fetch
docker compose up -d --wait
npm.cmd run db:generate
docker compose exec -T db createdb -U trustdesk trustdesk_test
$env:TRUSTDESK_API_PORT = '3042'
npm.cmd run build
npm.cmd run demo
```

### macOS or Linux

```sh
git clone --branch feat/trustdesk-capstone --single-branch https://github.com/kamakshimathu/trustdesk.git
cd trustdesk
if [ ! -e .env ]; then cp .env.example .env; fi
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
```

Copy the token from your local terminal into `DEMO_API_TOKEN` in the private root `.env`. Set `AI_PROVIDER=mock`, leave `GEMINI_API_KEY` blank, and keep the PostgreSQL values consistent with `DATABASE_URL`.

```sh
npm ci --engine-strict
npm run data:fetch
docker compose up -d --wait
npm run db:generate
docker compose exec -T db createdb -U trustdesk trustdesk_test
export TRUSTDESK_API_PORT=3042
npm run build
npm run demo
```

Run `createdb` once per PostgreSQL instance. Replace `trustdesk` after `-U` if you changed `POSTGRES_USER`. Keep `DATABASE_URL` pointed at the regular database. The launcher selects `trustdesk_test` itself, applies migrations and seed data in a fresh schema, and runs a local mock evaluation.

Open **http://127.0.0.1:3043/login** and sign in with the token you generated. Keep the demo terminal running. Ctrl+C stops the demo services. Follow the [instructor walkthrough](docs/DEMO-GUIDE.md).

The demo and the official evaluation require access to the [pinned Airtribe reference pack](https://github.com/airtribe-projects/trustdesk-capstone/tree/01adf207f691c9e54587057ca77371ead90a082e). The fetch script stores it in the ignored `.reference/airtribe/` directory. Windows clean-checkout verification passed, including the isolated demo, and **all 114 automated tests passed** for the verified release. The macOS and Linux commands are provided as equivalents and have not been tested end to end. See [release verification](docs/RELEASE-READINESS.md#verification).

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

## Optional development and verification

- **Regular database and app:** Run `npm run db:migrate` and `npm run db:seed` to prepare your regular database. Seed reruns preserve canonical IDs and existing operational records. In separate terminals, run `npm run dev:api` and `npm run dev:web`, then open `http://127.0.0.1:3000/login`. The regular API defaults to port 3001. Use a fresh web terminal or set `TRUSTDESK_API_PORT` to 3001 if you previously set it for the demo. For regular production mode, build with the matching API port, then use `npm run start:api` and `npm run start:web`.
- **Automated tests:** After generating Prisma and creating `trustdesk_test`, run `npm test`. Use `npm run lint`, `npm run format:check`, and `npm run typecheck` for static checks.
- **Automated browser verification:** Install Microsoft Edge or Google Chrome. Prepare the regular database with `npm run db:migrate` and use the same `TRUSTDESK_API_PORT` for the production build and `npm run test:browser`. The browser runner uses port 3030 for the frontend and defaults to Edge. With Chrome, set `$env:TRUSTDESK_BROWSER_CHANNEL = 'chrome'` in PowerShell or `export TRUSTDESK_BROWSER_CHANNEL=chrome` in a POSIX shell. Stop the demo first if both use API port 3042. See the [frontend guide](docs/FRONTEND-GUIDE.md#verification-and-limitations).
- **Upstream pack validation:** With Python 3 installed, run `python .reference/airtribe/scripts/validate_pack.py` on Windows or `python3 .reference/airtribe/scripts/validate_pack.py` on macOS/Linux.

For the npm commands above, Windows PowerShell can use `npm.cmd`. The [demo guide](docs/DEMO-GUIDE.md#prepare-and-start) also describes the optional startup smoke check.

## Troubleshooting

| Symptom                                                 | What to check                                                                                                                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docker cannot connect                                   | Start Docker Desktop or the Docker Engine, then retry `docker compose up -d --wait`.                                                                                                                                         |
| PostgreSQL authentication failed                        | Verify `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` match `DATABASE_URL`. Percent-encode reserved characters in URL credentials. If using an existing Docker volume, use the credentials it was initialized with. |
| `trustdesk_test` already exists                         | Skip `createdb`. The launcher creates a fresh schema in the existing test database.                                                                                                                                          |
| Reference pack download failed                          | Check network access and permissions for the pinned Airtribe revision, then retry `npm run data:fetch`. The official demo and official evaluation need that pack.                                                            |
| A port is already in use                                | Free demo ports 3042 and 3043. Browser verification also needs 3030. If PostgreSQL port 5432 is occupied, choose a free `POSTGRES_PORT` and update `DATABASE_URL` to match.                                                  |
| Demo stops at the production build or local ports stage | Set `TRUSTDESK_API_PORT=3042` using your shell’s syntax, rebuild, and rerun the demo. The frontend proxy target is set at build time.                                                                                        |
| Browser automation cannot launch                        | Install Edge or Chrome and select the installed channel. A normal browser is sufficient for the interactive demo.                                                                                                            |
| Prisma fails on Linux                                   | Check OpenSSL, zlib, libgcc, and the C library for your distribution. See [Prisma’s system requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements#linux-runtime-dependencies).                        |

## AI modes and measured results

Local mock mode exercises the full workflow without hosted inference. The genuine Gemini evaluation used independently authored synthetic data. Historical Gemini results are available in the report and are not recreated automatically by the demo. The official Airtribe pack stays local because hosted processing permission has not been established.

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
