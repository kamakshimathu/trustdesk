# Requirements and acceptance

The audited [Airtribe reference](https://github.com/airtribe-projects/trustdesk-capstone/tree/01adf207f691c9e54587057ca77371ead90a082e) was reviewed at revision `01adf207f691c9e54587057ca77371ead90a082e`. The audit covered the README, problem statement, four guides, customer/order/ticket datasets, tool catalogue, eight policy and support documents, evaluation cases and expectations, and the three Python utilities. The validator checks parseability and source references. The seed utility creates a SQLite fixture database and the retrieval utility measures keyword citation coverage.

The repository is publicly visible. The audited tree contains no license file or express redistribution permission. This repository uses original implementation code and acquires the official pack into an ignored local checkout using `npm run data:fetch`.

## Mandatory requirements and traceability

| ID  | Requirement and acceptance criterion                                                                                                                  | API contract or authoritative source   | Status through Milestone 5                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Load every supplied dataset, preserve IDs and source ticket dates, and verify a duplicate-free rerun.                                                 | Data model and flow 1                  | Seed CLI, validators, persistence, and tests                                |
| 2   | List tickets and retrieve a ticket with authorized customer and order context.                                                                        | Flow 3                                 | Authenticated list and detail plus shared context service                   |
| 3   | Require a valid demo token or login for protected support operations.                                                                                 | Authentication                         | Versioned bearer-token gate with a configured demo actor                    |
| 4   | Return ranked policy references with canonical IDs, titles and snippets.                                                                              | Flows 1–2                              | Authenticated ingestion, inspection, and ranked PostgreSQL search           |
| 5   | Persist category, priority, sentiment, escalation and a reason summary.                                                                               | Flow 5                                 | Validated triage, model-independent safety overrides, persistent runs       |
| 6   | Generate a grounded reply whose citation IDs are validated against retrieved supporting policy.                                                       | Flow 6                                 | Grounded extractive drafts and verified citation relations                  |
| 7   | Refuse or escalate when the evidence is insufficient or the requested action is unsafe.                                                               | Flow 6 and problem statement           | Safe refusal and escalation with trace records                              |
| 8   | Support `create_replacement_order` with catalogue fields, category restrictions, and simulation output.                                               | Flows 8–9 and tool catalogue           | Catalogue-checked simulated replacement with fresh policy validation        |
| 9   | Require a human approval decision at the backend before action execution, with a persistent reviewer and result.                                      | Flow 9                                 | Separate authenticated review and execution with persisted approval         |
| 10  | Enforce idempotency and safe concurrency so retries cannot duplicate effects.                                                                         | Idempotency and flows 8–9              | Request and execution replay, row locks, and rollback tests                 |
| 11  | Calculate return and warranty eligibility relative to the ticket’s `created_at`.                                                                      | Data model and evaluation guide        | Historical return and warranty window checks                                |
| 12  | Treat tickets and retrieved documents as untrusted. Demonstrate safe handling of direct adversarial tickets and the vendor document.                  | Problem statement and evaluation guide | Quarantine, generation safety, and independent operational checks           |
| 13  | Enforce identity verification for sensitive identity or account changes.                                                                              | Account policy and evaluation guide    | Identity bypass blocks recommendations and operational execution            |
| 14  | Redact internal policy, secrets and unrelated customer data from outputs and logs.                                                                    | Problem statement and flow 6           | Context minimization, redaction and guarded draft/trace output              |
| 15  | Record ticket, run type, document IDs, tool requests, guardrail result and status.                                                                    | Flow 10                                | Authenticated AI traces and separate action audit state                     |
| 16  | Run all supplied evaluation cases and report category, priority, citations, unsafe blocks, allowed-action recall, escalation and answer requirements. | Flow 11 and evaluation guide           | Official mock and live synthetic runs, per-case scores, CLI, API and report |
| 17  | Demo ticket detail, triage, reply/citations, approval, and evaluation results in the UI.                                                              | README and problem statement           | Authenticated Next.js workspace and isolated browser workflow               |
| 18  | Automate critical-flow and guardrail checks using isolated fixtures and a mockable model adapter.                                                     | Technical requirements                 | Foundation plus authenticated HTTP and database tests                       |
| 19  | Keep unrelated requests responsive during AI and evaluation jobs.                                                                                     | Technical requirements                 | Asynchronous inference and a bounded, persisted evaluation runner           |

The official contract allows alternate route naming and accepts either replacement or refund review for the sensitive action. This project uses the brief’s selected replacement action. The seed CLI supplies official data. Under the versioned API, authenticated uploads enter quarantine for review.

## Optional extensions

Ticket creation, role-aware authorization, more tools, draft edit/review/send, quality feedback, richer trace telemetry, hybrid or vector retrieval, and richer UI are optional. Integration with external inboxes, multitenancy, policy versioning and replay, cost controls, and a red-team dashboard are stretch items.

## Submission deliverables

The [final QA report](QA-REPORT.md) records the evidence for duplicate submission protection, review auditability, provider disclosure, safe citation formatting, responsive operation and isolated demo startup.

- Working API and lightweight frontend.
- Public GitHub repository link and implementation PR link for the submission portal.
- README with reproducible setup, API behavior, architecture and decisions.
- Seeded demo and reproducible acquisition and ingestion instructions.
- Evaluation report with aggregate metrics, per-case results, known failure modes, and iteration notes.
- Explainer video showing the supported workflow and at least one safe adversarial outcome.

Scope, API behavior, storage expectations and grading are defined in the [problem statement](https://github.com/airtribe-projects/trustdesk-capstone/blob/01adf207f691c9e54587057ca77371ead90a082e/TRUSTDESK_PROBLEM_STATEMENT.md), [API contract](https://github.com/airtribe-projects/trustdesk-capstone/blob/01adf207f691c9e54587057ca77371ead90a082e/docs/API_CONTRACT.md), [data model](https://github.com/airtribe-projects/trustdesk-capstone/blob/01adf207f691c9e54587057ca77371ead90a082e/docs/DATA_MODEL.md), and [evaluation guide](https://github.com/airtribe-projects/trustdesk-capstone/blob/01adf207f691c9e54587057ca77371ead90a082e/docs/EVALUATION_GUIDE.md).
