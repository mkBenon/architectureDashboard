---
type: Architecture
title: Workbench method and skill architecture
description: Defines how global workbench governance, BMAD facilitation, and OpenSpec change contracts compose across Standards, Business, HLA, and Quality Engineering.
tags: [architecture, bmad, openspec, okf, agent-skills]
timestamp: 2026-07-15T00:00:00Z
---

# Decision

The workbench does not run BMAD and OpenSpec uniformly at every stage. Each agent run composes a shared governed-proposal protocol, a hard stage charter, and only the contextual method overlays selected for the current document, section, and request.

# Stage Mapping

| Workbench scope | Primary method | Secondary handoff | Reason |
| --- | --- | --- | --- |
| Global Standards baseline | BMAD | OpenSpec for controlled baseline changes | Baseline work is discovery/governance; a material standards change needs an auditable delta and migration path. |
| BRS | BMAD | None by default | Business discovery must preserve uncertainty and owner decisions rather than prematurely becoming a normative technical contract. |
| FRS and API behavior | BMAD | OpenSpec when behavior is stable | BMAD provides requirement discipline; OpenSpec expresses approved behavioral deltas and scenarios. |
| HLA | BMAD | OpenSpec for detailed/cross-cutting design | HLA establishes context, views, and decisions; OpenSpec separates why, what, how, and implementation tasks. |
| Backlog and delivery planning | Workbench governance | BMAD/OpenSpec source artifacts | Epic, Feature, Story, Task, Test Case, dependency, and ADO plans are derived across BRS, FRS, HLA, and QA without changing their source artifacts. |
| Cross-cutting Testing | KENTE Testing catalogue | Approved workbench runners | Testing skills author and execute the lowest effective tests during delivery while preserving evidence and traceability. |
| Quality strategy | BMAD-compatible risk planning | OpenSpec verification | Risk planning prioritizes effort; OpenSpec supplies normative scenarios and verification. |
| Independent QA, API evidence, UAT, closure | KENTE QA catalogue and OpenSpec | Optional BMAD Test Architect module when separately installed | QA independently verifies strategy, coverage, conformance, evidence, residual risk, gates, and exact skill versions. |

# Runtime Composition

1. The supervisor enforces the active stage boundary and selects the stage charter.
2. The OKF selector matches active skills by stage, eligible cross-stage scope, domain, logical document ID, section ID, prompt signals, and priority.
3. The runtime injects the canonical skill resource, ownership/risk boundary, complete procedure, workflow IDs, verification contract, and source URLs into the root Responses beta agent.
4. Multi-agent delegation may review independent evidence, but the root agent owns synthesis.
5. Output remains a pending governed proposal; deterministic controls own Apply, approval, test execution, and ADO publication.
6. Agent traces record selected OKF skill IDs and SHA-256 content digests for auditability and SkillVerification attestation.

# Governance

Skills are global standards. Every skill uses the `okf.kente/v1` envelope with a stable `skill://kente-sdlc/<domain>/<name>` resource, accountable owner, risk level, allowed agents and tools, execution/approval/idempotency rules, outcome contract, failure routing, observability, verification and lifecycle policy. Workbench-specific routing remains under `spec.applicability.workbench` so the canonical KENTE domain does not erase stage, document, section, method, or prompt targeting. Admin revisions preserve the complete nested contract and detailed procedure. Each revision updates the OKF indexes and date-grouped log. Organization-approved templates and policies override generic framework advice.

# Citations

* [BMAD Method](/references/bmad-method.md)
* [OpenSpec](/references/openspec.md)
* [Open Knowledge Format specification](/references/okf-specification.md)
