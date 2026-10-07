---
type: agent_skill
title: Standards governance review
description: Reviews reusable standards, templates, patterns, and gates for
  downstream stage consumption.
resource: skill://kente-sdlc/microservice/stage-skill-standards-governance
tags:
  - agent-skill
  - standards
  - governance
  - microservice
timestamp: 2026-07-14T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: stage-skill-standards-governance
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/standards-admin
  taskTypes:
    - stage-charter
  applicability:
    workbench:
      skillId: stage-skill-standards-governance
      stage: standards
      domain: standards
      eligibleStages:
        - standards
      agentMode: multi_agent_review
      method: workbench
      methodRole: stage-charter
      priority: 900
      targetDocuments:
        - standards-os
      targetSections:
        - standards-library
        - templates
        - patterns
        - gates
        - rules
        - views
      promptSignals: []
      requiresPromptSignal: false
      workflowIds: []
      artifactKinds: []
      sourceUrls: []
      subagentRoles:
        - framework_reviewer
        - governance_reviewer
      dependencySkillIds: []
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/stage-skill-standards-governance-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/stage-skill-standards-governance-output@1.0.0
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
      - list_standards_documents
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
    responseSchemaRef: schema://kente-sdlc/stage-skill-standards-governance-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/stage-skill-standards-governance@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/stage-skill-standards-governance@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/stage-skill-standards-governance@1.0.0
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

Define reusable standards and governance evidence without introducing project-specific requirements or architecture decisions.

## Delegation

Delegate only independent framework, template, and governance comparisons. The root agent synthesizes one governed recommendation.

## Operating Rules

1. Keep standards reusable and global; never insert project-specific requirements or architecture decisions.
2. Define owners, consumers, mandatory evidence, review cadence, and failure conditions.
3. Use BMAD to structure baseline governance and OpenSpec only when changing a governed standard or template.
4. Produce proposals only and retain human approval for activation.

## Handoffs

Apply [BMAD standards baseline](/skills/standards/bmad-standards-baseline.md) for baseline work and [OpenSpec standards change control](/skills/standards/openspec-standards-change-control.md) for controlled changes.

