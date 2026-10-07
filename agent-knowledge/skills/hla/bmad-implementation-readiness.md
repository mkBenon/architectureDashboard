---
type: agent_skill
title: BMAD implementation readiness
description: Reviews requirements, architecture decisions, traceability, risks,
  and dependencies for contradictions and delivery-readiness gaps.
resource: skill://kente-sdlc/microservice/bmad-implementation-readiness
tags:
  - agent-skill
  - bmad
  - readiness
  - architecture
  - hla
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: bmad-implementation-readiness
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/architect
  taskTypes:
    - bmad-check-implementation-readiness
    - bmad-review-verification-gap
    - bmad-review-adversarial-general
  applicability:
    workbench:
      skillId: bmad-implementation-readiness
      stage: hla
      domain: hla
      eligibleStages:
        - hla
      agentMode: multi_agent_review
      method: bmad
      methodRole: implementation-readiness
      priority: 82
      targetDocuments:
        - hla-pack
      targetSections:
        - req-trace
        - transition
        - target
        - raids
        - adrs
        - hla-approval
      promptSignals:
        - ready
        - readiness
        - gap
        - contradiction
        - dependency
        - risk
        - traceability
        - approval
        - implement
      requiresPromptSignal: false
      workflowIds:
        - bmad-check-implementation-readiness
        - bmad-review-verification-gap
        - bmad-review-adversarial-general
      artifactKinds:
        - readiness-assessment
        - traceability-gap
        - dependency
        - risk
        - blocker
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
      subagentRoles:
        - requirements_reviewer
        - architecture_reviewer
        - risk_reviewer
      dependencySkillIds:
        - bmad-architecture-design
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/bmad-implementation-readiness-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/bmad-implementation-readiness-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/readiness-assessment
      - artifact://kente-sdlc/traceability-gap
      - artifact://kente-sdlc/dependency
      - artifact://kente-sdlc/risk
      - artifact://kente-sdlc/blocker
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/bmad-architecture-design
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - read_section
      - search_references
      - get_traceability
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
        - architecture-governance
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/bmad-implementation-readiness-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/bmad-implementation-readiness@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/bmad-implementation-readiness@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/bmad-implementation-readiness@1.0.0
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
    - architecture-governance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Determine whether requirements and architecture provide a coherent, traceable, risk-aware basis for detailed design and delivery.

## Required Inputs

Approved requirements, architecture views and ADRs, transition plan, RAID items, API contracts, QA strategy, global standards, and open approval evidence.

## Workflow

1. Inventory expected artifacts and confirm the versions under review.
2. Review requirements coverage and architecture traceability.
3. Identify contradictions, missing decisions, unsupported assumptions, unmanaged dependencies, and unmitigated risks.
4. Confirm transition, rollback, security, operability, observability, and testability implications where relevant.
5. Classify findings as blocker, risk, clarification, or improvement and identify an accountable owner.
6. Return a readiness assessment without closing the architecture gate.

## Output Contract

Findings cite the affected requirement, section, view, ADR, contract, or standard and state consequence, evidence needed, owner, and recommended next action.

## Guardrails

Absence of a detected issue is not approval. Do not invent implementation estimates or claim verification has run.

## Handoffs

Resolved design gaps feed [OpenSpec detailed design](/skills/hla/openspec-detailed-design.md); unresolved testability and evidence gaps feed Quality Engineering.

## Citations

* [BMAD Method](/references/bmad-method.md)

