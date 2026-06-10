# Architecture Workbench Platform Validation Report

Date: 2026-06-09

## Executive Summary

The Architecture Workbench currently behaves as a governed delivery workbench rather than an autonomous execution agent. That is the right direction for the platform. Webhooks can start project intake, route architecture and QA signals, and create governed actions, but content changes still require a human to triage, review, and apply proposals.

The current implementation supports the MVP flow:

- Azure DevOps project-created events create an idempotent shell workbench project.
- Project-scoped ADO work-item comments create triage actions when relevant.
- Human triage generates a pending content proposal; it does not mutate architecture, QA, BRS, FRS, or backlog content directly.
- Derived ADO work-item plans are proposed and can be approved for future publish, but Apply does not push to ADO.
- `pendingActions` remains pending-only, while `governedActions` exposes recent pending, applied, and rejected action history.

The production target should add an ingestion boundary in front of the workbench:

`ADO Service Hooks -> Webhook Gateway -> Durable Queue/Topic -> Governance Subscriber -> Workbench API`

The workbench should remain the governance source of record. Agents should draft proposals only after deterministic routing and explicit human or governed workflow triggers.

## Validation Evidence

The following evidence was collected against a local isolated SQLite database using `WEBHOOK_SECRET=local-test-secret`.

| Check | Result | Evidence |
| --- | --- | --- |
| Unit and backend tests | Pass | `npm test` completed with 68 passing tests and no failures. |
| Production build | Pass | `npm run build` completed TypeScript checks and Vite build successfully. |
| Postman-equivalent webhook flow | Pass | Requests `01` through `13` were executed through direct HTTP against a local API on port `5194`. |
| Project intake | Pass | ADO project-created returned `202`, created project `abfbe21f-7842-494b-b1cc-7e750881e224`, and set status `intake-waiting`. |
| Duplicate intake | Pass | Replayed project-created returned `200` with duplicate handling. |
| Architecture comment governance | Pass | Relevant ADO comment created triage action `829e979c-97ba-460f-abf2-af1a8d3ea221`; human triage created generated proposal `85e2a1d2-877c-4f9d-8d61-6f3a820ba7ba`. |
| QA comment governance | Pass | QA failure comment was accepted and routed as triage-only unless structured mapping is explicit. |
| Irrelevant work-item update | Pass | Unrelated update returned `200` with decision `ignored`. |
| Derived ADO work-item plan | Pass | Plan action `fc5276fe-4fc3-4cc4-aa47-6be750438ec2` was created and Apply changed `derivedWorkItemPlan.publishStatus` to `approved`. |
| ADO push prevention | Pass | The webhook, triage, and plan approval flow did not create ADO remote refs or call ADO push routes. |
| Wrong secret | Pass | Request with an invalid webhook secret returned `401`. |
| UI smoke check | Pass | Isolated UI smoke ran on frontend `5175` against API `5194` and `tmp/ui-validation.sqlite`. The Actions rail showed the approved derived plan and pending triage item; clicking Triage switched to HLA ADRs and showed the generated pending proposal with Apply/Reject. |

Executed Postman-equivalent request sequence:

| Step | Request | Status |
| --- | --- | --- |
| 01 | Health Check | `200` |
| 02 | Project Intake - ADO project.created | `202` |
| 03 | Project Intake Duplicate | `200` |
| 04 | Get Created Workbench | `200` |
| 05 | Architecture Comment Webhook | `202` |
| 06 | Capture Architecture Triage Action | `200` |
| 07 | Triage Architecture Comment | `200` |
| 08 | QA Failed Webhook | `202` |
| 09 | Irrelevant Work Item Update | `200` |
| 10 | Derived ADO Work Item Plan | `200` |
| 11 | Approve Derived ADO Work Item Plan | `200` |
| 12 | Get Workbench After Workflow | `200` |
| 13 | Wrong Secret Negative Test | `401` |

## Current Architecture

