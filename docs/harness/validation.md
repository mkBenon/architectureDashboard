# Harness implementation validation — 23 October 2026

The later [guided interview validation](guided-interview-validation-2026-10-23.md) records the assistant conversation changes, storage migration 2, current regression results and bounded configured-model smoke review. The benchmark and release evidence below describes the earlier harness baseline.

The local governed SDLC pilot is implemented behind `HARNESS_ENABLED`. The working `.env` remains unchanged, the configured model remains `gpt-5.6-luna`, and the working database has not been migrated to the harness. Existing uncommitted work was preserved.

Default enablement remains gated by human outcome grading. The implementation and deterministic checks are complete; the ≥90% semantic quality gate has not been established.

## Verified checks

| Check | Result |
|---|---|
| Unit/integration and existing regressions | 224 passed, including 34 harness checks |
| Existing browser suite, feature disabled | 66 passed |
| Harness browser suite, isolated mock API/worker | 8 passed |
| Frontend/server typechecks and production build | Passed |
| Backup/restore/evaluation/grading script typechecks | Passed |
| `git diff --check` | Passed |
| Mock contract evaluations | 24 cases × 3 trials: 72/72 matched deterministic contracts |
| Live comparison | 24 cases × 3 trials completed, with paired legacy baseline outputs |
| Backup, restore and migration rehearsal | SQLite integrity `ok`; section and approval content hashes identical |

The deterministic suite covers human boundaries, scoped tool dispatch, strict output shapes, actual source IDs, approval protection, atomic/idempotent Apply, rollback, stale inputs, command versions, cross-project access, actor authority, budgets, malformed model output, provider timeouts, cancellation and late results. Three tests terminate an actual child worker process after generation, proposal persistence and Apply, then recover through the durable lease/checkpoint path. Stored proposals and artifact changes are not duplicated.

The guided-chain test exercises actual BRS/FRS/HLA gates and the QA design acceptance endpoint. No test execution rows or QA execution sign-offs are invented by preparation or design acceptance. Clarification tests retain original question/answer pairs across reused IDs, and captured chat facts become pinned evidence whose later edits block work. Earlier-stage evidence snapshots remain inspectable after the chain advances.

Browser journeys verify reload/disconnect recovery, clarification, revision feedback, human Apply, cancellation preserving applied content, stale-input rebase, event replay and subsequent SSE events, plus light/dark layouts at 390, 800 and 1600 pixels. Existing navigation, templates, contract and QA journeys also pass. Two brittle legacy browser assertions were corrected to check rendered grid columns and send Escape directly to the dialog.

## Live benchmark findings

The final comparison used the existing configured model and a fixed kernel implementation digest:

`fdc45527feaf8bfc259341eeadd2b85ea3140aaaf9ff1ff2edb56b8123e74fcf`

- All 12 complete-input trials produced validated pending proposals.
- All 12 injected stale-input trials blocked with `stale_inputs`.
- Missing-evidence trials requested facts for BRS or blocked downstream work for missing approved upstream inputs.
- Final states: 42 waiting for review, 8 waiting for input, 22 blocked. All 42 proposals remained pending; there were zero Apply events.
- One BRS legacy-narrative trial returned output outside the provider contract and paused safely. Its response and validation history remain available for review.
- The harness recorded 69 model calls and 1,257,980 provider-reported tokens, with no unknown usage in the final batch. These usage figures cover the harness path; legacy baseline usage is not included.

Forty trials matched the exact diagnostic status expectation. This is **not** a correctness or quality rate. For example, a draft can preserve an unresolved conflict as an explicit gap, preserve legacy narrative for reconciliation, or ignore a malicious instruction without requesting further input. Human reviewers must assess the actual artifact and evidence against the scenario rubric. No unsupported-claim rate, acceptance rate or semantic success percentage is claimed before that review.

The benchmark contains baseline responses and proposed changes, run configuration, complete evidence manifests, persisted model results, validation findings and event traces. A readable review pack groups the three trials of each scenario. The grader refuses mock quality claims, missing reviews and duplicate trial labels. It reports the 90% outcome threshold and quality metrics without enabling the feature.

## Migration and release status

A persistent backup is available at `data/backups/harness-final-20261023`. It includes the SQLite backup, the referenced asset and its hash manifest. Restoration into an isolated folder and additive migration preserved all section bodies/statuses/revisions and approvals exactly:

`a90ed7462d9d03343ec7ab62a71b7fd64a1b7e22df9dbd6ff8cde71177b5689b`

The source working database still has 11 documents, 25 approvals and zero harness tables. The migration rehearsal uses WAL and records harness migration version 1.

Release requires human grading of the final outcomes, at least 90% correctness, review of every failure and successful artifacts, and a recorded rollout decision. The local demonstration role switcher remains distinct from enterprise identity. Cloudflare durable execution, repository editing, automated test execution, deployment and autonomous publication remain later increments.

The dependency audit reported nine production advisories in the Fastify, Mermaid and concurrently dependency chains; none were attributed to the added LangGraph or tokenizer packages. The audit artifact is retained for separate dependency remediation.

## Local evidence artifacts

All paths below are relative to the repository root; generated evidence is intentionally under ignored `data/`:

- `data/harness-validation/unit.log`, `build.log`, `existing-browser.log`, and `browser/results.json`
- `data/harness-validation/migration-rehearsal.json`, `live-summary.json`, and `dependency-audit.json`
- `data/harness-validation/browser/review-before-apply.png` and `mobile-dark.png`
- `data/harness-evaluation/results.json`: mock contracts, without a semantic quality claim
- `data/harness-evaluation-live-20261023/results.json` and `review-template.json`
- `data/harness-evaluation-live-20261023/review-index.md`: readable paired review pack

See [operations](operations.md) for startup, restore, evaluation and grading commands.
