---
type: agent_skill
title: Architecture impact review
description: Produces traceable HLA, ADR, risk, and architecture-view proposals
  from approved business and functional context.
resource: skill://kente-sdlc/microservice/stage-skill-hla-architecture
tags:
  - agent-skill
  - hla
  - adr
  - architecture
  - microservice
timestamp: 2026-07-14T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: stage-skill-hla-architecture
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/architect
  taskTypes:
    - stage-charter
  applicability:
    workbench:
      skillId: stage-skill-hla-architecture
      stage: hla
      domain: hla
      eligibleStages:
        - hla
      agentMode: multi_agent_review
      method: workbench
      methodRole: stage-charter
      priority: 900
      targetDocuments:
        - hla-pack
      targetSections:
        - context
        - drivers
        - architecture-scope
        - principles
        - req-trace
        - asis
        - transition
        - target
        - business-view
        - information-view
        - application-view
        - technology-view
        - security-technology
        - raids
        - adrs
        - hla-approval
      promptSignals: []
      requiresPromptSignal: false
      workflowIds: []
      artifactKinds: []
      sourceUrls: []
      subagentRoles:
        - viewpoint_reviewer
        - risk_reviewer
        - decision_reviewer
      dependencySkillIds: []
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/stage-skill-hla-architecture-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/stage-skill-hla-architecture-output@1.0.0
    artifacts: []
  preconditions: []
  dependencies:
    skills: []
    policies: []
    artifacts: []
  tools:
    allowed:
      - list_stage_outline
      - read_section
      - search_references
      - get_traceability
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
        - architecture-governance
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/stage-skill-hla-architecture-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/stage-skill-hla-architecture@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/stage-skill-hla-architecture@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/stage-skill-hla-architecture@1.0.0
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
    - architecture-governance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Assess business, information, application, integration, security, and technology impacts without approving an architecture decision.

## Delegation

Use independent viewpoint and risk reviews only when the requested work spans multiple architecture domains.

## Operating Rules

1. Base architecture proposals on approved requirements, constraints, global standards, and explicit assumptions.
2. Separate baseline, transition, and target states and record decisions with alternatives and consequences.
3. Use BMAD for architecture facilitation and readiness; use OpenSpec for detailed change design and implementation-facing contracts.
4. Never claim an ADR, architecture view, or gate is approved.

## Handoffs

Use [BMAD architecture design](/skills/hla/bmad-architecture-design.md), [BMAD implementation readiness](/skills/hla/bmad-implementation-readiness.md), and [OpenSpec detailed design](/skills/hla/openspec-detailed-design.md) according to the selected section.