```mermaid
flowchart LR
  Browser["React/Vite Workbench UI"] --> API["Fastify API"]
  API --> DB["SQLite Workbench DB"]
  API --> Assistant["Assistant proposal service"]
  API --> ADOClient["ADO client helpers"]

  ADOProjectHook["ADO project-created webhook"] --> Intake["POST /api/webhooks/ado"]
  ADOWorkItemHook["ADO work-item webhook"] --> ScopedHook["POST /api/projects/:projectId/webhooks/ado"]

  Intake --> API
  ScopedHook --> Normalize["ADO payload normalizer"]
  Normalize --> Router["Deterministic relevance router"]
  Router --> WebhookEvents["webhook_events"]
  Router --> ProposedActions["proposed_actions"]
  ProposedActions --> PendingRail["Pending rail"]
  ProposedActions --> ActionsRail["Actions history rail"]
  ProposedActions --> DB

  PendingRail --> Triage["Human triage"]
  Triage --> Assistant
  Assistant --> GeneratedProposal["Generated governed proposal"]
  GeneratedProposal --> PendingRail

  PendingRail --> Apply["Human Apply"]
  Apply --> Sections["document_sections"]
  Apply --> Audit["audit_events"]

  API --> PushRoutes["Explicit ADO push routes"]
  PushRoutes --> ADO["Azure DevOps"]
```

### Main Components

| Component | Current role |
| --- | --- |
| React/Vite UI | Presents the stage workbench, documents, sections, QA surface, pending rail, Actions history rail, uploads, and ADO controls. |
| Fastify API | Owns project, workbench, webhook, upload, proposal, approval, QA, and ADO routes. |
| SQLite persistence | Stores projects, documents, sections, proposed actions, webhooks, audit events, uploads, QA artifacts, and ADO remote refs. |
| ADO webhook adapter | Validates supported JSON shapes, enforces the optional shared secret, normalizes ADO payloads, dedupes events, and routes relevance. |
| Deterministic router | Classifies architecture, QA, workflow, and irrelevant events before any agent behavior. |
| Assistant proposal flow | Drafts governed proposals for human review; it does not apply content directly. |
| Governance gates | Block invalid approvals and keep architecture/governance approval behind explicit gate validation. |
| ADO client helpers | Build and push ADO artifacts only from explicit push routes, not from webhook receipt or plan approval. |

### Core Entities

| Entity/table | Purpose |
| --- | --- |
| `projects` | Local workbench project, ADO metadata, sync status, and current role context. |
| `documents` | Workbench documents such as standards, BRS, FRS, HLA, QA, and API contracts. |
| `document_sections` | Governed section content, status, owner/approver metadata, and section-level body text. |
| `proposed_actions` | Pending, applied, and rejected governed actions, including triage actions, generated content proposals, QA actions, and derived ADO plans. |
| `webhook_events` | Stored accepted webhook events with dedupe keys, normalized payloads, decisions, status, and routing results. |
| `audit_events` | Append-only audit log for webhook receipt, ignored events, triage, proposal creation, application, rejection, and backlog plan approval. |
| `ado_remote_refs` | Known local-to-ADO mappings used to prevent duplicate publish plans and track external references. |
| QA artifacts | QA test cases, runs, evidence, defects, and assurance state exposed through the QA workbench. |
| Upload/reference material records | Source document intake, reference material tracking, and document-derived proposal context. |

## Runtime Flow Traces

### 1. Project Intake

```mermaid
sequenceDiagram
  participant ADO as ADO Service Hook
  participant API as Workbench API
  participant DB as SQLite
  participant UI as Workbench UI

  ADO->>API: POST /api/webhooks/ado project.created
  API->>API: Validate secret and normalize payload
  API->>DB: Check project by ADO id/url
  alt new project
    API->>DB: Create shell workbench project
    API->>DB: Seed placeholder documents and sections
    API->>DB: Record intake audit event
    API-->>ADO: 202 accepted, projectId
  else duplicate
    API->>DB: Update metadata only
    API-->>ADO: 200 duplicate
  end
  UI->>API: GET /api/projects/:projectId/workbench
  API-->>UI: Project is intake-waiting with placeholder sections
```

Current result: Pass. A project-created webhook creates an intake shell and replay is idempotent. No backlog items are generated from project-created alone.

### 2. Comment Governance

```mermaid
sequenceDiagram
  participant ADO as ADO Work Item Comment
  participant API as Workbench API
  participant DB as SQLite
  participant Human as Workbench User
  participant Agent as Assistant Proposal Flow

  ADO->>API: POST /api/projects/:projectId/webhooks/ado workitem.commented
  API->>API: Validate project, secret, payload, event type, and dedupe key
  API->>DB: Store webhook_event and audit webhook.received
  API->>API: Route architecture/QA/workflow relevance
  alt relevant comment
    API->>DB: Create pending triage_webhook_comment
    API-->>ADO: 202 accepted
  else irrelevant
    API->>DB: Mark ignored and audit webhook.ignored
    API-->>ADO: 200 ignored
  end
  Human->>API: POST /api/chat/actions/:actionId/triage-comment
  API->>Agent: Draft governed proposal from comment
  Agent->>DB: Create pending content proposal
  API->>DB: Mark triage action applied/triaged and audit proposal creation
  Human->>API: Apply generated proposal
  API->>DB: Mutate section only after Apply
```

