---
type: agent_skill
title: BMAD-compatible risk-based test strategy
description: Uses BMAD readiness and QA disciplines to prioritize quality risks,
  levels, environments, automation, evidence, and release controls without
  pretending the optional TEA module is installed.
resource: skill://kente-sdlc/qa/bmad-risk-based-test-strategy
tags:
  - agent-skill
  - bmad
  - qa
  - risk-based-testing
  - quality
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: bmad-risk-based-test-strategy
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
    - bmad-check-implementation-readiness
    - bmad-qa-generate-e2e-tests
  applicability:
    workbench:
      skillId: bmad-risk-based-test-strategy
      stage: quality
      domain: quality
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: bmad
      methodRole: risk-based-quality-planning
      priority: 82
      targetDocuments:
        - qa-assurance
      targetSections:
        - qa-strategy
        - quality-risks
        - coverage-matrix
        - api-evidence
        - uat-evidence
        - defects-closure
      promptSignals:
        - strategy
        - risk
        - priority
        - coverage
        - nfr
        - environment
        - automation
        - release
        - readiness
        - evidence
      requiresPromptSignal: false
      workflowIds:
        - bmad-check-implementation-readiness
        - bmad-qa-generate-e2e-tests
      artifactKinds:
        - test-strategy
        - quality-risk
        - coverage-plan
        - automation-priority
        - release-readiness
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
      subagentRoles:
        - risk_reviewer
        - coverage_reviewer
        - evidence_reviewer
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/bmad-risk-based-test-strategy-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/bmad-risk-based-test-strategy-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/test-strategy
      - artifact://kente-sdlc/quality-risk
      - artifact://kente-sdlc/coverage-plan
      - artifact://kente-sdlc/automation-priority
      - artifact://kente-sdlc/release-readiness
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
    responseSchemaRef: schema://kente-sdlc/bmad-risk-based-test-strategy-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/bmad-risk-based-test-strategy@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/bmad-risk-based-test-strategy@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/bmad-risk-based-test-strategy@1.0.0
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

Create a risk-based quality strategy from approved requirements, architecture drivers, API contracts, and known operational risks.

## Required Inputs

Approved functional and non-functional requirements, acceptance criteria, architecture risks, API contracts, environments, data constraints, critical journeys, release criteria, and evidence expectations.

## Workflow

1. Identify product, integration, security, performance, data, operational, migration, and compliance risks.
2. Assess impact and likelihood using organization-approved scales.
3. Map risks to test levels, scenarios, data, environments, automation candidates, evidence, and owners.
4. Prioritize critical journeys and API behaviors; distinguish functional confidence from performance/load evidence.
5. Define entry, exit, defect, retest, UAT, and residual-risk controls.
6. Review traceability and identify missing coverage without recording execution results.

## Output Contract

Produce a strategy or risk proposal that identifies scope, exclusions, risk priority, test approach, environment/data needs, automation intent, evidence, and gate implications.

## Guardrails

This skill uses capabilities available in core BMAD and workbench governance. Advanced Test Architect/TEA workflows are optional BMAD modules and must be installed, versioned, and approved before their specific behavior is claimed.

## Handoffs

Normative scenarios use [OpenSpec scenario verification](/skills/quality/openspec-scenario-verification.md). Completion evidence uses [OpenSpec change verification](/skills/quality/openspec-change-verification.md).

## Citations

* [BMAD Method](/references/bmad-method.md)

