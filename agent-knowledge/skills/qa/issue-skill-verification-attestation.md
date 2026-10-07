---
type: agent_skill
title: Issue SkillVerification attestation
description: Record how an exact skill version was verified.
resource: skill://kente-sdlc/qa/issue-skill-verification-attestation
tags:
  - agent-skill
  - qa
  - kente-sdlc
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: issue-skill-verification-attestation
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
    - qa/issue-skill-verification-attestation
  applicability:
    workbench:
      skillId: qa/issue-skill-verification-attestation
      stage: quality
      domain: qa
      eligibleStages:
        - quality
      agentMode: multi_agent_review
      method: workbench
      methodRole: issue-skill-verification-attestation
      priority: 112
      targetDocuments:
        - qa-assurance
      targetSections: []
      promptSignals:
        - skill verification
        - attestation
        - skill digest
      requiresPromptSignal: true
      workflowIds:
        - qa/issue-skill-verification-attestation
      artifactKinds:
        - skillverification-attestation
      sourceUrls: []
      subagentRoles:
        - coverage_reviewer
        - evidence_reviewer
        - risk_reviewer
      dependencySkillIds:
        - governed-proposal-protocol
      executionAuthority: attest
  inputs:
    schemaRef: schema://kente-sdlc/issue-skill-verification-attestation-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/issue-skill-verification-attestation-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/skillverification-attestation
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
    responseSchemaRef: schema://kente-sdlc/issue-skill-verification-attestation-output@1.0.0
    successCriteria:
      - SkillVerification attestation is traceable to governed source artifacts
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
  strategyRef: test-strategy://kente-sdlc/issue-skill-verification-attestation@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/issue-skill-verification-attestation@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/issue-skill-verification-attestation@1.0.0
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

Record how an exact skill version was verified.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Capture agent, model, harness, tester, suites, evidence and verdict.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the SkillVerification attestation through the governed proposal or verification flow.

## Output Contract

Produce a structured SkillVerification attestation with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Return an independent recommendation with exact versions and evidence. Only the deterministic governance control records the final attestation or gate decision.