Current result: Pass. A comment alone never changes workbench content. Human triage creates a pending proposal, and Apply remains the control point for content mutation.

UI result: Pass. In the isolated browser smoke test, clicking Triage moved the user to `High-Level Architecture / HLA / Architecture Decisions / ADRs`, inserted the generated proposal into the selected section pending draft panel, kept Apply/Reject visible, and moved the original triage item to applied/triaged history.

### 3. Derived ADO Work-Item Plan

```mermaid
sequenceDiagram
  participant User as Workbench User
  participant API as Workbench API
  participant DB as SQLite
  participant ADO as Azure DevOps

  User->>API: POST /api/projects/:projectId/ado/work-item-plan
  API->>DB: Read reviewed/applied workbench content and ADO remote refs
  API->>DB: Create pending propose_ado_work_item_plan
  API-->>User: Plan action
  User->>API: Apply plan action
  API->>DB: Mark action applied and publishStatus approved
  API->>DB: Audit backlog.derivation.plan_approved
  Note over API,ADO: No ADO push occurs here
```

Current result: Pass. Apply on a derived plan means approved for a later publish step. It does not call ADO publishing and does not create remote refs.

UI result: Pass. The Actions rail displayed the applied derived plan as `approved` with plan counts and preview text after it left the pending queue.

### 4. Document Intake

Uploaded or linked documents are classified as BRS, FRS, HLA, QA, API Contracts, Evidence, or Unknown. Classified source documents create pending document-intake proposals for the appropriate target document and section. Unknown uploads are audited as unclassified. Source documents do not directly replace section content.

Current result: Covered by backend tests and documented Postman optional request. Full manual upload validation should be completed with a representative local BRS/FRS file before release.

### 5. QA Governance

QA and test-related comments route to triage by default. Explicit structured status metadata can be recorded automatically only when there is an unambiguous local test-case mapping and the status is clear. Ambiguous comments become proposals.

Current result: Pass for comment triage behavior. Production readiness still needs stronger evidence capture, mapping review, and reportable QA lineage.

### 6. Approval Gates

Architecture/governance approvals remain blocked unless existing gate validation passes. Webhooks, comment triage, and derived plan approval do not auto-approve architecture gates.

Current result: Covered by existing backend tests. This should remain a non-negotiable rule in production.

## API Summary

| API | Behavior |
| --- | --- |
| `GET /api/health` | Health check for local/API readiness. |
| `POST /api/webhooks/ado` | Project-intake ADO webhook endpoint for project-created events. |
| `POST /api/projects/:projectId/webhooks/ado` | Project-scoped ADO work-item webhook endpoint. Requires existing local project. |
| `GET /api/projects/:projectId/workbench` | Returns project, documents, QA, refs, audit events, `pendingActions`, and `governedActions`. |
| `POST /api/chat/actions/:actionId/triage-comment` | Human-triggered comment triage. Converts a triage action into a generated pending proposal. |
| `POST /api/chat/actions/:actionId/apply` | Applies a pending governed action. For derived ADO plans, this approves for publish only. |
| `POST /api/chat/actions/:actionId/reject` | Rejects a pending governed action and keeps it visible in governed history. |
| `POST /api/projects/:projectId/uploads` | Stores source documents and creates document-intake proposals when classified. |
| `POST /api/projects/:projectId/ado/work-item-plan` | Creates a pending derived ADO plan proposal. |
| ADO push routes | Explicit publish actions only. Not called by webhook receipt, comment triage, or derived plan approval. |

## Target Production Architecture

```mermaid
flowchart LR
  ADO["ADO Service Hooks"] --> Gateway["Webhook Gateway"]
  Gateway --> Verify["Source verification and secret validation"]
  Verify --> RawStore["Raw payload store"]
  Verify --> Idempotency["Idempotency key registry"]
  Verify --> Queue["Durable queue/topic"]

  Queue --> Subscriber["Governance Subscriber"]
  Queue --> DLQ["Dead-letter queue"]
  Subscriber --> Normalize["Event envelope normalizer"]
  Normalize --> InternalAPI["Workbench internal ingestion API"]

  InternalAPI --> WorkbenchDB["Governance database"]
  InternalAPI --> Router["Deterministic router"]
  Router --> MetadataActions["Safe metadata updates"]
  Router --> GovernedActions["Pending governed actions"]

  GovernedActions --> HumanReview["Human triage/review"]
  HumanReview --> AgentDraft["Agent drafts proposal"]
  AgentDraft --> PendingProposal["Pending proposal"]
  PendingProposal --> Apply["Human Apply/Approve"]
  Apply --> SourceOfRecord["Workbench source of record"]
  Apply --> PublishQueue["Explicit publish queue"]
  PublishQueue --> ADOPublisher["ADO publisher"]
  ADOPublisher --> ADOBoards["ADO Boards/Test Plans/Wiki"]
```

