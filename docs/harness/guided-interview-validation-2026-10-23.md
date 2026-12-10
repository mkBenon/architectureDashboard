# Guided interview validation — 23–24 October 2026

The main assistant now hosts run-owned guided interviews. New UI tasks ask one adaptive question at a time, retain unknowns and immutable answer history, and wait for explicit recap confirmation before drafting. Existing API clients and saved runs retain blocking clarification behavior. Migration 2 adds the transcript table; no working database, model configuration, feature flag or deployment was changed.

## Checks

| Command / check | Result |
|---|---|
| `npm test` | 241 passed, zero failures or skips; includes 51 harness checks |
| `npm run build` | Frontend/server typechecks and production build passed |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5494 npm run test:harness:browser` | 10 passed against an isolated mock API/worker/database |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5496 npm run test:playwright -- tests/e2e/navigation.spec.ts tests/e2e/workbench.spec.ts` | 31 passed against a separate database with the harness disabled |
| `git diff --check` | Passed |
| Visual inspection | Mobile light and desktop dark inspected; selector/status overlap and collapsed transcript at short window heights corrected |

Harness checks cover recap confirmation, optional and blocking unknowns, corrections and inherited successor answers, renewed topics after new context, cumulative budgets, strict interview output, scoped evidence retrieval, idempotent/atomic replies, stale request/version and actor/project rejection, cancellation, evidence changes both before and after command acceptance, and a complete BRS → FRS → HLA → QA interview chain. Two tests terminate actual child workers after generation and after the interview boundary; recovery retains exactly one assistant question and one charged model call. Existing artifact governance and crash-recovery checks remain in the suite.

Browser checks cover successive replies, an answer beginning with “Prepare”, unknowns, recap confirmation, a disconnected correction submission retaining its text, reload, explicit task selection, browser back navigation, proposal review and human Apply, revision feedback, stale-source rebasing, SSE replay, and light/dark layouts at 390, 800 and 1600 pixels. Layout assertions verify that the task selector and status do not overlap and the reply box is visible.

## Configured-model smoke review

Two synthetic BRS interviews used the unchanged configured `gpt-5.6-luna` model in a separate temporary database:

- **Known answer:** the specialist asked for the missing business problem. A synthetic answer supplied the affected customers, evidence, scope, owner and intended outcome. The next turn reused those facts and returned a recap with optional gaps and no blockers. No proposal existed until the explicit draft command. The draft then passed domain validation and remained pending review, with zero Apply actions. Three calls used 32,002 tokens.
- **Unknown answer:** the same missing business problem was explicitly deferred. The next turn returned a blocked recap with the unknown retained, no repeated question, and no proposal. Two calls used 17,184 tokens. This scenario used the final interview adapter with scoped read tools available.

Manual inspection of the recap and proposed requirements confirmed reuse of the synthetic scope, owner and price-transparency outcome, explicit unknown metrics and mappings, and preserved human approval boundaries. This is a bounded smoke review, not a new semantic-quality benchmark or release decision. Default enablement remains subject to the existing outcome-grading gate.

## Evidence

Saved evidence is under ignored `data/harness-guided-interview-20261023/`: full test/build logs, browser results and screenshots, run transcripts and manifests, live draft changes, and the blocked-unknown recap. All facts in the live smoke tests are synthetic. The temporary validation servers are stopped after verification.
