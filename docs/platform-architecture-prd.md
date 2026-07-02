# Architecture Workbench Platform And Architecture Documentation PRD

Date: 2026-07-02
Status: Draft for product and architecture review
Product: Architecture Workbench
Primary outcome: A governed, agent-assisted platform that turns project intake, source documents, architecture decisions, QA evidence, and Azure DevOps signals into reviewable architecture and delivery documentation.

## 1. Executive Summary

Architecture Workbench is a governed delivery and architecture documentation platform. Its core job is to help teams capture project intent, read source documents, interview the right stage specialist, draft governed documentation proposals, validate architecture and QA gates, and publish approved artifacts to Azure DevOps when explicitly authorized.

The product should not behave like an autonomous agent that mutates architecture, QA, or backlog content on its own. The intended model is:

1. Capture source evidence.
2. Ask focused questions only when evidence is missing.
3. Draft governed proposals through stage specialists.
4. Require human Apply/Reject for content changes.
5. Require explicit approval before publishing to Azure DevOps.
6. Maintain audit, lineage, and explainability throughout.

The current MVP already includes the core governance pattern, Azure DevOps webhook intake, project intake, pending actions, applied/rejected action history, stage specialists, BMAD-guided methods, interview capture, same-document section memory, PlantUML diagram proposals, mock ADO Wiki publishing, QA workflows, and local Postman test packs.

The production target still needs an external webhook gateway, durable queue/subscriber, SSO and role enforcement, production database and migrations, publish orchestration, stronger lineage, replay/dead-letter tooling, automated browser tests, and production observability.

## 2. Success Criteria

The PRD is successful when it gives product, architecture, and engineering teams a shared reference for:

- What the platform is meant to do.
- What architecture and governance documentation it must produce.
- What is already implemented.
- What is partial or not yet done.
- What should be built next for production readiness.
- What must never be bypassed: governed proposals, human Apply/Reject, approval gates, and explicit publish.

## 3. Validation Plan For This PRD

This document should be validated by:

- Reviewing it against `docs/platform-validation-report.md`.
- Checking that current implemented capabilities align with existing tests and routes.
- Confirming the not-yet-done backlog includes the work repeatedly identified during webhook, UI, agent, ADO, and production architecture discussions.
- Running repository tests after adding the document to confirm no accidental code impact.

## 4. Product Vision

Architecture Workbench should become the source-of-record governance layer between business intent, architecture decisions, QA evidence, and delivery systems such as Azure DevOps.

The platform should feel like a structured interview and governance cockpit:

- Each stage has a specialist agent.
- Each specialist asks focused questions for the active document section.
- Uploaded or linked documents are read before questions are asked.
- Previously captured context is reused where safe.
- Drafts are visible as governed pending proposals.
- Architecture and QA gates remain human-controlled.
- Approved documentation can be published to ADO Wiki, Boards, and Test Plans through explicit publish actions.

## 5. Users And Personas

| Persona | Primary need | Product responsibility |
| --- | --- | --- |
| Business owner / functional analyst | Convert project intent and source documents into BRS, FRS, acceptance criteria, and traceability. | Guided business interview, source extraction, BRS/FRS proposals, clarifying questions, and governed Apply. |
| Architect / architecture lead | Create and govern HLA, target state, transition state, ADRs, RAID, dependencies, diagrams, and architecture approvals. | HLA specialist, architecture proposal drafting, diagram support, decision lineage, approval gates, and ADO Wiki publishing. |
| QA lead / test architect | Derive QA strategy, BDD/ATDD scenarios, test coverage, evidence, defects, and release readiness. | QA specialist, test case proposals, evidence capture, QA status handling, and gate controls. |
| Delivery manager / scrum master | Create delivery-ready backlog plans without duplicating ADO work items. | Derived Epic/Feature/Story/Test Case/Bug plans, ADO remote ref reconciliation, and publish approval separation. |
| Governance reviewer | Understand why a proposal exists, who applied it, what evidence was used, and what changed. | Audit history, action history, source lineage, applied/rejected records, and section version history. |
| Platform operator | Run and monitor integrations, webhooks, queues, retries, and publish failures. | Gateway/queue/subscriber, dead-letter handling, replay, observability, and operator tooling. |

## 6. Product Principles

