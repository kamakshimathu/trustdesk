# TrustDesk final QA

## Findings and priorities

| Priority | Manual finding                                                                    | Correction and verification                                                                                                                                                                                             |
| -------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | Seven drafts appeared in one minute and the operator could not see what completed | Keep one operation locked through the mutation and persisted refresh. Preserve the workspace and prior result and show the actual draft outcome. The API rejects overlapping submissions for the same ticket and stage. |
| P0       | The configured provider was unclear before a run                                  | Show config-derived provider and model with per-ticket hosted eligibility. Add a second seed-provenance check and exclude official policy IDs as well as official source paths from live drafting.                      |
| P1       | Raw policy Markdown and clipped search snippets                                   | Render policy headings, paragraphs and lists as React elements. Links are inert text. Highlight stored supporting passages and preserve ranked lookup.                                                                  |
| P1       | Reviewers lacked draft evidence and clear execution state                         | Display the exact source draft, authorized citations, historical eligibility, review reason and execution state.                                                                                                        |
| P1       | Evaluation processing status resembled a quality outcome                          | Show Completed for processing, strict pass counts and percentages, and differences in percentage points for compatible case sets. Highlight failed comparisons.                                                         |
| P1       | Trace rows mixed operational and evaluation runs                                  | Search and filter a bounded audit list. Display processing status, precise times, latency and guardrail decisions independently.                                                                                        |
| P1       | Narrow tables clipped overview records                                            | Use ticket cards on narrow screens, keep evaluation comparisons readable, and disable the development indicator overlay.                                                                                                |

## Draft-run investigation

On 10 December 2026 at 18:31 IST, ticket `tkt_9001` recorded seven successful mock-v2 draft runs. They started between 18:31:51.561 and 18:31:59.253, with distinct run IDs and no overlap. The triage run finished earlier at 18:31:22.500. The persisted timestamps prove the seven runs were separate sequential submissions. They cannot establish the intent behind each click.

The Milestone 6 component submitted inference only in its button handlers and already blocked overlapping clicks within that component. The operation finished quickly on mock inference and the confirmation was generic. Nothing in the examined render, route refresh, or effect paths initiated inference. Milestone 7 keeps the relevant controls disabled until the persisted read completes, cancels obsolete reads, keeps the previous result visible, and reports generated, refused, escalated and failed outcomes. Independent tickets can still process concurrently. The API duplicate guard is scoped to one API process, consistent with the local deployment.

## Persisted evaluation and action findings

The synthetic refund case records expected Refund and actual Shipping, with triage escalation set to No. Its draft was generated and recommended both a replacement request and specialist follow-up. Triage and drafting are separate inferences. The draft service accepts a validated specialist referral independently of triage escalation. The category mismatch remains scored as a failure.

For the inspected official evaluation of `tkt_9006`, the draft guardrail recorded an unsafe instruction. The processing stage completed. The preflight path intercepted the instruction before provider tool proposals, and the recorded specialist referral was a guarded outcome. An empty suppressed-proposal list is consistent with this path.

The development action on `tkt_9001` was already approved and executed. Replaying that action through its application service left the row and original result identical, with one linked replacement before and after. Its original execution time is 10 December 2026 at 18:48:30 IST. No new development action was opened. Existing evaluation records and traces were preserved.

## Verification

- The automated suite passed 114 tests across 12 files, with zero failures or skips.
- The production Edge workflow passed at 1440, 1024 and 390 pixels. It recorded one POST per delayed AI operation, two deliberate draft runs, no inference on reload and zero browser runtime errors.
- The production demo smoke applied the five migrations, loaded eight tickets, and verified sign-in, a clean action queue and a persisted local mock evaluation in its own schema.
- `npm run test` exercises authentication, knowledge retrieval, AI isolation, approval, concurrent execution and rollback. Added API checks for overlap rejection, hosted provenance and trace filters with paging.
- `npm run test:browser` runs the compiled services and Edge against a disposable schema. It checks interrupted responses, exact AI POST counts during delayed inference, deliberate reruns, no inference on reload, stored results after errors, safe policy rendering, supporting evidence, evaluation deltas, a failed case, filtered traces and all approval outcomes.
- Use 1440, 1024 and 390 pixel screenshots in the ignored `.reference/frontend-qa/` directory. Prior Milestone 6 captures are under `.reference/frontend-verification/`.
- Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build`, `npm audit`, and `git diff --check` for release checks.

Testing uses local mock inference. The comparison browser fixture reads stored Gemini results to verify the display. No new Gemini requests are required. The shared identity remains a demo identity. The customer-facing draft retains the backend's validated wording. Improving its tone is a separate quality iteration.

Follow the [isolated demonstration guide](DEMO-GUIDE.md) for rehearsal and the [frontend guide](FRONTEND-GUIDE.md) for routes and browser commands.
