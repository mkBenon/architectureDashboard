# Architecture Workbench Webhook Postman Tests

This folder contains a ready-to-import Postman collection and local environment for testing webhook receipt and workflow triggering before deployment.

## Start the API

Use an isolated SQLite database so webhook tests do not pollute your normal workbench data:

```bash
DATABASE_URL=file:./data/webhook-postman-test.sqlite \
WEBHOOK_SECRET=local-test-secret \
API_PORT=5174 \
npm run dev:api
```

The collection assumes:

- API base URL: `http://localhost:5174`
- Webhook header: `x-workbench-webhook-secret: local-test-secret`

## Import into Postman

1. Import `architecture-workbench-webhooks.postman_collection.json`.
2. Import `architecture-workbench-local.postman_environment.json`.
3. Select the `Architecture Workbench Local Webhook Testing` environment.
4. Run requests `01` through `13` in order.

Request `02` captures `projectId` automatically from the project-intake response. Later requests use that captured value.

## What the Requests Prove

- `01 Health Check`: API is running.
- `02 Project Intake - ADO project.created`: a project-created webhook creates a shell workbench project.
- `03 Project Intake Duplicate`: replaying the same webhook is idempotent.
- `04 Get Created Workbench`: the project is in `intake-waiting` state and sections are source-intake placeholders.
- `05 Architecture Comment Webhook`: architecture comments create human-triggered triage actions, not direct document proposals.
- `06 Capture Architecture Triage Action`: reads the workbench and stores the pending triage action id for the next request.
- `07 Triage Architecture Comment`: simulates the user clicking **Triage with agent** and creates a governed proposal.
- `08 QA Failed Webhook`: QA failure comments route to QA governance as triage-only actions.
- `09 Irrelevant Work Item Update`: unrelated work-item changes are stored and ignored.
- `10 Derived ADO Work Item Plan`: backlog generation creates a pending `propose_ado_work_item_plan` action and does not push to ADO.
- `11 Approve Derived ADO Work Item Plan`: marks the derived plan approved for a future publish step and still does not push to ADO.
- `12 Get Workbench After Workflow`: verifies webhook events, audit events, pending proposals, and governed action history are present.
- `13 Wrong Secret Negative Test`: wrong webhook secrets are rejected with `401`.

## Optional Document Intake

The `Optional - Manual Document Intake` folder contains `14 Upload BRS Source Document`.

Before sending it:

1. Open the request body.
2. Select a local BRS or FRS document in the `file` form-data field.
3. Send the request manually.

Expected result: the upload is stored and a document-intake proposal is created. The file is not included in this repo.

## Resetting Test State

Stop the API and remove the isolated test DB:

```bash
rm -f ./data/webhook-postman-test.sqlite
```

Then restart the API with the command above.