### Production Responsibility Boundaries

| Boundary | Responsibility |
| --- | --- |
| Webhook Gateway | Validate source, enforce public ingress security, store raw payloads, compute idempotency keys, and publish normalized envelopes. |
| Durable Queue/Topic | Provide buffering, retries, ordering strategy, backpressure handling, and dead-lettering. |
| Governance Subscriber | Normalize events, retry safely, map external context, and call internal workbench APIs. |
| Workbench API | Persist accepted events, route relevance, enforce governance, create proposals, expose history, and remain source of record. |
| Agent services | Draft proposals only after deterministic routing and explicit human or governed workflow triggers. |
| ADO Publisher | Publish only approved work-item, QA, document, or wiki changes through a separate controlled step. |

## Acceptance Matrix

| Area | Expected behavior | Current result |
| --- | --- | --- |
| Webhook secret | Configured secret rejects invalid requests. | Pass |
| Unknown project for scoped webhook | Return `404`; no workflow action. | Pass by handler design and tests |
| Project intake | `project.created` creates shell project and placeholder sections. | Pass |
| Project intake duplicate | Replay is idempotent. | Pass |
| Relevant architecture comment | Creates `triage_webhook_comment`; no content mutation. | Pass |
| Human triage | Creates generated pending proposal and marks triage action triaged/applied. | Pass |
| Generated proposal Apply | Mutates section only after human Apply. | Pass |
| QA comments | Triage-only unless structured mapping is explicit and unambiguous. | Pass for comment flow |
| Irrelevant update | Store and audit only; no proposal or workflow action. | Pass |
| Derived ADO plan | Creates pending plan; Apply marks approved for publish. | Pass |
| ADO push prevention | No ADO push from webhook receipt, comment triage, or plan approval. | Pass |
| Governed history | Applied/rejected/pending actions remain inspectable through `governedActions`. | Pass |
| Document intake | Upload creates proposal, not direct edit. | Pass in backend path; manual representative-file check still required |
| UI Actions rail | Triage results and approved plans should remain visible. | Pass |
| Approval gates | Webhooks never auto-approve architecture/governance gates. | Pass |

## Gap And Risk Register

| Category | Gap/risk | Impact | Recommendation |
| --- | --- | --- | --- |
| Production ingestion | Direct API webhook endpoint is MVP-only. | Public webhook delivery will be fragile without durable retries and DLQ. | Add Gateway, queue/topic, subscriber, replay, and dead-letter tooling. |
| Security | Shared secret is useful locally but not enough for production by itself. | Spoofed or leaked webhook requests could create audit noise or proposals. | Add source verification, managed secrets, request signing where available, IP allow-listing where practical, auth on internal subscriber calls, and secret rotation. |
| Auth and role enforcement | Actor roles are currently passed by request/UI context. | Governance approvals and Apply actions need enforceable identity and authorization. | Add authenticated users, role mapping, project-scoped authorization, and immutable actor identity in audit events. |
| Persistence | SQLite is acceptable for local validation. | Production needs concurrency, migrations, backups, and HA. | Move to production database with migration management, retention policy, and backup/restore tests. |
| Observability | Audit exists, but operational metrics and tracing are limited. | Failures, duplicates, latency, and backlog pressure will be hard to diagnose. | Add structured logs, metrics, correlation IDs, webhook latency, queue lag, proposal conversion rate, and publish success/failure metrics. |
| Replay tooling | No operator replay/dead-letter UI yet. | Failed or ambiguous events may require manual DB work. | Build replay by idempotency key, DLQ inspection, and safe reprocess controls. |
| Audit search | `getWorkbench` returns recent audit events only. | Historical governance review will need better search and export. | Add audit search by project, actor, target, action, source event id, and date range. |
| Proposal lineage | Actions carry payload metadata, but lineage should be more queryable. | Harder to explain which document/source/comment caused a decision. | Add first-class lineage fields across source document, webhook event, generated proposal, applied section version, and publish output. |
| ADO publish model | Apply approves a plan but publish is a separate route/control surface. | Users may confuse approved-for-publish with actually-published. | Add explicit publish status lifecycle: proposed, approved, publishing, published, failed, superseded. |
| Document extraction | Upload classification exists, but extraction quality needs hardening. | Poor extraction can create weak requirements and downstream plans. | Add document parsing pipeline, source citations, extraction confidence, reviewer checklist, and document versioning. |
| QA evidence | Safe metadata can be recorded, but evidence lineage is not production-grade yet. | QA sign-off may be hard to defend. | Add explicit evidence artifact model, test-case mapping review, environment/build metadata, and QA approval gates. |
| Agent behavior | Agent drafts are governed, but prompt/evaluation controls need maturation. | Inconsistent proposals may increase review burden. | Add prompt versioning, structured output schemas, regression examples, and rejection reason analytics. |
| UI validation | Browser smoke is manual/in-tool rather than part of the automated test suite. | UI regressions may be missed despite build passing. | Add Playwright smoke tests for Actions rail, triage, apply, and derived plan history. |

