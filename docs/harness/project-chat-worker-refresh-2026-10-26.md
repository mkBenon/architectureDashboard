# Project chat stale-worker fix — 26 October 2026

The running local worker predated the image-input implementation. Its start time was 13:15 SAST, while the image-enabled project-question implementation was saved at 13:27 and image-helper changes at 13:35. The API had reloaded independently. As a result, the UI could save and display an attachment while the old worker answered from text and stage metadata.

## Changes

- Added `npm run harness:worker:dev` using Node's watch mode and changed `npm run harness:dev` to use it. Imported TypeScript changes now restart the development worker. The production `harness:worker` command remains a single non-watching process.
- Made the project-guide prompt explicitly treat attached images as visible evidence, summarize supplied components/relationships before requesting missing information, and distinguish standards gates from the ability to discuss an image.
- Added regressions for an actual imported-module watcher restart and the project-discussion Responses request, including its real `input_image` content.
- Restarted this workspace's existing local harness on ports 5173/5174 with the new watcher. There were no queued artifact jobs or questions at restart. Existing messages and attachments were preserved; the earlier response was not rewritten or requeued.

## Verification

| Check | Result |
| --- | --- |
| `node --import tsx --test tests/harness-worker-watch.test.ts` | Passed. Editing an isolated imported TypeScript dependency restarted the watched process and loaded its new value. Native filesystem watch access required running outside the filesystem sandbox. |
| `node --import tsx --test --test-name-pattern='project discussion sends images' tests/project-chat.test.ts` | Passed. The generated Responses request carries image pixels and image-aware discussion instructions. |
| `npm test` | 265 passed; zero failures/skips. |
| `npm run build` | Frontend/server typechecks and production build passed. |
| `node --import tsx tmp/project-chat-worker-synthetic-check.ts` | Passed using the real watched worker, an isolated database, and `gpt-6.1-sol`. A newly generated warehouse diagram plus “Here is what we want to build:” produced a grounded description of its five components and visible connections. |
| Local saved-image dry run | Verified one 491,613-byte image, its stored SHA-256, and generated `input_image` content without making a network request. |
| `GET http://127.0.0.1:5174/api/harness/config` | The restarted application is enabled with the OpenAI provider. |
| `git diff --check` | Passed. |

Automatic approval review rejected a proposed test replay of the user's original saved image to the external provider, citing the need for explicit approval. That replay was not executed. Validation instead used a separate synthetic diagram; the original image was checked locally only.

Logs and synthetic test evidence are saved under ignored `data/project-chat-worker-refresh-20261026/`. The real local harness was left running for the user. The isolated synthetic worker was stopped after verification. Refresh the browser and ask the project guide to analyze the existing attachment again; the original response remains in history.
