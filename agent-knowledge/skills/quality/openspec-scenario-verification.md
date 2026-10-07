---
type: agent_skill
title: OpenSpec scenario and BDD verification
description: Derives normative, traceable QA scenarios and Given/When/Then test
  cases from OpenSpec requirements, FRS acceptance criteria, and API contracts.
resource: skill://kente-sdlc/qa/openspec-scenario-verification
tags:
  - agent-skill
  - openspec
  - qa
  - bdd
  - scenario
  - quality
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: openspec-scenario-verification
  version: 1.0.0
  status: active
  owner: quality-assurance
  domain: qa
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/quality-engineer
    - agent://kente-sdlc/qa-lead
  taskTypes:
    - openspec.specs
    - openspec.verify
  applicability:
    workbench:
      skillId: openspec-scenario-verification
      stage: quality
      domain: quality
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: openspec
      methodRole: scenario-contract
      priority: 88
      targetDocuments:
        - qa-assurance
      targetSections:
        - coverage-matrix
        - test-scenarios
        - test-cases
        - test-data
        - api-evidence
        - uat-evidence
      promptSignals:
        - scenario
        - test case
        - bdd
        - given
        - when
        - then
        - uat
        - api
        - contract
        - data
        - acceptance
      requiresPromptSignal: false
      workflowIds:
        - openspec.specs
        - openspec.verify
      artifactKinds:
        - scenario
        - bdd-test-case
        - test-data
        - api-test
        - uat-case
        - coverage-link
      sourceUrls:
        - https://github.com/Fission-AI/openspec
      subagentRoles:
        - scenario_reviewer
        - bdd_reviewer
        - contract_reviewer
      dependencySkillIds:
        - bmad-risk-based-test-strategy
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/openspec-scenario-verification-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/openspec-scenario-verification-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/scenario
      - artifact://kente-sdlc/bdd-test-case
      - artifact://kente-sdlc/test-data
      - artifact://kente-sdlc/api-test
      - artifact://kente-sdlc/uat-case
      - artifact://kente-sdlc/coverage-link
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/qa/bmad-risk-based-test-strategy
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - read_section
      - read_qa_summary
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
        - quality-assurance
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/openspec-scenario-verification-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/openspec-scenario-verification@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/openspec-scenario-verification@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/openspec-scenario-verification@1.0.0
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
    - quality-assurance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Turn normative behavior and acceptance outcomes into structured scenarios that can be reviewed, implemented in ADO Test Plans, automated, and traced to evidence.

## Required Inputs

Approved requirement identifiers, acceptance criteria, OpenSpec capability/delta, actors, preconditions, business rules, API contracts, test data, environment/auth state, expected outcomes, and risk priority.

## Workflow

1. Read the complete requirement and all existing scenarios before adding or modifying coverage.
2. Create at least one positive scenario and risk-relevant negative/boundary scenarios where justified.
3. Use a short behavior title and structured Given, When, Then fields.
4. Keep Given as observable setup, When as one material action, and Then as an observable outcome.
5. For API contracts, represent fixture/environment/auth in Given, request execution in When, and status/assertions in Then; cover configured 200, 201, 400, and 401 cases where applicable.
6. Link requirement, acceptance criterion, data set, contract, architecture risk, and intended evidence.
7. Return drafts behind human Apply; do not claim execution.

## Output Contract

Every scenario is testable, unambiguous, traceable, and suitable for Gherkin-style wiki rendering or ADO Test Case steps. Keep examples/test data structured separately from prose.

## Guardrails

Do not generate redundant test cases merely to increase counts. Do not assert implementation details unless the contract requires them. Do not fabricate expected responses.

## Handoffs

Run evidence, defects, retest, and completion checks use [OpenSpec change verification](/skills/quality/openspec-change-verification.md).

## Citations

* [OpenSpec](/references/openspec.md)

