---
type: agent_skill
title: Reconcile ADO work items
description: Match proposed items to existing ADO references and identify
  create, update or conflict actions.
resource: skill://kente-sdlc/microservice/backlog-reconcile-ado-work-items
tags:
  - agent-skill
  - backlog
  - kente-sdlc
  - microservice
timestamp: 2026-07-24T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: backlog-reconcile-ado-work-items
  version: 1.0.0
  status: active
  owner: product-delivery
  domain: microservice
  riskLevel: high
spec:
  allowedAgents:
    - agent://kente-sdlc/business-owner
    - agent://kente-sdlc/functional-analyst
    - agent://kente-sdlc/architect
    - agent://kente-sdlc/quality-engineer
    - agent://kente-sdlc/qa-lead
  taskTypes:
    - backlog/reconcile-ado-work-items
  applicability:
    workbench:
      skillId: backlog/reconcile-ado-work-items
      stage: shared
      domain: backlog
      eligibleStages:
        - business
        - hla
        - quality
      agentMode: multi_agent_review
      method: workbench
      methodRole: ado-reconciliation
      priority: 118
      targetDocuments: []
      targetSections: []
      promptSignals:
        - reconcile ado
        - existing work item
        - duplicate ado
      requiresPromptSignal: true
      workflowIds:
        - backlog/reconcile-ado-work-items
      artifactKinds:
        - ado-reconciliation-report
      sourceUrls: []
      subagentRoles:
        - traceability_reviewer
        - delivery_reviewer
      dependencySkillIds:
        - method-routing-and-handoff
        - governed-proposal-protocol
      executionAuthority: independently_verify
  inputs:
    schemaRef: schema://kente-sdlc/backlog-reconcile-ado-work-items-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/backlog-reconcile-ado-work-items-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/ado-reconciliation-report
  preconditions:
    - reviewed BRS FRS and HLA content as applicable
    - stable identifiers and acceptance criteria
    - existing ADO references and traceability links
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/method-routing-and-handoff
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
        - product-delivery
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/backlog-reconcile-ado-work-items-output@1.0.0
    successCriteria:
      - ADO reconciliation report is traceable to governed source artifacts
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
  strategyRef: test-strategy://kente-sdlc/backlog-reconcile-ado-work-items@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/backlog-reconcile-ado-work-items@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/backlog-reconcile-ado-work-items@1.0.0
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
    - product-delivery
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Match proposed items to existing ADO references and identify create, update or conflict actions.

## Workflow

1. Resolve the governed source artifacts and their stable identifiers.
2. Match proposed items to existing ADO references and identify create, update or conflict actions.
3. Preserve requirement, architecture, backlog, test and evidence links that apply.
4. Report missing evidence, ownership, conflicts and blockers explicitly.
5. Return the ADO reconciliation report through the governed proposal or verification flow.

## Output Contract

Produce a structured ADO reconciliation report with source links, status, owner, evidence and unresolved gaps.

## Guardrails

Do not modify the source artifacts under review. Findings remain proposals until accepted through governed controls.