1. Governance first: agents draft, humans approve.
2. Deterministic routing before agent reasoning.
3. Source evidence before document mutation.
4. Ask before inventing.
5. One active stage, one active section, one current question.
6. Same-document context can be reused for shared source evidence; section-specific outcomes still need explicit evidence.
7. Webhooks accelerate governance but never auto-approve.
8. Apply means mutate the workbench source of record; Publish means send approved artifacts to ADO.
9. Audit and lineage must survive after pending actions leave the pending rail.
10. Production ingestion must be durable, replayable, observable, and secure.

## 7. Scope

### 7.1 In Scope

- Project intake and workbench project lifecycle.
- Four governed stages: Standards Setup, Business Requirements, High-Level Architecture, Quality Engineering.
- Stage specialist agents with local skill profiles.
- BMAD as a governed method layer.
- Structured stage interview questions and captured answers.
- Source document upload, linking, classification, extraction, and proposal creation.
- Same-document section memory for reusable source/context evidence.
- Pending governed proposals, clarifications, triage actions, and action history.
- Architecture documentation: HLA sections, ADRs, RAID, as-is/transition/target views, diagrams.
- Business documentation: BRS, FRS, API contract readiness, acceptance criteria, traceability.
- QA documentation: QA strategy, BDD/ATDD, test case proposals, evidence, defect/readiness notes.
- ADO project search/pull, wiki draft import, explicit wiki/board/test publish paths.
- ADO webhook intake for project-created and work-item created/updated/commented events.
- Local/mock demo modes for ADO and PlantUML rendering.
- Clear/reset of downstream stages while preserving standards and project metadata.

### 7.2 Out Of Scope For Current MVP

- Fully autonomous content mutation from webhooks.
- Autonomous architecture approval.
- Autonomous QA sign-off.
- Direct backlog creation from project-created events without reviewed BRS/FRS evidence.
- Production-grade public webhook ingestion without a gateway and durable queue.
- Enterprise SSO and role enforcement.
- Full bidirectional ADO reconciliation.
- Multi-specialist agent collaboration in one run.
- Cross-document memory across BRS -> FRS -> HLA -> QA.

## 8. Current Implementation Snapshot

| Area | Current state |
| --- | --- |
| UI shell | Conversation-first stage shell with sidebar navigation, assistant surface, right captured rail, document/action/ADO/reference/monitor modes, process indicators, and persistent chat. |
| Stage interview | Implemented for seeded documents/sections with required source and outcome fields. Answers are persisted and shown in captured progress. |
| Section memory | Implemented for same-document reusable source/context answers, for example BRS Executive Summary to BRS Business Objectives. |
| Clarifications | Implemented as `request_clarification` governed actions. Explicit answer context can resume across sessions within the same project. |
| Stage agents | Supervisor-lite router selects one stage specialist and stage skill. Runs preserve agent and skill metadata. |
| BMAD | Implemented as local governed contribution catalog and method metadata. BMAD output remains pending. |
| Webhooks | Implemented direct MVP endpoints for ADO project-created and project-scoped work-item events. |
| Triage | Relevant ADO comments create triage actions. Human triage creates governed proposals. |
| Documents | Workbench documents and sections are persisted with status, body, visuals, refs, and version history. |
| Diagrams | PlantUML proposals can be applied and rendered locally/mock or through configured rendering. Mermaid rendering exists in UI for visual previews. |
| ADO | Project search/pull, wiki import, mock publish, wiki section push, derived work-item plans, and remote refs exist. |
| QA | QA workbench, BDD proposals, evidence references, test status handling, and QA-specific routing exist. |
| Actions history | `pendingActions` and `governedActions` expose pending/applied/rejected history. |
| Reset | Clear Stages 2-4 exists and preserves Stage 1 standards/project metadata. |
| Auth | Local login removed/disabled for now; SSO is intended later. |

## 9. Platform Experience Requirements

### 9.1 Stage Journey

Each stage must present a clear journey:

1. Identify active stage specialist.
2. Identify active document and section.
3. Show current question or task.
4. Capture evidence from user answers or source documents.
5. Reuse safe context from related sections.
6. Draft one governed proposal when ready.
7. Keep Apply/Reject and action history visible.

Stage statuses must be understandable:

- Not started
- In progress
- Blocked
- Ready for review
- Approved

If inputs are captured but a clarification is still pending, the UI must not show a misleading simple `100% complete` state. It should show `Inputs captured; answer still needed`.

### 9.2 Assistant Interaction

