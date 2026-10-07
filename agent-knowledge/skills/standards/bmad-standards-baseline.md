---
type: agent_skill
title: BMAD standards baseline
description: Uses BMAD discovery and planning disciplines to define reusable
  organizational context, templates, patterns, gates, and evidence expectations.
resource: skill://kente-sdlc/microservice/bmad-standards-baseline
tags:
  - agent-skill
  - bmad
  - standards
  - governance
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: bmad-standards-baseline
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/standards-admin
  taskTypes:
    - bmad-product-brief
    - bmad-advanced-elicitation
    - bmad-review-adversarial-general
  applicability:
    workbench:
      skillId: bmad-standards-baseline
      stage: standards
      domain: standards
      eligibleStages:
        - standards
      agentMode: multi_agent_review
      method: bmad
      methodRole: governance-baseline
      priority: 80
      targetDocuments:
        - standards-os
      targetSections:
        - standards-library
        - templates
        - patterns
        - gates
        - rules
        - views
      promptSignals:
        - baseline
        - standard
        - template
        - pattern
        - gate
        - governance
        - quality rule
        - architecture view
      requiresPromptSignal: false
      workflowIds:
        - bmad-product-brief
        - bmad-advanced-elicitation
        - bmad-review-adversarial-general
      artifactKinds:
        - standards-baseline
        - template
        - reusable-pattern
        - governance-gate
        - quality-rule
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
      subagentRoles:
        - framework_reviewer
        - governance_reviewer
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/bmad-standards-baseline-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/bmad-standards-baseline-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/standards-baseline
      - artifact://kente-sdlc/template
      - artifact://kente-sdlc/reusable-pattern
      - artifact://kente-sdlc/governance-gate
      - artifact://kente-sdlc/quality-rule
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
    responseSchemaRef: schema://kente-sdlc/bmad-standards-baseline-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/bmad-standards-baseline@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/bmad-standards-baseline@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/bmad-standards-baseline@1.0.0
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
    - architecture-governance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Establish a global, reusable baseline that tells downstream specialists what method, template, evidence, ownership, traceability, and quality rules they must follow.

## Required Inputs

Current global standards, organization templates and patterns, target consumers, accountable owner, review cadence, and mandatory evidence for each gate.

## Workflow

1. Discover the organizational problem the standard solves and its downstream consumers.
2. Separate confirmed policy from assumptions and unresolved governance decisions.
3. Define the minimum reusable structure, evidence, owner, and review cadence.
4. Challenge the proposal adversarially for ambiguity, unenforceable language, overlap, and missing failure conditions.
5. Return a global standards proposal; never write project-specific requirements or architecture.

## Output Contract

Produce concise, enforceable standards language. Gates name purpose, evidence, approver, pass/fail condition, and blocked downstream action. Templates name sections, ownership, traceability, and quality checks.

## Guardrails

BMAD is used here as a facilitation discipline rather than copied as an organizational policy. Organization-approved standards override generic method advice.

## Handoffs

When a baseline itself must change, hand off to [OpenSpec standards change control](/skills/standards/openspec-standards-change-control.md). Downstream consumers use Business, HLA, and Quality skills.

## Citations

* [BMAD Method](/references/bmad-method.md)

