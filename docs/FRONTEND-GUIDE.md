# TrustDesk frontend

The Next.js App Router serves the support workspace. The Express API owns data access, model orchestration, policy, approval and execution. The interface uses shared React components, native controls and responsive CSS. No hosted frontend service or UI framework is required.

## Routes

| Route                               | Workflow                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| `/login`                            | Verify the configured demo token and establish a browser session                          |
| `/overview`                         | Ticket breakdown, approval workload and recent evaluations                                |
| `/tickets`                          | Search and filter by the latest successful category and priority across the inbox         |
| `/tickets/[id]`                     | Customer message, order and eligibility, triage, draft, citations and history             |
| `/knowledge`                        | Search ranked policy documents and inspect authorized evidence                            |
| `/actions`, `/actions/[id]`         | Filter and inspect requests, record a decision, execute or replay a simulated replacement |
| `/evaluations`, `/evaluations/[id]` | Inspect stored quality metrics, comparable runs and case outcomes                         |
| `/traces`, `/traces/[id]`           | Inspect persisted run metadata and tool decisions                                         |

## Session and API

`POST /api/session` verifies the operator’s token through the existing local API. It sets an eight-hour, host-only, HttpOnly cookie with SameSite Strict and Secure on HTTPS. Loopback HTTP supports local development. Sign-out clears the cookie. The Next proxy forwards the cookie as a bearer header only to the configured loopback backend. Browser mutations require an exact Origin and Host match with the request scheme. Explicit bearer clients retain their existing API access.

The client fetches same-origin JSON through one typed request helper, cancels obsolete reads, and sends inference requests only when an operator clicks. Failed inference preserves prior saved results and displays the latest error. Ticket-specific content and provider output render as text. Citations show trusted policy bodies only. The knowledge page uses full-text relevance for ordering and exposes no ingestion or trust controls.

The inbox and overview query the latest successful triage, independently of evaluation labels. The action list shows up to 100 recent requests per state. Traces can be searched by ticket or run ID and filtered by provider, run type or processing state. Evaluation history shows the latest 30 runs. Detail URLs remain available outside those windows. Evaluation cases from the official runner link to persisted trace records. Synthetic and regression cases show inline stage records with timings and safe error codes.

## Instructor walkthrough

1. Start PostgreSQL, the API with `AI_PROVIDER=mock`, and the web app using the commands in the [README](../README.md). Sign in using the configured demo token.
2. Open **Tickets**, find a verified damaged-item ticket within its historical return window, and select **Run AI triage**. Inspect its category, priority and run trace.
3. Select **Generate cited draft**. Open a cited policy and close it with Escape. The draft remains available after refresh, and **Copy draft** copies text for operator review.
4. Use **Request approval** on an approval-gated replacement recommendation. On the action page, verify the pending state before selecting **Approve**. Select the simulation confirmation, execute, then replay. Compare the recorded replacement ID before and after replay.
5. On a separate eligible ticket, request a replacement and reject it. Check the **Actions** status filter. A stale-tracking recommendation can be reviewed from a draft as manual follow-up.
6. Open **Evaluations**, select a stored run and expand a case. Local mock and live Gemini runs show their actual dataset, revision, model and request counts. The CLI in the [evaluation guide](EVALUATION-GUIDE.md) starts runs as needed.
7. Inspect a persisted **Agent trace**. Review its policy IDs, guardrail outcome and recorded tool decisions.

## Verification and limitations

```powershell
npm.cmd run test
npm.cmd run lint
npm.cmd run format:check
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:browser
```

The browser runner needs the `trustdesk_test` database described in the README, available loopback ports 3001 and 3030, and Microsoft Edge. Set `TRUSTDESK_BROWSER_CHANNEL` to `chrome` to use an existing Google Chrome installation. If using a custom API port, set `TRUSTDESK_API_PORT` consistently for the build and the browser runner. It launches the compiled services, migrates a temporary test schema, seeds synthetic operational records, and runs a local mock evaluation using an independent regression case. When available, the runner copies the persisted official mock summary and synthetic Gemini cases into the test schema for display checks. The test sends zero new Gemini requests. Screenshots are written under the ignored `.reference/frontend-qa/` directory. The runner removes the schema and stops its child processes.

The sidebar collapses on small screens, and data tables scroll inside labelled regions. Keyboard focus, form labels, textual statuses, semantic landmarks, a native policy dialog and reduced-motion styling support normal browser navigation.

The 10 December 2026 Edge run passed at 1440, 1024 and 390 pixels. It covered a stale session, inbox retry, draft persistence, keyboard citation inspection, an ambiguous request retry, pre-approval execution denial, approval, execution replay, separate rejection, knowledge search, persisted evaluation results and trace inspection. The isolated run recorded two reviews and one simulated replacement. Development retained zero actions, approvals and replacements.

The [QA report](QA-REPORT.md) covers the investigation and final test scope. The [isolated demo launcher](DEMO-GUIDE.md) starts with a freshly seeded workflow.

The application uses a shared demo actor. Separate reviewer identities and production authentication are outside this workspace. Evaluation launch stays in the CLI, replacement execution is a database simulation, and replies are available for copying.
