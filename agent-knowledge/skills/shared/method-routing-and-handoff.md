---
type: agent_skill
title: BMAD and OpenSpec method routing
description: Selects the appropriate BMAD discovery/solutioning method and
  OpenSpec normative specification/verification method without mixing their
  responsibilities.
resource: skill://kente-sdlc/microservice/method-routing-and-handoff
tags:
  - agent-skill
  - method-routing
  - bmad
  - openspec
  - shared
  - microservice
timestamp: 2026-07-15T00:00:00Z
apiVersion: okf.kente/v1
kind: Skill
metadata:
  name: method-routing-and-handoff
  version: 1.0.0
  status: active
  owner: kente-sdlc-governance
  domain: microservice
  riskLevel: medium
spec:
  allowedAgents:
    - agent://kente-sdlc/supervisor-agent
  taskTypes:
    - bmad.discovery
    - bmad.prd
    - bmad.architecture
    - bmad.readiness
    - openspec.explore
    - openspec.propose
    - openspec.apply
    - openspec.verify
    - openspec.archive
  applicability:
    workbench:
      skillId: method-routing-and-handoff
      stage: shared
      domain: shared
      eligibleStages: []
      agentMode: single_agent
      method: hybrid
      methodRole: method-router
      priority: 990
      targetDocuments: []
      targetSections: []
      promptSignals: []
      requiresPromptSignal: false
      workflowIds:
        - bmad.discovery
        - bmad.prd
        - bmad.architecture
        - bmad.readiness
        - openspec.explore
        - openspec.propose
        - openspec.apply
        - openspec.verify
        - openspec.archive
      artifactKinds:
        - business-brief
        - requirements
        - architecture
        - change-proposal
        - normative-spec
        - design
        - tasks
        - verification
      sourceUrls:
        - https://github.com/bmad-code-org/bmad-method
        - https://github.com/Fission-AI/openspec
      subagentRoles: []
      dependencySkillIds:
        - governed-proposal-protocol
      executionAuthority: propose
  inputs:
    schemaRef: schema://kente-sdlc/method-routing-and-handoff-input@1.0.0
    requiredArtifacts: []
    artifacts: []
  outputs:
    schemaRef: schema://kente-sdlc/method-routing-and-handoff-output@1.0.0
    artifacts:
      - artifact://kente-sdlc/business-brief
      - artifact://kente-sdlc/requirements
      - artifact://kente-sdlc/architecture
      - artifact://kente-sdlc/change-proposal
      - artifact://kente-sdlc/normative-spec
      - artifact://kente-sdlc/design
      - artifact://kente-sdlc/tasks
      - artifact://kente-sdlc/verification
  preconditions: []
  dependencies:
    skills:
      - skill://kente-sdlc/microservice/governed-proposal-protocol
    policies: []
    artifacts: []
  tools:
    allowed:
      - list_stage_outline
      - read_section
      - search_references
      - get_traceability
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
        - kente-sdlc-governance
  policies:
    - policy://kente-sdlc/governed-proposal
    - policy://kente-sdlc/human-approval
  outcomes:
    responseSchemaRef: schema://kente-sdlc/method-routing-and-handoff-output@1.0.0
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
  strategyRef: test-strategy://kente-sdlc/method-routing-and-handoff@1.0.0
  requiredTestTypes:
    - schema
    - behavioural-eval
  testSuites:
    - test-suite://kente-sdlc/method-routing-and-handoff@1.0.0
  evalSuites:
    - eval-suite://kente-sdlc/method-routing-and-handoff@1.0.0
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
    - kente-sdlc-governance
  compatibility:
    okfProfile: 1.0.0
---

# Detailed procedure

## Purpose

Choose the minimum method stack needed for the active artifact while preserving the workbench's stage and approval boundaries.

## Workflow

1. Use BMAD first for discovery, elicitation, product framing, requirement discipline, architecture facilitation, and readiness review.
2. Introduce OpenSpec when agreed intent must become a normative and testable change contract.
3. Use both only at a deliberate handoff: BMAD supplies rationale, scope, requirements, constraints, and decisions; OpenSpec converts them into proposal, delta specs, optional design, tasks, and verification evidence.
4. Keep BRS exploratory and outcome-focused. Do not force it into OpenSpec SHALL/MUST syntax.
5. Keep HLA decision-oriented. Use OpenSpec detailed design only for implementation-facing change packages or cross-cutting technical choices.
6. In QA, treat OpenSpec scenarios and verification as normative. Apply BMAD-style risk planning separately and disclose when the optional Test Architect module is not installed.

## Output Contract

State which method is active, why it fits the selected artifact, required inputs, expected output shape, and the next governed handoff. Never merge chat guidance into publication-ready content.

## Guardrails

Do not invent framework behavior. Do not imply OpenSpec applies a change or BMAD approves a gate. Do not bypass human Apply, approval, test execution, or ADO publication.

## Handoffs

Follow the selected stage charter and one or more contextual method skills linked from that charter.

## Citations

* [BMAD Method](/references/bmad-method.md)
* [OpenSpec](/references/openspec.md)
* [Open Knowledge Format specification](/references/okf-specification.md)

