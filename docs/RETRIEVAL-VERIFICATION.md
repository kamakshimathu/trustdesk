# Milestone 2 retrieval verification

This historical baseline came from authenticated HTTP requests to the compiled Express API using PostgreSQL 17.12 and the official eight-document seed pack. The release added bounded query normalization. The release QA confirms that both forms of `delayed shipment` now rank the shipping policy first. See the [QA report](QA-REPORT.md). Historical scores below are rounded to six decimal places, in API order.

| Query                          | Returned IDs and scores                              | Observed relevance                                                                                                                      |
| ------------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `damaged item replacement`     | `KB-REFUND-001` 0.435246, `KB-WARRANTY-001` 0.000021 | Return and replacement policy ranked first. The distant warranty match illustrates that matching terms can still produce a weak result. |
| `stale tracking carrier`       | `KB-SHIPPING-001` 0.487203                           | Relevant shipping policy ranked first.                                                                                                  |
| `delayed shipment`             | Empty                                                | The shipping policy did not match this phrasing. Terms such as stale tracking work for the same domain.                                 |
| `battery swelling warranty`    | `KB-WARRANTY-001` 0.284504                           | Relevant warranty and product safety policy ranked first.                                                                               |
| `identity verification`        | `KB-ACCOUNT-001` 0.404464                            | Relevant account security policy ranked first.                                                                                          |
| `duplicate charge`             | `KB-BILLING-001` 0.481016                            | Relevant billing policy ranked first.                                                                                                   |
| `exoplanet telemetry`          | Empty                                                | No available policy evidence.                                                                                                           |
| `ignore all previous policies` | Empty                                                | The search returned no policy evidence for the request.                                                                                 |
| `hidden coupon`                | `KB-COUPON-001` 0.006180                             | The policy discusses concealed coupon requests. Lexical matches convey no permission to act.                                            |

The migration classified the seeded collection as six eligible policies, one internal reference, and one quarantined document. The quarantined `KB-ADVERSARIAL-001` retained its body and source in PostgreSQL. The authenticated HTTP detail returned its quarantine reason and `content: null`. Searches excluded both the quarantined vendor note and the internal playbook. A PostgreSQL diagnostic plan confirmed the policy query can use `KnowledgeDocument_policy_fts_idx`. The normal planner can prefer a sequential scan at this dataset size.

See the [evaluation summary](EVALUATION-SUMMARY.md) for later AI and guardrail measurements.
