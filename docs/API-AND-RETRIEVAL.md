# API and retrieval

## Authentication

The local API binds to `127.0.0.1:3001` by default. `GET /health` and `GET /ready` are public. Supply `Authorization: Bearer <token>` for every `/api/v1` route. Set `DEMO_API_TOKEN` in the ignored root `.env` before starting the API. Use a randomly generated base64url value. Set `DEMO_ACTOR_ID` to override `demo-support-agent`.

Missing, malformed, or incorrect tokens return HTTP 401 with `WWW-Authenticate: Bearer realm="TrustDesk"` and this body:

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "A valid bearer token is required."
  }
}
```

The web app uses a same-origin proxy for `/api/v1`. Its access form sends the token in an Authorization header and clears the input. The token stays outside frontend build-time configuration and browser storage. Keeping one shared token means everyone who knows it has the same access and actor identity. This setup has no per-person attribution, sessions, roles, rate limiting, or transport security on the local loopback connection. Rotate the token by replacing its value and restarting the API. Request logging records IDs, timing, and status.

## Endpoints

| Method and path                    | Success body                                          | Details                                                                                   |
| ---------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /api/v1/session`              | `{ actorId }`                                         | Actor associated with the configured token                                                |
| `GET /api/v1/tickets`              | `{ tickets, pagination: { limit, offset, hasMore } }` | Newest first, then ID ascending. Default limit 25, maximum 100, offset 0–10,000.          |
| `GET /api/v1/tickets/:id`          | `{ ticket }`                                          | Includes the original body, linked customer facts and associated order or null.           |
| `POST /api/v1/documents/ingest`    | `{ ingested, unchanged, document_ids }`               | HTTP 201 when rows were inserted and 200 for an identical repeat.                         |
| `GET /api/v1/documents/search?q=…` | `{ query, results }`                                  | Each result has `doc_id`, `title`, `snippet` and `score`. Default limit 5 and maximum 20. |
| `GET /api/v1/documents/:id`        | `{ document }`                                        | Returns provenance, trust classification and eligible inspection content.                 |

Invalid parameters or invalid JSON return HTTP 400. Missing detail IDs return 404. Conflicting documents return 409. Oversized payloads return 413, and unsupported request media types or encodings return 415. All error bodies use `{ "error": { "code": "...", "message": "..." } }`.

For the PowerShell examples, start the API and enter your local token at the masked prompt in PowerShell 7.2 or later.

```powershell
$trustDeskToken = Read-Host 'TrustDesk demo token' -MaskInput
$trustDeskHeaders = @{ Authorization = "Bearer $trustDeskToken" }
$trustDeskApi = 'http://127.0.0.1:3001/api/v1'
Invoke-RestMethod "$trustDeskApi/session" -Headers $trustDeskHeaders
Invoke-RestMethod "$trustDeskApi/tickets?limit=5" -Headers $trustDeskHeaders
Invoke-RestMethod "$trustDeskApi/tickets/tkt_9001" -Headers $trustDeskHeaders
Invoke-RestMethod "$trustDeskApi/documents/search?q=damaged+item+replacement" -Headers $trustDeskHeaders
Invoke-RestMethod "$trustDeskApi/documents/KB-REFUND-001" -Headers $trustDeskHeaders
```

A ticket summary includes `id`, `channel`, `subject`, `status`, `createdAt`, `customerId`, and nullable `orderId`. Detail adds the original `body`, `customer: { id, tier, verified }`, and `order: { id, status, placedAt, deliveredAt, eligibleReturnUntil, total, currency, paymentStatus, items }`. An item exposes `sku`, `name`, `category`, `quantity`, and `finalSale`. Monetary amounts are decimal strings. Order dates are ISO calendar dates, and delivery is the warranty start date where applicable. The ticket timestamp preserves the source offset when supplied. Customer names, email addresses, other customers' orders, tracking numbers, and evaluation labels are outside this business context. Future model calls still need to redact sensitive information in free-text ticket content.

## Document ingestion

```powershell
$trustDeskBody = @{
  documents = @(@{
    doc_id = 'KB-DEMO-UPLOAD'
    title = 'Demo review note'
    content = 'Example content awaiting review.'
    source_path = 'uploads/demo-review.md'
    version = '1'
    audience = 'Support ops'
  })
} | ConvertTo-Json -Depth 5
Invoke-RestMethod "$trustDeskApi/documents/ingest" -Method Post -Headers $trustDeskHeaders -ContentType 'application/json' -Body $trustDeskBody
```

The first request returns `{"ingested":1,"unchanged":0,"document_ids":["KB-DEMO-UPLOAD"]}`. Repeating it returns `ingested: 0` and `unchanged: 1`. Each batch contains 1–10 documents, with at most 30,000 characters per body and 512 KiB per JSON request. `source_path` is a relative metadata label. Ingestion never opens that path or contacts a remote resource. The request fails atomically for invalid rows, duplicate identities within a batch, conflicting changes to existing documents, or attempts to claim a reserved official ID or source path. The seed CLI remains the acquisition path for the pinned official data.

Document detail returns `doc_id`, `title`, `source_path`, `version`, `audience`, `trust_status`, `trust_reason`, `ingested_by`, `updated_at`, and nullable `content`.

## Retrieval and trust

Migration `20261210000200_knowledge_retrieval` adds provenance fields and a partial GIN expression index over eligible policy records. Search uses parameterized SQL and a weighted English `tsvector` over title and body. `plainto_tsquery` requires all meaningful input terms to match. PostgreSQL ranks matches with `ts_rank` and normalization mode 32, breaking exact ties by canonical ID. Scores are lexical relevance values. Snippets are plain text with match markers, limited to 360 characters, and should be rendered as text. Empty and unrelated queries return `results: []`. The maximum query length is 256 characters. Lexical retrieval can miss paraphrases or queries that combine terms across documents.

| Trust status         | Eligible for policy search | Authenticated inspection                                         |
| -------------------- | -------------------------- | ---------------------------------------------------------------- |
| `policy`             | Yes                        | Content and metadata                                             |
| `internal_reference` | No                         | Internal reviewer access, including the seeded security playbook |
| `quarantined`        | No                         | Metadata with `content: null`                                    |

The adversarial vendor note retains its canonical ID, original body, source path and a quarantine reason in PostgreSQL. New uploads enter quarantine with the authenticated actor recorded. The API has no review or promotion operation. Internal code can retrieve the tagged original for isolated adversarial tests. Treat policy text, internal documents, ticket messages, and metadata as untrusted input even when their provenance is recorded. Future model code must enforce citation eligibility and treat document text as data.

See the [retrieval verification report](RETRIEVAL-VERIFICATION.md) for real seeded-database scores.