The assistant must:

- Always show the actual question being answered.
- Provide answer-starter suggestions for the active question.
- Distinguish clarification answers from normal commands.
- Distinguish structured interview answers from normal commands.
- Ask one focused question at a time in the default interview flow.
- Avoid repeated questions when reusable context already answers the source/context part.
- Draft proposals from answers instead of echoing generic advice.
- Keep chat available across all workspace modes.

### 9.3 Process Visibility

The UI must show a unified current process state for:

- Reading a document
- Uploading
- Indexing
- Extracting
- Capturing evidence
- Streaming an agent answer
- Creating a proposal
- Rendering a diagram
- Applying/rejecting an action
- Syncing/publishing to ADO
- Waiting for human input
- Error state

The user must always know whether the system is doing work, waiting for them, or ready for the next command.

## 10. Architecture Documentation Requirements

The platform must produce and govern the following architecture documentation artifacts.

### 10.1 Standards Setup

Required artifacts:

- Project governance context
- Standards library references
- Templates and reusable patterns
- Gate definitions
- Quality rules
- Architecture method guidance
- BMAD reference material where used

Acceptance requirements:

- Standards are reusable across projects.
- Standards cannot be silently overwritten by downstream stages.
- Agent output remains pending until applied.
- Standards references are cited only when used.

### 10.2 Business Requirements Documentation

Required artifacts:

- BRS Executive Summary
- Business problem/opportunity
- Business objectives and measurable outcomes
- Stakeholders
- Scope and exclusions
- Business requirements
- Functional requirements handoff
- Acceptance criteria
- eTOM/SID traceability where relevant
- API contract readiness where relevant

Acceptance requirements:

- Source document evidence is captured before drafting when available.
- Missing problem, objective, scope, stakeholder, BR ID, or acceptance criteria should trigger questions.
- Section-specific outcomes should not be auto-reused unless explicitly captured for that section.
- Generated BRS/FRS text must remain a pending proposal until Apply.

### 10.3 High-Level Architecture Documentation

Required artifacts:

- Architecture context
- Business drivers
- Scope
- Architecture principles
- Requirements traceability
- As-is architecture
- Transition architecture
- Target architecture
- Business, information, application, integration, and technology views
- ADRs
- RAID items
- Dependencies
- Architecture diagrams, including PlantUML sequence diagrams

Acceptance requirements:

- HLA drafts must be grounded in reviewed or applied BRS/FRS evidence where possible.
- ADRs must include context, decision, options or rationale, consequences, risks, dependencies, and traceability.
- Diagrams must be rendered before publishing to ADO Wiki.
- Architecture approvals must remain behind existing gates.
- Webhook comments cannot auto-approve governance decisions.

### 10.4 QA Documentation

Required artifacts:

- QA strategy
- Risk-based testing notes
- ATDD/BDD scenarios
- Test cases
- Coverage matrix
- Evidence references
- Defects and blockers
- UAT readiness
- Release readiness

Acceptance requirements:

- QA scenarios should derive from approved or reviewed requirements.
- Explicit structured QA status updates may record safe metadata only when mapping is unambiguous.
- Ambiguous QA comments must become triage/proposals.
- QA sign-off cannot be closed by webhook or agent alone.

### 10.5 ADO Documentation And Publishing

Required artifacts:

- ADO Wiki pages for approved workbench documents/sections.
- ADO board work-item plans derived from governed content.
- ADO test case payloads derived from QA artifacts.
- Remote reference mappings for project, wiki pages, work items, test cases, runs, defects, and attachments.

Acceptance requirements:

- Pull/import creates drafts, not applied content.
- Apply imported draft remains a human control point.
- Derived backlog plans remain pending until Apply.
- Apply on a derived plan means `approved for publish`, not pushed.
- Publish to ADO must be explicit and auditable.
- Mock mode must never call real `dev.azure.com`.

## 11. Functional Requirements

### 11.1 Project Intake

| ID | Requirement | Status |
| --- | --- | --- |
| PI-1 | Receive ADO `project.created` events at a direct MVP endpoint. | Implemented |
| PI-2 | Create idempotent shell workbench projects from ADO metadata. | Implemented |
| PI-3 | Seed baseline documents and placeholder sections. | Implemented |
| PI-4 | Wait for source documents before generating substantive backlog or architecture content. | Implemented as product rule |
| PI-5 | Support project switcher ADO search and pull. | Implemented |
| PI-6 | Import configured ADO wiki pages as drafts requiring Apply. | Implemented |
| PI-7 | Add production project intake through Gateway -> Queue -> Subscriber. | Not yet done |

