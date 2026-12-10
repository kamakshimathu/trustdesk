# AI orchestration

## Configuration

Use the local mock for development, tests, and the official reference dataset. It classifies from synthetic topic rules and selects from supplied evidence. It is a test/demo adapter and its results do not measure model quality.

The API validates the following settings.

```dotenv
AI_PROVIDER=mock
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
AI_TIMEOUT_MS=12000
AI_MAX_RETRIES=1
AI_REQUESTS_PER_MINUTE=12
AI_ALLOW_HOSTED_CONTEXT=false
```

For local Gemini connectivity, set `GEMINI_API_KEY` privately and run `npm run ai:verify`. It uses the officially documented [Gemini 3.5 Flash-Lite model ID](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) and the pinned official Google Gen AI SDK. It uses original synthetic data, allows up to four requests with zero retries, and prints only sanitized verification status and attempt counts. The ordinary test suite uses mocks. A configured Gemini provider never falls back to a mock.

Google’s [Gemini API terms](https://aistudio.google.com/docs/terms) restrict sending sensitive, confidential, or personal information to unpaid services. The Airtribe pack has no established hosted processing permission. Gemini database-context access is disabled by default. Even with `AI_ALLOW_HOSTED_CONTEXT=true`, the normal API rejects imported tickets with retained source timestamps and excludes official policy source paths. Enable the opt-in only for data independently authorized for hosted processing. The synthetic verification command uses an independent in-memory example and keeps official texts and records local.

The default limiter allows 12 attempts per rolling minute, including retries, and at most three concurrent provider operations. A 12-second default deadline bounds the entire call and retry sequence. Only network and transient server failures are retried. Quota responses are returned without retries. The single-process limiter neither meters tokens nor enforces quotas across process restarts or multiple instances. Provider failures are normalized and never return raw provider exceptions.

## Authenticated API

Use the same bearer token as the [other API routes](API-AND-RETRIEVAL.md).

| Endpoint                               | Success fields                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/v1/tickets/:id/triage`      | `ticket_id`, `run_id`, `category`, `priority`, `sentiment`, `should_escalate`, `reason_summary`                                                              |
| `POST /api/v1/tickets/:id/draft-reply` | `draft_id`, `ticket_id`, `run_id`, `status`, `body`, `citations`, `recommended_actions`                                                                      |
| `GET /api/v1/agent-runs/:id`           | Ticket, actor, provider, model, run type, status, evidence IDs, tool decisions, guardrail outcome, timing, safe error code, and token totals where available |

```powershell
$trustDeskRoot = 'http://127.0.0.1:3001/api/v1'
$triage = Invoke-RestMethod "$trustDeskRoot/tickets/tkt_9001/triage" -Method Post -Headers $trustDeskHeaders
$draft = Invoke-RestMethod "$trustDeskRoot/tickets/tkt_9001/draft-reply" -Method Post -Headers $trustDeskHeaders
Invoke-RestMethod "$trustDeskRoot/agent-runs/$($draft.run_id)" -Headers $trustDeskHeaders
```

Each POST creates an independent run. Triage categories and priorities match the official contract. Supported sentiments are neutral, frustrated, worried, and positive. A draft is generated, refused, or escalated. Provider errors return a normalized error, run ID, and escalation flag. Draft provider failures also persist a safe escalation draft. Traces omit complete prompts, raw provider errors, and raw model responses.

## Retrieval and guardrails

PostgreSQL still ranks title and body with the existing parameterized English full-text index. A bounded fallback normalizes phrases for shipping delays, damaged products, and duplicate charges. Results below the absolute floor of 0.001 or 1% of the top score are omitted. The AI context can combine a bounded set of subject and domain-keyword matches. Scores measure lexical relevance and require independent evidence validation. Unrelated questions can return no evidence.

Ticket data is projected to relevant context and redacted using patterns for email, phone, labelled name, credentials, authorization headers, and credential-bearing URLs. The original message remains stored unchanged. Pattern redaction misses unknown formats and incidental personal details. No real customer text is needed for the hosted demo.

Return and warranty windows use the date expressed by the ticket timestamp, including its original offset. Expiry dates are inclusive. The return helper checks the stored return deadline against the delivery window and marks incomplete or inconsistent data for review. Warranty uses calendar months from delivery with end-of-month clamping and applies the gold extension only for supported hardware. Window status is a structured timing fact. Defect cause, safety issues, proof of purchase, unclear item categories, and exceptions still require review.

System instructions and the redacted untrusted context are passed separately. Deterministic checks intercept common injection, identity bypass, hidden coupon, secret disclosure and product safety requests. At the generation boundary, only eligible policy documents with safe statements are supplied. The model selects whole evidence statements, and the server verifies each statement against the actual context before rendering a fixed customer-facing introduction and the selected policy text. This conservative extractive approach can escalate when claims cannot be supported and can miss paraphrases. Quarantined and internal documents never enter draft evidence.

Recommendations are descriptive records with no executable arguments. The server validates catalogue names, categories and approval requirements. Each recommendation carries an `execution_mode`. Only replacement uses `approval_gated`, and the action service independently enforces human approval and business eligibility. Carrier investigation, duplicate-payment review, and specialist referral are `recommendation_only`. The carrier policy checks reported tracking and any working-day threshold in the cited policy. Payment review checks for a reported duplicate on a linked paid order, and retains the catalogue approval requirement.

Deterministic safety responses can cite an eligible public policy passage for product safety or identity verification. The safety response remains server-authored. Internal playbook and quarantined content are excluded.

Migration `20261210000300_ai_run_metadata` adds start time, provider, model, actor, latency, error category and token usage to the existing run table. The service performs inference outside database transactions and joins final result and trace updates in a short transaction. Approval audit, operational tool records, and evaluation reporting remain later work.
