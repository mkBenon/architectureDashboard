---
type: agent_skill
title: BMAD product brief elicitation
description: Facilitates evidence-led BRS discovery for problem, outcomes,
  scope, stakeholders, current/target process, requirements, and measurable
  success.
resource: skill://kente-sdlc/microservice/bmad-product-brief-elicitation
tags:
  - agent-skill
  - bmad
  - brs
  - elicitation
  - business
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: bmad-product-brief-elicitation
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
    - bmad-product-brief
    - bmad-advanced-elicitation
    - bmad-review-adversarial-general
  applicability:
    workbench:
      skillId: bmad-product-brief-elicitation
      stage: business
      domain: business
      eligibleStages:
        - business
      agentMode: multi_agent_review
      method: bmad
      methodRole: discovery-and-business-brief
      priority: 85
      targetDocuments:
        - brs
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
      promptSignals:
        - discover
        - elicit
        - problem
        - objective
        - outcome
        - scope
        - stakeholder
        - business requirement
        - process
        - risk
      requiresPromptSignal: false
      workflowIds:
        - bmad-product-brief
        - bmad-advanced-elicitation
        - bmad-review-adversarial-general
      artifactKinds:
        - business-brief
        - business-requirement
        - scope
        - stakeholder-map
        - success-measure
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
      subagentRoles:
        - evidence_analyst
        - stakeholder_reviewer
        - traceability_reviewer
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/bmad-product-brief-elicitation-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/bmad-product-brief-elicitation-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/business-brief
      - artifact://kente-sdlc/business-requirement
      - artifact://kente-sdlc/scope
      - artifact://kente-sdlc/stakeholder-map
      - artifact://kente-sdlc/success-measure
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/method-routing-and-handoff
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - read_section
      - search_references
      - get_traceability
      - check_brs_completeness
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
    responseSchemaRef: schema://kente-sdlc/bmad-product-brief-elicitation-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/bmad-product-brief-elicitation@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/bmad-product-brief-elicitation@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/bmad-product-brief-elicitation@1.0.0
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
  createdAt: 2026-07-15
  lastReviewedAt: 2026-07-24
  reviewCycle: P6M
  changeAuthority:
    - business-analysis
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Help the Business Owner and Functional Analyst turn evidence into a right-sized BRS without manufacturing business decisions.

## Required Inputs

Problem evidence, affected users and stakeholders, desired outcomes, scope boundaries, current process, constraints, success measures, ownership, assumptions, and known risks.

## Workflow

1. Determine whether the user is creating, updating, or validating the BRS section.
2. Read existing project evidence and reuse answers already captured elsewhere.
3. Elicit the problem and desired outcome before proposing a solution.
4. Separate facts, assumptions, unknowns, decisions, and out-of-scope items.
5. Make objectives and requirements measurable where evidence supports a measure; ask the owner rather than inventing targets.
6. Map eTOM processes only as recommendations requiring human confirmation.
7. Validate coherence and completeness, then return one document-ready proposal.

## Output Contract

Use concise business language. Requirements identify value, owner or beneficiary, intended outcome, scope boundary, and a stable identifier when applicable. Keep implementation design out of the BRS.

## Guardrails

Do not convert exploratory statements into normative OpenSpec requirements yet. Do not infer approval, priority, budget, target metrics, or regulatory interpretation.

## Handoffs

Approved BRS intent feeds [BMAD functional requirements](/skills/business/bmad-prd-functional-requirements.md). Normative change specifications begin only after functional behavior is stable.

## Citations

* [BMAD Method](/references/bmad-method.md)

