# Implementation plan

| Stage                             | Work                                                                                                                                                        | Exit evidence                                                                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1. Foundation                     | Audit the reference, initialize branches, scaffold the apps, migrate PostgreSQL, validate and load the official pack.                                       | Official validator passes, repeat seeds keep stable counts, endpoints respond, tests and builds pass.                               |
| 2. Ticket and retrieval workflows | Completed demo authentication, ticket and context services, document ingestion, quarantine and PostgreSQL full-text search.                                 | Contract tests cover access and data exposure. The retrieval report records actual official-pack results.                           |
| 3. Triage and drafts              | Implemented structured Gemini and mock output, trace persistence, grounded drafts, refusal and escalation.                                                  | Mocked end-to-end checks show successful and refused drafts, correct trace links, and responsive unrelated requests.                |
| 4. Approval and safety            | Implemented backend-gated replacement simulation, persistent approval and rejection, transactional idempotency, and independent security and policy checks. | Automated tests cover duplicate and concurrent requests, unauthorized approval attempts, source-based dates, and adversarial input. |
| 5. Evaluation and reporting       | Implemented the runner, persisted reports and isolated official mock and Gemini synthetic runs. The dashboard reads stored evaluation records.              | Reports cover the supplied cases and the synthetic suite, and authenticated users can retrieve run progress and case outcomes.      |

Milestone 6 adds the authenticated support workspace, the staff views of persisted evaluation and trace records, and an isolated production-build browser test. See the [frontend guide](FRONTEND-GUIDE.md) for the route inventory and walkthrough.

Milestone 7 covers interaction reliability, hosted data boundaries, accessible evidence inspection, evaluation deltas, trace filtering and repeatable local demonstration. The [QA report](QA-REPORT.md) records change rationale and verification.

Release verification adds a clean-install check, a final [assessment matrix](REQUIREMENTS.md), and the [publication plan](RELEASE-READINESS.md).

The evaluation runner compares results after production workflows return. Keep the official expected labels and per-case answers outside runtime model inputs. Prioritize the acceptance criteria in the requirements matrix before pursuing optional features.
