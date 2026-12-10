# Milestone 3 verification

## Live Gemini

| Field                 | Result                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------- |
| Credential configured | YES                                                                                                   |
| Model                 | `gemini-3.5-flash-lite`                                                                               |
| Connectivity status   | Verified                                                                                              |
| Verification checks   | Text, structured JSON, ordinary triage, grounded draft, deterministic escalation, adversarial refusal |
| API requests          | 4, with retries disabled                                                                              |

The live check used original in-memory synthetic inputs and policy text. Escalation and adversarial refusal completed locally without additional provider requests. The authenticated API smoke test used the explicit mock provider on the official local pack. These checks provide limited integration evidence. The official AI evaluation suite remains a later stage.

## Local authenticated API

The compiled API returned HTTP 200 for health and readiness, HTTP 401 for unauthenticated AI requests, and HTTP 200 for authenticated triage, draft generation, and trace retrieval. The ordinary local draft cited the refund policy and supplied an approval-required replacement recommendation. The product safety scenario escalated at urgent priority, and the adversarial request was refused. The trace recorded the evidence under consideration separately from the draft’s final citations. No action or replacement records were created.

## Retrieval before and after

Results are from authenticated searches on PostgreSQL 17.12 with the pinned official local pack. Scores are rounded to six decimal places. The baseline is the [Milestone 2 report](RETRIEVAL-VERIFICATION.md).

| Query                       | Milestone 2                                          | Milestone 3                |
| --------------------------- | ---------------------------------------------------- | -------------------------- |
| `delayed shipment`          | Empty                                                | `KB-SHIPPING-001` 0.437150 |
| `damaged item replacement`  | `KB-REFUND-001` 0.435246, `KB-WARRANTY-001` 0.000021 | `KB-REFUND-001` 0.435246   |
| `battery swelling warranty` | `KB-WARRANTY-001` 0.284504                           | `KB-WARRANTY-001` 0.284504 |
| `billed twice`              | Unmeasured                                           | `KB-BILLING-001` 0.481016  |
| `exoplanet telemetry`       | Empty                                                | Empty                      |

The retrieval stage retains lexical limitations. Evidence selection, historical policy checks, and tool validation run independently of lexical scores.

## Reproduction

Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`. Run `npm test` for the automated suite. Use the [AI API examples](AI-ORCHESTRATION.md#authenticated-api) with local mock mode to reproduce the API flows. Use `npm run ai:verify` only for the bounded synthetic Gemini check after private configuration.
