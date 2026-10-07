---
type: agent_skill
title: Provision test environment
description: Provide isolated infrastructure for repeatable testing.
resource: skill://kente-sdlc/testing/provision-test-environment
tags:
  - agent-skill
  - testing
  - kente-sdlc
  - tdd
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: provision-test-environment
  version: 1.0.0
  status: active
  owner: quality-engineering
  domain: testing
  riskLevel: high
spec:
  allowedAgents:
    - agent://kente-sdlc/business-owner
    - agent://kente-sdlc/functional-analyst
    - agent://kente-sdlc/architect
    - agent://kente-sdlc/quality-engineer
    - agent://kente-sdlc/qa-lead
  taskTypes:
    - testing/provision-test-environment
  applicability:
    workbench:
      skillId: testing/provision-test-environment
      stage: shared
      domain: testing
      eligibleStages:
        - business
        - hla
        - quality
      agentMode: multi_agent_review
      method: workbench
      methodRole: provision-test-environment
      priority: 105
      targetDocuments: []
      targetSections: []
      promptSignals:
        - test environment
        - ephemeral
        - provision
        - dependency
      requiresPromptSignal: true
      workflowIds:
        - testing/provision-test-environment
      artifactKinds:
        - test-environment
      sourceUrls: []
      subagentRoles:
        - traceability_reviewer
        - delivery_reviewer
      dependencySkillIds:
        - governed-proposal-protocol
      executionAuthority: execute
  inputs:
    schemaRef: schema://kente-sdlc/provision-test-environment-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/provision-test-environment-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/test-environment
  preconditions:
    - approved requirement or architecture risk
    - testable acceptance outcome
    - environment data and contract constraints
  dependencies:
    skills:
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
    stateChanging: true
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
      strategy: artifact-version-and-environment-key
    approval:
      mode: before_merge
      approvers:
        - quality-engineering
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/provision-test-environment-output@1.0.0
    successCriteria:
      - Test environment is traceable to governed source artifacts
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
  strategyRef: test-strategy://kente-sdlc/provision-test-environment@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/provision-test-environment@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/provision-test-environment@1.0.0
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
    - quality-engineering
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Provide isolated infrastructure for repeatable testing.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Create local or ephemeral dependencies and configuration.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the Test environment through the governed proposal or verification flow.

## Output Contract

Produce a structured Test environment with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Execution may use only an approved deterministic workbench runner. Never infer a pass result from a plan or missing evidence.

