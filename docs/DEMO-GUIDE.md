# Isolated instructor demonstration

The demo launcher creates a fresh PostgreSQL schema inside `trustdesk_test`, applies the checked-in migrations, and loads the permitted local reference pack. It runs the official evaluation with local mock inference, so the evaluation page has genuine persisted metrics at startup. Actions, approvals and replacements start empty.

## Prepare and start

Follow the [instructor quick start](../README.md#instructor-quick-start) for your shell. It covers the pinned reference pack, private token, Docker, Prisma client, dedicated `trustdesk_test` database, production build, and launcher. The demo performs its own migrations and seeding. Keep loopback ports 3042 and 3043 free.

Open `http://127.0.0.1:3043/login` and enter your configured demo token. The demo API is bound to loopback port 3042. Leave the demo terminal running. Ctrl+C stops its services. The launcher prints the new schema name and retains that schema for inspection. A new run always creates a new schema. Development data and the historical evaluation baselines stay in the configured development database.

For an optional startup check, use `npm.cmd run demo -- --smoke` in PowerShell or `npm run demo -- --smoke` on macOS or Linux. This verifies sign-in, the overview, and the completed local evaluation. The services stop after the checks, and the demo schema is retained.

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
