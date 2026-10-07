---
type: agent_skill
title: OpenSpec change verification
description: Assesses completeness, correctness, and coherence across
  requirements, scenarios, design, tasks, run evidence, defects, and residual
  risks.
resource: skill://kente-sdlc/qa/openspec-change-verification
tags:
  - agent-skill
  - openspec
  - qa
  - verification
  - quality
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: openspec-change-verification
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
    - openspec.verify
    - openspec.archive
  applicability:
    workbench:
      skillId: openspec-change-verification
      stage: quality
      domain: quality
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: openspec
      methodRole: change-verification
      priority: 84
      targetDocuments:
        - qa-assurance
      targetSections:
        - coverage-matrix
        - api-evidence
        - uat-evidence
        - defects-closure
      promptSignals:
        - verify
        - complete
        - correct
        - coherent
        - evidence
        - defect
        - retest
        - closure
        - sign-off
        - release
      requiresPromptSignal: false
      workflowIds:
        - openspec.verify
        - openspec.archive
      artifactKinds:
        - verification-report
        - evidence-gap
        - defect-link
        - retest-result
        - residual-risk
      sourceUrls:
        - https://github.com/Fission-AI/openspec
      subagentRoles:
        - completeness_reviewer
        - correctness_reviewer
        - coherence_reviewer
      dependencySkillIds:
        - openspec-scenario-verification
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/openspec-change-verification-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/openspec-change-verification-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/verification-report
      - artifact://kente-sdlc/evidence-gap
      - artifact://kente-sdlc/defect-link
      - artifact://kente-sdlc/retest-result
      - artifact://kente-sdlc/residual-risk
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/qa/openspec-scenario-verification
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
    responseSchemaRef: schema://kente-sdlc/openspec-change-verification-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/openspec-change-verification@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/openspec-change-verification@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/openspec-change-verification@1.0.0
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

Evaluate whether the approved change contract is sufficiently implemented and evidenced for human QA/release decisions.

## Required Inputs

OpenSpec proposal/spec/design/tasks where available, approved FRS/HLA artifacts, coverage links, run evidence, API results, defects and retests, UAT evidence, risk acceptances, and applicable gates.

## Workflow

1. Check completeness: expected tasks, requirements, scenarios, and evidence are present or explicitly deferred.
2. Check correctness: evidence supports each normative requirement and scenario outcome.
3. Check coherence: implementation evidence aligns with design decisions, API contracts, architecture, and acceptance criteria.
4. Identify missing, contradictory, stale, or unverifiable evidence and classify severity.
5. Link failed outcomes to defects and retests; preserve unresolved residual risks.
6. Return a verification assessment. Archival and sign-off remain human-controlled.

## Output Contract

Each finding states category, severity, source artifact, expected behavior, observed evidence, impact, owner, and next action. Distinguish not-run, failed, blocked, risk-accepted, and passed.

## Guardrails

Do not infer success from missing evidence. Do not mark tasks complete, close defects, accept risk, archive a change, or approve release.

## Handoffs

Unresolved requirement gaps return to Business; design gaps return to HLA; standards gaps return to global Standards. Approved decisions use deterministic workbench controls.

## Citations

* [OpenSpec](/references/openspec.md)

