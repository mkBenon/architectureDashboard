---
type: agent_skill
title: Evaluate quality gate
description: Issue an independent pass, fail or conditional recommendation.
resource: skill://kente-sdlc/qa/evaluate-quality-gate
tags:
  - agent-skill
  - qa
  - kente-sdlc
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: evaluate-quality-gate
  version: 1.0.0
  status: active
  owner: quality-assurance
  domain: qa
  riskLevel: critical
spec:
  allowedAgents:
    - agent://kente-sdlc/quality-engineer
    - agent://kente-sdlc/qa-lead
  taskTypes:
    - qa/evaluate-quality-gate
  applicability:
    workbench:
      skillId: qa/evaluate-quality-gate
      stage: quality
      domain: qa
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: workbench
      methodRole: evaluate-quality-gate
      priority: 112
      targetDocuments:
        - qa-assurance
      targetSections: []
      promptSignals:
        - quality gate
        - gate verdict
        - conditional decision
      requiresPromptSignal: true
      workflowIds:
        - qa/evaluate-quality-gate
      artifactKinds:
        - quality-gate-verdict
      sourceUrls: []
      subagentRoles:
        - coverage_reviewer
        - evidence_reviewer
        - risk_reviewer
      dependencySkillIds:
        - governed-proposal-protocol
      executionAuthority: attest
  inputs:
    schemaRef: schema://kente-sdlc/evaluate-quality-gate-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/evaluate-quality-gate-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/quality-gate-verdict
  preconditions:
    - approved requirements and acceptance criteria
    - test plans runs evidence and defects
    - applicable standards risks and gate rules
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
      - read_qa_summary
      - check_brs_frs_coverage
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
      strategy: attestation-id-and-skill-digest
    approval:
      mode: before_merge
      approvers:
        - quality-assurance
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/evaluate-quality-gate-output@1.0.0
    successCriteria:
      - Quality-gate verdict is traceable to governed source artifacts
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
  strategyRef: test-strategy://kente-sdlc/evaluate-quality-gate@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/evaluate-quality-gate@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/evaluate-quality-gate@1.0.0
  harnessProfiles:
    - harness://kente-sdlc/sdlc-eval-runner@1.0.0
  modelPolicy:
    mode: judge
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
    - quality-assurance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Issue an independent pass, fail or conditional recommendation.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Evaluate mandatory criteria, unresolved risk, approvals and attestations.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the Quality-gate verdict through the governed proposal or verification flow.

## Output Contract

Produce a structured Quality-gate verdict with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Return an independent recommendation with exact versions and evidence. Only the deterministic governance control records the final attestation or gate decision.

