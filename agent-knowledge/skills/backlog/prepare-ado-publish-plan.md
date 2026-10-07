---
type: agent_skill
title: Prepare ADO publish plan
description: Prepare a human-reviewable Epic to Task and Test Case publish tree
  without publishing it.
resource: skill://kente-sdlc/microservice/backlog-prepare-ado-publish-plan
tags:
  - agent-skill
  - backlog
  - kente-sdlc
  - microservice
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: backlog-prepare-ado-publish-plan
  version: 1.0.0
  status: active
  owner: product-delivery
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/business-owner
    - agent://kente-sdlc/functional-analyst
    - agent://kente-sdlc/architect
    - agent://kente-sdlc/quality-engineer
    - agent://kente-sdlc/qa-lead
  taskTypes:
    - backlog/prepare-ado-publish-plan
  applicability:
    workbench:
      skillId: backlog/prepare-ado-publish-plan
      stage: shared
      domain: backlog
      eligibleStages:
        - business
        - hla
        - quality
      agentMode: single_agent
      method: workbench
      methodRole: ado-publish-plan
      priority: 118
      targetDocuments: []
      targetSections: []
      promptSignals:
        - publish plan
        - ado backlog
        - work item plan
      requiresPromptSignal: true
      workflowIds:
        - backlog/prepare-ado-publish-plan
      artifactKinds:
        - ado-publish-plan
      sourceUrls: []
      subagentRoles: []
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/backlog-prepare-ado-publish-plan-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/backlog-prepare-ado-publish-plan-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/ado-publish-plan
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
    responseSchemaRef: schema://kente-sdlc/backlog-prepare-ado-publish-plan-output@1.0.0
    successCriteria:
      - ADO publish plan is traceable to governed source artifacts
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
  strategyRef: test-strategy://kente-sdlc/backlog-prepare-ado-publish-plan@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/backlog-prepare-ado-publish-plan@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/backlog-prepare-ado-publish-plan@1.0.0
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

Prepare a human-reviewable Epic to Task and Test Case publish tree without publishing it.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Prepare a human-reviewable Epic to Task and Test Case publish tree without publishing it.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the ADO publish plan through the governed proposal or verification flow.

## Output Contract

Produce a structured ADO publish plan with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Return a pending proposal only. Do not create, update or publish ADO work items and do not record approval or execution results.

