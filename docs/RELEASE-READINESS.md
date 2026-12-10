# Release readiness

## Scope

This release prepares TrustDesk for instructor assessment and review. The [requirements matrix](REQUIREMENTS.md) maps the Airtribe workflow, technical checklist, and deliverables to evidence. The [submission evaluation](EVALUATION-SUMMARY.md) retains the original baselines and measured reruns.

The application and local verification are ready. Public submission still depends on the owner approving publication, confirming any applicable credential rotation, opening the implementation PR, and recording the explainer. Hosted processing permission for the official pack has not been established.

## Verification

| Area                         | Release evidence                                                                                                                                                                                                                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Software tests               | 114 passed across 12 Vitest files, with zero failures or skips.                                                                                                                                                                                                                           |
| Static and dependency checks | ESLint, Prettier, API and web type checks, production builds, and Git whitespace check passed. npm audit reported zero vulnerabilities.                                                                                                                                                   |
| Production browser           | Edge passed the compiled workflow at 390, 1024, and 1440 pixels with zero browser runtime errors. The existing development installation also supplied persisted live results for comparison. No additional Gemini requests were made.                                                     |
| Clean installation           | Verified on the same Windows host from a fresh Git archive of the application checkpoint. Ran `npm ci --engine-strict`, fetched the exact Airtribe revision, ran the Python validator, and provisioned a separate disposable PostgreSQL 17 instance. No private configuration was copied. |
| Fresh database               | Prisma generation, all five migrations, and repeat seeding passed on the disposable instance. Verified identical seed counts, 114 tests, a production build, the official mock CLI evaluation, Edge, and isolated demo smoke. Removed the disposable PostgreSQL container.                |
| Development preservation     | Retained 84 traces, nine evaluation runs, 61 case results, one action, one approval, and one replacement. Demo smoke used a separate schema and kept that schema for inspection.                                                                                                          |
| Publication review           | Scanned eligible working files, the index, reachable commit trees, generated application code, and public browser assets. Findings were limited to the documented placeholder and loopback configuration in the public template. No private file contents were used.                      |

This was a clean checkout on an existing host with Docker and Edge installed. The release did not provision a new machine or use a hosted deployment.

## Publication inventory and permissions

- Publishable implementation includes the source workspaces, migrations, original synthetic fixtures, local verification scripts, manifests, the public configuration template, and the reviewed guides and evaluation summaries.
- The official case pack, local configuration, databases, generated binaries, browser screenshots, and working directories stay outside Git. The upstream Git tree is pinned and the acquisition script requires a clean checkout at that revision. A fresh online fetch passed. The supplied upstream tree has no license file or established redistribution permission.
- Root repository instructions and the generated workspace instructions remain local files. The implementation carries no project-wide licence. The owner can authorize a licence for original code separately from third-party materials.
- The browser verification images stay ignored. Synthetic portfolio candidates may be reviewed separately before approval to publish them.

## Proposed publication sequence

1. Confirm any needed local credential rotation and authorize the public repository. Create an empty GitHub repository so the local `main` can remain its baseline.
2. Push only `main` and `feat/trustdesk-capstone`. Set `main` as the default branch and verify the expected comparison from `main`.
3. Open a PR from `feat/trustdesk-capstone` to `main` and leave it open for assessment. Attach the repository and PR links to the submission after the instructor walkthrough has been recorded.
4. Keep restricted materials out of the repository and the recording unless their redistribution is authorized.

The expected PR title is **Build TrustDesk support operations capstone**. Describe the authenticated ticket and policy workflows, human approval and transactional replay, the isolated demo, and the separate software and model-evaluation evidence.

## Known limitations

TrustDesk uses one demo actor and in-process job orchestration. Replacement fulfillment is simulated. Drafts are grounded and extractive. The measured safety checks cover a small case set, and automated answer checks cover only specified requirements. Browser verification used Edge on Windows.
