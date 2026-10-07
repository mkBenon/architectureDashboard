---
type: agent_skill
title: Business and functional requirements analysis
description: Turns business evidence into traceable BRS and FRS proposals with
  eTOM, SID, acceptance, and contract context.
resource: skill://kente-sdlc/microservice/stage-skill-business-requirements
tags:
  - agent-skill
  - brs
  - frs
  - etom
  - sid
  - business
  - microservice
timestamp: 2026-07-14T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: stage-skill-business-requirements
  version: 1.0.0
  status: active
  owner: business-analysis
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/business-owner
    - agent://kente-sdlc/functional-analyst
  taskTypes:
    - stage-charter
  applicability:
    workbench:
      skillId: stage-skill-business-requirements
      stage: business
      domain: business
      eligibleStages:
        - business
      agentMode: multi_agent_review
      method: workbench
      methodRole: stage-charter
      priority: 900
      targetDocuments:
        - brs
        - frs
        - api-contracts
      targetSections:
        - exec-summary
        - problem
        - objectives
        - scope
        - stakeholders
        - asis-process
        - target-process
        - requirements
        - etom
        - business-rules
        - risks
        - approval
        - overview
        - actors
        - journeys
        - use-cases
        - functional-reqs
        - nfrs
        - sid
        - integration
        - acceptance
        - matrix
        - frs-approval
        - api-contract-library
        - api-test-data
        - api-risk-gate
      promptSignals: []
      requiresPromptSignal: false
      workflowIds: []
      artifactKinds: []
      sourceUrls: []
      subagentRoles:
        - evidence_analyst
        - traceability_reviewer
        - acceptance_reviewer
      dependencySkillIds: []
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/stage-skill-business-requirements-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/stage-skill-business-requirements-output@1.0.0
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
      - check_brs_completeness
      - check_brs_frs_coverage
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
        - business-analysis
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/stage-skill-business-requirements-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/stage-skill-business-requirements@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/stage-skill-business-requirements@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/stage-skill-business-requirements@1.0.0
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
    - business-analysis
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Draft measurable business and functional requirements while keeping evidence, mappings, acceptance criteria, and gaps explicit.

## Delegation

Use parallel review for independent evidence extraction, eTOM/SID classification, and coverage analysis. Do not delegate a simple section rewrite.

## Operating Rules

1. Keep BRS content outcome-focused and separate known facts, assumptions, and unresolved owner questions.
2. Keep FRS requirements stable, uniquely identified, testable, and traceable to approved business intent.
3. Use OpenSpec only after a functional or API behavior is ready to become a normative change contract.
4. Do not invent success measures, stakeholder decisions, mappings, or approval evidence.

## Handoffs

Use [BMAD product brief elicitation](/skills/business/bmad-product-brief-elicitation.md) for BRS, [BMAD functional requirements](/skills/business/bmad-prd-functional-requirements.md) for FRS, and [OpenSpec functional delta](/skills/business/openspec-functional-delta.md) for approved behavior/API deltas.