### 11.2 Document Intake

| ID | Requirement | Status |
| --- | --- | --- |
| DI-1 | Upload source documents to a project. | Implemented |
| DI-2 | Classify source documents as BRS, FRS, HLA, QA, API contract, evidence, or unknown. | Implemented |
| DI-3 | Extract text from uploaded documents for agent context. | Implemented/partial |
| DI-4 | Create pending document-intake proposals, not direct edits. | Implemented |
| DI-5 | Show source evidence and captured answers in the right rail. | Implemented |
| DI-6 | Add high-quality source citations from exact document sections. | Partial |
| DI-7 | Add document versioning and extraction confidence review. | Not yet done |

### 11.3 Stage Interview

| ID | Requirement | Status |
| --- | --- | --- |
| SI-1 | Maintain a requirement catalog per stage/document/section. | Implemented |
| SI-2 | Persist interview answers before proposal Apply. | Implemented |
| SI-3 | Show captured progress and next missing input. | Implemented |
| SI-4 | Reuse same-document source/context answers. | Implemented |
| SI-5 | Ask section-specific outcomes explicitly. | Implemented |
| SI-6 | Show actual active question in composer and prompt suggestions. | Implemented |
| SI-7 | Reuse context across BRS -> FRS -> HLA -> QA where safe. | Not yet done |
| SI-8 | Add reviewer controls for accepting/rejecting reused evidence. | Not yet done |

### 11.4 Agent Orchestration

| ID | Requirement | Status |
| --- | --- | --- |
| AG-1 | Deterministic supervisor routes work to one stage specialist. | Implemented |
| AG-2 | Stage specialists have skill profiles and allowed proposal types. | Implemented |
| AG-3 | Agents can ask blocking clarifying questions. | Implemented |
| AG-4 | Clarification answers resume the same specialist. | Implemented |
| AG-5 | Agent output remains pending unless explicitly allowed by policy. | Implemented |
| AG-6 | BMAD contributes as governed method metadata. | Implemented |
| AG-7 | Add multi-specialist collaboration and handoff review. | Not yet done |
| AG-8 | Add prompt versioning, evaluation sets, and regression scoring. | Not yet done |

### 11.5 Governance Actions

| ID | Requirement | Status |
| --- | --- | --- |
| GA-1 | Create pending actions for content changes. | Implemented |
| GA-2 | Keep applied/rejected actions inspectable. | Implemented |
| GA-3 | Support `request_clarification`. | Implemented |
| GA-4 | Support `triage_webhook_comment`. | Implemented |
| GA-5 | Support `propose_ado_work_item_plan`. | Implemented |
| GA-6 | Support Apply/Reject/Revert control points. | Implemented |
| GA-7 | Add first-class proposal lineage query and visualization. | Partial |
| GA-8 | Add role-enforced Apply/Approve/Publish permissions. | Not yet done |

### 11.6 Webhooks

| ID | Requirement | Status |
| --- | --- | --- |
| WH-1 | Receive ADO work-item created/updated/commented events. | Implemented |
| WH-2 | Dedupe webhook events by source/event/work item/revision/comment. | Implemented |
| WH-3 | Store accepted webhook events before routing. | Implemented |
| WH-4 | Route architecture, QA, workflow, or irrelevant events. | Implemented |
| WH-5 | Relevant comments create triage, not direct proposals. | Implemented |
| WH-6 | Unknown project-scoped webhook returns `404` with no action. | Implemented |
| WH-7 | Add external Webhook Gateway, durable queue, subscriber, DLQ, replay. | Not yet done |
| WH-8 | Add strong production source verification and secret rotation. | Not yet done |

### 11.7 ADO Integration

| ID | Requirement | Status |
| --- | --- | --- |
| ADO-1 | Search ADO projects by organization URL. | Implemented |
| ADO-2 | Pull ADO project metadata and wiki drafts. | Implemented |
| ADO-3 | Publish approved sections to ADO Wiki. | Implemented/partial |
| ADO-4 | Generate derived ADO work-item plans. | Implemented |
| ADO-5 | Apply derived plan as approved-for-publish only. | Implemented |
| ADO-6 | Attach rendered diagrams to ADO Wiki/board artifacts. | Implemented/partial |
| ADO-7 | Add explicit publish queue and status lifecycle. | Not yet done |
| ADO-8 | Add bidirectional reconciliation and drift detection. | Not yet done |

