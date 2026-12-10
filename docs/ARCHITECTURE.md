# Architecture

TrustDesk is an npm workspaces monorepo with an Express modular monolith, a separate Next.js application, and one PostgreSQL service. The API keeps HTTP bootstrap, environment validation, database setup and ingestion separate. Ticket, retrieval, agent, action and evaluation modules share the same database and transaction boundary.

## Data and ingestion

Prisma migrations define PostgreSQL tables and foreign keys. Canonical customer, order, ticket, policy, tool and evaluation IDs are primary keys. Order items use the order ID and their zero-based source position. A composite foreign key ensures a ticket’s optional order belongs to its customer. Source dates use PostgreSQL `date`. Original ticket timestamps retain both the absolute instant and the original ISO text with its offset.

The seed command parses JSON, JSONL and Markdown metadata and validates required fields, unique keys and references before writing. It acquires a transaction-level advisory lock and inserts missing records in dependency order. A failed seed rolls back in full. An immutable seed can be rerun without overwriting runtime records. Evaluation expectations live in dedicated ticket expectation and case tables. The shared ticket-context projection selects runtime fields explicitly and excludes customer names, email addresses and evaluation data.

Draft citations link to policy IDs. Actions have unique idempotency keys and persistent approval and execution state. A replacement links uniquely to an action and to an order item. Execution revalidates policy and approval, locks the action row, and commits the replacement plus execution audit in one transaction.

## HTTP and operation

The API binds to localhost. Liveness checks the HTTP process, while readiness issues a bounded PostgreSQL query. Each request receives a server-generated identifier. Logs contain the identifier, status, duration and event name. Error responses use stable codes and omit raw database errors and stack traces. SIGINT and SIGTERM stop intake, drain active requests and disconnect the database.

One bearer-token middleware protects the `/api/v1` router and supplies a demo actor ID. Next verifies sign-in through that middleware and stores a host-only HttpOnly session cookie. The same-origin proxy checks the origin on browser mutations and forwards the session as a bearer header to the loopback API. Health and readiness remain public.

The test suite provisions unique schemas in a dedicated PostgreSQL test database. It deploys the actual migrations and uses original synthetic fixtures.

The authenticated workspace read models provide inbox search and paging, latest persisted triage and drafts, overview counts, action history and recent traces. They preserve the existing mutation contracts. The browser builds a stable request key from the ticket, source draft, order and SKU. PostgreSQL remains the authority for approval, eligibility and idempotency. See the [frontend guide](FRONTEND-GUIDE.md) for the page and test inventory.

AI submissions are guarded per ticket and stage in the local API process. The browser keeps the operation locked through its persisted refresh and cancels obsolete reads. Provider metadata reports whether the configured provider may process the current ticket. Hosted inference rejects imported tickets and excludes official policy IDs and source paths. Review evidence uses the request's original draft and current authorization of cited documents.

## Knowledge retrieval

The additive knowledge migration records trust status and reason, retains source fields, and records the demo actor for future uploads. The seed and API uploader share a write lock. The API treats uploads as quarantined until a future review workflow assigns policy authority. The pinned reference classifies trusted sources by canonical ID and source path.

PostgreSQL ranks eligible policies with an English full-text expression over weighted titles and bodies, backed by a partial GIN index. Lookup accepts text as a parameter and sorts tied scores by document ID. The internal services can assemble ticket context or retrieve evidence directly. The raw search uses the same configured schema as Prisma. The [API and retrieval guide](API-AND-RETRIEVAL.md) describes the trust boundary.

## AI orchestration

The orchestration service opens a run record, projects minimal business facts, and awaits a bounded provider outside any database transaction. Gemini and mock transports share a structured response boundary. Local safety rules intercept unsafe tickets and keep private fields out of model context. Drafts render validated whole policy statements, and the backend validates recommendations independently. Final results and trace updates are transactional. Action review and execution are separate services invoked by authenticated routes. The evaluation runner invokes the same generation and safety functions in an independent read-only workflow for operational data. Expected labels are queried only after both stages finish. Run progress and case scores are committed together. PostgreSQL admits one queued or running evaluation across this database. See the [evaluation guide](EVALUATION-GUIDE.md).
