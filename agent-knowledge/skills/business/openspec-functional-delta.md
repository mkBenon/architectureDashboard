---
type: agent_skill
title: OpenSpec functional and API delta
description: Converts stable FRS or API behavior into an OpenSpec-style proposal
  and normative delta requirements with testable scenarios.
resource: skill://kente-sdlc/microservice/openspec-functional-delta
tags:
  - agent-skill
  - openspec
  - frs
  - api-contract
  - normative-spec
  - business
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: openspec-functional-delta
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
    - openspec.explore
    - openspec.propose
    - openspec.specs
  applicability:
    workbench:
      skillId: openspec-functional-delta
      stage: business
      domain: business
      eligibleStages:
        - business
      agentMode: multi_agent_review
      method: openspec
      methodRole: normative-functional-change
      priority: 75
      targetDocuments:
        - frs
        - api-contracts
      targetSections:
        - functional-reqs
        - integration
        - acceptance
        - matrix
        - api-contract-library
        - api-test-data
        - api-risk-gate
      promptSignals:
        - spec
        - change
        - delta
        - shall
        - must
        - scenario
        - api
        - contract
        - endpoint
        - status
        - acceptance
      requiresPromptSignal: false
      workflowIds:
        - openspec.explore
        - openspec.propose
        - openspec.specs
      artifactKinds:
        - change-proposal
        - delta-spec
        - normative-requirement
        - scenario
        - api-contract
      sourceUrls:
        - https://github.com/Fission-AI/openspec
      subagentRoles:
        - specification_reviewer
        - scenario_reviewer
        - contract_reviewer
      dependencySkillIds:
        - bmad-prd-functional-requirements
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/openspec-functional-delta-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/openspec-functional-delta-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/change-proposal
      - artifact://kente-sdlc/delta-spec
      - artifact://kente-sdlc/normative-requirement
      - artifact://kente-sdlc/scenario
      - artifact://kente-sdlc/api-contract
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/bmad-prd-functional-requirements
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - read_section
      - search_references
      - get_traceability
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
    responseSchemaRef: schema://kente-sdlc/openspec-functional-delta-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/openspec-functional-delta@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/openspec-functional-delta@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/openspec-functional-delta@1.0.0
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

Create a precise change contract after business intent and functional behavior are stable enough for downstream architecture, QA, and implementation.

## Required Inputs

Approved or review-ready requirement identifiers, current capability behavior, proposed behavior, API contract evidence, compatibility impact, acceptance outcomes, and links to the originating BRS/FRS.

## Workflow

1. Explore existing requirements and contracts before proposing a delta.
2. State why the change is needed, what changes, affected capabilities, and impact.
3. Classify each requirement as ADDED, MODIFIED, REMOVED, or RENAMED.
4. For a modified requirement, include the complete replacement requirement rather than a partial fragment.
5. Use SHALL or MUST for normative behavior and provide at least one `#### Scenario` with WHEN/THEN semantics per requirement.
6. Record migration and risk evidence for breaking changes or preprod/prod contract divergence.
7. Keep implementation details for the architecture/design handoff.

## Output Contract

Return change proposal and delta-spec content that is traceable to local FRS/API sections. Keep scenario outcomes observable and compatible with QA BDD/test-case generation.

## Guardrails

Do not apply or archive the change. Do not turn unresolved business intent into normative behavior. Do not confuse base URL differences with contract-shape differences.

## Handoffs

Cross-cutting technical design moves to [OpenSpec detailed design](/skills/hla/openspec-detailed-design.md). Scenarios move to [OpenSpec scenario verification](/skills/quality/openspec-scenario-verification.md).

## Citations

* [OpenSpec](/references/openspec.md)

