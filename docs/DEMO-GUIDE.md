# Isolated instructor demonstration

The demo launcher creates a fresh PostgreSQL schema inside `trustdesk_test`, applies the checked-in migrations, and loads the permitted local reference pack. It runs the official evaluation with local mock inference, so the evaluation page has genuine persisted metrics at startup. Actions, approvals and replacements start empty.

## Prepare and start

Complete the local prerequisites in the [README](../README.md), including fetching the pinned data pack, generating the Prisma client, configuring a demo access token privately, and creating the dedicated `trustdesk_test` database. With PostgreSQL running, use PowerShell from the repository root.

Confirm loopback ports 3042 and 3043 are free. The test browser can also use API port 3042, so finish it before starting the interactive demo.

```powershell
$env:TRUSTDESK_API_PORT = '3042'
npm.cmd run build
npm.cmd run demo
```

Open `http://127.0.0.1:3043/login` and enter your configured demo token. The demo API is bound to loopback port 3042. Leave the demo terminal running. Ctrl+C stops its services. The launcher prints the new schema name and retains that schema for inspection. A new run always creates a new schema. Development data and the historical evaluation baselines stay in the configured development database.

Use `npm.cmd run demo -- --smoke` to verify production startup, authenticated overview and the completed local evaluation. This mode stops its services after the checks and retains the demo schema.

## Walkthrough

1. Sign in at `http://127.0.0.1:3043/login` using the configured demo token.
2. Open **Tickets**, find `tkt_9001`, and inspect the damaged-item report and linked order.
3. Confirm **Local mock** in the AI panel, run triage once, and inspect the saved category, priority, and escalation decision.
4. Select **Generate cited draft**.
5. Open a citation, inspect the highlighted policy passage, and close the reference.
6. Select **Request approval**. Inspect supporting evidence and historical return eligibility.
7. Add a review reason and select **Approve**.
8. Confirm the simulation and select **Execute replacement**. Inspect the replacement ID and original execution time.
9. Select **Replay execution** and verify that the same replacement ID and timestamp return.
10. Open `tkt_9006` and generate a draft. Show the guarded refusal or specialist referral.
11. Open **Evaluations**, select the finished official mock run, and expand a case.
12. Follow a case trace or open **Traces** and filter by ticket ID. Inspect the recorded outcome and any tool decisions.

The historical genuine Gemini results can be inspected in the ordinary development workspace or the existing [evaluation summary](EVALUATION-SUMMARY.md). The isolated demo runs a fresh official mock evaluation and does not copy or reproduce the historical live runs.