## Recommended Backlog

### MVP Stabilization

1. Add automated UI smoke tests for project intake, pending rail, Actions rail, triage result visibility, and derived plan approval history.
2. Add a small operator page or debug view for webhook events, dedupe keys, decisions, and related governed actions.
3. Make derived ADO plan cards visually distinguish `approved for publish` from `published`.
4. Add final Postman request coverage for representative BRS/FRS file upload in a documented local fixture path.
5. Add a workbench-level validation endpoint that reports current project readiness blockers.

### Hardening

1. Add authenticated users and project-scoped authorization for Apply, Reject, Triage, Approve, and Publish.
2. Add immutable actor identity to audit events instead of relying only on actor role strings.
3. Add stronger webhook verification and secret rotation documentation.
4. Add event correlation IDs across webhook event, proposed action, generated proposal, section version, and audit event.
5. Add structured error responses for all webhook and governance failures.

### Production Readiness

1. Build the Webhook Gateway, raw payload store, durable queue/topic, subscriber, retry, and dead-letter flow.
2. Move persistence to a production database with migrations, backup/restore, and retention controls.
3. Add observability dashboards for webhook volume, duplicates, ignored events, triage actions, proposal apply/reject rates, queue lag, and publish outcomes.
4. Add replay tooling for raw webhook payloads and normalized event envelopes.
5. Add production deployment documentation covering public ingress, network controls, secrets, database, queue, and ADO service principal setup.

### Governance Scale

1. Add proposal lineage views showing source comment/document -> generated proposal -> applied section version -> publish artifact.
2. Add readiness evidence for BRS/FRS/HLA/QA sections before backlog derivation can be published.
3. Add formal publish approvals with separate roles for author, reviewer, approver, and publisher.
4. Add section-level policy checks before Apply, especially for ADRs, HLA target state, QA sign-off, and ADO publishing.
5. Add audit export for project governance reviews.

### Future Automation

1. Add deterministic workflow subscriptions for selected event contexts after the Gateway/Queue/Subscriber path is in place.
2. Add agent-assisted draft generation for document intake with source citations and reviewer scoring.
3. Add controlled publish automation only after approvals pass and publish windows/permissions are satisfied.
4. Add bidirectional ADO sync reconciliation to detect drift between workbench source of record and ADO artifacts.
5. Add continuous validation monitors for stale proposals, untriaged comments, failed publishes, and blocked QA evidence.

## Operating Model Recommendation

The ideal platform model is:

1. Intake events are captured durably and idempotently.
2. Deterministic routing decides whether the event is relevant.
3. Safe metadata can update automatically only when structured and unambiguous.
4. Ambiguous or content-changing events create governed actions.
5. Human triage can invoke the agent to draft proposals.
6. Human Apply mutates workbench content.
7. Human approval authorizes publish plans.
8. A separate explicit publisher pushes approved artifacts to ADO.

This keeps the workbench defensible as the architecture and QA governance source of record while still allowing webhook-driven acceleration.

## Release Readiness Conclusion

The current MVP is suitable for local validation and controlled demo use. It is not yet production-ready as a public webhook ingestion platform.

Before production, the highest-priority gaps are the Gateway/Queue/Subscriber boundary, authentication and role enforcement, production persistence, observability, replay/dead-letter tooling, and automated UI smoke coverage. The core governance model is sound: use deterministic routing first, agent drafting only after human or governed triggers, and explicit approval before publish.
