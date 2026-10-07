---
type: agent_skill
title: OpenSpec standards change control
description: Converts a proposed change to a global standard, template, pattern,
  gate, or quality rule into an auditable change contract.
resource: skill://kente-sdlc/microservice/openspec-standards-change-control
tags:
  - agent-skill
  - openspec
  - standards
  - change-control
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: openspec-standards-change-control
  version: 1.0.0
  status: active
  owner: architecture-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/standards-admin
  taskTypes:
    - openspec.explore
    - openspec.propose
    - openspec.verify
    - openspec.archive
  applicability:
    workbench:
      skillId: openspec-standards-change-control
      stage: standards
      domain: standards
      eligibleStages:
        - standards
      agentMode: multi_agent_review
      method: openspec
      methodRole: governed-change
      priority: 65
      targetDocuments:
        - standards-os
      targetSections:
        - standards-library
        - templates
        - patterns
        - gates
        - rules
        - views
      promptSignals:
        - change
        - replace
        - modify
        - deprecate
        - migrate
        - breaking
        - version
        - activate
      requiresPromptSignal: true
      workflowIds:
        - openspec.explore
        - openspec.propose
        - openspec.verify
        - openspec.archive
      artifactKinds:
        - change-proposal
        - standards-delta
        - migration-plan
        - verification
      sourceUrls:
        - https://github.com/Fission-AI/openspec
      subagentRoles:
        - impact_reviewer
        - governance_reviewer
      dependencySkillIds:
        - bmad-standards-baseline
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/openspec-standards-change-control-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/openspec-standards-change-control-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/change-proposal
      - artifact://kente-sdlc/standards-delta
      - artifact://kente-sdlc/migration-plan
      - artifact://kente-sdlc/verification
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/bmad-standards-baseline
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - read_section
      - search_references
      - list_standards_documents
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
    responseSchemaRef: schema://kente-sdlc/openspec-standards-change-control-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/openspec-standards-change-control@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/openspec-standards-change-control@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/openspec-standards-change-control@1.0.0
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

Make changes to the global baseline explicit, reviewable, reversible, and traceable to affected downstream artifacts.

## Required Inputs

Current standard version, reason for change, affected consumers, compatibility impact, migration expectations, approver, and effective date.

## Workflow

1. Explore the current standard and affected BRS, FRS, HLA, QA, and ADO consumers without changing content.
2. Draft a concise proposal covering why, what changes, affected capabilities, and impact.
3. Express additions, modifications, removals, and renames explicitly; include the full replacement rule when behavior changes.
4. Add migration and rollback expectations for breaking or incompatible changes.
5. Verify completeness, internal consistency, downstream compatibility, and evidence before activation.

## Output Contract

Return a pending standards delta with version impact, affected consumers, verification checks, migration/rollback notes, and unresolved decisions.

## Guardrails

Do not use OpenSpec ceremony for routine editorial corrections. Do not activate or archive the change automatically.

## Handoffs

Return approved baseline language to [BMAD standards baseline](/skills/standards/bmad-standards-baseline.md) and publish only through governed workbench controls.

## Citations

* [OpenSpec](/references/openspec.md)

