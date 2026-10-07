---
type: agent_skill
title: OpenSpec detailed architecture design
description: Produces an implementation-facing OpenSpec design and task contract
  for cross-cutting architecture changes after HLA decisions are stable.
resource: skill://kente-sdlc/microservice/openspec-detailed-design
tags:
  - agent-skill
  - openspec
  - detailed-design
  - architecture
  - hla
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: openspec-detailed-design
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/architect
  taskTypes:
    - openspec.propose
    - openspec.specs
    - openspec.design
    - openspec.tasks
  applicability:
    workbench:
      skillId: openspec-detailed-design
      stage: hla
      domain: hla
      eligibleStages:
        - hla
      agentMode: multi_agent_review
      method: openspec
      methodRole: detailed-design-and-change-package
      priority: 78
      targetDocuments:
        - hla-pack
      targetSections:
        - transition
        - target
        - information-view
        - application-view
        - technology-view
        - security-technology
        - raids
        - adrs
      promptSignals:
        - detailed
        - design
        - implementation
        - migration
        - rollback
        - data model
        - api
        - integration
        - security
        - technology
        - deployment
        - task
      requiresPromptSignal: false
      workflowIds:
        - openspec.propose
        - openspec.specs
        - openspec.design
        - openspec.tasks
      artifactKinds:
        - change-proposal
        - normative-spec
        - detailed-design
        - implementation-task
        - migration-plan
      sourceUrls:
        - https://github.com/Fission-AI/openspec
      subagentRoles:
        - design_reviewer
        - security_reviewer
        - migration_reviewer
      dependencySkillIds:
        - bmad-architecture-design
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/openspec-detailed-design-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/openspec-detailed-design-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/change-proposal
      - artifact://kente-sdlc/normative-spec
      - artifact://kente-sdlc/detailed-design
      - artifact://kente-sdlc/implementation-task
      - artifact://kente-sdlc/migration-plan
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
    responseSchemaRef: schema://kente-sdlc/openspec-detailed-design-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/openspec-detailed-design@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/openspec-detailed-design@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/openspec-detailed-design@1.0.0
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

Translate approved HLA intent into a precise change package that explains how a significant or cross-cutting change should be implemented and verified.

## Required Inputs

Approved requirement deltas, HLA context and decisions, affected capabilities and systems, constraints, current behavior, risks, dependencies, migration needs, and testable outcomes.

## Workflow

1. Confirm the OpenSpec proposal and normative requirement deltas that motivate the design.
2. Create design only when the change is cross-cutting, introduces a pattern/dependency, changes data materially, or has security/performance/migration complexity.
3. Document context, goals/non-goals, decisions and rationale, alternatives, risks/trade-offs, migration/rollback, and open questions.
4. Maintain traceability from each design decision to requirement and architecture evidence.
5. Produce dependency-ordered, verifiable tasks only after specs and design are coherent.
6. Leave application and archival to downstream governed execution.

## Output Contract

Use the OpenSpec separation: proposal explains why, specs define what, design explains how, and tasks define verifiable sequencing. Preserve architecture-view and ADR links.

## Guardrails

Do not replace HLA with a low-level design dump. Do not generate tasks for unresolved normative behavior. Do not apply or archive a change.

## Handoffs

Scenarios and verification feed [OpenSpec scenario verification](/skills/quality/openspec-scenario-verification.md) and [OpenSpec change verification](/skills/quality/openspec-change-verification.md).

## Citations

* [OpenSpec](/references/openspec.md)

