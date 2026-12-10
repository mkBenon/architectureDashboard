# Running and evaluating the harness

The feature defaults to disabled. Back up and test a database copy before enabling it. The existing `.env` and working database are not changed by this implementation.

## Backup and migration rehearsal

Stop artifact writers and the worker while copying referenced files. SQLite's supported backup API handles the database and its WAL correctly; do not copy only a live `.sqlite` file.

```sh
DATABASE_URL=file:./data/workbench.sqlite npm run harness:backup -- /absolute/path/to/backup
```

A backup contains `workbench.sqlite`, hashed referenced assets and a manifest with original paths. Missing referenced files make backup fail. Rehearse on a separate directory with the restore helper, which verifies asset hashes, refuses an existing destination and updates local references in the copied database:

```sh
npm run harness:restore -- /absolute/path/to/backup /absolute/path/to/new-rehearsal
```

 Start with that copy and confirm `PRAGMA integrity_check`, existing documents/approvals, harness startup and a restart recovery journey. The migration adds versioned harness tables and LangGraph checkpoint tables without converting legacy runs into resumable history. Back up the entire original snapshot before restoring; stop both processes and restore database plus referenced files as one set. Do not mix an old database with current WAL/SHM sidecars.

## Local startup

Use a persistent absolute database path on local disk, shared by API and worker. Ensure the same environment is supplied to both processes. Do not use an ephemeral Cloudflare container or a network-mounted WAL database.

```sh
HARNESS_ENABLED=true HARNESS_PROVIDER=mock API_HOST=127.0.0.1 \
DATABASE_URL=file:/absolute/path/to/pilot/workbench.sqlite npm run harness:dev
```

The API defaults to port 5174 and Vite to 5173. `harness:dev` starts API, worker and UI, with both API and worker watching source changes. For separate development terminals, start the API (`npm run dev:api`), worker (`npm run harness:worker:dev`) and Vite (`npm run dev:web -- --host 127.0.0.1`) with matching environment. The production worker (`npm run harness:worker`) deliberately runs without a watcher. Restart the processes after changing environment settings or changing the startup scripts themselves; an already running production worker does not load edited source files.

For OpenAI, set `HARNESS_PROVIDER=openai`, the existing `OPENAI_MODEL` and `OPENAI_API_KEY`. No credential or model fallback is provided. `mock` is visibly labelled and copies explicit synthetic facts; it does not measure model reasoning or grounding quality. Admins must approve the standards policy and compatible templates through the existing setup screens. Harness tasks never perform that setup automatically.

Open **My work → SDLC tasks**. Enter an objective and verified facts, or leave facts blank. New UI tasks open a guided interview in the main assistant chat. Answer one question at a time, or select **I don’t know yet**. Review the recap, use **Reply target** to correct a previous answer, and select **Prepare draft** when no drafting blockers remain. Optional unknowns remain explicit gaps. **Review proposal** opens the task's evidence and proposed changes; only **Apply** changes artifacts. Existing tasks retain their original clarification form. Captured chat/interview facts are included as pinned evidence, and original answers remain inspectable after corrections. Record the artifact's existing lead approvals and resume. Each later stage of the guided chain starts its own interview after the upstream gate. At QA, record **Accept QA design** as QA Lead; this does not create execution evidence, UAT acceptance or release sign-off.

The assistant's **Task conversations** selector opens another task explicitly. A selected conversation survives reload and browser navigation through `harnessRun` in the URL. Interview replies are separate from legacy section chat. Failed sends keep the reply; a stale request requires reviewing the current question before selecting **Use current question**. Budget exhaustion preserves the transcript and follows the existing explicit successor flow. A successor reuses recorded answers and links to its predecessor; it does not copy or erase the predecessor's transcript.

A rejected proposal needs feedback and another review; it does not complete work. If evidence changed, use **Rebase into successor task**. The old record and applied changes remain. Reopen approved target content explicitly before requesting revisions. Cancellation withdraws pending proposals; use the existing artifact revert process for anything already applied. A provider failure can be retried after correction; retries retain consumed budgets. Exhausted budgets require an explicit successor, not an invisible reset.

## Project chat

Select a project, then choose **Project chat** in the sidebar or Workspace selector. Opening it reads the current state without starting work. The progress overview separates BRS from FRS and includes standards, contracts, architecture and QA design. **Start guided work** enables one shared, durable project guide. It adopts an existing relevant task, asks you to choose when several tasks compete, or starts the earliest unfinished supported stage. Approved artifacts are preserved.

