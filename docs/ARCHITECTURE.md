# Architecture

TrustDesk is an npm workspaces monorepo with an Express modular monolith, a separate Next.js application, and one PostgreSQL service. The API keeps HTTP bootstrap, environment validation, database setup and ingestion separate. Future ticket, retrieval, agent, action and evaluation modules can share the same database and transaction boundary.

## Data and ingestion

Prisma migrations define PostgreSQL tables and foreign keys. Canonical customer, order, ticket, policy, tool and evaluation IDs are primary keys. Order items use the order ID and their zero-based source position. A composite foreign key ensures a ticket’s optional order belongs to its customer. Source dates use PostgreSQL `date`. Original ticket timestamps retain both the absolute instant and the original ISO text with its offset.

The seed command parses JSON, JSONL and Markdown metadata and validates required fields, unique keys and references before writing. It acquires a transaction-level advisory lock and inserts missing records in dependency order. A failed seed rolls back in full. An immutable seed can be rerun without overwriting runtime records. Evaluation expectations live in dedicated ticket expectation and case tables. Future ticket-context queries should explicitly select runtime fields and keep evaluation data outside model prompts and public responses.

Draft citations link to policy IDs. Actions have unique idempotency keys and persistent approval and execution state. A replacement links uniquely to an action and to an order item. Later execution must validate policy and approval, claim one action and create its replacement within a transaction.

## HTTP and operation

The API binds to localhost. Liveness checks the HTTP process, while readiness issues a bounded PostgreSQL query. Each request receives a server-generated identifier. Logs contain the identifier, status, duration and event name. Error responses use stable codes and omit raw database errors and stack traces. SIGINT and SIGTERM stop intake, drain active requests and disconnect the database.

The test suite provisions a unique schema in a dedicated PostgreSQL test database. It deploys the actual migration to that schema and uses original synthetic fixtures.

## Planned runtime design

Use PostgreSQL full-text search for policy retrieval. Apply audience and trust rules before creating customer-facing citations. The model adapter will use validated structured outputs and run behind a service boundary that supplies a test double. The backend will enforce permissions, approval, identity verification and policy eligibility using the ticket’s creation time. Long-running AI and evaluation operations will use persistent run status and bounded asynchronous execution, with the frontend polling for results.