### 11.8 Diagrams And Visuals

| ID | Requirement | Status |
| --- | --- | --- |
| DV-1 | Agent can propose PlantUML visuals. | Implemented |
| DV-2 | Sequence diagram prompts create real PlantUML sequence syntax. | Implemented |
| DV-3 | Apply adds visuals without publishing automatically. | Implemented |
| DV-4 | Render PlantUML before ADO Wiki publish. | Implemented |
| DV-5 | Mock rendering supports local demos. | Implemented |
| DV-6 | Add robust production renderer setup, health checks, and failures UI. | Partial |
| DV-7 | Add richer visual artifact catalog and diagram version history. | Not yet done |

### 11.9 QA

| ID | Requirement | Status |
| --- | --- | --- |
| QA-1 | QA specialist drafts BDD/test/evidence proposals. | Implemented |
| QA-2 | QA comments route to triage unless structured and unambiguous. | Implemented |
| QA-3 | QA evidence can be linked to runs/test cases. | Implemented/partial |
| QA-4 | BDD proposals remain pending until Apply. | Implemented |
| QA-5 | Add formal coverage matrix and readiness dashboard. | Partial |
| QA-6 | Add production QA evidence lineage and sign-off controls. | Not yet done |

### 11.10 Administration And Operations

| ID | Requirement | Status |
| --- | --- | --- |
| OPS-1 | Health check endpoint. | Implemented |
| OPS-2 | Local isolated Postman webhook test pack. | Implemented |
| OPS-3 | Clear downstream Stages 2-4 while preserving standards/project metadata. | Implemented |
| OPS-4 | Local ADO and PlantUML mock modes. | Implemented |
| OPS-5 | Add production database migrations, backups, retention. | Not yet done |
| OPS-6 | Add observability dashboards, metrics, tracing, correlation IDs. | Not yet done |
| OPS-7 | Add operator replay/dead-letter UI. | Not yet done |

## 12. Non-Functional Requirements

### 12.1 Security

- SSO must be added before enterprise production use.
- Apply, Approve, Reject, Triage, Publish, Clear, and Admin actions must enforce role and project scope.
- Webhook ingestion must use source verification beyond a shared secret.
- Secrets must support rotation.
- Audit identity must use immutable authenticated user identity, not just role text.
- Internal subscriber APIs must be authenticated and network-restricted.

### 12.2 Reliability

- Production webhooks must go through a durable queue/topic.
- Gateway and subscriber must be idempotent.
- Failed events must dead-letter with replay controls.
- Publish failures must be retryable without duplicating ADO items.
- Database migrations and backup/restore must be tested.

### 12.3 Observability

The platform must expose:

- Webhook volume, duplicates, ignored events, failures.
- Queue lag and DLQ counts.
- Proposal creation/apply/reject rates.
- Clarification open/answered age.
- Publish success/failure by target.
- Diagram render success/failure.
- Agent run duration and error rates.
- User action audit trail.

### 12.4 Accessibility And UX

- Current task and current question must be discoverable in the main assistant view.
- Long operations must show process feedback.
- Chat text and composer input must meet readable contrast requirements.
- Keyboard navigation must support answer, apply/reject, document navigation, and mode switching.
- Mobile/tablet layouts must keep current question and composer reachable without navigating past full secondary surfaces.

### 12.5 Performance

- Local page interactions should remain responsive while agent work streams.
- Upload/indexing should not block unrelated navigation.
- Workbench snapshots should remain bounded or paginated as audit/action history grows.
- Production event processing must tolerate bursts through queue buffering.

## 13. Target Production Architecture