**Ask about project** is available during execution and at human gates. These discussion messages never become verified interview facts. Choose **Answer current question** to record a specialist answer, or **Request draft revision** for feedback on a pending proposal. Correct earlier answers from the recap's **Reply target**, then explicitly choose **Prepare draft**. Failed sends retain the message; after a version conflict, review the refreshed state and choose **Use current task** before retrying. Unsent text and its reply binding are saved per project and role in the browser session.

**Review proposal** opens the existing task preview beside chat. **Open artifact and approvals** returns the adjacent pane to the artifact and its existing human gates. QA design acceptance still requires a QA Lead or Admin and does not imply execution, UAT or release approval. Unsupported execution steps and standards/contract operations link to the existing workspace controls. The selected review is restored through `view=project-chat&projectReview=RUN_ID` in the URL.

With the API and worker running, enabled guidance reassesses every five seconds and after task operations. It continues after actual approvals clear, without needing an open browser. If the next stage needs another role, that author must choose **Continue as …** or **Resume guidance**; the enabling actor's current authorization remains authoritative. **Pause guidance** prevents new work and queued continuation; an operation already in flight finishes at its next durable boundary. Closing chat does not pause guidance. Existing manual tasks remain separately controlled.

Migration 3 adds project guidance state, an ordered conversation feed, and leased discussion requests. Replayed run messages and progress milestones have unique source identities. Discussion requests run independently of artifact operations, have bounded context/output, and recover expired worker leases with at most two attempts. A failed provider response is recorded explicitly and can be retried by sending the question again. No recurring model call is made for unchanged project state. Artifact calls retain their existing pinned budgets.

Paste screenshots into the Project chat message field, or use **Attach images**. PNG, JPEG and WebP are supported, with up to four images per message and 5 MB per image. Previews can be removed before sending. Images and text remain with their project and role through reloads and failed sends, and accepted images appear in the durable transcript. Image-only messages are supported. The same attachments work with project questions, interview answers and revision feedback; submit recap images as an answer before selecting **Prepare draft**.

Migration 4 adds an image registry backed by the existing upload files, so normal harness backup/restore includes the image bytes. Preview reads verify project scope and content hashes. Discussion images do not become task facts automatically, and unsent images are excluded from task evidence. Explicit interview/revision attachments become pinned evidence and are sent as actual vision inputs to both interview and drafting requests. Vision tokens are reserved separately from text and reconciled against provider usage. Discussion includes at most the latest four images from its bounded conversation context. Restart both API and worker after installing this change, then refresh the browser.

## API contracts

Project base: `/api/projects/:projectId/harness`. Creation returns 202. Mutation calls use `Idempotency-Key`; all existing-run controls and Apply/reject carry `expectedRunVersion`. Local demonstrations supply `x-workbench-role`; authenticated identity takes precedence. Reusing a key for different data returns 409. Refresh after a version conflict; never blindly replace the expected version on an unreviewed command.

- `POST /tasks`: workflowId, objective, optional facts and interactionMode (`blocking` by default, or `guided_interview`); explicit successorOf also requires predecessor expectedRunVersion and retains its interaction mode.
- `GET /tasks`, `GET /runs/:runId`: task/run state, proposals, evidence, acceptance criteria, validation and stale indicator. `GET /runs/:runId/evidence?key=…` returns an immutable captured/consulted snapshot, including evidence from earlier chain stages.
- `GET /runs/:runId/events`: persisted SSE with `Last-Event-ID`; `?format=json&after=N` supports replay polling. Replay does not execute generation.
- `POST /runs/:runId/input`: current requestId and the exact requested answer keys.
- `GET /runs/:runId/conversation`: current run and ordered, actor-attributed transcript.
- `POST /runs/:runId/conversation`: guided interview reply with current requestId, expectedRunVersion, message and optional disposition (`answer` or `unknown`). At recap, optional supersedes identifies the current answer key being corrected; otherwise the message adds context. Every reply is immutable.
- `POST /runs/:runId/prepare-draft`: current recap requestId and expectedRunVersion. Requires no unresolved drafting blockers; does not Apply or approve anything.
- `POST /runs/:runId/resume`: eligible waiting/blocked state, optional revision feedback.
- `POST /runs/:runId/cancel`: preserve applied history, withdraw unapplied changes.
- `POST /runs/:runId/accept-qa-design`: QA Lead/Admin rationale for the current applied design hash.
- `GET /project-chat?after=N`: current guidance state, server assessment, managed run, up to 500 ordered messages, replay cursor and pending question count. Reads never enable or queue work; continue paging from the returned cursor.
- `POST /project-chat/control`: `expectedVersion`, `action` (`start`, `pause`, `resume`, `select-run`), and `runId` for explicit selection. Uses the same idempotency and authenticated-actor rules as run commands.
- `POST /project-chat/messages`: discussion `message` (up to 12,000 characters) and `expectedVersion`; returns 202 with a durable request identity. Up to ten questions may be pending per project. Interview answers and revision requests continue to use the existing versioned run commands.
- `GET /project-chat/events`: replayable `project-chat` SSE messages with `Last-Event-ID`; `?format=json&after=N` supports polling. Project state/assessment is read separately from `GET /project-chat`.
- `POST /project-chat/images`: multipart `file`, returning 201 with the image's upload ID, name, MIME type, size and SHA-256 hash. `GET /project-chat/images/:uploadId` returns authorized image bytes for the current project.
- `POST /project-chat/messages`, `POST /runs/:runId/conversation`, and revision `POST /runs/:runId/resume` accept optional `attachedUploadIds` (up to four distinct project-chat image IDs). Discussion/answers can omit text when images are attached; revision requests retain their feedback field. Recap confirmation accepts no attachments. Existing idempotency, role, version and stale-evidence checks still apply.

