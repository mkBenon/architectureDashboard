---
type: agent_skill
title: BMAD architecture design
description: Facilitates evidence-led architecture context, drivers, scope,
  principles, states, views, risks, and ADR candidates from approved
  requirements.
resource: skill://kente-sdlc/microservice/bmad-architecture-design
tags:
  - agent-skill
  - bmad
  - architecture
  - hla
  - adr
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: bmad-architecture-design
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/architect
  taskTypes:
    - bmad-architecture
    - bmad-create-architecture
    - bmad-validate-architecture
  applicability:
    workbench:
      skillId: bmad-architecture-design
      stage: hla
      domain: hla
      eligibleStages:
        - hla
      agentMode: multi_agent_review
      method: bmad
      methodRole: architecture-solutioning
      priority: 85
      targetDocuments:
        - hla-pack
      targetSections:
        - context
        - drivers
        - architecture-scope
        - principles
        - req-trace
        - asis
        - transition
        - target
        - business-view
        - information-view
        - application-view
        - technology-view
        - security-technology
        - raids
        - adrs
        - hla-approval
      promptSignals:
        - architecture
        - context
        - driver
        - scope
        - principle
        - as-is
        - transition
        - target
        - view
        - adr
        - decision
        - risk
      requiresPromptSignal: false
      workflowIds:
        - bmad-architecture
        - bmad-create-architecture
        - bmad-validate-architecture
      artifactKinds:
        - architecture-context
        - architecture-view
        - transition-state
        - target-state
        - adr
        - raid
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
      subagentRoles:
        - viewpoint_reviewer
        - risk_reviewer
        - decision_reviewer
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/bmad-architecture-design-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/bmad-architecture-design-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/architecture-context
      - artifact://kente-sdlc/architecture-view
      - artifact://kente-sdlc/transition-state
      - artifact://kente-sdlc/target-state
      - artifact://kente-sdlc/adr
      - artifact://kente-sdlc/raid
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
    responseSchemaRef: schema://kente-sdlc/bmad-architecture-design-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/bmad-architecture-design@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/bmad-architecture-design@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/bmad-architecture-design@1.0.0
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

Turn approved requirements and constraints into coherent architecture choices and viewpoints without prematurely specifying implementation tasks.

## Required Inputs

Approved BRS/FRS intent, NFR drivers, global standards, current-state evidence, affected systems and information, integration/security/technology constraints, risks, and decision owners.

## Workflow

1. Determine whether the work creates, updates, or validates architecture content.
2. Establish context, drivers, scope, constraints, and requirement traceability.
3. Separate as-is, transition, and target states.
4. Assess business, information, application/integration, security, technology, deployment, and operations viewpoints only where impacted.
5. Record ADR candidates with context, decision, alternatives, rationale, consequences, and risks.
6. Validate cross-view consistency, standards alignment, traceability, and unresolved decisions.

## Output Contract

Architecture proposals explain why a choice is needed and what it changes. Views identify actors/components, responsibilities, interfaces, information flows, trust boundaries, deployment/runtime concerns, and traceable requirements as applicable.

## Guardrails

Do not claim approval or hide uncertainty. Do not introduce a technology solely because it is familiar. Preserve alternatives and trade-offs for human decision.

## Handoffs

Use [BMAD implementation readiness](/skills/hla/bmad-implementation-readiness.md) before delivery. Use [OpenSpec detailed design](/skills/hla/openspec-detailed-design.md) when a change needs implementation-facing design.

## Citations

* [BMAD Method](/references/bmad-method.md)

