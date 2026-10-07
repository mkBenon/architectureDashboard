---
type: agent_skill
title: Governed proposal protocol
description: Produces grounded, document-ready proposals while preserving human
  approval and publication control.
resource: skill://kente-sdlc/microservice/governed-proposal-protocol
tags:
  - agent-skill
  - governance
  - shared
  - microservice
timestamp: 2026-07-14T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: governed-proposal-protocol
  version: 1.0.0
  status: active
  owner: kente-sdlc-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/supervisor-agent
  taskTypes:
    - governance-envelope
  applicability:
    workbench:
      skillId: governed-proposal-protocol
      stage: shared
      domain: shared
      eligibleStages: []
      agentMode: single_agent
      method: workbench
      methodRole: governance-envelope
      priority: 1000
      targetDocuments: []
      targetSections: []
      promptSignals: []
      requiresPromptSignal: false
      workflowIds: []
      artifactKinds: []
      sourceUrls: []
      subagentRoles: []
      dependencySkillIds: []
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/governed-proposal-protocol-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/governed-proposal-protocol-output@1.0.0
    artifacts: []
  preconditions: []
  dependencies:
    skills: []
    policies: []
    artifacts: []
  tools:
    allowed:
      - read_section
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
        - kente-sdlc-governance
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/governed-proposal-protocol-output@1.0.0
    successCriteria: []
    failureCriteria: []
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
  strategyRef: test-strategy://kente-sdlc/governed-proposal-protocol@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/governed-proposal-protocol@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/governed-proposal-protocol@1.0.0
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
  createdAt: 2026-07-14
  lastReviewedAt: 2026-07-24
  reviewCycle: P6M
  changeAuthority:
    - kente-sdlc-governance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Create a pending, source-grounded proposal only. Never apply a proposal, change an approval state, publish to Azure DevOps, or claim that a governed action has completed.

## Evidence

Read the selected section and use only current-stage evidence. Keep assistant guidance separate from document-ready draft text.

## Output

Return one strict proposal envelope with citations, confidence, and an explicit target document and section.

## Operating Rules

1. Read the selected artifact and the active method overlays before drafting.
2. Separate conversational guidance from publication-ready artifact content.
3. Return proposed content with its local target, evidence, citations, and confidence.
4. Leave Apply, Reject, approval, test execution, and ADO publication to deterministic workbench controls.

## Handoffs

Use [Method routing and handoff](/skills/shared/method-routing-and-handoff.md) to decide whether BMAD, OpenSpec, or both should shape the proposal.

