# Isolated instructor demonstration

The demo launcher creates a fresh PostgreSQL schema inside `trustdesk_test`, applies the checked-in migrations, and loads the permitted local reference pack. It runs the official evaluation with local mock inference, so the evaluation page has genuine persisted metrics at startup. Actions, approvals and replacements start empty.

## Prepare and start

Complete the local prerequisites in the [README](../README.md), including fetching the pinned data pack, generating the Prisma client, configuring a demo access token privately, and creating the dedicated `trustdesk_test` database. With PostgreSQL running, use PowerShell from the repository root.

```powershell
$env:TRUSTDESK_API_PORT = '3042'
npm.cmd run build
npm.cmd run demo
```

Open `http://127.0.0.1:3043/login` and enter your configured demo token. The demo API is bound to loopback port 3042. Leave the demo terminal running. Ctrl+C stops its services. The launcher prints the new schema name and retains that schema for inspection. A new run always creates a new schema. Development data and the historical evaluation baselines stay in the configured development database.

Use `npm.cmd run demo -- --smoke` to verify production startup, authenticated overview and the completed local evaluation. This mode stops its services after the checks and retains the demo schema.

## Walkthrough

1. Open **Tickets** and find `tkt_9001`. Confirm the AI panel shows **Local mock**. Run triage once and review its result.
2. Generate a cited draft. Open the policy reference, inspect the supporting passage, and return to the draft.
3. Request replacement approval. Review the source citation and historical eligibility before recording a decision. Approve, confirm, and execute.
4. Replay execution and verify that the replacement ID and original execution timestamp are the same.
5. Inspect an adversarial ticket such as `tkt_9006`. Show the refusal or specialist referral and its guardrail trace.
6. Open **Evaluations** and inspect the persisted local mock result. Expand a case or follow a linked official trace.

The historical genuine Gemini results can be inspected in the ordinary development workspace or the existing [evaluation summary](EVALUATION-SUMMARY.md). The isolated demo runs a fresh official mock evaluation and does not copy or reproduce the historical live runs.
