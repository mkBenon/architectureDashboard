---
type: agent_skill
title: Verify test evidence
description: Check that evidence is authentic and matches the tested version.
resource: skill://kente-sdlc/qa/verify-test-evidence
tags:
  - agent-skill
  - qa
  - kente-sdlc
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: verify-test-evidence
  version: 1.0.0
  status: active
  owner: quality-assurance
  domain: qa
  riskLevel: high
spec:
  allowedAgents:
    - agent://kente-sdlc/quality-engineer
    - agent://kente-sdlc/qa-lead
  taskTypes:
    - qa/verify-test-evidence
  applicability:
    workbench:
      skillId: qa/verify-test-evidence
      stage: quality
      domain: qa
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: workbench
      methodRole: verify-test-evidence
      priority: 112
      targetDocuments:
        - qa-assurance
      targetSections: []
      promptSignals:
        - verify evidence
        - digest
        - harness
        - tested version
      requiresPromptSignal: true
      workflowIds:
        - qa/verify-test-evidence
      artifactKinds:
        - evidence-verification-result
      sourceUrls: []
      subagentRoles:
        - coverage_reviewer
        - evidence_reviewer
        - risk_reviewer
      dependencySkillIds:
        - governed-proposal-protocol
      executionAuthority: independently_verify
  inputs:
    schemaRef: schema://kente-sdlc/verify-test-evidence-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/verify-test-evidence-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/evidence-verification-result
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
    responseSchemaRef: schema://kente-sdlc/verify-test-evidence-output@1.0.0
    successCriteria:
      - Evidence-verification result is traceable to governed source artifacts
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
  strategyRef: test-strategy://kente-sdlc/verify-test-evidence@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/verify-test-evidence@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/verify-test-evidence@1.0.0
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

Check that evidence is authentic and matches the tested version.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Validate content digests, environments, models, harnesses and results.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the Evidence-verification result through the governed proposal or verification flow.

## Output Contract

Produce a structured Evidence-verification result with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Do not modify the source artifacts under review. Findings remain proposals until accepted through governed controls.