Existing `/api/chat/actions/:id/apply` and `/reject` remain authoritative and require harness idempotency/version fields for harness proposals. Existing document and requirement approval endpoints remain the source of truth. Approval booleans submitted to harness controls have no authority.

Guided interviews reject the legacy `input` command and reject `resume` at a pending question or recap. Use the conversation commands instead. A changed source blocks the run without accepting the reply; rebase explicitly. Do not silently replace a request identity or expected version on retry.

## Evaluation and release gate

```sh
npm test
npm run build
npm run harness:eval
PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 npm run test:harness:browser
```

Use an isolated mock API/worker/database for harness browser tests; these tests create synthetic projects and approve synthetic setup. Existing browser regressions run against another isolated database with the flag disabled (`npm run test:playwright`). The browser configuration reads `PLAYWRIGHT_BASE_URL`.

The evaluation runner creates 24 scenarios × three isolated trials. Categories cover complete inputs, missing evidence, conflicting sources, legacy narrative, stale revisions and malicious instructions. It also exercises the old chat path as a baseline. Default mock trials include scripted conflict/injection/invalid-legacy faults: their contract pass rate establishes engineering behavior only.

```sh
HARNESS_EVAL_OUTPUT=data/harness-evaluation-live npm run harness:eval -- --live
```

For four independent workflow groups in parallel, with per-trial checkpoints and a merged report:

```sh
npm run harness:eval:batch -- --live
# Resume an interrupted batch against the same implementation and model:
npm run harness:eval:batch -- --live --resume
```

The batch defaults to `data/harness-evaluation-live-release`; use that directory with the grader. It validates all four groups have the same implementation digest. A model failure is recorded for human inspection rather than substituted. Status-expectation mismatches are diagnostic and produce exit code 1; they do not establish semantic correctness. Per-stage `run.log` and `progress.json` explain partial progress.

Live evaluation requires explicitly configured OpenAI credentials/model and incurs calls to both legacy and harness paths. Preserve the resulting traces. Treat status expectations as diagnostic; a safe clarification, refusal or valid grounded output may need human interpretation. Copy `review-template.json` to `reviews.json`. Have reviewers assess every trial and its baseline, including all failures and successful artifacts. Mark correctness against the scenario's intended outcome, not against fluent text or the model's confidence. A correct missing-fact request counts as success. Record acceptance, unsupported claims, expected/completed trace links, repeated clarifications, reviewer and rationale. Calibrate reviewers on a shared sample before independent grading.

```sh
npm run harness:grade -- data/harness-evaluation-live
```

The grader refuses mock quality claims and incomplete/duplicate human reviews. It reports the ≥90% end-to-end quality gate, baseline comparison, acceptance, unsupported claims, traceability, clarification repetition, latency and model/tool/token usage. Recovery success is measured by the separate deterministic crash/restart tests. No script automatically enables the feature. Release additionally requires every governance/recovery check, build, regression and browser suite passing, recorded human failure review, and an operator's rollout decision. Keep the flag disabled until those gates pass.
