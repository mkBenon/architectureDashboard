# Project chat image paste — 26 October 2026

Project chat now accepts clipboard images and image file selection. It displays removable previews, retains attachment references with drafts through reloads, and preserves images in the durable transcript. Discussion, interview answers and revision feedback all send the actual image bytes to the agent. PNG, JPEG and WebP are supported, with a four-image limit per message and a 5 MB limit per image.

Images use the existing uploaded-file storage and backup/restore path. Additive migration 4 records project ownership and immutable content hashes. Preview and message endpoints reject foreign images, duplicate references, unsupported formats and oversized files. Unsent/discussion images are excluded from artifact-task evidence until explicitly submitted as an interview answer or revision. Submitted task images are pinned to the evidence manifest. Vision inputs have their own conservative token reservation, rather than treating base64 image content as ordinary text.

## Verification

| Check | Result |
| --- | --- |
| `npm test` | 263 passed, zero failures/skips. Includes seven new image API, persistence, scope, pinning, provider-wire and token-budget checks. |
| `node --import tsx --test tests/project-chat.test.ts` | 22 passed. |
| `npm run build` | Frontend/server typechecks and production build passed. |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5513 npm run test:harness:browser` | 20 passed against an isolated mock API/worker/database, including four new image journeys. |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5513 npm run test:harness:browser -- tests/harness-e2e/project-chat.spec.ts --grep image` | Final four image journeys passed after the compact-layout adjustment. Checks that the whole pending preview and Send button are in the viewport. |
| `node --import tsx tmp/project-chat-image-live.ts` | Configured `gpt-6.1-sol` correctly read **ORBIT 762** from a synthetic PNG through the actual project-question vision path. |
| `git diff --check` | Passed. |

The browser journeys cover paste, keeping an existing caption, removing an image, restoring a draft, sending without text, transcript replay, a lost accepted response followed by reload/retry, switching projects, interview evidence capture, and revision images. The API/provider checks verify image content in both interview and draft requests, no task evidence from unsent images, content-change errors, project isolation, limits and idempotency. Existing harness governance and recovery tests remain passing.

Screenshot review found that the initial preview layout could push the composer below a short desktop window. The final layout uses a compact progress strip and pending preview at short desktop heights while retaining a scrollable, usable question area. The final screenshot and complete-visibility browser assertions verify the fix.

Validation used synthetic projects and isolated SQLite databases under `/private/tmp/project-chat-images-validation`. Saved logs, result JSON and the final screenshot are in ignored `data/project-chat-images-validation-20261026/`. Temporary verification services were stopped. The live check is a bounded vision smoke test, rather than a model-quality benchmark.

Restart the API and harness worker, refresh the browser, then paste into **Project message** or select **Attach images**. See [operations](operations.md#project-chat) for limits, persistence and endpoint contracts.
