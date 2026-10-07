---
type: agent_skill
title: Derive implementation Tasks
description: Create dependency-ordered and verifiable Tasks only from approved
  detailed design or OpenSpec task contracts.
resource: skill://kente-sdlc/microservice/backlog-derive-implementation-tasks
tags:
  - agent-skill
  - backlog
  - kente-sdlc
  - microservice
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: backlog-derive-implementation-tasks
  version: 1.0.0
  status: active
  owner: product-delivery
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/architect
  taskTypes:
    - backlog/derive-implementation-tasks
  applicability:
    workbench:
      skillId: backlog/derive-implementation-tasks
      stage: shared
      domain: backlog
      eligibleStages:
        - hla
      agentMode: single_agent
      method: workbench
      methodRole: implementation-tasks
      priority: 118
      targetDocuments:
        - hla-pack
      targetSections: []
      promptSignals:
        - implementation task
        - derive tasks
        - openspec tasks
      requiresPromptSignal: true
      workflowIds:
        - backlog/derive-implementation-tasks
      artifactKinds:
        - implementation-task-plan
      sourceUrls: []
      subagentRoles: []
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/backlog-derive-implementation-tasks-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/backlog-derive-implementation-tasks-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/implementation-task-plan
  preconditions:
    - reviewed BRS FRS and HLA content as applicable
    - stable identifiers and acceptance criteria
    - existing ADO references and traceability links
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/method-routing-and-handoff
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - list_stage_outline
      - read_section
      - get_traceability
      - search_references
      - validate_document_draft
    denied:
      - direct_external_write
      - approval_mutation
  procedure:
    steps:
      - id: validate-inputs
        action: Validate the mandatory inputs and preconditions.
      - id: execute-task
        action: Execute the approved task procedure.
      - id: verify-outcome
        action: Verify artifacts, tests and semantic success.
  execution:
    stateChanging: false
    requiresAuthentication: true
    environments:
      - development
      - test
    timeoutSeconds: 900
    retry:
      automatic: false
      maximumAttempts: 1
    idempotency:
      required: true
      strategy: skill-digest-and-input-artifact-digest
    approval:
      mode: before_merge
      approvers:
        - product-delivery
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/backlog-derive-implementation-tasks-output@1.0.0
    successCriteria:
      - Implementation Task plan is traceable to governed source artifacts
      - No approval or execution status is fabricated
      - Human Apply or deterministic controls retain final authority
    failureCriteria:
      - block when authoritative source evidence is missing
      - return unresolved ownership or traceability gaps
      - route source defects to the accountable stage
    businessOutcomeConfirmation: artifact_validated
  failureHandling:
    routes:
      missing_input: block_and_report
      failed_test: return_for_correction
  observability:
    traceRequired: true
    recordSkillVersion: true
    recordAgentVersion: true
    recordToolVersions: true
    recordModelVersions: true
    recordDecisionEvidence: true
    piiRedactionRequired: true
verification:
  required: true
  strategyRef: test-strategy://kente-sdlc/backlog-derive-implementation-tasks@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/backlog-derive-implementation-tasks@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/backlog-derive-implementation-tasks@1.0.0
  harnessProfiles:
    - harness://kente-sdlc/sdlc-eval-runner@1.0.0
  modelPolicy:
    mode: executor
    allowedProfiles:
      - model-profile://kente-sdlc/gpt-5.6-luna
    minimumTrials: 1
  passCriteria:
    minimumPassRate: 0.95
    maximumCriticalFailures: 0
    maximumHighSeverityFailures: 0
    allDeterministicTestsMustPass: true
  evidenceRequired:
    - test-report
    - eval-report
    - redacted-traces
  retestTriggers:
    - skill_changed
    - agent_changed
    - model_changed
  attestationRequired: true
lifecycle:
  createdAt: 2026-07-24
  lastReviewedAt: 2026-07-24
  reviewCycle: P6M
  changeAuthority:
    - product-delivery
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Create dependency-ordered and verifiable Tasks only from approved detailed design or OpenSpec task contracts.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Create dependency-ordered and verifiable Tasks only from approved detailed design or OpenSpec task contracts.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the Implementation Task plan through the governed proposal or verification flow.

## Output Contract

Produce a structured Implementation Task plan with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Return a pending proposal only. Do not create, update or publish ADO work items and do not record approval or execution results.