```mermaid
flowchart LR
  User["Workbench User"] --> UI["Conversation-first Workbench UI"]
  UI --> API["Workbench API"]
  API --> DB["Governance Database"]
  API --> Agent["Supervisor + Stage Specialists"]
  API --> Publisher["Explicit ADO Publisher"]

  ADO["Azure DevOps Service Hooks"] --> Gateway["Webhook Gateway"]
  Gateway --> RawStore["Raw Payload Store"]
  Gateway --> Idempotency["Idempotency Registry"]
  Gateway --> Queue["Durable Queue/Topic"]
  Queue --> Subscriber["Governance Subscriber"]
  Queue --> DLQ["Dead-letter Queue"]
  Subscriber --> InternalIngest["Internal Workbench Ingestion API"]
  InternalIngest --> Router["Deterministic Router"]
  Router --> DB
  Router --> Actions["Governed Actions"]

  Actions --> Human["Human Review"]
  Human --> Agent
  Agent --> Proposal["Pending Proposal"]
  Proposal --> Apply["Human Apply"]
  Apply --> Source["Workbench Source Of Record"]
  Source --> PublishApproval["Publish Approval"]
  PublishApproval --> Publisher
  Publisher --> Wiki["ADO Wiki"]
  Publisher --> Boards["ADO Boards"]
  Publisher --> Tests["ADO Test Plans"]
```

## 14. Core Workflow Requirements

### 14.1 Project Bootstrap

```mermaid
sequenceDiagram
  participant ADO as ADO
  participant GW as Webhook Gateway
  participant Q as Queue
  participant Sub as Subscriber
  participant WB as Workbench
  participant User as User

  ADO->>GW: project.created
  GW->>GW: Verify source and store raw payload
  GW->>Q: Publish normalized envelope
  Q->>Sub: Deliver event
  Sub->>WB: Internal project intake call
  WB->>WB: Create or update shell project
  WB->>WB: Seed placeholder documents
  User->>WB: Upload or link BRS/FRS/HLA/QA sources
  WB->>User: Show interview and governed proposals
```

MVP note: the direct project-created endpoint exists. Gateway/queue/subscriber is not yet implemented.

### 14.2 Stage Interview To Proposal

```mermaid
sequenceDiagram
  participant User as User
  participant UI as Workbench UI
  participant API as Workbench API
  participant Agent as Stage Specialist
  participant DB as Governance DB

  UI->>API: Load workbench snapshot
  API-->>UI: Interview progress, captured answers, reused context
  UI->>User: Show current question and prompt suggestions
  User->>UI: Answer question
  UI->>API: Chat answer with target context
  API->>DB: Persist interview answer
  alt More required inputs missing
    API-->>UI: Next question
  else Section ready
    API->>Agent: Draft section proposal from captured evidence
    Agent->>DB: Create pending governed action
    API-->>UI: Proposal created - Review in Actions
  end
```

### 14.3 Webhook Comment Governance

```mermaid
sequenceDiagram
  participant ADO as ADO Work Item
  participant WB as Workbench API
  participant DB as Governance DB
  participant User as Human Reviewer
  participant Agent as Specialist

  ADO->>WB: workitem.commented
  WB->>DB: Store webhook event and audit receipt
  WB->>WB: Route relevance deterministically
  alt Relevant
    WB->>DB: Create triage_webhook_comment
    User->>WB: Triage with agent
    WB->>Agent: Draft governed proposal
    Agent->>DB: Create pending proposal
  else Irrelevant
    WB->>DB: Audit ignored event
  end
```

### 14.4 Apply And Publish

```mermaid
sequenceDiagram
  participant User as User
  participant WB as Workbench API
  participant DB as Governance DB
  participant ADO as Azure DevOps

  User->>WB: Apply proposal
  WB->>WB: Validate policy and gates
  WB->>DB: Update section/action/version/audit
  User->>WB: Approve publish
  WB->>WB: Validate publish readiness
  WB->>ADO: Push wiki/work item/test artifact
  WB->>DB: Store remote ref and publish audit
```

## 15. Data And Lineage Requirements

The platform must maintain lineage across:

- Source document upload/link.
- Extracted source evidence.
- Interview answer.
- Reused answer.
- Clarification request and answer.
- Agent run and stage skill.
- Proposed action.
- Applied section version.
- Diagram render artifact.
- ADO publish artifact.
- Webhook source event.
- Audit event.

Current implementation stores much of this as payload metadata and related records. Production should promote key lineage fields into first-class queryable columns or indexed metadata.

## 16. Not Yet Done / Intended Work

This section captures the main work that has been intended, discussed, or partially pursued but is not production-complete.

### 16.1 Production Ingestion

- Build Webhook Gateway.
- Store raw webhook payloads outside the workbench API.
- Add durable queue/topic.
- Add Governance Subscriber.
- Add dead-letter queue and replay UI.
- Add source verification, request signing where possible, and secret rotation.
- Add event ordering and correlation strategy.

