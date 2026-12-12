# Tool actions

TrustDesk simulates one local business operation, `create_replacement_order`. Authenticated users can request, review, execute, and inspect the operation. An AI draft can provide a recommendation and an audit link. The provider has no operational functions or approval capability.

## Requests and eligibility

The server validates the tool against the seeded catalogue. The replacement tool has medium risk, needs approval, and permits refund and warranty categories. A request must supply the ticket ID and an order ID, SKU, short reason, and opaque idempotency key. An optional `draft_id` must identify a generated draft for the same ticket, with a successful draft run, a persisted approval-required replacement recommendation, and eligible evidence. The request body rejects extra approval, actor, and state fields.

For routine execution, the ticket must report actual damage, the ticket and customer must own a delivered order, and the SKU must identify one order line. If there is more than one item, the ticket must identify the affected item. A recent conflicting or escalated triage blocks the request. The backend checks the return window against the original ticket’s calendar date, including its source offset. Final-sale items, unsupported or ambiguous claims, identity bypass and flagged security or safety requests require review outside routine replacement. Warranty drafts can still be generated. The execution path checks historical warranty timing and refers in-window warranty claims for specialist review because the current records cannot establish a verified manufacturing defect. The workflow provides no manager exception or post-window goodwill route.

## Lifecycle and APIs

All endpoints require the shared demo bearer token. Actors are recorded from the server auth context. A shared token represents one actor and offers neither reviewer separation nor production authorization.

| Method and path                         | Behavior                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/tool-actions`             | Creates an `approval_required` action and returns 201. An identical replay returns 200.                              |
| `POST /api/v1/tool-actions/:id/approve` | Records reviewer, approval and time. Returns 200 and creates no replacement.                                         |
| `POST /api/v1/tool-actions/:id/reject`  | Records reviewer, rejection and time. Returns 200 and creates no replacement.                                        |
| `POST /api/v1/tool-actions/:id/execute` | Revalidates approval, source facts and recommendation link. Returns 200 with the simulated result or a stable error. |
| `GET /api/v1/tool-actions/:id`          | Returns the action, safe payload, review, execution audit and result.                                                |
| `GET /api/v1/tickets/:id/tool-actions`  | Returns the latest 100 actions for that ticket.                                                                      |

Responses wrap one record in `{ action }` or a list in `{ actions }`. Request and review JSON bodies are limited to 8 KiB. Approve and reject accept an optional `reason`. Execute accepts no claim fields. Body and query validation use the standard error envelope. Unknown tickets and actions return 404. An unavailable tool returns 422. Conflicts and policy denials return 409, including `APPROVAL_REQUIRED`, `ACTION_REJECTED`, `INVALID_ACTION_STATE`, `ORDER_MISMATCH` and `IDEMPOTENCY_CONFLICT`.

`approval_required` can transition to `approved` or `rejected`. Rejected is terminal. Approved can transition to `executed`, which is terminal. A repeat of the same review returns the original decision and reason. Opposite decisions conflict. A failed execution leaves an approved action retryable and records a safe failure code and attempt time where persistence is available. A replay of completed execution returns the existing result.

## Database consistency

The action idempotency key is globally unique. A replay must match the authenticated requester, ticket, tool, draft link, order, SKU, and normalized reason. The source ownership relationship is checked on replay. A conflicting use of the same key returns 409. Concurrent creation uses a conflict-safe insert backed by the unique index.

Approval, rejection and execution take a PostgreSQL row lock on the action. The executor revalidates the catalogue and source facts within the transaction and takes shared locks on the corresponding source rows. The replacement row, success state, result and execution actor commit together. Existing unique constraints restrict each action to one review and one replacement. A database check requires an execution timestamp and result on newly written executed rows. A transaction failure after insertion rolls back the replacement and action state. These guarantees apply to this database-backed simulation. Separate idempotency keys create separate reviewable actions because the reference policy does not define a cross-request duplicate rule for an order line.

The action audit includes source ticket and optional draft, safe payload, requester, policy basis, review decision and reviewer, attempt and execution times, executor, result, and safe failure category. AI recommendations remain in their own run trace. Order and ticket data are read only in this workflow.

## Reproduce the isolated workflow

With the dedicated `trustdesk_test` database available:

```powershell
npm.cmd run db:generate
npm.cmd test -w @trustdesk/api -- test/actions.integration.test.ts -t "runs the operational workflow"
```

This test uses HTTP requests to an ephemeral application server and a fresh PostgreSQL schema. It prints status and replacement counts for ticket inspection, mock recommendation, action request, denial before approval, approval, execution, replay, rejection and an ineligible request.

The compiled API was also verified with synthetic fixtures in a temporary `trustdesk_test` schema. Ticket inspection and the mock recommendation each returned 200. The remaining steps produced the following results.

| Step                              | HTTP | Persisted outcome                         |
| --------------------------------- | ---: | ----------------------------------------- |
| Unauthenticated request           |  401 | Denied                                    |
| Request replacement               |  201 | `approval_required`                       |
| Execute before approval           |  409 | Zero replacements                         |
| Approve                           |  200 | `approved`, zero replacements             |
| Execute                           |  200 | `executed`, result persisted              |
| Execute again                     |  200 | Same result, one replacement total        |
| Inspect action                    |  200 | Stored action and result                  |
| Reject a separate action          |  200 | `rejected`                                |
| Execute rejected action           |  409 | Zero replacements for the rejected action |
| Request outside the return window |  409 | No action created                         |

For manual API exploration, follow the [authentication instructions](API-AND-RETRIEVAL.md#authentication) to set `$trustDeskHeaders` and `$trustDeskApi`. The following example creates an action using the locally seeded demo. Use a new key for an intentional new request.

```powershell
$replacementRequest = @{
  ticket_id = 'tkt_9001'
  tool_name = 'create_replacement_order'
  payload = @{
    order_id = 'ord_5001'
    sku = 'BG-AIRPODS-01'
    reason = 'Reviewing the reported item damage.'
    idempotency_key = 'demo-tkt9001-replacement-v1'
  }
} | ConvertTo-Json -Depth 4
$requested = Invoke-RestMethod "$trustDeskApi/tool-actions" -Method Post -Headers $trustDeskHeaders -ContentType 'application/json' -Body $replacementRequest
$actionUrl = "$trustDeskApi/tool-actions/$($requested.action.action_id)"

# On a fresh request, this returns 409 APPROVAL_REQUIRED.
Invoke-WebRequest "$actionUrl/execute" -Method Post -Headers $trustDeskHeaders -SkipHttpErrorCheck

Invoke-RestMethod "$actionUrl/approve" -Method Post -Headers $trustDeskHeaders
$first = Invoke-RestMethod "$actionUrl/execute" -Method Post -Headers $trustDeskHeaders
$replay = Invoke-RestMethod "$actionUrl/execute" -Method Post -Headers $trustDeskHeaders
$first.action.result.replacement_id -eq $replay.action.result.replacement_id
```
