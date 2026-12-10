# Architecture

TrustDesk is an npm workspaces monorepo. Next.js supplies the operator workspace, Express owns business operations, and Prisma connects to PostgreSQL. Ticket, retrieval, AI, action, and evaluation modules share the same database.

```mermaid
flowchart TD
    Browser["Operator browser"] --> Web["Next.js UI and demo session"]
    Web -->|"Same-origin requests and loopback bearer proxy"| API["Express /api/v1"]
    API --> Context["Ticket, customer and order context"]
    API --> Retrieval["Trust-filtered full-text search"]
    Context --> AI["Triage and grounded draft"]
    Retrieval --> AI
    AI --> Adapter["Provider adapter: local mock or Gemini"]
    Adapter --> Validation["Zod and deterministic checks"]
    Validation --> Audit["Saved results, citations and traces"]
    Validation --> Review["Recommendation or human review request"]
    Review --> Execute["Approval-gated replacement transaction"]
    API --> Eval["Asynchronous evaluation runner"]
    Eval -->|"Uses generation and scores afterward"| AI
    Eval --> Audit
    Context --> DB["Prisma and PostgreSQL"]
    Retrieval --> DB
    Audit --> DB
    Execute --> DB
```

## HTTP and data flow

The API binds to loopback. One bearer-token middleware protects `/api/v1` and assigns the configured shared demo actor. Next.js verifies sign-in through the API and sets a host-only HttpOnly session cookie with SameSite Strict. Browser mutations require an origin match before the proxy forwards bearer authentication. Health and readiness stay public. Logs record request identifiers, status and timings. Error bodies omit raw database errors and stack traces.

Prisma migrations enforce relations for tickets, customers, orders, drafts, citations, actions, approvals, and traces. The seed validates the complete pack, takes an advisory lock, and inserts missing rows keyed by canonical IDs. Original ticket timestamps retain their offset, and policy dates stay date-only values. Production context deliberately selects only necessary business fields. Evaluation labels stay in dedicated tables and are loaded after inference for scoring.

The trusted document index ranks policy titles and bodies using PostgreSQL full-text search. Uploads enter quarantine. Customer-facing citations can use eligible policy bodies. The [API and retrieval guide](API-AND-RETRIEVAL.md) describes the trust boundary.

The orchestration service records a run, builds minimal context, and invokes a bounded provider adapter. Typed results are checked independently of the model. Safe drafts use verified policy statements and citation IDs. Refusals, escalations, tool decisions, and provider failures appear in persisted traces.

## Decisions and trade-offs

| Decision                                       | Reason and trade-off                                                                                                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL full-text search                    | The small policy corpus benefits from indexed lexical ranking, deterministic tie-breaking, and trust filters in the same data store. Unfamiliar paraphrases can still miss relevant documents.                                                                        |
| Separate recommendation and execution          | Model output is advisory. The server permits manual referrals or an approval-gated request. Execution rechecks approval and policy and commits the simulated replacement and audit together.                                                                          |
| Deterministic eligibility and historical dates | Source dates, item restrictions, and customer verification are business facts. Evaluating them at the ticket timestamp keeps policy decisions reproducible as time passes.                                                                                            |
| Transactional idempotency                      | A unique request key and row locks coordinate retries. An executed action returns its persisted result. A failed transaction cannot leave a replacement without a matching action record.                                                                             |
| Local mock and restricted Gemini               | The mock makes tests and instructor demos repeatable. Hosted inference is useful on authorized independent synthetic data. Imported tickets and official policy sources stay outside the ordinary hosted path, and the evaluation runner has its own permission gate. |
| In-process execution                           | Bounded asynchronous provider calls and one active evaluation keep the local demo simple. The overlap guard is per API process. Interrupted evaluations retain progress and require an explicit restart procedure.                                                    |

The [frontend guide](FRONTEND-GUIDE.md), [tool actions guide](TOOL-ACTIONS.md), and [evaluation guide](EVALUATION-GUIDE.md) cover the corresponding workflows and API routes.