### 16.2 Production Security

- Add SSO.
- Add real user identity and role mapping.
- Enforce project-scoped authorization.
- Enforce role-specific Apply/Approve/Publish/Clear permissions.
- Add immutable actor identity to audit events.
- Add service-to-service auth for subscriber/internal APIs.

### 16.3 Production Data Platform

- Replace local SQLite for production deployments.
- Add migration tooling.
- Add backup/restore tests.
- Add retention and archival policies.
- Add pagination/search for audit, actions, webhooks, and agent runs.

### 16.4 Documentation Intelligence

- Improve DOCX/PDF extraction quality and structure detection.
- Add source citations with page/section/paragraph references.
- Add reviewer scoring for extracted evidence.
- Add document version comparison.
- Add cross-document memory from BRS to FRS, HLA, QA.
- Add evidence conflict detection when documents disagree.

### 16.5 Agent Maturity

- Add multi-specialist collaboration.
- Add reviewer/critic pass before proposal creation.
- Add prompt versioning.
- Add agent evaluation fixtures.
- Add rejection analytics to improve prompts.
- Add stage-skill coverage reports.
- Add stricter tool allowlist enforcement with audit display.

### 16.6 ADO Publish And Sync

- Add explicit publish queue.
- Add publish lifecycle: proposed, approved, publishing, published, failed, superseded.
- Add ADO work-item publish UI separate from plan Apply.
- Add bidirectional drift detection.
- Add conflict handling when ADO wiki/work items change externally.
- Add ADO Test Plans integration hardening.
- Add service principal/PAT replacement strategy for production.

### 16.7 QA Governance

- Add formal QA coverage matrix.
- Add environment/build/release metadata to evidence.
- Add UAT readiness gates.
- Add defect lifecycle reconciliation with ADO.
- Add sign-off controls that require human authority.

### 16.8 Diagrams

- Add production PlantUML renderer deployment guidance.
- Add renderer health checks.
- Add visual versioning and compare.
- Add diagram publish failure recovery.
- Add richer diagram templates per architecture view.

### 16.9 UX And Validation

- Add Playwright smoke tests.
- Harden responsive layout.
- Reduce repeated/duplicated panels.
- Improve process history and error recovery copy.
- Add review workflows for reused context.
- Add guided onboarding for first project setup.

### 16.10 Operations

- Add observability dashboards.
- Add correlation IDs across webhooks, actions, agent runs, and publish events.
- Add operator console for webhook events and DLQ.
- Add readiness endpoint for project/document/stage blockers.
- Add deployment runbooks.

## 17. Release Plan

### Phase 0: Local MVP And Demo Readiness

Goal: controlled local validation and demos.

Required:

- Direct webhook endpoints.
- Postman collection.
- Mock ADO mode.
- Mock PlantUML render mode.
- Stage interview and proposal flow.
- Actions history.
- Basic tests and build.

Status: mostly implemented.

### Phase 1: Governed Alpha

Goal: internal team use with controlled data and limited ADO publishing.

Required:

- UI smoke automation.
- Better source citations.
- Clarification and interview polish.
- ADO publish status clarity.
- Role-aware UI, even before full SSO.
- Audit/action search.

Status: partial.

### Phase 2: Production Ingestion Beta

Goal: production-grade webhook and event intake.

Required:

- Gateway/queue/subscriber.
- DLQ/replay.
- Production database.
- SSO and project authorization.
- Observability dashboards.
- Deployment documentation.

Status: not yet done.

### Phase 3: Enterprise Governance GA

Goal: enterprise architecture and QA governance source of record.

Required:

- Full lineage visualization.
- Publish approvals and publish queue.
- Cross-document traceability and memory.
- Bidirectional ADO reconciliation.
- QA sign-off controls.
- Audit export and compliance reporting.

Status: not yet done.

## 18. Acceptance Matrix

