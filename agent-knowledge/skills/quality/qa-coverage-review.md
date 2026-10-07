---
type: agent_skill
title: QA coverage and BDD review
description: Derives governed QA coverage, BDD scenarios, evidence gaps, and
  automation priorities from approved requirements.
resource: skill://kente-sdlc/qa/stage-skill-quality-engineering
tags:
  - agent-skill
  - qa
  - bdd
  - evidence
  - quality
timestamp: 2026-07-14T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: stage-skill-quality-engineering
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
    - stage-charter
  applicability:
    workbench:
      skillId: stage-skill-quality-engineering
      stage: quality
      domain: quality
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: workbench
      methodRole: stage-charter
      priority: 900
      targetDocuments:
        - qa-assurance
      targetSections:
        - qa-strategy
        - quality-risks
        - coverage-matrix
        - test-scenarios
        - test-cases
        - test-data
        - api-evidence
        - uat-evidence
        - defects-closure
      promptSignals: []
      requiresPromptSignal: false
      workflowIds: []
      artifactKinds: []
      sourceUrls: []
      subagentRoles:
        - coverage_reviewer
        - bdd_reviewer
        - evidence_reviewer
      dependencySkillIds: []
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/stage-skill-quality-engineering-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/stage-skill-quality-engineering-output@1.0.0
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
    responseSchemaRef: schema://kente-sdlc/stage-skill-quality-engineering-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/stage-skill-quality-engineering@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/stage-skill-quality-engineering@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/stage-skill-quality-engineering@1.0.0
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
    - quality-assurance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Derive testable quality assurance proposals and identify evidence gaps without recording test execution or sign-off.

## Delegation

Use parallel coverage, BDD, and evidence analysis for broad QA requests. Keep a single test-case edit as a root-only task.

## Operating Rules

1. Derive tests from approved requirements, acceptance criteria, API contracts, architecture risks, and applicable standards.
2. Keep scenarios normative and testable; separate planned coverage from run evidence and sign-off.
3. Use OpenSpec scenarios and verification as the detailed QA contract. Use BMAD-style risk strategy as an overlay; advanced BMAD Test Architect behavior requires that optional module to be installed and governed separately.
4. Never fabricate a run result, defect status, evidence attachment, risk acceptance, or approval.

## Handoffs

Use [BMAD risk-based test strategy](/skills/quality/bmad-risk-based-test-strategy.md), [OpenSpec scenario verification](/skills/quality/openspec-scenario-verification.md), and [OpenSpec change verification](/skills/quality/openspec-change-verification.md).

