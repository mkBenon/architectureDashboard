# Project chat validation — 26 October 2026

Project chat is implemented as an optional workspace mode behind `HARNESS_ENABLED`. It adds a server-derived project assessment, durable project conversation, background coordination, explicit interview/discussion/revision modes, and adjacent task/artifact review. The existing working `.env`, configured model, and working database were not changed. All verification used isolated synthetic projects.

## Acceptance coverage

- Separate BRS/FRS progress, approved-work preservation, existing-task adoption, explicit competing-task selection, standards prerequisites, and earliest unfinished stage selection.
- The full BRS → FRS → HLA → QA design chain, with real synthetic Apply and approval decisions at each boundary. No test execution or QA sign-off is fabricated by design acceptance.
- Durable Pause/Resume, queued-work fencing, pause during generation, storage reopen, background continuation, authorized role handoff, changed authenticated roles, and forged-role rejection.
- General discussion during interviews without changing verified answers, provider failures, expired discussion leases, bounded retries, stale evidence recovery, and stable progress projection identities.
- Project switching through the app, saved drafts and reply bindings, review restoration on reload, failed sends, and idempotent retry after a server-accepted response is lost and the browser reloads.
- Light/dark layouts at 390, 800, and 1600 pixels, with no horizontal overflow. Screenshots were inspected to verify that Project chat and proposal review share the wide layout and stack on mobile.

## Checks run

| Command | Result |
| --- | --- |
| `npm test` | 256 passed; zero failures or skips. |
| `node --import tsx --test tests/project-chat.test.ts tests/harness.test.ts` | 66 passed, including 15 project-chat checks. This final targeted run includes the explicit validation milestone. |
| `npm run build` | Frontend/server typechecks and production build passed. |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5497 npm run test:harness:browser` | 16 passed against the isolated mock API/worker/database. |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5499 npm run test:playwright -- tests/e2e/navigation.spec.ts tests/e2e/workbench.spec.ts` | 31 passed against a separate database with the harness disabled. |
| `node --import tsx tmp/project-chat-live-smoke.ts` | Two bounded calls using the existing `gpt-5.6-luna` configuration passed on an isolated synthetic project. |
| `git diff --check` | Passed. |

Browser commands used explicit output/report paths under `/private/tmp/project-chat-validation`. The test servers used API ports 5498/5500 and web ports 5497/5499; the regular application was not reconfigured.

The configured-model smoke produced exactly one blocking BRS scope question. Its discussion answer correctly identified that approved structured BRS content and lead approval were needed before FRS, and kept QA design separate from execution, UAT, and release. This is a bounded smoke check, not a full live-model chain or quality benchmark.

## Issues resolved during verification

- Corrected stylesheet precedence so Project chat occupies the wider primary pane, with the existing review surface adjacent.
- Accepted the application's server-injected `actorRole` field in strict chat/interview schemas while continuing to derive authority from authenticated identity.
- Preserved command idempotency keys and reply bindings across reloads, including a lost accepted response.
- Scoped review state to its project so navigation cannot carry a previous project's review into another project.
- Changed harness commands to acquire SQLite's writer reservation before reading. A concurrent API/worker run exposed the previous deferred read-to-write lock-upgrade race; the writer-contention regression and final browser suite pass with the fix.

## Evidence and operation

Logs, browser result JSON, configured-model smoke output, and six responsive/theme screenshots are saved in ignored `data/project-chat-validation-20261026/`. The synthetic SQLite databases were kept outside the working data directory. Temporary verification servers were stopped after the checks.

Enable the existing local harness and run the API, worker and web UI with matching environment, then select **Project chat → Start guided work**. See [operations](operations.md#project-chat) for commands, endpoint contracts, Pause semantics, and recovery. General questions run independently of artifact work. Artifact preparation retains its pinned limits, recap confirmation, human Apply, and stage approval requirements.