| Capability | MVP acceptance | Production acceptance |
| --- | --- | --- |
| Project intake | Direct ADO event creates shell project idempotently. | Gateway/queue/subscriber creates project with replayable event history. |
| Document intake | Upload creates proposals, not direct edits. | Extraction is cited, versioned, scored, and reviewable. |
| Stage interview | Specialist asks current section question and captures answer. | Specialist reuses governed cross-document evidence and explains reuse. |
| Clarification | Pending clarification appears in UI and resumes proposal generation. | Clarifications have SLA, owner, search, and audit export. |
| Agent proposals | Proposal stays pending until Apply. | Proposal has prompt version, skill, source evidence, self-check, and evaluation lineage. |
| Webhook comments | Relevant comments create triage only. | Durable events, DLQ, replay, observability, and source verification exist. |
| Derived backlog | Plan is proposed and approved for publish only. | Approved plans publish through explicit queue with conflict/drift checks. |
| Architecture docs | HLA/ADR/diagrams can be drafted and applied. | Architecture gates, lineage, diagrams, and ADO Wiki publish are production-grade. |
| QA docs | BDD/test/evidence proposals exist. | Coverage, evidence, UAT, and sign-off are enforceable and auditable. |
| ADO publishing | Mock and controlled publish paths exist. | Publish lifecycle, retries, remote refs, and drift reconciliation are complete. |
| Security | Local development can run without login. | SSO, authorization, secret rotation, and immutable audit identity are mandatory. |
| Operations | Health check and local tests exist. | Dashboards, replay, backup/restore, runbooks, and readiness endpoints exist. |

## 19. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Users confuse proposal Apply with ADO publish. | Premature assumptions that ADO was updated. | Separate labels and lifecycle: Apply to workbench vs Publish to ADO. |
| Agents ask repeated questions. | User trust drops. | Same-document memory now exists; add cross-document memory and reuse review. |
| Source extraction is weak. | Generated requirements may be incomplete. | Add citations, extraction confidence, and reviewer checks. |
| Webhook endpoint is exposed directly in production. | Lost events, spoofing, retry gaps. | Build Gateway/Queue/Subscriber before production. |
| No SSO/role enforcement. | Governance actions lack enforceable accountability. | Add identity and authorization before enterprise deployment. |
| UI remains too busy. | Users miss questions or decisions. | Keep interview-first layout, collapse advanced tools, and automate UI smoke tests. |
| ADO drift creates duplicates. | Work items/wiki pages diverge. | Add remote ref reconciliation and drift detection. |

## 20. Open Product Questions

1. Which SSO provider and role model should be first: Azure AD, Entra ID groups, or another enterprise identity source?
2. Should production use Azure Service Bus, Event Grid, Kafka, or another queue/topic for webhook ingestion?
3. What is the canonical source of project truth: ADO project, workbench project, or an enterprise portfolio system?
4. Which document types must be production-grade first: BRS/FRS, HLA/ADR, QA, API contracts, or all equally?
5. What are the required approval roles for BRS, FRS, HLA, QA, and ADO publishing?
6. Should ADO publishing target Wiki first, Boards first, Test Plans first, or a staged rollout?
7. What audit retention and export requirements apply?
8. Which architecture frameworks and standards beyond BMAD should be first-class reference layers?

## 21. Recommended Next Backlog

### Immediate

1. Add Playwright smoke coverage for the interview answer, clarification, proposal Apply, diagram render, and Actions history flows.
2. Add a project readiness endpoint that summarizes blockers across BRS, FRS, HLA, QA, ADO publish, and webhooks.
3. Improve source citation display in proposals and captured evidence.
4. Add explicit `approved for publish` vs `published` UI status for derived ADO plans.
5. Add cross-document memory design for BRS -> FRS -> HLA -> QA.

### Next

1. Design SSO and role enforcement.
2. Design production database migration path.
3. Design Gateway/Queue/Subscriber deployment.
4. Add webhook event operator view.
5. Add publish queue and lifecycle model.

### Later

1. Add drift reconciliation with ADO.
2. Add QA sign-off and release readiness gates.
3. Add audit export and compliance reporting.
4. Add multi-agent specialist review.
5. Add production observability dashboards.

## 22. Summary

The product direction is sound: the workbench should be a governed architecture and QA documentation source of record, not an unsupervised automation engine.

The MVP has the right foundation: stage specialists, questions, proposals, webhooks, ADO integration, diagrams, BMAD guidance, and governed Apply/Reject. The main gap is not the governance model; it is production hardening, security, durability, observability, publishing lifecycle, and deeper documentation intelligence.

The next engineering emphasis should be:

1. Stabilize UI and automated browser tests.
2. Improve source evidence and citation quality.
3. Add role-aware governance.
4. Build production ingestion boundary.
5. Add publish lifecycle and ADO reconciliation.
