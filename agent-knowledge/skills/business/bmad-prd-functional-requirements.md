---
type: agent_skill
title: BMAD functional requirements discipline
description: Converts approved business intent into stable, traceable FRS
  capabilities, functional requirements, NFR references, integrations, and
  acceptance criteria.
resource: skill://kente-sdlc/microservice/bmad-prd-functional-requirements
tags:
  - agent-skill
  - bmad
  - frs
  - prd
  - requirements
  - business
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: bmad-prd-functional-requirements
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
    - bmad-prd
    - bmad-validate-prd
    - bmad-review-adversarial-general
  applicability:
    workbench:
      skillId: bmad-prd-functional-requirements
      stage: business
      domain: business
      eligibleStages:
        - business
      agentMode: multi_agent_review
      method: bmad
      methodRole: planning-and-functional-specification
      priority: 85
      targetDocuments:
        - frs
      targetSections:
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
      promptSignals:
        - functional requirement
        - frs
        - use case
        - journey
        - actor
        - acceptance
        - non-functional
        - integration
        - sid
        - traceability
      requiresPromptSignal: false
      workflowIds:
        - bmad-prd
        - bmad-validate-prd
        - bmad-review-adversarial-general
      artifactKinds:
        - functional-requirement
        - use-case
        - acceptance-criterion
        - nfr
        - integration-requirement
        - traceability
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
      subagentRoles:
        - coverage_reviewer
        - acceptance_reviewer
        - information_reviewer
      dependencySkillIds:
        - bmad-product-brief-elicitation
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/bmad-prd-functional-requirements-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/bmad-prd-functional-requirements-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/functional-requirement
      - artifact://kente-sdlc/use-case
      - artifact://kente-sdlc/acceptance-criterion
      - artifact://kente-sdlc/nfr
      - artifact://kente-sdlc/integration-requirement
      - artifact://kente-sdlc/traceability
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/bmad-product-brief-elicitation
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
    responseSchemaRef: schema://kente-sdlc/bmad-prd-functional-requirements-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/bmad-prd-functional-requirements@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/bmad-prd-functional-requirements@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/bmad-prd-functional-requirements@1.0.0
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

Produce an FRS that describes capabilities and externally observable behavior clearly enough for architecture, API, QA, and delivery specialists to elaborate.

## Required Inputs

Approved BRS requirements, actors, journeys, business rules, process mappings, SID concepts, constraints, known integrations, NFR drivers, and owner-approved acceptance outcomes.

## Workflow

1. Establish explicit BRS-to-FRS coverage before drafting.
2. Describe capabilities and behavior, not implementation architecture.
3. Assign stable identifiers and link each functional requirement to business intent.
4. State actor, trigger, preconditions, main outcome, exceptions, information, and integration needs where applicable.
5. Write testable acceptance criteria and flag missing owner decisions.
6. Validate requirement quality, coverage, consistency, feasibility assumptions, and scope leakage.

## Output Contract

Functional requirements use clear mandatory language without encoding an implementation choice. Acceptance criteria may use Given/When/Then and must expose observable outcomes. NFRs identify measurable quality attributes or references.

## Guardrails

Do not silently descope uncovered BRS requirements. Do not define architecture components as requirements unless they are externally mandated constraints.

## Handoffs

Stable functional/API behavior feeds [OpenSpec functional delta](/skills/business/openspec-functional-delta.md). Approved FRS constraints feed the HLA and QA stages.

## Citations

* [BMAD Method](/references/bmad-method.md)

